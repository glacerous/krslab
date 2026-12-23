import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import crypto from "node:crypto";
import zlib from "node:zlib";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const ts = require("typescript");

const WEB_ROOT = path.resolve(import.meta.dirname, "..");

function loadTsModule(relPath, customRequire) {
    const fullPath = path.join(WEB_ROOT, relPath);
    const source = fs.readFileSync(fullPath, "utf8");
    const transpiled = ts.transpileModule(source, {
        compilerOptions: {
            module: ts.ModuleKind.CommonJS,
            target: ts.ScriptTarget.ES2020,
            esModuleInterop: true,
        },
    });
    const mod = { exports: {} };
    const ctx = {
        module: mod,
        exports: mod.exports,
        require: customRequire || require,
        console,
        Buffer,
        Uint8Array,
        TextEncoder,
        TextDecoder,
        CompressionStream,
        DecompressionStream,
        Response,
        Request,
        Headers,
        URLSearchParams,
        btoa,
        atob,
        fetch,
        crypto,
    };
    vm.runInNewContext(transpiled.outputText, ctx, { filename: fullPath });
    return mod.exports;
}

const share = loadTsModule("src/lib/share.ts");
const { isValidSharePayload, encodeSharePayload, decodeSharePayload } = share;

const validPlan = {
    v: 1,
    t: "plan",
    name: "Plan A",
    sourceName: "SIAKAD",
    subjects: [
        {
            subjectId: "s1",
            code: "IF101",
            name: "Algoritma",
            sks: 3,
            classes: [
                {
                    classId: "c1",
                    className: "A",
                    lecturers: ["Dr. Budi"],
                    meetings: [{ day: "Senin", start: "08:00", end: "10:00", room: "R101" }],
                },
            ],
        },
    ],
    selectedClassBySubjectId: { s1: "c1" },
};

const validCatalog = {
    v: 1,
    t: "catalog",
    name: "Teknik Informatika",
    subjects: validPlan.subjects,
};

const validWorkspace = {
    v: 1,
    t: "workspace",
    datasources: [{ id: "ds1", name: "SIAKAD", createdAt: "2026-01-01", subjects: validPlan.subjects }],
    plans: [{ id: "p1", name: "Plan A", createdAt: "2026-01-01", datasourceId: "ds1", selectedSubjectIds: ["s1"], selectedClassBySubjectId: { s1: "c1" } }],
    activePlanId: "p1",
    activeDatasourceId: "ds1",
};

// 1. Payload schema validation
assert.equal(isValidSharePayload(validPlan), true, "valid plan accepted");
assert.equal(isValidSharePayload(validCatalog), true, "valid catalog accepted");
assert.equal(isValidSharePayload(validWorkspace), true, "valid workspace accepted");
assert.equal(isValidSharePayload({ v: 1, t: "plan" }), false, "incomplete plan rejected");
assert.equal(isValidSharePayload({ v: 1, t: "catalog", name: "X", subjects: "bad" }), false, "non-array subjects rejected");
assert.equal(isValidSharePayload({ v: 1, t: "workspace", datasources: [], plans: "bad" }), false, "non-array plans rejected");
assert.equal(
    isValidSharePayload(JSON.parse('{"v":1,"t":"plan","name":"X","sourceName":"Y","subjects":[],"selectedClassBySubjectId":{"__proto__":"c1"}}')),
    false,
    "__proto__ key rejected"
);
assert.equal(
    isValidSharePayload({ ...validPlan, subjects: [{ ...validPlan.subjects[0], sks: NaN }] }),
    false,
    "non-finite sks rejected"
);

// 2. Encode / decode round-trip and decompression bomb protection
const encoded = await encodeSharePayload(validPlan);
const decoded = await decodeSharePayload(encoded);
// Compare via JSON round-trip because vm.runInNewContext creates objects in a separate realm
assert.deepEqual(JSON.parse(JSON.stringify(decoded)), validPlan, "plan round-trips through encode/decode");
assert.equal(await decodeSharePayload("d.not-valid"), null, "corrupt deflate rejected");
assert.equal(await decodeSharePayload("x.abc"), null, "unknown prefix rejected");

const bombRaw = Buffer.alloc(3 * 1024 * 1024, 0x41); // 3 MB of 'A'
const bombDeflated = zlib.deflateRawSync(bombRaw).toString("base64url");
assert.equal(await decodeSharePayload(`d.${bombDeflated}`), null, "decompression bomb rejected");

// 3. POST /api/share handler checks (rate limit, UTF-8 byte cap, validation, hashed IP key)
let allowRateLimit = true;
let storeOk = true;
let lastRateLimitKey = null;

const fakeNextServer = {
    NextResponse: {
        json(body, init = {}) {
            return new Response(JSON.stringify(body), {
                status: init.status ?? 200,
                headers: { "content-type": "application/json", ...(init.headers ?? {}) },
            });
        },
    },
};

const fakeRedis = {
    async checkRateLimit(key) {
        lastRateLimitKey = key;
        return allowRateLimit;
    },
    async setShareRecord() {
        return storeOk;
    },
};

const route = loadTsModule("src/app/api/share/route.ts", (id) => {
    if (id === "next/server") return fakeNextServer;
    if (id === "@/lib/redis") return fakeRedis;
    if (id === "@/lib/share") return share;
    return require(id);
});

// Valid request -> 201 and hashed IP key
const okRes = await route.POST(
    new Request("http://localhost/api/share", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.10, 10.0.0.1" },
        body: JSON.stringify(validPlan),
    })
);
assert.equal(okRes.status, 201, "valid share returns 201");
const okJson = await okRes.json();
assert.match(okJson.id, /^[A-Za-z0-9_-]{8}$/, "returns base64url id");
assert.ok(lastRateLimitKey.startsWith("krs:rl:share:"), "rate limit key prefixed");
assert.equal(lastRateLimitKey.includes("203.0.113.10"), false, "raw IP is not stored in Redis key");

// Invalid schema -> 400
const badRes = await route.POST(
    new Request("http://localhost/api/share", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ v: 1, t: "plan" }),
    })
);
assert.equal(badRes.status, 400, "invalid schema returns 400");

// Multibyte UTF-8 payload: < 256k UTF-16 chars but > 256 KB UTF-8 bytes -> 413
const multibyteName = "😀".repeat(70000); // 140k UTF-16 units, 280 KB UTF-8
const bigUtf8Body = JSON.stringify({ ...validPlan, name: multibyteName });
assert.ok(bigUtf8Body.length < 256 * 1024, "test payload stays below UTF-16 length limit");
assert.ok(Buffer.byteLength(bigUtf8Body, "utf8") > 256 * 1024, "test payload exceeds UTF-8 byte limit");
const bigRes = await route.POST(
    new Request("http://localhost/api/share", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: bigUtf8Body,
    })
);
assert.equal(bigRes.status, 413, "multibyte UTF-8 oversize body returns 413");

// Rate limit exceeded -> 429 with Retry-After
allowRateLimit = false;
const rlRes = await route.POST(
    new Request("http://localhost/api/share", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(validPlan),
    })
);
assert.equal(rlRes.status, 429, "rate limited request returns 429");
assert.equal(rlRes.headers.get("Retry-After"), "60", "Retry-After header set");

// Storage unavailable -> 503
allowRateLimit = true;
storeOk = false;
const downRes = await route.POST(
    new Request("http://localhost/api/share", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(validPlan),
    })
);
assert.equal(downRes.status, 503, "storage failure returns 503");

console.log("Share validation & security tests passed.");
