import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { checkRateLimit, setShareRecord } from "@/lib/redis";
import { isValidSharePayload } from "@/lib/share";

const MAX_PAYLOAD_BYTES = 256 * 1024;
const RATE_LIMIT_MAX = 20;
const RATE_LIMIT_WINDOW_SECONDS = 60;

function getRateLimitKey(req: Request): string {
    const forwarded = req.headers.get("x-forwarded-for");
    const ip = forwarded?.split(",")[0]?.trim() || req.headers.get("x-real-ip")?.trim() || "unknown";
    const ipHash = createHash("sha256").update(ip).digest("hex").slice(0, 16);
    return `krs:rl:share:${ipHash}`;
}

export async function POST(req: Request) {
    try {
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
        if (!isValidSharePayload(parsed)) {
            return NextResponse.json({ error: "Invalid share payload" }, { status: 400 });
        }

        const id = randomBytes(6).toString("base64url");
        const ok = await setShareRecord(id, raw);
        if (!ok) {
            return NextResponse.json({ error: "Share storage unavailable" }, { status: 503 });
        }

        return NextResponse.json({ id }, { status: 201 });
    } catch {
        return NextResponse.json({ error: "Bad request" }, { status: 400 });
    }
}
