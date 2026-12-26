import { MeetingRaw, ClassScheduleRaw, SubjectRaw } from "./base-types";

export type { MeetingRaw, ClassScheduleRaw, SubjectRaw };

export const DAY_NORMALIZATION_MAP: Record<string, string> = {
  // Indonesian full & abbreviations
  senin: "Senin", sen: "Senin",
  selasa: "Selasa", sel: "Selasa",
  rabu: "Rabu", rab: "Rabu",
  kamis: "Kamis", kam: "Kamis",
  jumat: "Jumat", jum: "Jumat", "jum'at": "Jumat",
  sabtu: "Sabtu", sab: "Sabtu",
  minggu: "Minggu", min: "Minggu", ahad: "Minggu",
  // English full & abbreviations
  monday: "Senin", mon: "Senin",
  tuesday: "Selasa", tue: "Selasa", tues: "Selasa",
  wednesday: "Rabu", wed: "Rabu",
  thursday: "Kamis", thu: "Kamis", thur: "Kamis", thurs: "Kamis",
  friday: "Jumat", fri: "Jumat",
  saturday: "Sabtu", sat: "Sabtu",
  sunday: "Minggu", sun: "Minggu",
};

export function normalizeDay(dayRaw: string): string | null {
  if (!dayRaw) return null;
  const clean = dayRaw.trim().toLowerCase().replace(/[^a-z']/g, "");
  return Object.prototype.hasOwnProperty.call(DAY_NORMALIZATION_MAP, clean)
    ? DAY_NORMALIZATION_MAP[clean]
    : null;
}

export function normalizeTime(timeStr: string): string {
  if (!timeStr) return "00:00";
  // Strip trailing seconds (:00 or .00) and replace dot with colon if HH.MM
  const clean = timeStr
    .trim()
    .replace(/^(\d{1,2})[:.](\d{2})(?:[:.]\d{2})?$/, "$1:$2");
  const parts = clean.split(":");
  if (parts.length === 1) return `${parts[0].padStart(2, "0")}:00`;
  const hours = parts[0].trim();
  const minutes = parts[1].trim();
  return `${hours.padStart(2, "0")}:${(minutes || "00").padStart(2, "0")}`;
}

function parseSingleTime(timeStr: string): string | null {
  if (!timeStr) return null;
  const cleaned = timeStr.replace(/\b(wib|wita|wit|utc|gmt)\b/gi, "").trim();
  const m = cleaned.match(/^(\d{1,2})[:.](\d{2})(?:[:.]\d{2})?$/);
  if (!m) return null;
  return `${m[1].padStart(2, "0")}:${m[2].padStart(2, "0")}`;
}

export function parseAndNormalizeTimeRange(timeStr: string): { start: string; end: string } | null {
  if (!timeStr) return null;
  // Clean timezone markers like WIB, WITA, WIT, UTC, GMT
  let cleaned = timeStr.replace(/\b(wib|wita|wit|utc|gmt)\b/gi, "").trim();
  // Normalize unicode dashes (en-dash, em-dash, minus) to ASCII hyphen
  cleaned = cleaned.replace(/[\u2012-\u2015\u2212]/g, "-");
  // Normalize range separators "s/d", "s.d.", "sd", "to", "sampai" to "-"
  cleaned = cleaned.replace(/\s*(s\/d|s\.d\.|sd|to|sampai)\s*/gi, "-");
  // Strip optional seconds e.g. "06:30:00" -> "06:30"
  cleaned = cleaned.replace(/(\d{1,2})[:.](\d{2})[:.]\d{2}/g, "$1:$2");
  // Normalize dot notation e.g. "07.30 - 10.00" -> "07:30 - 10:00"
  cleaned = cleaned.replace(/(\d{1,2})\.(\d{2})/g, "$1:$2");
  // Remove spaces around hyphens
  cleaned = cleaned.replace(/\s*-\s*/g, "-");

  const match = cleaned.match(/(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})/);
  if (match) {
    return {
      start: normalizeTime(match[1]),
      end: normalizeTime(match[2]),
    };
  }
  return null;
}

export function parseDayAndTime(scheduleStr: string): { day: string; start: string; end: string } | null {
  if (!scheduleStr) return null;
  // Examples: "Senin 07:00-09:30", "Senin, 07.30 - 10.00 WIB", "Wednesday 08:00 to 10:30", "Rab 07:30-10:00"
  const tokens = scheduleStr.trim().split(/[\s,]+/);
  let cursor = 0;
  for (let i = 0; i < tokens.length; i++) {
    const pos = scheduleStr.indexOf(tokens[i], cursor);
    if (pos !== -1) cursor = pos + tokens[i].length;
    const normDay = normalizeDay(tokens[i]);
    if (normDay && pos !== -1) {
      const rest = scheduleStr.substring(pos + tokens[i].length);
      const time = parseAndNormalizeTimeRange(rest);
      if (time) {
        return { day: normDay, start: time.start, end: time.end };
      }
    }
  }
  return null;
}

function cleanEmbeddedRoom(raw: string): string {
  let room = raw
    .replace(/^[\s,;\-|:@/()]+/, "")
    .replace(/[\s,;\-|:@/]+$/, "")
    .trim();
  if (room.endsWith(")") && !room.includes("(")) {
    room = room.slice(0, -1).trim();
  }
  // Strip redundant "Ruang " prefix when followed by "R." or building/lab code (e.g. "Ruang R. KULIAH CU 208")
  room = room.replace(/^ruang\s+(?=r\.|ruang\b|lab\b|[a-z]{1,4}\.\d)/i, "").trim();
  return room;
}

const TIME_RANGE_REGEX =
  /(\d{1,2}[:.]\d{2}(?:[:.]\d{2})?\s*(?:[-\u2012-\u2015\u2212]|s\/d|s\.d\.|sd|to|sampai)\s*\d{1,2}[:.]\d{2}(?:[:.]\d{2})?(?:\s*(?:wib|wita|wit|utc|gmt))?)/gi;

export function parseMeetingsFromText(scheduleStr: string, fallbackRoom = ""): MeetingRaw[] {
  if (!scheduleStr) return [];
  const segments = scheduleStr
    .split(/\n|;/)
    .map((s) => s.trim())
    .filter(Boolean);

  const meetings: MeetingRaw[] = [];

  for (const seg of segments) {
    const matches = Array.from(seg.matchAll(TIME_RANGE_REGEX));
    if (matches.length === 0) continue;

    for (let mIdx = 0; mIdx < matches.length; mIdx++) {
      const match = matches[mIdx];
      const timeRaw = match[0];
      const timeRange = parseAndNormalizeTimeRange(timeRaw);
      if (!timeRange) continue;

      const matchStart = match.index ?? 0;
      const matchEnd = matchStart + timeRaw.length;
      const prevEnd = mIdx > 0 ? (matches[mIdx - 1].index ?? 0) + matches[mIdx - 1][0].length : 0;
      const nextStart = mIdx + 1 < matches.length ? (matches[mIdx + 1].index ?? seg.length) : seg.length;

      const beforeChunk = seg.slice(prevEnd, matchStart);
      const afterChunk = seg.slice(matchEnd, nextStart);

      const days: string[] = [];
      for (const tok of beforeChunk.split(/[\s,&/]+/)) {
        const d = normalizeDay(tok);
        if (d && !days.includes(d)) days.push(d);
      }

      if (days.length === 0) continue;

      let roomCandidate = afterChunk;
      if (mIdx + 1 < matches.length) {
        const afterTokens = afterChunk.split(/(\s+|,)/);
        const kept: string[] = [];
        for (const t of afterTokens) {
          if (normalizeDay(t)) break;
          kept.push(t);
        }
        roomCandidate = kept.join("");
      }

      const embeddedRoom = cleanEmbeddedRoom(roomCandidate);
      const room = fallbackRoom || embeddedRoom;

      for (const day of days) {
        meetings.push({
          day,
          start: timeRange.start,
          end: timeRange.end,
          room,
        });
      }
    }
  }

  return meetings;
}

function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      inQuotes = !inQuotes;
    } else if (char === "," && !inQuotes) {
      result.push(current.trim().replace(/^"|"$/g, ""));
      current = "";
    } else {
      current += char;
    }
  }
  result.push(current.trim().replace(/^"|"$/g, ""));
  return result;
}

export function splitRowColumns(line: string, preserveEmpty = false): string[] {
  if (line.includes("\t")) {
    const cols = line.split("\t").map((s) => s.trim());
    return preserveEmpty ? cols : cols.filter(Boolean);
  }
  if (line.includes("|")) {
    const raw = line.split("|").map((s) => s.trim());
    // Strip outer empty cells from Markdown pipes like "| a | b |"
    const trimmed =
      raw.length >= 2 && raw[0] === "" && raw[raw.length - 1] === ""
        ? raw.slice(1, -1)
        : raw;
    const cols = preserveEmpty ? trimmed : trimmed.filter(Boolean);
    if (cols.length >= 3) return cols;
  }
  if (line.includes(";")) {
    const cols = line.split(";").map((s) => s.trim());
    const finalCols = preserveEmpty ? cols : cols.filter(Boolean);
    if (finalCols.length >= 3) return finalCols;
  }
  if (line.includes(",")) {
    const cols = splitCsvLine(line);
    const finalCols = preserveEmpty ? cols : cols.filter(Boolean);
    if (finalCols.length >= 4) return finalCols;
  }
  const multiSpace = line.split(/\s{2,}/).map((s) => s.trim()).filter(Boolean);
  if (multiSpace.length >= 3) {
    return multiSpace;
  }
  return line.split(/\s+/).map((s) => s.trim()).filter(Boolean);
}

function extractRowsFromHtml(html: string): string[][] | null {
  if (!/<tr[\s>]/i.test(html) || !/<t[dh][\s>]/i.test(html)) return null;
  const rows: string[][] = [];
  const trMatches = html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi);
  for (const tr of trMatches) {
    const cells: string[] = [];
    const tdMatches = tr[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi);
    for (const td of tdMatches) {
      const text = td[1]
        .replace(/<br\s*\/?>/gi, "\n")
        .replace(/<\/(?:p|div|li|tr)>/gi, "\n")
        .replace(/<[^>]+>/g, " ")
        .replace(/&nbsp;/gi, " ")
        .replace(/&amp;/gi, "&")
        .replace(/&lt;/gi, "<")
        .replace(/&gt;/gi, ">")
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'")
        .split("\n")
        .map((l) => l.replace(/\s+/g, " ").trim())
        .filter(Boolean)
        .join("\n");
      cells.push(text);
    }
    if (cells.length > 0) rows.push(cells);
  }
  return rows.length > 0 ? rows : null;
}

function preprocessToRows(text: string): string[][] {
  const normalized = text.replace(/\r\n?/g, "\n");
  const htmlRows = extractRowsFromHtml(normalized);
  if (htmlRows) return htmlRows;

  const rawLines = normalized.split("\n").filter((l) => l.trim().length > 0);
  if (rawLines.length === 0) return [];

  // Detect tab-separated table (possibly with multi-line cells from browser HTML copy-paste)
  const tabLines = rawLines.filter((l) => l.includes("\t"));
  if (tabLines.length > 0) {
    // Infer expected column count from header row or most common tab-row width
    let expectedCols = 0;
    for (const tl of tabLines) {
      const cols = tl.split("\t").map((s) => s.trim());
      if (isHeaderRow(cols) && cols.length >= 4) {
        expectedCols = cols.length;
        break;
      }
    }
    if (!expectedCols) {
      const counts = new Map<number, number>();
      for (const tl of tabLines) {
        const len = tl.split("\t").length;
        if (len >= 4) counts.set(len, (counts.get(len) || 0) + 1);
      }
      let bestCount = 0;
      for (const [len, freq] of counts.entries()) {
        if (freq > bestCount || (freq === bestCount && len > expectedCols)) {
          bestCount = freq;
          expectedCols = len;
        }
      }
    }

    if (expectedCols >= 4) {
      const rows: string[][] = [];
      let bufCols: string[] | null = null;

      for (const rawLine of rawLines) {
        const cols = rawLine.split("\t").map((s) => s.trim());
        // If a bare time-range line (no tabs) follows a completed row whose last cell is a time/schedule column, append it to that cell
        if (!bufCols && rows.length > 0 && cols.length === 1 && !rawLine.includes("\t") && parseAndNormalizeTimeRange(cols[0])) {
          const prevRow = rows[rows.length - 1];
          const lastCell = prevRow[prevRow.length - 1] || "";
          if (parseAndNormalizeTimeRange(lastCell) || normalizeDay(lastCell)) {
            prevRow[prevRow.length - 1] = [lastCell, cols[0]].filter(Boolean).join("\n");
            continue;
          }
        }
        if (!bufCols) {
          bufCols = cols;
        } else {
          const looksLikeNewRow =
            cols.length >= expectedCols ||
            (bufCols.length >= 4 && /^\d{1,3}$/.test(cols[0]) && /^\d{1,3}$/.test(bufCols[0]) && cols.length >= 2);
          const canMerge =
            !isHeaderRow(bufCols) &&
            !parseCourseGroupHeader(rawLine) &&
            bufCols.length < expectedCols &&
            (bufCols.length > 1 || rawLine.includes("\t")) &&
            !looksLikeNewRow;

          if (canMerge) {
            bufCols[bufCols.length - 1] = [bufCols[bufCols.length - 1], cols[0]].filter(Boolean).join("\n");
            bufCols.push(...cols.slice(1));
          } else {
            rows.push(bufCols);
            bufCols = cols;
          }
        }

        if (bufCols.length >= expectedCols) {
          rows.push(bufCols);
          bufCols = null;
        }
      }
      if (bufCols) rows.push(bufCols);
      return rows;
    }
  }

  // Merge multi-line quoted CSV rows if quotes are unbalanced
  const logicalLines: string[] = [];
  let csvBuf = "";
  let inQuotes = false;
  for (const rawLine of rawLines) {
    const line = rawLine.trim();
    if (!csvBuf) {
      csvBuf = line;
    } else {
      csvBuf += "\n" + line;
    }
    for (let i = 0; i < line.length; i++) {
      if (line[i] === '"') inQuotes = !inQuotes;
    }
    if (!inQuotes) {
      logicalLines.push(csvBuf);
      csvBuf = "";
    }
  }
  if (csvBuf) logicalLines.push(csvBuf);

  return logicalLines.map((line) => {
    const tabOrMulti = line.split(/\t|\s{2,}/).map((s) => s.trim()).filter(Boolean);
    if (line.includes("\t") || line.includes("|") || line.includes(";") || (line.includes(",") && splitCsvLine(line).length >= 4)) {
      return splitRowColumns(line, true);
    }
    if (tabOrMulti.length >= 7) {
      return tabOrMulti;
    }
    // Check Strategy 2: single-space collapsed BIMA lines
    const parts = line.split(/\s+/);
    const classPattern = /^[A-Z0-9]+-[A-Z0-9]+$/;
    let classIndex = -1;
    for (let j = 2; j < parts.length; j++) {
      if (classPattern.test(parts[j])) {
        classIndex = j;
        break;
      }
    }

    if (classIndex !== -1 && parts.length >= classIndex + 3) {
      const possibleSks = parts[classIndex + 1];
      const possibleCapacity = parts[classIndex + 2];

      if (/^\d+$/.test(possibleSks) && /^\d+$/.test(possibleCapacity)) {
        return [
          parts.slice(0, 1).join(" "), // PRODI
          parts[1], // CODE
          parts.slice(2, classIndex).join(" "), // NAME
          parts[classIndex], // CLASS
          possibleSks, // SKS
          possibleCapacity, // CAPACITY
          parts.slice(classIndex + 3, classIndex + 5).join(" "), // DAY TIME
          parts.slice(classIndex + 5).join(" "), // ROOM
        ];
      }
    }
    return splitRowColumns(line);
  });
}

export function isHeaderRow(cols: string[]): boolean {
  if (cols.length === 0) return true;
  if (cols.every((c) => /^[-:|]+$/.test(c))) return true;

  // A row containing a time range is a DATA row, never a header row!
  for (const col of cols) {
    if (parseAndNormalizeTimeRange(col) || parseDayAndTime(col)) {
      return false;
    }
  }

  const headerKeywords = [
    "kode", "code", "kodemk", "kodematkul", "kodematakuliah", "coursecode",
    "matakuliah", "matkul", "course", "coursetitle", "subject", "namamk", "namamatakuliah",
    "sks", "scu", "credit", "credits", "bobot", "kelas", "kls", "namakelas", "class", "section", "sec",
    "hari", "day", "waktu", "time", "jam", "jammulai", "jamselesai", "jadwal", "jadwalkuliah", "schedule",
    "hariwakturuang", "harijamruang", "ruang", "ruangan", "room", "dosen", "lecturer", "pengajar", "dosenpengampu",
    "kapasitas", "capacity", "kuota", "no", "nomor", "ke",
  ];
  let matches = 0;
  for (const col of cols) {
    const lower = col.toLowerCase().replace(/[^a-z0-9]/g, "").trim();
    if (headerKeywords.includes(lower)) {
      matches++;
    }
  }
  return matches >= 2;
}

interface ColumnMapping {
  noCol?: number;
  codeCol?: number;
  nameCol?: number;
  sksCol?: number;
  classCol?: number;
  dayCol?: number;
  timeCols: number[];
  startTimeCol?: number;
  endTimeCol?: number;
  scheduleCol?: number;
  roomCol?: number;
  lecturerCol?: number;
  capacityCol?: number;
}

function detectColumnMapping(cols: string[]): ColumnMapping | null {
  const map: ColumnMapping = { timeCols: [] };

  for (let i = 0; i < cols.length; i++) {
    const col = cols[i].toLowerCase().replace(/[^a-z0-9]/g, "");
    if (/^(no|nomor)$/.test(col)) {
      map.noCol = i;
    } else if (/^(kode|code|kd|kodemk|kodematkul|kodematakuliah|kdmk|coursecode|subjectcode|kodedasar)$/.test(col)) {
      map.codeCol = i;
    } else if (/^(matakuliah|matakul|matkul|mk|course|coursename|coursetitle|nama|namamk|namamatkul|namamatakuliah|matakuliahnamamk|subject|subjectname|subjecttitle)$/.test(col)) {
      map.nameCol = i;
    } else if (/^(sks|scu|credit|credits|bobot|jmlsks|jumlahsks)$/.test(col)) {
      map.sksCol = i;
    } else if (/^(kelas|kls|namakelas|class|classname|section|sec|group|grup|paralel|par|kelasparalel)$/.test(col)) {
      map.classCol = i;
    } else if (/^(hari|day)$/.test(col)) {
      map.dayCol = i;
    } else if (/^(jammulai|waktumulai|mulai|start|starttime|begin)$/.test(col)) {
      map.startTimeCol = i;
    } else if (/^(jamselesai|waktuselesai|selesai|end|endtime|finish)$/.test(col)) {
      map.endTimeCol = i;
    } else if (/^(waktu|time|waktukuliah|jamwaktu)$/.test(col)) {
      // Prefer explicit "Waktu/Time" at the front of timeCols over "Jam" (which can be session index like "1-2")
      map.timeCols.unshift(i);
    } else if (/^(jam|pukul|jamkuliah|jamsesi)$/.test(col)) {
      map.timeCols.push(i);
    } else if (/^(jadwal|jadwalkuliah|schedule|haridanwaktu|hariwaktu|hariwakturuang|harijam|harijamruang|jadwalruang|jadwaldanruang|jadwalkuliahruang|waktutempat)$/.test(col)) {
      map.scheduleCol = i;
    } else if (/^(ruang|ruangan|room|gedung|ruanggedung|tempat|lokasi|location)$/.test(col)) {
      map.roomCol = i;
    } else if (/^(dosen|pengajar|dosenpengajar|dosenpengampu|timpengajar|lecturer|instructor)$/.test(col)) {
      map.lecturerCol = i;
    } else if (/^(kapasitas|capacity|kuota|quota|peserta|dayatampung|kuotaisi)$/.test(col)) {
      map.capacityCol = i;
    }
  }

  const hasSchedule =
    map.scheduleCol !== undefined ||
    (map.dayCol !== undefined && (map.timeCols.length > 0 || (map.startTimeCol !== undefined && map.endTimeCol !== undefined))) ||
    (map.dayCol === undefined && map.timeCols.length > 0);
  const hasIdentity = map.nameCol !== undefined || map.codeCol !== undefined || map.classCol !== undefined;

  if (hasSchedule && hasIdentity) {
    return map;
  }
  return null;
}

function parseCourseGroupHeader(line: string): { code: string; name: string; sks: number } | null {
  const trimmed = line.trim();
  // Matches SIAK-NG / grouped course headers like: "CSCM602023 - Pemrograman Berbasis Platform (4 SKS)"
  const m =
    trimmed.match(/^\[?([A-Za-z]{2,6}-?\d{2,6}[A-Za-z0-9]*)\]?\s*[-–|:]\s*(.+?)(?:\s*\(\s*(\d{1,2})\s*(?:sks|scu|credits?)\s*\))?$/i);
  if (!m) return null;
  const code = m[1].trim();
  const name = m[2].trim();
  const sks = m[3] ? parseInt(m[3], 10) : 0;
  if (!name || parseAndNormalizeTimeRange(name)) return null;
  return { code, name, sks };
}

function extractEmbeddedNameFields(
  rawName: string,
  currentCode: string,
  currentClassName: string
): { name: string; code: string; className: string } {
  let code = currentCode;
  let className = currentClassName;

  const keptLines: string[] = [];
  for (const line of rawName.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const kelasMatch = trimmed.match(/^(?:kelas|kls)\s*[:\-]?\s*(.+)$/i);
    if (kelasMatch) {
      if (!className) className = kelasMatch[1].trim();
      continue;
    }
    keptLines.push(trimmed);
  }

  let name = keptLines.join(" ").trim();

  // Strip trailing "(Kelas X)" if present
  const inlineClassMatch = name.match(/\(\s*(?:kelas|kls)\s*[:\-]?\s*([^)]+)\)\s*$/i);
  if (inlineClassMatch) {
    if (!className) className = inlineClassMatch[1].trim();
    name = name.slice(0, inlineClassMatch.index).trim();
  }

  // Extract embedded code like "IF2110 - Algoritma" or "[IF2110] Algoritma"
  if (!code && name) {
    const prefixCode = name.match(/^\[([A-Za-z0-9-]{3,14})\]\s*(.+)$/) ||
      name.match(/^([A-Za-z]{2,6}-?\d{2,6}[A-Za-z0-9]*)\s*[-–|:]\s*(.+)$/);
    const prefixCode2 = prefixCode || name.match(/^([A-Za-z]{2,6}\d{4,8}[A-Z0-9]*)\s+(.+)$/);
    if (prefixCode2) {
      code = prefixCode2[1].trim();
      name = prefixCode2[2].trim();
    }
  }

  return { name, code, className };
}

export interface BimaParseResult {
  subjects: SubjectRaw[];
  debug: {
    formatA: number;
    formatB: number;
    universalHeuristic: number;
    unknown: number;
    lecturerLines: number;
  };
}

export function parseBimaMasterText(text: string): SubjectRaw[] {
  const result = parseBimaMasterWithDebug(text);
  return result.subjects;
}

export const parseUniversalScheduleText = parseBimaMasterText;
export const parseUniversalScheduleWithDebug = parseBimaMasterWithDebug;

export function parseBimaMasterWithDebug(text: string): BimaParseResult {
  const rows = preprocessToRows(text);
  const subjectsMap: Record<string, SubjectRaw> = {};
  const debug = {
    formatA: 0,
    formatB: 0,
    universalHeuristic: 0,
    unknown: 0,
    lecturerLines: 0,
  };

  let currentClass: ClassScheduleRaw | null = null;
  let activeColumnMapping: ColumnMapping | null = null;
  let activeGroup: { code: string; name: string; sks: number } | null = null;

  for (let i = 0; i < rows.length; i++) {
    const columns = rows[i];
    if (columns.length === 0 || columns.every((c) => !c)) continue;

    // Detect single-cell course group header (e.g. SIAK-NG "CSCM602023 - Pemrograman Berbasis Platform (4 SKS)")
    if (columns.length === 1) {
      const group = parseCourseGroupHeader(columns[0]);
      if (group) {
        activeGroup = group;
        continue;
      }
    }

    // Check if this row is a table header row
    if (isHeaderRow(columns)) {
      activeColumnMapping = detectColumnMapping(columns);
      continue;
    }

    let code = "";
    let name = "";
    let sks = 0;
    let className = "";
    let capacity: number | undefined = undefined;
    let meetings: MeetingRaw[] = [];
    let room = "";
    let lecturerFromRow: string | null = null;
    let matchedByHeaderMap = false;

    // 1. Check Active Column Mapping first (when table has recognized headers)
    if (activeColumnMapping) {
      const m = activeColumnMapping;
      if (m.codeCol !== undefined && columns[m.codeCol]) code = columns[m.codeCol].trim();
      if (m.nameCol !== undefined && columns[m.nameCol]) name = columns[m.nameCol].trim();
      if (m.sksCol !== undefined && columns[m.sksCol]) sks = parseInt(columns[m.sksCol]) || 0;
      if (m.classCol !== undefined && columns[m.classCol]) {
        className = columns[m.classCol].trim().replace(/^(?:kelas|kls)\s*[:\-]?\s*/i, "");
      }
      if (m.roomCol !== undefined && columns[m.roomCol]) room = columns[m.roomCol].trim();
      if (m.capacityCol !== undefined && columns[m.capacityCol]) {
        const cap = parseInt(columns[m.capacityCol], 10);
        capacity = Number.isNaN(cap) ? undefined : cap;
      }
      if (m.lecturerCol !== undefined && columns[m.lecturerCol]) lecturerFromRow = columns[m.lecturerCol].trim();

      if (m.scheduleCol !== undefined && columns[m.scheduleCol]) {
        meetings = parseMeetingsFromText(columns[m.scheduleCol], room);
      } else if (
        m.dayCol !== undefined &&
        m.startTimeCol !== undefined &&
        m.endTimeCol !== undefined &&
        columns[m.dayCol] &&
        columns[m.startTimeCol] &&
        columns[m.endTimeCol]
      ) {
        const dayLines = columns[m.dayCol].split("\n").map((s) => s.trim()).filter(Boolean);
        const startLines = columns[m.startTimeCol].split("\n").map((s) => s.trim()).filter(Boolean);
        const endLines = columns[m.endTimeCol].split("\n").map((s) => s.trim()).filter(Boolean);
        const roomLines = room.split("\n").map((s) => s.trim()).filter(Boolean);
        const count = Math.max(dayLines.length, startLines.length, endLines.length);
        for (let k = 0; k < count; k++) {
          const d = normalizeDay(dayLines[k] ?? dayLines[0] ?? "");
          const st = parseSingleTime(startLines[k] ?? startLines[0] ?? "");
          const en = parseSingleTime(endLines[k] ?? endLines[0] ?? "");
          if (d && st && en) {
            meetings.push({
              day: d,
              start: st,
              end: en,
              room: roomLines[k] ?? roomLines[0] ?? "",
            });
          }
        }
      } else if (m.dayCol !== undefined && m.timeCols.length > 0 && columns[m.dayCol]) {
        const dayLines = columns[m.dayCol].split("\n").map((s) => s.trim()).filter(Boolean);
        const roomLines = room.split("\n").map((s) => s.trim()).filter(Boolean);
        for (const tCol of m.timeCols) {
          if (!columns[tCol]) continue;
          const timeLines = columns[tCol].split("\n").map((s) => s.trim()).filter(Boolean);
          const count = Math.max(dayLines.length, timeLines.length);
          const parsed: MeetingRaw[] = [];
          for (let k = 0; k < count; k++) {
            const d = normalizeDay(dayLines[k] ?? dayLines[0] ?? "");
            const tr = parseAndNormalizeTimeRange(timeLines[k] ?? timeLines[0] ?? "");
            if (d && tr) {
              parsed.push({
                day: d,
                start: tr.start,
                end: tr.end,
                room: roomLines[k] ?? roomLines[0] ?? "",
              });
            }
          }
          if (parsed.length > 0) {
            meetings = parsed;
            break;
          }
        }
      } else if (m.dayCol === undefined && m.timeCols.length > 0) {
        // Handle portals where "Waktu" column contains both day and time (e.g. SIAK-NG grouped table)
        for (const tCol of m.timeCols) {
          if (!columns[tCol]) continue;
          const parsed = parseMeetingsFromText(columns[tCol], room);
          if (parsed.length > 0) {
            meetings = parsed;
            break;
          }
        }
      }

      if (activeGroup && meetings.length > 0 && !code && !name) {
        code = activeGroup.code;
        name = activeGroup.name;
        if (!sks) sks = activeGroup.sks;
      }

      if (meetings.length > 0 || (code && name)) {
        matchedByHeaderMap = true;
        debug.universalHeuristic++;
      }
    }

    // 2. Check strict BIMA Format A & B (headerless / backward compatible)
    if (!matchedByHeaderMap && columns.length >= 7) {
      const col3IsSks = /^\d+$/.test(columns[3]?.trim() || "");
      const col4IsSks = /^\d+$/.test(columns[4]?.trim() || "");
      const looksLikeClass = (str: string) => /^[A-Z0-9-]+$/i.test(str?.trim() || "");

      if (col3IsSks && looksLikeClass(columns[4])) {
        // Format A: [0]PRODI [1]CODE [2]NAME [3]SKS [4]CLASS [5]CAPACITY [6]DAY TIME [7]ROOM
        const fallbackRoom = columns[7]?.trim() || "";
        const parsedMeetings = parseMeetingsFromText(columns[6], fallbackRoom);
        if (parsedMeetings.length > 0) {
          debug.formatA++;
          code = columns[1]?.trim();
          name = columns[2]?.trim();
          sks = parseInt(columns[3]) || 0;
          className = columns[4]?.trim();
          capacity = Number.isNaN(parseInt(columns[5], 10)) ? undefined : parseInt(columns[5], 10);
          meetings = parsedMeetings;
        } else if (normalizeDay(columns[6]) && parseAndNormalizeTimeRange(columns[7])) {
          debug.formatA++;
          code = columns[1]?.trim();
          name = columns[2]?.trim();
          sks = parseInt(columns[3]) || 0;
          className = columns[4]?.trim();
          capacity = Number.isNaN(parseInt(columns[5], 10)) ? undefined : parseInt(columns[5], 10);
          meetings = [{
            day: normalizeDay(columns[6])!,
            ...parseAndNormalizeTimeRange(columns[7])!,
            room: columns[8]?.trim() || "",
          }];
        }
      } else if (col4IsSks && looksLikeClass(columns[3])) {
        // Format B: [0]PRODI [1]CODE [2]NAME [3]CLASS [4]SKS [5]CAPACITY [6]DAY TIME [7]ROOM
        const fallbackRoom = columns[7]?.trim() || "";
        const parsedMeetings = parseMeetingsFromText(columns[6], fallbackRoom);
        if (parsedMeetings.length > 0) {
          debug.formatB++;
          code = columns[1]?.trim();
          name = columns[2]?.trim();
          className = columns[3]?.trim();
          sks = parseInt(columns[4]) || 0;
          capacity = Number.isNaN(parseInt(columns[5], 10)) ? undefined : parseInt(columns[5], 10);
          meetings = parsedMeetings;
        } else if (normalizeDay(columns[6]) && parseAndNormalizeTimeRange(columns[7])) {
          debug.formatB++;
          code = columns[1]?.trim();
          name = columns[2]?.trim();
          className = columns[3]?.trim();
          sks = parseInt(columns[4]) || 0;
          capacity = Number.isNaN(parseInt(columns[5], 10)) ? undefined : parseInt(columns[5], 10);
          meetings = [{
            day: normalizeDay(columns[6])!,
            ...parseAndNormalizeTimeRange(columns[7])!,
            room: columns[8]?.trim() || "",
          }];
        }
      }
    }

    // 3. Universal Heuristic Parser for headerless tables from any SIAKAD
    if (!matchedByHeaderMap && meetings.length === 0 && columns.length >= 3) {
      let schedColIdx = -1;
      let dayColIdx = -1;
      let timeColIdx = -1;

      for (let j = 0; j < columns.length; j++) {
        const parsed = parseMeetingsFromText(columns[j]);
        if (parsed.length > 0) {
          meetings = parsed;
          schedColIdx = j;
          break;
        }
      }

      if (meetings.length === 0) {
        for (let j = 0; j < columns.length; j++) {
          const normDay = normalizeDay(columns[j]);
          if (normDay) {
            for (let k = 0; k < columns.length; k++) {
              if (j === k) continue;
              const time = parseAndNormalizeTimeRange(columns[k]);
              if (time) {
                meetings = [{ day: normDay, start: time.start, end: time.end, room: "" }];
                dayColIdx = j;
                timeColIdx = k;
                break;
              }
            }
            if (meetings.length > 0) break;
          }
        }
      }

      if (meetings.length > 0) {
        debug.universalHeuristic++;
        const usedCols = new Set<number>();
        if (schedColIdx !== -1) usedCols.add(schedColIdx);
        if (dayColIdx !== -1) usedCols.add(dayColIdx);
        if (timeColIdx !== -1) usedCols.add(timeColIdx);

        // Skip leading row-number column (e.g. "1", "2", "10") if table has >= 5 columns
        const startIdx = columns.length >= 5 && /^\d{1,3}$/.test(columns[0].trim()) ? 1 : 0;

        // Find SKS: a column with a single digit 1-8
        for (let j = startIdx; j < columns.length; j++) {
          if (usedCols.has(j)) continue;
          if (/^[1-8]$/.test(columns[j].trim())) {
            sks = parseInt(columns[j].trim());
            usedCols.add(j);
            break;
          }
        }

        // Find Course Code first so codes like CS301 aren't mistaken for class sections
        for (let j = startIdx; j < columns.length; j++) {
          if (usedCols.has(j)) continue;
          const token = columns[j].trim();
          if (/^[A-Za-z0-9-]{4,14}$/.test(token) && (/\d/.test(token) || /^[A-Z]{3,8}$/.test(token))) {
            code = token;
            usedCols.add(j);
            break;
          }
        }

        // Find Class section: explicit "Kelas: X" or short token like A, B, 01, IF-A, RA
        for (let j = startIdx; j < columns.length; j++) {
          if (usedCols.has(j)) continue;
          const rawCol = columns[j].trim();
          const explicitClass = rawCol.match(/^(?:kelas|kls)\s*[:\-]?\s*([A-Za-z0-9_-]{1,12})$/i);
          if (explicitClass) {
            className = explicitClass[1];
            usedCols.add(j);
            break;
          }
          if (/^[A-Za-z0-9_-]{1,6}$/.test(rawCol)) {
            className = rawCol;
            usedCols.add(j);
            break;
          }
        }

        // Find Course Name: pick the longest remaining text column
        let longestText = "";
        let longestIdx = -1;
        for (let j = startIdx; j < columns.length; j++) {
          if (usedCols.has(j)) continue;
          const token = columns[j].trim();
          if (token.length > longestText.length && /[a-zA-Z]/.test(token)) {
            longestText = token;
            longestIdx = j;
          }
        }
        if (longestIdx !== -1) {
          name = longestText;
          usedCols.add(longestIdx);
        }

        // Room and Lecturer from remaining columns
        const remainingCols: string[] = [];
        for (let j = startIdx; j < columns.length; j++) {
          if (!usedCols.has(j) && columns[j].trim()) {
            remainingCols.push(columns[j].trim());
          }
        }

        for (const rem of remainingCols) {
          if (!room && /^(r\.|lab|gedung|ruang|patt|zoom|online|d-|e-)/i.test(rem)) {
            room = rem;
          } else if (!lecturerFromRow && (rem.includes(" ") || rem.includes(".") || rem.includes(","))) {
            lecturerFromRow = rem;
          } else if (!room) {
            room = rem;
          }
        }

        if (room) {
          meetings = meetings.map((m) => ({ ...m, room: m.room || room }));
        }
      }
    }

    // 4. Construct Subject and Class
    if (meetings.length > 0 || matchedByHeaderMap) {
      const extracted = extractEmbeddedNameFields(name, code, className);
      name = extracted.name;
      code = extracted.code;
      className = extracted.className;

      if (!name && code) name = code;
      if (!code && name) {
        code = name
          .split(/\s+/)
          .map((w) => w[0]?.toUpperCase() || "")
          .join("") || "SUBJ";
      }
      if (!className) className = "A";
      if (!sks) sks = 3;

      const parsedLecturers = lecturerFromRow
        ? lecturerFromRow
            .split(/\n|;/)
            .map((l) => l.trim())
            .filter(Boolean)
        : [];

      if (name) {
        const subjectId = `${code}-${name}`;
        if (!subjectsMap[subjectId]) {
          subjectsMap[subjectId] = {
            subjectId,
            code,
            name,
            sks,
            classes: [],
          };
        }

        const classId = `${subjectId}-${className}`;
        let existingClass = subjectsMap[subjectId].classes.find((c) => c.classId === classId);

        if (!existingClass) {
          existingClass = {
            classId,
            className,
            meetings: [...meetings],
            lecturers: parsedLecturers,
            capacity,
          };
          subjectsMap[subjectId].classes.push(existingClass);
        } else {
          for (const meeting of meetings) {
            const alreadyHasMeeting = existingClass.meetings.some(
              (m) => m.day === meeting.day && m.start === meeting.start && m.end === meeting.end
            );
            if (!alreadyHasMeeting) {
              existingClass.meetings.push(meeting);
            }
          }
          for (const lec of parsedLecturers) {
            if (!existingClass.lecturers.includes(lec)) {
              existingClass.lecturers.push(lec);
            }
          }
        }

        currentClass = existingClass;
        continue;
      }
    }

    // 5. Handle lecturer lines for currentClass (e.g. BIMA multi-line lecturer rows)
    if (currentClass && columns.length === 1) {
      debug.lecturerLines++;
      const lecturer = columns[0].trim();
      if (
        lecturer &&
        !currentClass.lecturers.includes(lecturer) &&
        !lecturer.startsWith("SISTEM INFORMASI") &&
        !lecturer.startsWith("INFORMATIKA") &&
        !isHeaderRow([lecturer])
      ) {
        currentClass.lecturers.push(lecturer);
      }
    } else {
      debug.unknown++;
    }
  }

  return {
    subjects: Object.values(subjectsMap),
    debug,
  };
}

export function checkMeetingConflict(m1: MeetingRaw, m2: MeetingRaw): boolean {
  if (m1.day !== m2.day) return false;
  try {
    const [startH1, startM1] = m1.start.split(":").map(Number);
    const [endH1, endM1] = m1.end.split(":").map(Number);
    const [startH2, startM2] = m2.start.split(":").map(Number);
    const [endH2, endM2] = m2.end.split(":").map(Number);

    const start1 = startH1 * 60 + (startM1 || 0);
    let end1 = endH1 * 60 + (endM1 || 0);
    const start2 = startH2 * 60 + (startM2 || 0);
    let end2 = endH2 * 60 + (endM2 || 0);
    if (!Number.isFinite(start1) || !Number.isFinite(end1) || !Number.isFinite(start2) || !Number.isFinite(end2)) {
      return false;
    }
    if (end1 < start1 || (end1 === 0 && start1 > 0)) end1 += 1440;
    if (end2 < start2 || (end2 === 0 && start2 > 0)) end2 += 1440;

    return Math.max(start1, start2) < Math.min(end1, end2);
  } catch (e) {
    console.warn("Invalid schedule format for overlap check:", m1, m2);
    return false;
  }
}

export function checkClassConflict(c1: ClassScheduleRaw, c2: ClassScheduleRaw): boolean {
  for (const m1 of c1.meetings) {
    for (const m2 of c2.meetings) {
      if (checkMeetingConflict(m1, m2)) return true;
    }
  }
  return false;
}

export * from "./rules";
export * from "./generator";
