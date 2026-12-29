import type { Datasource, Plan, Subject } from "./store";

export interface SharedPlanPayload {
    v: 1;
    t: "plan";
    name: string;
    sourceName: string;
    subjects: Subject[];
    selectedClassBySubjectId: Record<string, string>;
}

export interface SharedWorkspacePayload {
    v: 1;
    t: "workspace";
    datasources: Datasource[];
    plans: Plan[];
    activePlanId: string | null;
    activeDatasourceId: string | null;
}

export interface SharedCatalogPayload {
    v: 1;
    t: "catalog";
    name: string;
    subjects: Subject[];
}

export type SharePayload = SharedPlanPayload | SharedWorkspacePayload | SharedCatalogPayload;

export interface EncryptedShareEnvelope {
    v: 2;
    alg: "A256GCM";
    iv: string; // base64url of 12-byte IV (16 chars)
    ct: string; // base64url of AES-256-GCM ciphertext + 16-byte auth tag
}

const ENVELOPE_KEYS = new Set(["v", "alg", "iv", "ct"]);
const BASE64URL_RE = /^[A-Za-z0-9_-]+$/;
const BASE64URL_IV_RE = /^[A-Za-z0-9_-]{16}$/;
const BASE64URL_KEY_RE = /^[A-Za-z0-9_-]{43}$/;
const SHARE_KEY_HASH_RE = /(?:^#|&)k=([A-Za-z0-9_-]{43})(?:&|$)/;

const DAY_LIST = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu"];
const SEP_SECTION = "\x1e";
const SEP_ITEM = "\x1f";
const SEP_FIELD = "\x1d";
const SEP_SUB = "\x1c";

type CompactMeetingTuple = [number | string, string, string, string];
type CompactCourseTuple = [string, string, number, string, string[], CompactMeetingTuple[]];
type CompactPlanTuple = [2, string, string, CompactCourseTuple[]];

function cleanField(val: string | undefined): string {
    return (val ?? "").replace(/[\x1c-\x1f]/g, " ").trim();
}

function packTime(hhmm: string): string {
    const clean = hhmm.replace(":", "");
    return /^\d{4}$/.test(clean) ? clean : hhmm;
}

function unpackTime(packed: string): string {
    if (/^\d{4}$/.test(packed)) {
        return `${packed.slice(0, 2)}:${packed.slice(2, 4)}`;
    }
    return packed;
}

function toBase64Url(bytes: Uint8Array): string {
    let binary = "";
    const chunkSize = 0x8000;
    for (let i = 0; i < bytes.length; i += chunkSize) {
        binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
    }
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(str: string): Uint8Array {
    const padded = str.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((str.length + 3) % 4);
    const binary = atob(padded);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
    }
    return bytes;
}

async function compressStream(format: CompressionFormat, input: Uint8Array): Promise<Uint8Array> {
    const cs = new CompressionStream(format);
    const readPromise = new Response(cs.readable).arrayBuffer();
    const writer = cs.writable.getWriter();
    await writer.write(new Uint8Array(input));
    await writer.close();
    return new Uint8Array(await readPromise);
}

const MAX_DECOMPRESSED_BYTES = 2 * 1024 * 1024; // 2 MB cap against deflate bombs
const FORBIDDEN_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function isPlainObject(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidStringMap(value: unknown): value is Record<string, string> {
    if (!isPlainObject(value)) return false;
    for (const key of Object.keys(value)) {
        if (FORBIDDEN_KEYS.has(key) || typeof value[key] !== "string") return false;
    }
    return true;
}

function isValidMeeting(value: unknown): boolean {
    if (!isPlainObject(value)) return false;
    return (
        typeof value.day === "string" &&
        typeof value.start === "string" &&
        typeof value.end === "string" &&
        (value.room === undefined || typeof value.room === "string")
    );
}

function isValidSubjectArray(value: unknown): value is Subject[] {
    if (!Array.isArray(value)) return false;
    return value.every((sub) => {
        if (!isPlainObject(sub)) return false;
        if (typeof sub.subjectId !== "string" || typeof sub.name !== "string") return false;
        if (sub.sks !== undefined && (typeof sub.sks !== "number" || !Number.isFinite(sub.sks))) return false;
        if (!Array.isArray(sub.classes)) return false;
        return sub.classes.every(
            (cls) =>
                isPlainObject(cls) &&
                typeof cls.classId === "string" &&
                Array.isArray(cls.meetings) &&
                cls.meetings.every(isValidMeeting)
        );
    });
}

export function isValidSharePayload(value: unknown): value is SharePayload {
    if (!isPlainObject(value) || value.v !== 1) return false;

    if (value.t === "plan") {
        if (typeof value.name !== "string" || typeof value.sourceName !== "string") return false;
        if (!isValidSubjectArray(value.subjects)) return false;
        return isValidStringMap(value.selectedClassBySubjectId);
    }

    if (value.t === "catalog") {
        return typeof value.name === "string" && isValidSubjectArray(value.subjects);
    }

    if (value.t === "workspace") {
        if (!Array.isArray(value.datasources) || !Array.isArray(value.plans)) return false;
        const validSources = value.datasources.every(
            (ds) => isPlainObject(ds) && typeof ds.id === "string" && typeof ds.name === "string" && isValidSubjectArray(ds.subjects)
        );
        const validPlans = value.plans.every(
            (p) =>
                isPlainObject(p) &&
                typeof p.id === "string" &&
                typeof p.name === "string" &&
                (p.selectedSubjectIds === undefined || (Array.isArray(p.selectedSubjectIds) && p.selectedSubjectIds.every((id) => typeof id === "string"))) &&
                (p.selectedClassBySubjectId === undefined || isValidStringMap(p.selectedClassBySubjectId))
        );
        const validActivePlan = value.activePlanId === null || value.activePlanId === undefined || typeof value.activePlanId === "string";
        const validActiveSource = value.activeDatasourceId === null || value.activeDatasourceId === undefined || typeof value.activeDatasourceId === "string";
        return validSources && validPlans && validActivePlan && validActiveSource;
    }

    return false;
}

export function isValidEncryptedShareEnvelope(value: unknown): value is EncryptedShareEnvelope {
    if (!isPlainObject(value)) return false;
    const keys = Object.keys(value);
    if (keys.length !== 4 || !keys.every((k) => ENVELOPE_KEYS.has(k))) return false;
    if (value.v !== 2 || value.alg !== "A256GCM") return false;
    if (typeof value.iv !== "string" || !BASE64URL_IV_RE.test(value.iv)) return false;
    if (typeof value.ct !== "string" || value.ct.length < 22 || !BASE64URL_RE.test(value.ct)) return false;
    return true;
}

export function extractShareKeyFromHash(hash: string): string | null {
    const match = hash.trim().match(SHARE_KEY_HASH_RE);
    return match?.[1] ?? null;
}

export async function encryptSharePayload(
    payload: SharePayload
): Promise<{ envelope: EncryptedShareEnvelope; key: string } | null> {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle || typeof globalThis.crypto?.getRandomValues !== "function") {
        return null;
    }

    try {
        const plainBytes = new TextEncoder().encode(JSON.stringify(payload));
        let flag = 0;
        let body: Uint8Array = plainBytes;

        if (typeof CompressionStream !== "undefined") {
            try {
                const compressed = await compressStream("deflate-raw", plainBytes);
                if (compressed.byteLength < plainBytes.byteLength) {
                    flag = 1;
                    body = compressed;
                }
            } catch {
                // Keep uncompressed UTF-8 payload
            }
        }

        const framed = new Uint8Array(1 + body.byteLength);
        framed[0] = flag;
        framed.set(body, 1);

        const rawKey = new Uint8Array(32);
        const iv = new Uint8Array(12);
        globalThis.crypto.getRandomValues(rawKey);
        globalThis.crypto.getRandomValues(iv);

        const cryptoKey = await subtle.importKey("raw", rawKey, { name: "AES-GCM" }, false, ["encrypt"]);
        const cipherBuf = await subtle.encrypt({ name: "AES-GCM", iv }, cryptoKey, framed);

        return {
            envelope: {
                v: 2,
                alg: "A256GCM",
                iv: toBase64Url(iv),
                ct: toBase64Url(new Uint8Array(cipherBuf))
            },
            key: toBase64Url(rawKey)
        };
    } catch {
        return null;
    }
}

export async function decryptShareEnvelope(
    envelope: EncryptedShareEnvelope,
    keyStr: string
): Promise<SharePayload | null> {
    const subtle = globalThis.crypto?.subtle;
    if (!subtle || !isValidEncryptedShareEnvelope(envelope) || !BASE64URL_KEY_RE.test(keyStr)) {
        return null;
    }

    try {
        const rawKey = new Uint8Array(fromBase64Url(keyStr));
        const iv = new Uint8Array(fromBase64Url(envelope.iv));
        const ct = new Uint8Array(fromBase64Url(envelope.ct));
        if (rawKey.byteLength !== 32 || iv.byteLength !== 12) return null;

        const cryptoKey = await subtle.importKey("raw", rawKey, { name: "AES-GCM" }, false, ["decrypt"]);
        const plainBuf = await subtle.decrypt({ name: "AES-GCM", iv }, cryptoKey, ct);
        const framed = new Uint8Array(plainBuf);
        if (framed.byteLength < 2) return null;

        const flag = framed[0];
        const body = framed.subarray(1);
        let jsonBytes: Uint8Array;
        if (flag === 1) {
            jsonBytes = await decompressStream("deflate-raw", body);
        } else if (flag === 0) {
            if (body.byteLength > MAX_DECOMPRESSED_BYTES) return null;
            jsonBytes = body;
        } else {
            return null;
        }

        const parsed: unknown = JSON.parse(new TextDecoder().decode(jsonBytes));
        return isValidSharePayload(parsed) ? parsed : null;
    } catch {
        return null;
    }
}

async function uploadEncryptedShare(origin: string, payload: SharePayload): Promise<string | null> {
    const encrypted = await encryptSharePayload(payload);
    if (!encrypted) return null;

    try {
        const res = await fetch("/api/share", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(encrypted.envelope)
        });
        if (res.ok) {
            const data = (await res.json()) as { id?: string };
            if (data.id) {
                return `${origin}/v/${data.id}#k=${encrypted.key}`;
            }
        }
    } catch {
        // Fall through to hash-based fallback URL
    }
    return null;
}

async function decompressStream(format: CompressionFormat, input: Uint8Array): Promise<Uint8Array> {
    const ds = new DecompressionStream(format);
    const writer = ds.writable.getWriter();
    const writePromise = writer.write(new Uint8Array(input)).then(() => writer.close());
    // Prevent unhandled rejection if reader aborts early
    writePromise.catch(() => {});

    const reader = ds.readable.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    try {
        while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            totalBytes += value.byteLength;
            if (totalBytes > MAX_DECOMPRESSED_BYTES) {
                await reader.cancel();
                throw new Error("Decompressed payload exceeds size limit");
            }
            chunks.push(value);
        }
    } finally {
        reader.releaseLock();
    }

    await writePromise;
    const output = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
        output.set(chunk, offset);
        offset += chunk.byteLength;
    }
    return output;
}

export async function copyTextToClipboard(text: string): Promise<boolean> {
    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
            return true;
        }
    } catch {
        // Fall through to execCommand fallback
    }
    try {
        const textarea = document.createElement("textarea");
        textarea.value = text;
        textarea.setAttribute("readonly", "");
        textarea.style.position = "fixed";
        textarea.style.top = "-9999px";
        textarea.style.left = "-9999px";
        document.body.appendChild(textarea);
        textarea.select();
        const ok = document.execCommand("copy");
        document.body.removeChild(textarea);
        return ok;
    } catch {
        return false;
    }
}

async function encodeBytes(bytes: Uint8Array): Promise<string> {
    if (typeof CompressionStream !== "undefined") {
        try {
            const raw = await compressStream("deflate-raw", bytes);
            return `d.${toBase64Url(raw)}`;
        } catch {
            try {
                const gz = await compressStream("gzip", bytes);
                return `g.${toBase64Url(gz)}`;
            } catch {
                // Fall through to uncompressed base64url
            }
        }
    }
    return `u.${toBase64Url(bytes)}`;
}

async function encodeRawData(data: unknown): Promise<string> {
    return encodeBytes(new TextEncoder().encode(JSON.stringify(data)));
}

export async function encodeSharePayload(payload: SharePayload): Promise<string> {
    return encodeRawData(payload);
}

function expandCompactPlan(tuple: CompactPlanTuple): SharedPlanPayload | null {
    const [, name, sourceName, courses] = tuple;
    if (typeof name !== "string" || typeof sourceName !== "string" || !Array.isArray(courses) || courses.length > 200) {
        return null;
    }
    const subjects: Subject[] = [];
    const selectedClassBySubjectId: Record<string, string> = {};

    for (let idx = 0; idx < courses.length; idx++) {
        const entry = courses[idx];
        if (!Array.isArray(entry)) return null;
        const [code, subName, sks, className, lecturers, meetings] = entry;
        if (typeof subName !== "string" || typeof className !== "string" || !Array.isArray(meetings)) return null;
        const subjectId = `sh-s-${idx}`;
        const classId = `sh-c-${idx}`;
        subjects.push({
            subjectId,
            code: typeof code === "string" ? code : "",
            name: subName,
            sks: typeof sks === "number" && Number.isFinite(sks) ? sks : 0,
            classes: [
                {
                    classId,
                    className,
                    lecturers: Array.isArray(lecturers) ? lecturers.filter((l): l is string => typeof l === "string") : [],
                    meetings: meetings
                        .filter((m): m is CompactMeetingTuple => Array.isArray(m) && typeof m[1] === "string" && typeof m[2] === "string")
                        .map(([d, start, end, room]) => ({
                            day: typeof d === "number" ? (DAY_LIST[d] ?? "Senin") : String(d),
                            start,
                            end,
                            room: typeof room === "string" ? room : ""
                        }))
                }
            ]
        });
        selectedClassBySubjectId[subjectId] = classId;
    }

    return {
        v: 1,
        t: "plan",
        name,
        sourceName,
        subjects,
        selectedClassBySubjectId
    };
}

function expandV3Plan(text: string): SharedPlanPayload | null {
    const sections = text.split(SEP_SECTION);
    if (sections[0] !== "3" || sections.length < 4) return null;

    const name = sections[1] || "Jadwal";
    const sourceName = sections[2] || "Shared";
    const courseRows = sections[3] ? sections[3].split(SEP_ITEM).filter(Boolean) : [];

    const subjects: Subject[] = [];
    const selectedClassBySubjectId: Record<string, string> = {};

    courseRows.forEach((row, idx) => {
        const [code = "", subName = "", sksStr = "0", className = "", meetingsStr = "", lecturersStr = ""] = row.split(SEP_FIELD);
        const subjectId = `sh-s-${idx}`;
        const classId = `sh-c-${idx}`;
        const lecturers = lecturersStr ? lecturersStr.split(SEP_SUB).filter(Boolean) : [];
        const meetings = meetingsStr
            .split(SEP_SUB)
            .filter(Boolean)
            .map((mToken) => {
                const dayChar = mToken[0];
                const dayIdx = Number(dayChar);
                const day = Number.isInteger(dayIdx) && dayIdx >= 0 && dayIdx < DAY_LIST.length
                    ? DAY_LIST[dayIdx]!
                    : "Senin";
                const start = unpackTime(mToken.slice(1, 5));
                const end = unpackTime(mToken.slice(5, 9));
                const room = mToken.slice(9);
                return { day, start, end, room };
            });

        const parsedSks = Number(sksStr);
        subjects.push({
            subjectId,
            code,
            name: subName,
            sks: Number.isFinite(parsedSks) ? parsedSks : 0,
            classes: [
                {
                    classId,
                    className,
                    lecturers,
                    meetings
                }
            ]
        });
        selectedClassBySubjectId[subjectId] = classId;
    });

    return {
        v: 1,
        t: "plan",
        name,
        sourceName,
        subjects,
        selectedClassBySubjectId
    };
}

export async function decodeSharePayload(encoded: string): Promise<SharePayload | null> {
    try {
        const raw = encoded.trim();
        let text = "";
        if (raw.startsWith("d.")) {
            const bytes = fromBase64Url(raw.slice(2));
            const decompressed = await decompressStream("deflate-raw", bytes);
            text = new TextDecoder().decode(decompressed);
        } else if (raw.startsWith("g.")) {
            const bytes = fromBase64Url(raw.slice(2));
            const decompressed = await decompressStream("gzip", bytes);
            text = new TextDecoder().decode(decompressed);
        } else if (raw.startsWith("u.")) {
            const bytes = fromBase64Url(raw.slice(2));
            text = new TextDecoder().decode(bytes);
        } else {
            return null;
        }

        if (text.startsWith(`3${SEP_SECTION}`)) {
            return expandV3Plan(text);
        }

        const parsed = JSON.parse(text);
        if (Array.isArray(parsed) && parsed[0] === 2) {
            return expandCompactPlan(parsed as CompactPlanTuple);
        }
        if (!isValidSharePayload(parsed)) {
            return null;
        }
        return parsed;
    } catch {
        return null;
    }
}

export async function buildPlanShareUrl(
    origin: string,
    plan: Plan,
    datasource: Datasource,
    mappingOverride?: Record<string, string>
): Promise<string> {
    const effectiveMap = mappingOverride ?? plan.selectedClassBySubjectId ?? {};
    const selectedIds = new Set(plan.selectedSubjectIds ?? []);

    const rows: string[] = [];
    let totalSks = 0;

    for (const sub of datasource.subjects) {
        if (!selectedIds.has(sub.subjectId)) continue;
        const chosenClassId = effectiveMap[sub.subjectId];
        const chosenClass = sub.classes.find((c) => c.classId === chosenClassId) ?? sub.classes[0];
        if (!chosenClass) continue;

        totalSks += sub.sks || 0;
        const meetingsStr = (chosenClass.meetings ?? [])
            .map((m) => {
                const dayIdx = DAY_LIST.indexOf(m.day);
                const d = dayIdx >= 0 ? String(dayIdx) : "0";
                return `${d}${packTime(m.start)}${packTime(m.end)}${cleanField(m.room)}`;
            })
            .join(SEP_SUB);

        const lecturersStr = (chosenClass.lecturers ?? []).map(cleanField).filter(Boolean).join(SEP_SUB);

        rows.push(
            [
                cleanField(sub.code),
                cleanField(sub.name),
                String(sub.sks || 0),
                cleanField(chosenClass.className),
                meetingsStr,
                lecturersStr
            ].join(SEP_FIELD)
        );
    }

    const packed = [
        "3",
        cleanField(plan.name),
        cleanField(datasource.name),
        rows.join(SEP_ITEM)
    ].join(SEP_SECTION);

    const encoded = await encodeBytes(new TextEncoder().encode(packed));
    const params = new URLSearchParams({
        n: plan.name.slice(0, 60),
        sks: String(totalSks),
        c: String(rows.length)
    });

    return `${origin}/view?${params.toString()}#s=${encoded}`;
}

export async function buildWorkspaceShareUrl(
    origin: string,
    datasources: Datasource[],
    plans: Plan[],
    activePlanId: string | null,
    activeDatasourceId: string | null
): Promise<{ url: string; tooLarge: boolean }> {
    const payload: SharedWorkspacePayload = {
        v: 1,
        t: "workspace",
        datasources,
        plans,
        activePlanId,
        activeDatasourceId
    };
    const encoded = await encodeRawData(payload);
    const params = new URLSearchParams({
        mode: "workspace",
        p: String(plans.length),
        ds: String(datasources.length)
    });
    const url = `${origin}/view?${params.toString()}#s=${encoded}`;
    return { url, tooLarge: url.length > 12000 };
}

export async function createShortPlanShareUrl(
    origin: string,
    plan: Plan,
    datasource: Datasource,
    mappingOverride?: Record<string, string>
): Promise<{ url: string; isShort: boolean }> {
    const effectiveMap = mappingOverride ?? plan.selectedClassBySubjectId ?? {};
    const selectedIds = new Set(plan.selectedSubjectIds ?? []);

    const fullSelectedSubjects: Subject[] = [];
    const selectedMapping: Record<string, string> = {};

    for (const sub of datasource.subjects) {
        if (!selectedIds.has(sub.subjectId)) continue;
        const chosenClassId = effectiveMap[sub.subjectId];
        const chosenClass = sub.classes.find((c) => c.classId === chosenClassId) ?? sub.classes[0];
        if (!chosenClass) continue;
        // Include ALL parallel classes so recipients can drag, swap, and shuffle after copying
        fullSelectedSubjects.push(sub);
        selectedMapping[sub.subjectId] = chosenClass.classId;
    }

    const payload: SharedPlanPayload = {
        v: 1,
        t: "plan",
        name: plan.name,
        sourceName: datasource.name,
        subjects: fullSelectedSubjects,
        selectedClassBySubjectId: selectedMapping
    };

    const shortUrl = await uploadEncryptedShare(origin, payload);
    if (shortUrl) {
        return { url: shortUrl, isShort: true };
    }

    const fallbackUrl = await buildPlanShareUrl(origin, plan, datasource, mappingOverride);
    return { url: fallbackUrl, isShort: false };
}

export async function createShortWorkspaceShareUrl(
    origin: string,
    datasources: Datasource[],
    plans: Plan[],
    activePlanId: string | null,
    activeDatasourceId: string | null
): Promise<{ url: string; isShort: boolean; tooLarge: boolean }> {
    const payload: SharedWorkspacePayload = {
        v: 1,
        t: "workspace",
        datasources,
        plans,
        activePlanId,
        activeDatasourceId
    };

    const shortUrl = await uploadEncryptedShare(origin, payload);
    if (shortUrl) {
        return { url: shortUrl, isShort: true, tooLarge: false };
    }

    const fallback = await buildWorkspaceShareUrl(origin, datasources, plans, activePlanId, activeDatasourceId);
    return { url: fallback.url, isShort: false, tooLarge: fallback.tooLarge };
}

export async function createShortCatalogShareUrl(
    origin: string,
    datasource: Datasource
): Promise<{ url: string; isShort: boolean; tooLarge: boolean }> {
    const payload: SharedCatalogPayload = {
        v: 1,
        t: "catalog",
        name: datasource.name,
        subjects: datasource.subjects
    };

    const shortUrl = await uploadEncryptedShare(origin, payload);
    if (shortUrl) {
        return { url: shortUrl, isShort: true, tooLarge: false };
    }

    const encoded = await encodeRawData(payload);
    const params = new URLSearchParams({
        mode: "catalog",
        n: datasource.name.slice(0, 60),
        c: String(datasource.subjects.length)
    });
    const url = `${origin}/view?${params.toString()}#s=${encoded}`;
    return { url, isShort: false, tooLarge: url.length > 12000 };
}
