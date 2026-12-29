import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { checkRateLimit, setShareRecord } from "@/lib/redis";
import { isValidEncryptedShareEnvelope } from "@/lib/share";

const MAX_PAYLOAD_BYTES = 256 * 1024;
const RATE_LIMIT_MAX = 20;
const RATE_LIMIT_WINDOW_SECONDS = 60;

function getRateLimitKey(req: Request): string {
    const forwarded = req.headers.get("x-forwarded-for");
    const ip = forwarded?.split(",")[0]?.trim() || req.headers.get("x-real-ip")?.trim() || "unknown";
    const ipHash = createHash("sha256").update(ip).digest("hex").slice(0, 16);
    return `krs:rl:share:${ipHash}`;
}

function isAllowedOrigin(req: Request): boolean {
    const origin = req.headers.get("origin");
    if (!origin) return true; // Same-origin/server requests may omit Origin
    try {
        const originHost = new URL(origin).host.toLowerCase();
        const reqHost = (req.headers.get("x-forwarded-host") || req.headers.get("host") || "").split(",")[0]?.trim().toLowerCase();
        if (reqHost && originHost === reqHost) return true;
        return originHost === "krslab.web.id" || originHost === "www.krslab.web.id" || originHost === "krslab.vercel.app";
    } catch {
        return false;
    }
}

export async function POST(req: Request) {
    try {
        if (!isAllowedOrigin(req)) {
            return NextResponse.json({ error: "Forbidden origin" }, { status: 403 });
        }

        const contentLength = Number(req.headers.get("content-length"));
        if (Number.isFinite(contentLength) && contentLength > MAX_PAYLOAD_BYTES) {
            return NextResponse.json({ error: "Payload too large" }, { status: 413 });
        }

        const allowed = await checkRateLimit(
            getRateLimitKey(req),
            RATE_LIMIT_MAX,
            RATE_LIMIT_WINDOW_SECONDS
        );
        if (!allowed) {
            return NextResponse.json(
                { error: "Too many requests" },
                { status: 429, headers: { "Retry-After": String(RATE_LIMIT_WINDOW_SECONDS) } }
            );
        }

        const raw = await req.text();
        if (!raw) {
            return NextResponse.json({ error: "Payload empty" }, { status: 400 });
        }
        if (Buffer.byteLength(raw, "utf8") > MAX_PAYLOAD_BYTES) {
            return NextResponse.json({ error: "Payload too large" }, { status: 413 });
        }

        const parsed: unknown = JSON.parse(raw);
        if (!isValidEncryptedShareEnvelope(parsed)) {
            return NextResponse.json({ error: "Invalid share payload" }, { status: 400 });
        }

        const canonical = JSON.stringify({
            v: parsed.v,
            alg: parsed.alg,
            iv: parsed.iv,
            ct: parsed.ct
        });
        const id = randomBytes(6).toString("base64url");
        const ok = await setShareRecord(id, canonical);
        if (!ok) {
            return NextResponse.json({ error: "Share storage unavailable" }, { status: 503 });
        }

        return NextResponse.json({ id }, { status: 201 });
    } catch {
        return NextResponse.json({ error: "Bad request" }, { status: 400 });
    }
}
