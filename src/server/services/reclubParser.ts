import { ValidationError } from "../http/errors";
import { parseCsv } from "./playerImportService";

export type ReclubParsedUrl =
  | { kind: "meet"; code: string; canonicalUrl: string }
  | { kind: "club"; slug: string; canonicalUrl: string };

export interface ReclubParsedParticipant {
  reclubId: string | null;
  fullName: string;
  sex: "male" | "female" | "other" | null;
  avatarUrl: string | null;
  notes: string | null;
  isHost: boolean;
  participantKind: "member" | "host" | "plus_one" | "guest";
  reclubUsername: string | null;
  reclubTags: string[];
}

export interface ReclubParsedMeet {
  reclubMeetCode: string;
  reclubUrl: string;
  name: string;
  sessionDate: string;
  startTime: string;
  endTime: string;
  venue: string;
  ticketPrice: number;
  maxCapacity: number;
  clubSlug: string | null;
  clubName: string | null;
  warnings: string[];
  participants: ReclubParsedParticipant[];
}

export interface ReclubParsedClubActivity {
  reclubMeetCode: string;
  reclubUrl: string;
  name: string;
  sessionDate: string;
  startTime: string;
  endTime: string;
  venue: string;
  ticketPrice: number;
  maxCapacity: number;
  confirmedCount: number;
  warnings: string[];
}

export interface ReclubParsedClub {
  club: {
    name: string;
    slug: string;
    refCode: string | null;
    canonicalUrl: string;
  };
  meets: ReclubParsedClubActivity[];
}

const ALLOWED_RECLUB_HOSTS = new Set(["reclub.co", "www.reclub.co"]);
const DEFAULT_TIME_ZONE = "Asia/Ho_Chi_Minh";

/**
 * Normalizes and validates a user-supplied Reclub meet URL, club URL, or @handle.
 * Guards against SSRF by restricting to HTTPS and reclub.co hostnames.
 */
export function parseReclubInputUrl(raw: string): ReclubParsedUrl {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new ValidationError("Please enter a Reclub meet or club URL");
  }

  let candidate = trimmed;
  if (/^@[A-Za-z0-9_-]+$/.test(candidate)) {
    candidate = `https://reclub.co/clubs/${candidate}`;
  } else if (/^(?:www\.)?reclub\.co\//i.test(candidate)) {
    candidate = `https://${candidate}`;
  }

  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    throw new ValidationError(
      "Invalid Reclub URL. Expected e.g. https://reclub.co/vi/m/LKUM3F or https://reclub.co/clubs/@bigballs",
    );
  }

  if (parsed.protocol !== "https:") {
    throw new ValidationError("Only HTTPS Reclub URLs are supported");
  }

  const host = parsed.hostname.toLowerCase();
  if (!ALLOWED_RECLUB_HOSTS.has(host)) {
    throw new ValidationError(
      "Only reclub.co URLs are allowed (e.g. reclub.co/m/... or reclub.co/clubs/@...)",
    );
  }

  const meetMatch = parsed.pathname.match(
    /^(?:\/[a-z]{2}(?:-[a-z]+)?)?\/m\/([A-Za-z0-9]+)\/?$/i,
  );
  if (meetMatch) {
    const code = meetMatch[1].toUpperCase();
    return {
      kind: "meet",
      code,
      canonicalUrl: `https://reclub.co/m/${code}`,
    };
  }

  const clubMatch = parsed.pathname.match(
    /^(?:\/[a-z]{2}(?:-[a-z]+)?)?\/clubs\/(@?[A-Za-z0-9_-]+)\/?$/i,
  );
  if (clubMatch) {
    const rawSlug = clubMatch[1];
    const slug = rawSlug.startsWith("@") ? rawSlug : `@${rawSlug}`;
    return {
      kind: "club",
      slug,
      canonicalUrl: `https://reclub.co/clubs/${slug}`,
    };
  }

  throw new ValidationError(
    "Unrecognized Reclub URL path. Expected /m/<CODE> or /clubs/@<slug>",
  );
}

/**
 * Decodes Nuxt 3 devalue-serialized `__NUXT_DATA__` payloads.
 */
export function decodeNuxtData(arr: unknown[]): unknown {
  if (!Array.isArray(arr) || arr.length === 0) {
    return null;
  }

  const cache = new Map<number, unknown>();

  function resolve(idx: unknown): unknown {
    if (typeof idx !== "number") return idx;
    if (idx < 0 || idx >= arr.length) return null;
    if (cache.has(idx)) return cache.get(idx);

    const raw = arr[idx];
    if (Array.isArray(raw)) {
      const tag = raw[0];
      if (
        tag === "ShallowReactive" ||
        tag === "Reactive" ||
        tag === "Ref" ||
        tag === "ShallowRef"
      ) {
        const val = resolve(raw[1]);
        cache.set(idx, val);
        return val;
      }
      if (tag === "EmptyRef") {
        const marker = raw[1];
        const val =
          marker === "false"
            ? false
            : marker === "true"
              ? true
              : marker === "null" || marker === "_" || marker === "undefined"
                ? null
                : marker;
        cache.set(idx, val);
        return val;
      }
      if (tag === "Set") {
        const out: unknown[] = [];
        cache.set(idx, out);
        for (let i = 1; i < raw.length; i++) {
          out.push(resolve(raw[i]));
        }
        return out;
      }
      if (tag === "Map") {
        const out: Record<string, unknown> = {};
        cache.set(idx, out);
        for (let i = 1; i + 1 < raw.length; i += 2) {
          out[String(resolve(raw[i]))] = resolve(raw[i + 1]);
        }
        return out;
      }
      if (tag === "Date") {
        const val = raw[1];
        cache.set(idx, val);
        return val;
      }

      const out: unknown[] = [];
      cache.set(idx, out);
      for (const item of raw) {
        out.push(resolve(item));
      }
      return out;
    }

    if (raw && typeof raw === "object") {
      const out: Record<string, unknown> = {};
      cache.set(idx, out);
      for (const [k, v] of Object.entries(raw)) {
        out[k] = resolve(v);
      }
      return out;
    }

    cache.set(idx, raw);
    return raw;
  }

  return resolve(0);
}

export function extractNuxtPayloadFromHtml(html: string): Record<string, unknown> {
  const match = html.match(
    /<script[^>]*id=["']__NUXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i,
  );
  if (!match) {
    throw new ValidationError(
      "Could not read structured session data from Reclub page. Use the Paste / CSV fallback instead.",
    );
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(match[1]);
  } catch {
    throw new ValidationError(
      "Reclub page data was malformed. Use the Paste / CSV fallback instead.",
    );
  }

  if (!Array.isArray(parsedJson)) {
    throw new ValidationError("Unexpected Reclub payload format");
  }

  const decoded = decodeNuxtData(parsedJson);
  if (!decoded || typeof decoded !== "object") {
    throw new ValidationError("Empty Reclub payload");
  }
  return decoded as Record<string, unknown>;
}

export function epochToLocalParts(
  epochSec: number,
  timeZone = DEFAULT_TIME_ZONE,
): { date: string; time: string } {
  const safeZone = timeZone || DEFAULT_TIME_ZONE;
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: safeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
  } catch {
    formatter = new Intl.DateTimeFormat("en-CA", {
      timeZone: DEFAULT_TIME_ZONE,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
  }

  const parts = formatter.formatToParts(new Date(epochSec * 1000));
  const get = (type: string) =>
    parts.find((p) => p.type === type)?.value ?? "00";

  const year = get("year");
  const month = get("month");
  const day = get("day");
  const rawHour = get("hour");
  const hour = rawHour === "24" ? "00" : rawHour;
  const minute = get("minute");
  const second = get("second");

  return {
    date: `${year}-${month}-${day}`,
    time: `${hour}:${minute}:${second}`,
  };
}

export function computeSessionWindow(
  startEpochSec: number,
  endEpochSec: number | null | undefined,
  durationSec: number | null | undefined,
  timeZone = DEFAULT_TIME_ZONE,
): {
  sessionDate: string;
  startTime: string;
  endTime: string;
  warnings: string[];
} {
  const warnings: string[] = [];
  const resolvedDuration =
    typeof durationSec === "number" && durationSec > 0 ? durationSec : 10800;
  const effectiveEnd =
    typeof endEpochSec === "number" && endEpochSec > startEpochSec
      ? endEpochSec
      : startEpochSec + resolvedDuration;

  const startLocal = epochToLocalParts(startEpochSec, timeZone);
  const endLocal = epochToLocalParts(effectiveEnd, timeZone);

  let startTime = startLocal.time;
  let endTime = endLocal.time;

  if (endLocal.date !== startLocal.date || endTime <= startTime) {
    if (startTime >= "23:59:00") {
      startTime = "23:00:00";
    }
    endTime = "23:59:00";
    warnings.push(
      `Reclub session spans past midnight (${startLocal.time.slice(0, 5)}–${endLocal.time.slice(0, 5)}); end time was clamped to 23:59.`,
    );
  }

  return {
    sessionDate: startLocal.date,
    startTime,
    endTime,
    warnings,
  };
}

function parseFeeVnd(
  feeAmount: unknown,
  feeCurrency: unknown,
  warnings: string[],
): number {
  const raw = Number(feeAmount ?? 0);
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  const currency = typeof feeCurrency === "string" ? feeCurrency.toUpperCase() : "VND";
  if (currency !== "VND") {
    warnings.push(
      `Reclub fee currency was ${currency} (${raw}); ticket price defaulted to 0 VND for manual review.`,
    );
    return 0;
  }
  return Math.round(raw);
}

interface RawParticipant {
  referenceType?: number;
  referenceId?: number | null;
  externalReference?: { name?: string | null } | null;
  status?: number;
  isHost?: boolean;
  tags?: unknown[];
}

interface RawUserMapEntry {
  userId?: number;
  username?: string | null;
  name?: string | null;
  gender?: string | null;
  imageUrl?: string | null;
}

function parseReclubGender(raw: unknown): "male" | "female" | "other" | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim().toLowerCase();
  if (s === "m" || s === "male") return "male";
  if (s === "f" || s === "female") return "female";
  if (s === "o" || s === "other") return "other";
  return null;
}

function sanitizeAvatarUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 1000) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

export function parseReclubMeetHtml(
  html: string,
  fallbackCode?: string,
): ReclubParsedMeet {
  const payload = extractNuxtPayloadFromHtml(html);
  const data = (payload.data ?? {}) as Record<string, unknown>;

  const normalizedCode = fallbackCode?.trim().toUpperCase();
  const meetKey =
    (normalizedCode && data[`meet-${normalizedCode}`]
      ? `meet-${normalizedCode}`
      : Object.keys(data).find((k) => k.startsWith("meet-"))) ?? "";

  const entry = (meetKey ? data[meetKey] : null) as Record<string, unknown> | null;
  const meet = (entry?.meet ?? null) as Record<string, unknown> | null;

  if (!meet || typeof meet.name !== "string") {
    throw new ValidationError(
      "Reclub meet not found or is private. Try the Paste / CSV fallback.",
    );
  }

  const reclubMeetCode = String(
    meet.referenceCode ?? normalizedCode ?? "",
  ).toUpperCase();
  if (!reclubMeetCode) {
    throw new ValidationError("Missing Reclub meet code");
  }

  const venueObj = (meet.venue ?? null) as Record<string, unknown> | null;
  const locationObj = (venueObj?.location ?? null) as Record<string, unknown> | null;
  const timeZone =
    typeof locationObj?.timezone === "string" && locationObj.timezone
      ? locationObj.timezone
      : DEFAULT_TIME_ZONE;

  const startEpoch = Number(meet.startDatetime ?? 0);
  if (!Number.isFinite(startEpoch) || startEpoch <= 0) {
    throw new ValidationError("Reclub meet is missing a valid start date/time");
  }

  const window = computeSessionWindow(
    startEpoch,
    typeof meet.endDatetime === "number" ? meet.endDatetime : null,
    typeof meet.duration === "number" ? meet.duration : null,
    timeZone,
  );
  const warnings = [...window.warnings];

  const ticketPrice = parseFeeVnd(meet.feeAmount, meet.feeCurrency, warnings);
  const rawCap = Number(meet.numPlayers ?? 20);
  const maxCapacity = Number.isFinite(rawCap) && rawCap >= 4 ? Math.round(rawCap) : 20;

  const usersMap = ((entry?.usersMap ?? {}) as Record<string, RawUserMapEntry>) || {};
  const rawParticipants = Array.isArray(meet.participants)
    ? (meet.participants as RawParticipant[])
    : [];

  const participants: ReclubParsedParticipant[] = [];
  for (const p of rawParticipants) {
    if (p?.status !== 1) continue;

    const refId = p.referenceId != null ? Number(p.referenceId) : null;
    const inviter =
      refId != null && Number.isFinite(refId)
        ? usersMap[String(refId)]
        : undefined;
    const tags = Array.isArray(p.tags) ? p.tags.map((t) => String(t)) : [];
    const extName =
      typeof p.externalReference?.name === "string"
        ? p.externalReference.name.trim()
        : "";

    if (p.referenceType === 3) {
      // +1 guests share the inviter's referenceId on Reclub; never assign inviter's reclubId.
      const inviterName = inviter?.name?.trim() || null;
      const fullName =
        extName || (inviterName ? `${inviterName} +1` : "Reclub +1 Guest");
      participants.push({
        reclubId: null,
        fullName,
        sex: null,
        avatarUrl: null,
        notes: inviterName ? `+1 of ${inviterName}` : "Reclub +1 guest",
        isHost: Boolean(p.isHost),
        participantKind: "plus_one",
        reclubUsername: null,
        reclubTags: tags,
      });
      continue;
    }

    if (refId != null && Number.isFinite(refId)) {
      const fullName =
        inviter?.name?.trim() || extName || `Reclub User ${refId}`;
      participants.push({
        reclubId: `reclub:${refId}`,
        fullName,
        sex: parseReclubGender(inviter?.gender),
        avatarUrl: sanitizeAvatarUrl(inviter?.imageUrl),
        notes: null,
        isHost: Boolean(p.isHost),
        participantKind: p.isHost ? "host" : "member",
        reclubUsername: inviter?.username ?? null,
        reclubTags: tags,
      });
      continue;
    }

    const guestName = extName || "Reclub Guest";
    participants.push({
      reclubId: null,
      fullName: guestName,
      sex: null,
      avatarUrl: null,
      notes: "Reclub guest",
      isHost: Boolean(p.isHost),
      participantKind: "guest",
      reclubUsername: null,
      reclubTags: tags,
    });
  }

  const groupObj = (entry?.group ?? null) as Record<string, unknown> | null;
  const rawSlug = typeof groupObj?.slug === "string" ? groupObj.slug.trim() : "";
  const clubSlug = rawSlug ? (rawSlug.startsWith("@") ? rawSlug : `@${rawSlug}`) : null;
  const clubName = typeof groupObj?.name === "string" ? groupObj.name.trim() : null;

  return {
    reclubMeetCode,
    reclubUrl: `https://reclub.co/m/${reclubMeetCode}`,
    name: meet.name.trim(),
    sessionDate: window.sessionDate,
    startTime: window.startTime,
    endTime: window.endTime,
    venue:
      typeof venueObj?.name === "string" && venueObj.name.trim()
        ? venueObj.name.trim()
        : "Reclub Venue",
    ticketPrice,
    maxCapacity,
    clubSlug,
    clubName,
    warnings,
    participants,
  };
}

export function parseReclubClubHtml(
  html: string,
  expectedSlug: string,
): ReclubParsedClub {
  const payload = extractNuxtPayloadFromHtml(html);
  const data = (payload.data ?? {}) as Record<string, unknown>;

  const normalizedSlug = expectedSlug.startsWith("@")
    ? expectedSlug
    : `@${expectedSlug}`;
  const clubKey =
    (data[`club-${normalizedSlug}`]
      ? `club-${normalizedSlug}`
      : Object.keys(data).find((k) => k.startsWith("club-"))) ?? "";

  const entry = (clubKey ? data[clubKey] : null) as Record<string, unknown> | null;
  const club = (entry?.club ?? null) as Record<string, unknown> | null;

  if (!club || entry?.status === 404 || typeof club.name !== "string") {
    throw new ValidationError(
      `Reclub club "${normalizedSlug}" not found or has no public page`,
    );
  }

  const rawSlug =
    typeof club.slug === "string" && club.slug.trim()
      ? club.slug.trim()
      : normalizedSlug;
  const finalSlug = rawSlug.startsWith("@") ? rawSlug : `@${rawSlug}`;

  const rawActivities = Array.isArray(entry?.activities)
    ? (entry.activities as Array<Record<string, unknown>>)
    : [];

  const meets: ReclubParsedClubActivity[] = [];
  for (const act of rawActivities) {
    if (!act || act.isCancelled === true) continue;
    const code =
      typeof act.referenceCode === "string"
        ? act.referenceCode.trim().toUpperCase()
        : "";
    if (!code || typeof act.name !== "string") continue;

    const startEpoch = Number(act.startDatetime ?? 0);
    if (!Number.isFinite(startEpoch) || startEpoch <= 0) continue;

    const venueObj = (act.venue ?? null) as Record<string, unknown> | null;
    const locationObj = (venueObj?.location ?? null) as Record<string, unknown> | null;
    const timeZone =
      typeof locationObj?.timezone === "string" && locationObj.timezone
        ? locationObj.timezone
        : DEFAULT_TIME_ZONE;

    const window = computeSessionWindow(
      startEpoch,
      typeof act.endDatetime === "number" ? act.endDatetime : null,
      typeof act.duration === "number" ? act.duration : null,
      timeZone,
    );
    const warnings = [...window.warnings];
    const ticketPrice = parseFeeVnd(act.feeAmount, act.feeCurrency, warnings);
    const rawCap = Number(act.numPlayers ?? 20);
    const maxCapacity =
      Number.isFinite(rawCap) && rawCap >= 4 ? Math.round(rawCap) : 20;

    let confirmedCount = 0;
    if (Array.isArray(act.participants)) {
      confirmedCount = act.participants.filter(
        (p) => p && typeof p === "object" && (p as RawParticipant).status === 1,
      ).length;
    } else if (
      Array.isArray(act.formattedParticipants) &&
      typeof act.formattedParticipants[0] === "string"
    ) {
      const m = act.formattedParticipants[0].match(/(\d+)/);
      if (m) confirmedCount = Number(m[1]);
    }

    meets.push({
      reclubMeetCode: code,
      reclubUrl: `https://reclub.co/m/${code}`,
      name: act.name.trim(),
      sessionDate: window.sessionDate,
      startTime: window.startTime,
      endTime: window.endTime,
      venue:
        typeof venueObj?.name === "string" && venueObj.name.trim()
          ? venueObj.name.trim()
          : "Reclub Venue",
      ticketPrice,
      maxCapacity,
      confirmedCount,
      warnings,
    });
  }

  return {
    club: {
      name: club.name.trim(),
      slug: finalSlug,
      refCode: typeof club.refCode === "string" ? club.refCode : null,
      canonicalUrl: `https://reclub.co/clubs/${finalSlug}`,
    },
    meets,
  };
}

function parseFallbackSex(raw: string): "male" | "female" | "other" | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  if (s === "m" || s === "male" || s === "nam") return "male";
  if (s === "f" || s === "female" || s === "nu" || s === "nữ") return "female";
  if (s === "o" || s === "other") return "other";
  return null;
}

function parseFallbackSkillTier(raw: string): "green" | "red" | "orange" {
  const s = raw.trim().toLowerCase();
  if (s === "green" || s === "beginner" || s === "low") return "green";
  if (s === "orange" || s === "advanced" || s === "high" || s === "best") return "orange";
  return "red";
}

export function parseFallbackRosterText(rawText: string): Array<{
  rowNumber: number;
  fullName: string;
  reclubId: string | null;
  phone: string | null;
  sex: "male" | "female" | "other" | null;
  skillTier: "green" | "red" | "orange";
  notes: string | null;
}> {
  const trimmed = rawText.trim();
  if (!trimmed) return [];

  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return [];

  const firstLower = lines[0].toLowerCase();
  const looksLikeCsvHeader =
    lines[0].includes(",") &&
    /\b(name|full_name|fullname|player|player_name|member|member_name)\b/.test(
      firstLower,
    );

  if (looksLikeCsvHeader) {
    const matrix = parseCsv(trimmed);
    const headers = matrix[0].map((h) =>
      h.trim().toLowerCase().replace(/[\s-]+/g, "_"),
    );
    const idxName = headers.findIndex((h) =>
      ["full_name", "fullname", "name", "player", "player_name", "member", "member_name"].includes(h),
    );
    const idxReclub = headers.findIndex((h) =>
      ["reclub_id", "reclubid", "reclub", "member_id", "external_id"].includes(h),
    );
    const idxPhone = headers.findIndex((h) =>
      ["phone", "phone_number", "mobile", "tel"].includes(h),
    );
    const idxSex = headers.findIndex((h) => ["sex", "gender"].includes(h));
    const idxSkill = headers.findIndex((h) =>
      ["skill_tier", "skill", "tier", "color", "level"].includes(h),
    );
    const idxNotes = headers.findIndex((h) =>
      ["notes", "note", "comment"].includes(h),
    );

    const out: Array<{
      rowNumber: number;
      fullName: string;
      reclubId: string | null;
      phone: string | null;
      sex: "male" | "female" | "other" | null;
      skillTier: "green" | "red" | "orange";
      notes: string | null;
    }> = [];

    for (let i = 1; i < matrix.length; i++) {
      const row = matrix[i];
      const fullName = idxName >= 0 ? (row[idxName] ?? "").trim() : "";
      if (!fullName) continue;
      out.push({
        rowNumber: i + 1,
        fullName,
        reclubId: idxReclub >= 0 ? (row[idxReclub] ?? "").trim() || null : null,
        phone: idxPhone >= 0 ? (row[idxPhone] ?? "").trim() || null : null,
        sex: idxSex >= 0 ? parseFallbackSex(row[idxSex] ?? "") : null,
        skillTier:
          idxSkill >= 0 ? parseFallbackSkillTier(row[idxSkill] ?? "") : "red",
        notes:
          (idxNotes >= 0 ? (row[idxNotes] ?? "").trim() : "") ||
          "Imported via paste fallback",
      });
    }
    return out;
  }

  const out: Array<{
    rowNumber: number;
    fullName: string;
    reclubId: string | null;
    phone: string | null;
    sex: "male" | "female" | "other" | null;
    skillTier: "green" | "red" | "orange";
    notes: string | null;
  }> = [];

  lines.forEach((line, idx) => {
    const cleaned = line
      .replace(/^\s*(?:\d+[\.\)]\s*|[-•*]\s*)/, "")
      .trim();
    if (!cleaned || /^\+\d+$/.test(cleaned)) return;
    out.push({
      rowNumber: idx + 1,
      fullName: cleaned,
      reclubId: null,
      phone: null,
      sex: null,
      skillTier: "red",
      notes: "Imported via paste fallback",
    });
  });

  return out;
}

export async function fetchReclubPageHtml(url: string): Promise<string> {
  let res: Response;
  try {
    res = await fetch(url, {
      headers: {
        "User-Agent":
          "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
        "Accept-Language": "vi-VN,vi;q=0.9,en;q=0.8",
      },
      signal: AbortSignal.timeout(12000),
    });
  } catch (err) {
    throw new ValidationError(
      `Failed to connect to Reclub (${err instanceof Error ? err.message : "network error"}). You can paste the player list in the Paste / CSV fallback tab instead.`,
    );
  }

  if (!res.ok) {
    throw new ValidationError(
      `Reclub returned HTTP ${res.status} for ${url}. Verify the link is public, or use the Paste / CSV fallback.`,
    );
  }

  return res.text();
}
