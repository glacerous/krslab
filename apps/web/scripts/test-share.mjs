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
        crypto: crypto.webcrypto,
    };
    vm.runInNewContext(transpiled.outputText, ctx, { filename: fullPath });
    return mod.exports;
}

const share = loadTsModule("src/lib/share.ts");
const {
    isValidSharePayload,
    isValidEncryptedShareEnvelope,
    extractShareKeyFromHash,
    encryptSharePayload,
    decryptShareEnvelope,
    createShortPlanShareUrl,
    encodeSharePayload,
    decodeSharePayload,
} = share;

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

// 3. Client-side AES-256-GCM E2EE helpers
for (const [label, sample] of [
    ["plan", validPlan],
    ["catalog", validCatalog],
    ["workspace", validWorkspace],
]) {
    const encrypted = await encryptSharePayload(sample);
    assert.ok(encrypted, `${label} encryption succeeds`);
    assert.equal(isValidEncryptedShareEnvelope(encrypted.envelope), true, `${label} envelope valid`);
    assert.match(encrypted.key, /^[A-Za-z0-9_-]{43}$/, `${label} key is 43-char base64url`);
    const serialized = JSON.stringify(encrypted.envelope);
    assert.equal(serialized.includes("Algoritma"), false, `${label} ciphertext hides course name`);
    assert.equal(serialized.includes("Plan A"), false, `${label} ciphertext hides plan name`);
    assert.equal(serialized.includes("Dr. Budi"), false, `${label} ciphertext hides lecturer`);
    const decrypted = await decryptShareEnvelope(encrypted.envelope, encrypted.key);
    assert.deepEqual(JSON.parse(JSON.stringify(decrypted)), sample, `${label} round-trips through E2EE`);
}

const sampleEncrypted = await encryptSharePayload(validPlan);
assert.ok(sampleEncrypted, "sample encrypted created");
const wrongKey = Buffer.alloc(32, 0x42).toString("base64url");
assert.equal(await decryptShareEnvelope(sampleEncrypted.envelope, wrongKey), null, "wrong key fails decryption");
const tamperedCtChar = sampleEncrypted.envelope.ct[0] === "A" ? "B" : "A";
assert.equal(
    await decryptShareEnvelope({ ...sampleEncrypted.envelope, ct: tamperedCtChar + sampleEncrypted.envelope.ct.slice(1) }, sampleEncrypted.key),
    null,
    "tampered ciphertext fails decryption"
);
const tamperedIvChar = sampleEncrypted.envelope.iv[0] === "A" ? "B" : "A";
assert.equal(
    await decryptShareEnvelope({ ...sampleEncrypted.envelope, iv: tamperedIvChar + sampleEncrypted.envelope.iv.slice(1) }, sampleEncrypted.key),
    null,
    "tampered iv fails decryption"
);

// Envelope validator rejects unencrypted, extra keys, bad version/alg/iv/ct
assert.equal(isValidEncryptedShareEnvelope(validPlan), false, "plaintext plan rejected as envelope");
assert.equal(isValidEncryptedShareEnvelope({ ...sampleEncrypted.envelope, extra: 1 }), false, "extra key rejected");
assert.equal(isValidEncryptedShareEnvelope({ ...sampleEncrypted.envelope, v: 1 }), false, "wrong version rejected");
assert.equal(isValidEncryptedShareEnvelope({ ...sampleEncrypted.envelope, alg: "A128GCM" }), false, "wrong alg rejected");
assert.equal(isValidEncryptedShareEnvelope({ ...sampleEncrypted.envelope, iv: "short" }), false, "short iv rejected");
assert.equal(isValidEncryptedShareEnvelope({ ...sampleEncrypted.envelope, ct: "bad+base64/chars==" }), false, "non-base64url ct rejected");

// Hash fragment key extraction
assert.equal(extractShareKeyFromHash(`#k=${sampleEncrypted.key}`), sampleEncrypted.key, "extracts standalone #k=");
assert.equal(extractShareKeyFromHash(`#a=1&k=${sampleEncrypted.key}&b=2`), sampleEncrypted.key, "extracts nested &k=");
assert.equal(extractShareKeyFromHash("#k=short"), null, "rejects short key");
assert.equal(extractShareKeyFromHash("#s=abc"), null, "rejects missing k=");

// createShortPlanShareUrl uploads ciphertext only and puts #k= in URL fragment
let capturedUploadBody = null;
const shareWithMockFetch = loadTsModule("src/lib/share.ts", (id) => require(id));
const origFetch = globalThis.fetch;
try {
    const mockFetchShare = loadTsModule("src/lib/share.ts");
    // Execute with custom fetch in VM context
    const fullShareSrc = fs.readFileSync(path.join(WEB_ROOT, "src/lib/share.ts"), "utf8");
    const transpiledShare = ts.transpileModule(fullShareSrc, {
        compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    });
    const mockMod = { exports: {} };
    vm.runInNewContext(
        transpiledShare.outputText,
        {
            module: mockMod,
            exports: mockMod.exports,
            require,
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
            crypto: crypto.webcrypto,
            async fetch(_url, init) {
                capturedUploadBody = init.body;
                return new Response(JSON.stringify({ id: "abcd1234" }), {
                    status: 201,
                    headers: { "content-type": "application/json" },
                });
            },
        },
        { filename: path.join(WEB_ROOT, "src/lib/share.ts") }
    );
    const shortRes = await mockMod.exports.createShortPlanShareUrl(
        "https://krslab.web.id",
        validWorkspace.plans[0],
        validWorkspace.datasources[0]
    );
    assert.equal(shortRes.isShort, true, "short plan link created");
    assert.match(shortRes.url, /^https:\/\/krslab\.web\.id\/v\/abcd1234#k=[A-Za-z0-9_-]{43}$/, "short URL carries #k= fragment");
    assert.ok(capturedUploadBody, "upload body captured");
    assert.equal(capturedUploadBody.includes("Algoritma"), false, "upload body contains no plaintext course name");
    assert.equal(isValidEncryptedShareEnvelope(JSON.parse(capturedUploadBody)), true, "upload body is valid envelope");
    void shareWithMockFetch;
    void mockFetchShare;
} finally {
    globalThis.fetch = origFetch;
}

// 4. POST /api/share handler checks (encrypted-only, canonical storage, rate limit, UTF-8 byte cap, hashed IP key)
let allowRateLimit = true;
let storeOk = true;
let lastRateLimitKey = null;
let lastStoredValue = null;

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
    async setShareRecord(_id, val) {
        lastStoredValue = val;
        return storeOk;
    },
};

const route = loadTsModule("src/app/api/share/route.ts", (id) => {
    if (id === "next/server") return fakeNextServer;
    if (id === "@/lib/redis") return fakeRedis;
    if (id === "@/lib/share") return share;
    return require(id);
});

// Valid encrypted envelope -> 201, canonical JSON ciphertext stored, hashed IP key
const okRes = await route.POST(
    new Request("http://localhost/api/share", {
        method: "POST",
        headers: { "content-type": "application/json", "x-forwarded-for": "203.0.113.10, 10.0.0.1" },
        body: JSON.stringify(sampleEncrypted.envelope),
    })
);
assert.equal(okRes.status, 201, "valid encrypted envelope returns 201");
const okJson = await okRes.json();
assert.match(okJson.id, /^[A-Za-z0-9_-]{8}$/, "returns base64url id");
assert.equal(lastStoredValue, JSON.stringify({
    v: sampleEncrypted.envelope.v,
    alg: sampleEncrypted.envelope.alg,
    iv: sampleEncrypted.envelope.iv,
    ct: sampleEncrypted.envelope.ct,
}), "stored value is canonical encrypted envelope");
assert.ok(lastRateLimitKey.startsWith("krs:rl:share:"), "rate limit key prefixed");
assert.equal(lastRateLimitKey.includes("203.0.113.10"), false, "raw IP is not stored in Redis key");

// Unencrypted plan -> 400
const plainRes = await route.POST(
    new Request("http://localhost/api/share", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(validPlan),
    })
);
assert.equal(plainRes.status, 400, "unencrypted plan returns 400");

// Envelope with extra field -> 400
const extraRes = await route.POST(
    new Request("http://localhost/api/share", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...sampleEncrypted.envelope, extra: "leak" }),
    })
);
assert.equal(extraRes.status, 400, "envelope with extra field returns 400");

// Oversize envelope (> 256 KB UTF-8 bytes) -> 413
const bigEnvelopeBody = JSON.stringify({
    v: 2,
    alg: "A256GCM",
    iv: sampleEncrypted.envelope.iv,
    ct: "A".repeat(263000),
});
assert.ok(Buffer.byteLength(bigEnvelopeBody, "utf8") > 256 * 1024, "test payload exceeds UTF-8 byte limit");
const bigRes = await route.POST(
    new Request("http://localhost/api/share", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: bigEnvelopeBody,
    })
);
assert.equal(bigRes.status, 413, "oversize envelope body returns 413");

// Rate limit exceeded -> 429 with Retry-After
allowRateLimit = false;
const rlRes = await route.POST(
    new Request("http://localhost/api/share", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(sampleEncrypted.envelope),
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
        body: JSON.stringify(sampleEncrypted.envelope),
    })
);
assert.equal(downRes.status, 503, "storage failure returns 503");

console.log("Share validation & E2EE security tests passed.");
