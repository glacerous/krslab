const DEFAULT_TTL_SECONDS = 60 * 60 * 24 * 180; // 180 days
const REDIS_TIMEOUT_MS = 5000;

function getRedisConfig(): { url: string; token: string } | null {
    const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
    const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
    if (!url || !token) return null;
    return { url: url.replace(/\/+$/, ""), token };
}

export async function checkRateLimit(
    key: string,
    limit: number,
    windowSeconds: number
): Promise<boolean> {
    const cfg = getRedisConfig();
    if (!cfg) return true;

    try {
        const res = await fetch(`${cfg.url}/pipeline`, {
            method: "POST",
            headers: {
                Authorization: `Bearer ${cfg.token}`,
                "Content-Type": "application/json"
            },
            body: JSON.stringify([
                ["INCR", key],
                ["EXPIRE", key, windowSeconds, "NX"]
            ]),
            cache: "no-store",
            signal: AbortSignal.timeout(REDIS_TIMEOUT_MS)
        });
        if (!res.ok) return true;

        const data = (await res.json()) as { result?: number }[];
        const count = data[0]?.result;
        return typeof count !== "number" || count <= limit;
    } catch {
        // Fail open on transient timeout so share storage reports 503 if Redis is actually down
        return true;
    }
}

export async function setShareRecord(
    id: string,
    value: string,
    ttlSeconds: number = DEFAULT_TTL_SECONDS
): Promise<boolean> {
    const cfg = getRedisConfig();
    if (!cfg) return false;

    const res = await fetch(`${cfg.url}/pipeline`, {
        method: "POST",
        headers: {
            Authorization: `Bearer ${cfg.token}`,
            "Content-Type": "application/json"
        },
        body: JSON.stringify([
            ["SET", `krs:share:${id}`, value, "EX", ttlSeconds],
            // Persistent counter so share volume survives 180-day link TTL expiry
            ["INCR", "krs:stats:shares"]
        ]),
        cache: "no-store",
        signal: AbortSignal.timeout(REDIS_TIMEOUT_MS)
    });
    return res.ok;
}

export async function getShareRecord(id: string): Promise<string | null> {
    const cfg = getRedisConfig();
    if (!cfg) return null;

    try {
        const res = await fetch(`${cfg.url}/get/${encodeURIComponent(`krs:share:${id}`)}`, {
            headers: {
                Authorization: `Bearer ${cfg.token}`
            },
            cache: "no-store",
            signal: AbortSignal.timeout(REDIS_TIMEOUT_MS)
        });
        if (!res.ok) return null;

        const data = (await res.json()) as { result?: string | null };
        return typeof data.result === "string" ? data.result : null;
    } catch {
        return null;
    }
}
