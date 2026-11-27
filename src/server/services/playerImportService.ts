import { and, eq, inArray, ne } from "drizzle-orm";
import { requireSessionPermission } from "../auth/guards";
import { db } from "../db";
import {
  payments,
  players,
  sessionParticipants,
  type PlayerRow,
} from "../db/schema";
import { NotFoundError, ValidationError } from "../http/errors";
import { playerRepo } from "../repositories/playerRepo";
import type { SafeUser } from "../repositories/userRepo";
import { auditService } from "./auditService";

export interface DuplicateCandidate {
  id: string;
  fullName: string;
  reclubId: string | null;
  phone: string | null;
  sex: "male" | "female" | "other" | null;
  skillTier: "green" | "red" | "orange";
  avatarUrl: string | null;
  reason: string;
  score: number;
}

export type PreviewMatchStatus =
  | "exact_reclub_match"
  | "possible_duplicate"
  | "new_player"
  | "invalid";

export interface ImportPreviewRow {
  rowNumber: number;
  fullName: string;
  reclubId: string | null;
  phone: string | null;
  sex: "male" | "female" | "other" | null;
  skillTier: "green" | "red" | "orange";
  avatarUrl: string | null;
  notes: string | null;
  matchStatus: PreviewMatchStatus;
  suggestedAction: "link_existing" | "needs_review" | "create_new" | "skip";
  matchedPlayer: DuplicateCandidate | null;
  candidates: DuplicateCandidate[];
  error: string | null;
}

export interface CommitImportRowInput {
  action: "create_new" | "link_existing" | "skip";
  existingPlayerId?: string | null;
  fullName: string;
  reclubId?: string | null;
  phone?: string | null;
  sex?: "male" | "female" | "other" | null;
  skillTier?: "green" | "red" | "orange";
  avatarUrl?: string | null;
  notes?: string | null;
}

export function normalizeName(raw: string): string {
  return raw
    .replace(/đ/g, "d")
    .replace(/Đ/g, "d")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizePhone(raw: string | null | undefined): string {
  if (!raw) return "";
  return raw.replace(/\D/g, "");
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;

  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  const curr = new Array<number>(b.length + 1).fill(0);

  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(curr[j - 1] + 1, prev[j] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j++) prev[j] = curr[j];
  }
  return prev[b.length];
}

function computeNameSimilarity(
  aNorm: string,
  bNorm: string,
): { score: number; reason: string } | null {
  if (!aNorm || !bNorm) return null;
  if (aNorm === bNorm) {
    return { score: 1, reason: "Exact normalized name match" };
  }

  const aTokens = new Set(aNorm.split(" ").filter(Boolean));
  const bTokens = new Set(bNorm.split(" ").filter(Boolean));
  let intersection = 0;
  for (const t of aTokens) {
    if (bTokens.has(t)) intersection++;
  }
  const union = new Set([...aTokens, ...bTokens]).size;
  const jaccard = union > 0 ? intersection / union : 0;

  if (aTokens.size >= 2 && bTokens.size >= 2 && jaccard >= 0.72) {
    return { score: jaccard, reason: "High name token overlap" };
  }

  const maxLen = Math.max(aNorm.length, bNorm.length);
  const editRatio = maxLen > 0 ? 1 - levenshtein(aNorm, bNorm) / maxLen : 0;
  if (editRatio >= 0.8) {
    return { score: editRatio, reason: "Similar spelling" };
  }

  return null;
}

export function parseCsv(text: string): string[][] {
  const clean = text.replace(/^\uFEFF/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let i = 0; i < clean.length; i++) {
    const ch = clean[i];

    if (inQuotes) {
      if (ch === '"') {
        if (clean[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\r") {
      if (clean[i + 1] === "\n") i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (ch === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += ch;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  return rows.filter((r) => r.some((cell) => cell.trim() !== ""));
}

type CanonicalField =
  | "fullName"
  | "reclubId"
  | "phone"
  | "sex"
  | "skillTier"
  | "notes";

const HEADER_ALIASES: Record<string, CanonicalField> = {
  full_name: "fullName",
  fullname: "fullName",
  name: "fullName",
  player: "fullName",
  player_name: "fullName",
  member: "fullName",
  member_name: "fullName",
  reclub_id: "reclubId",
  reclubid: "reclubId",
  reclub: "reclubId",
  member_id: "reclubId",
  external_id: "reclubId",
  phone: "phone",
  phone_number: "phone",
  mobile: "phone",
  tel: "phone",
  sex: "sex",
  gender: "sex",
  skill_tier: "skillTier",
  skill: "skillTier",
  tier: "skillTier",
  color: "skillTier",
  level: "skillTier",
  notes: "notes",
  note: "notes",
  comment: "notes",
};

function mapHeaders(headerRow: string[]): Map<CanonicalField, number> {
  const mapping = new Map<CanonicalField, number>();
  headerRow.forEach((raw, idx) => {
    const normalized = raw
      .trim()
      .toLowerCase()
      .replace(/[\s-]+/g, "_");
    const target = HEADER_ALIASES[normalized];
    if (target && !mapping.has(target)) {
      mapping.set(target, idx);
    }
  });
  return mapping;
}

function normalizeSex(raw: string): "male" | "female" | "other" | null {
  const s = raw.trim().toLowerCase();
  if (!s) return null;
  if (s === "m" || s === "male" || s === "nam") return "male";
  if (s === "f" || s === "female" || s === "nu" || s === "nữ") return "female";
  if (s === "o" || s === "other") return "other";
  return null;
}

function normalizeSkillTier(raw: string): "green" | "red" | "orange" {
  const s = raw.trim().toLowerCase();
  if (s === "green" || s === "beginner" || s === "low") return "green";
  if (s === "orange" || s === "advanced" || s === "high" || s === "best") return "orange";
  return "red";
}

export interface CandidatePlayerRowInput {
  rowNumber: number;
  fullName: string;
  reclubId?: string | null;
  phone?: string | null;
  sex?: "male" | "female" | "other" | null;
  skillTier?: "green" | "red" | "orange";
  avatarUrl?: string | null;
  notes?: string | null;
}

export async function matchCandidateRowsAgainstDb(
  candidateRows: CandidatePlayerRowInput[],
) {
  const existingPlayers = await playerRepo.findAllForMatching();
  const byReclubId = new Map<
    string,
    Pick<
      PlayerRow,
      "id" | "fullName" | "reclubId" | "phone" | "sex" | "skillTier" | "avatarUrl"
    >
  >();
  const indexedExisting = existingPlayers.map((p) => {
    if (p.reclubId) {
      byReclubId.set(p.reclubId.trim().toLowerCase(), p);
    }
    return {
      player: p,
      normName: normalizeName(p.fullName),
      normPhone: normalizePhone(p.phone),
    };
  });

  const rows: ImportPreviewRow[] = [];
  const seenCsvNames = new Map<string, number>();
  const seenCsvReclubIds = new Map<string, number>();

  for (const inputRow of candidateRows) {
    const fullName = inputRow.fullName.trim();
    const reclubId = inputRow.reclubId?.trim() || null;
    const phone = inputRow.phone?.trim() || null;
    const notes = inputRow.notes?.trim() || null;
    const sex = inputRow.sex ?? null;
    const skillTier = inputRow.skillTier ?? "red";
    const avatarUrl = inputRow.avatarUrl?.trim() || null;

    if (!fullName) {
      rows.push({
        rowNumber: inputRow.rowNumber,
        fullName: "",
        reclubId,
        phone,
        sex,
        skillTier,
        avatarUrl,
        notes,
        matchStatus: "invalid",
        suggestedAction: "skip",
        matchedPlayer: null,
        candidates: [],
        error: "Missing player name",
      });
      continue;
    }

    if (reclubId) {
      const exact = byReclubId.get(reclubId.toLowerCase());
      if (exact) {
        rows.push({
          rowNumber: inputRow.rowNumber,
          fullName,
          reclubId,
          phone,
          sex,
          skillTier,
          avatarUrl,
          notes,
          matchStatus: "exact_reclub_match",
          suggestedAction: "link_existing",
          matchedPlayer: {
            id: exact.id,
            fullName: exact.fullName,
            reclubId: exact.reclubId,
            phone: exact.phone,
            sex: exact.sex,
            skillTier: exact.skillTier,
            avatarUrl: exact.avatarUrl,
            reason: "Exact Reclub ID match",
            score: 1,
          },
          candidates: [],
          error: null,
        });
        seenCsvReclubIds.set(reclubId.toLowerCase(), inputRow.rowNumber);
        seenCsvNames.set(normalizeName(fullName), inputRow.rowNumber);
        continue;
      }
    }

    const normName = normalizeName(fullName);
    const normPhone = normalizePhone(phone);
    const candidates: DuplicateCandidate[] = [];

    for (const entry of indexedExisting) {
      if (normPhone && entry.normPhone && normPhone === entry.normPhone) {
        candidates.push({
          id: entry.player.id,
          fullName: entry.player.fullName,
          reclubId: entry.player.reclubId,
          phone: entry.player.phone,
          sex: entry.player.sex,
          skillTier: entry.player.skillTier,
          avatarUrl: entry.player.avatarUrl,
          reason: "Matching phone number",
          score: 0.99,
        });
        continue;
      }

      const sim = computeNameSimilarity(normName, entry.normName);
      if (sim) {
        candidates.push({
          id: entry.player.id,
          fullName: entry.player.fullName,
          reclubId: entry.player.reclubId,
          phone: entry.player.phone,
          sex: entry.player.sex,
          skillTier: entry.player.skillTier,
          avatarUrl: entry.player.avatarUrl,
          reason: sim.reason,
          score: sim.score,
        });
      }
    }

    candidates.sort((a, b) => b.score - a.score);
    const topCandidates = candidates.slice(0, 5);

    const dupInCsvNote =
      (reclubId && seenCsvReclubIds.has(reclubId.toLowerCase())) ||
      seenCsvNames.has(normName);

    if (topCandidates.length > 0 || dupInCsvNote) {
      rows.push({
        rowNumber: inputRow.rowNumber,
        fullName,
        reclubId,
        phone,
        sex,
        skillTier,
        avatarUrl,
        notes,
        matchStatus: "possible_duplicate",
        suggestedAction: "needs_review",
        matchedPlayer: null,
        candidates: topCandidates,
        error: dupInCsvNote
          ? "Duplicate also appears earlier in this list"
          : null,
      });
    } else {
      rows.push({
        rowNumber: inputRow.rowNumber,
        fullName,
        reclubId,
        phone,
        sex,
        skillTier,
        avatarUrl,
        notes,
        matchStatus: "new_player",
        suggestedAction: "create_new",
        matchedPlayer: null,
        candidates: [],
        error: null,
      });
    }

    if (reclubId) seenCsvReclubIds.set(reclubId.toLowerCase(), inputRow.rowNumber);
    if (normName) seenCsvNames.set(normName, inputRow.rowNumber);
  }

  return {
    rows,
    summary: {
      total: rows.length,
      newCount: rows.filter((r) => r.matchStatus === "new_player").length,
      exactMatchCount: rows.filter(
        (r) => r.matchStatus === "exact_reclub_match",
      ).length,
      possibleDuplicateCount: rows.filter(
        (r) => r.matchStatus === "possible_duplicate",
      ).length,
      invalidCount: rows.filter((r) => r.matchStatus === "invalid").length,
    },
  };
}

export const playerImportService = {
  async previewImport(csvText: string) {
    const matrix = parseCsv(csvText);
    if (matrix.length < 2) {
      throw new ValidationError(
        "CSV must include a header row and at least one player row",
      );
    }

    const headerMap = mapHeaders(matrix[0]);
    if (!headerMap.has("fullName")) {
      throw new ValidationError(
        'CSV header must include a name column (e.g. "full_name" or "name")',
      );
    }

    const candidateRows: CandidatePlayerRowInput[] = [];
    for (let i = 1; i < matrix.length; i++) {
      const cells = matrix[i];
      const getCell = (field: CanonicalField) => {
        const idx = headerMap.get(field);
        return idx !== undefined ? (cells[idx] ?? "").trim() : "";
      };

      candidateRows.push({
        rowNumber: i + 1,
        fullName: getCell("fullName"),
        reclubId: getCell("reclubId") || null,
        phone: getCell("phone") || null,
        sex: normalizeSex(getCell("sex")),
        skillTier: normalizeSkillTier(getCell("skillTier")),
        notes: getCell("notes") || null,
      });
    }

    return matchCandidateRowsAgainstDb(candidateRows);
  },

  async commitImport(
    actor: SafeUser,
    input: { sessionId?: string | null; rows: CommitImportRowInput[] },
  ) {
    let targetSession: { id: string; ticketPrice: number; maxCapacity: number } | null =
      null;

    if (input.sessionId) {
      const { session } = await requireSessionPermission(
        actor,
        input.sessionId,
        "canManagePlayers",
      );
      targetSession = {
        id: session.id,
        ticketPrice: session.ticketPrice,
        maxCapacity: session.maxCapacity,
      };
    }

    const result = await db.transaction(async (tx) => {
      let createdCount = 0;
      let linkedCount = 0;
      let skippedCount = 0;
      const resolvedPlayerIds: string[] = [];

      for (const row of input.rows) {
        if (row.action === "skip") {
          skippedCount++;
          continue;
        }

        if (row.action === "link_existing") {
          if (!row.existingPlayerId) {
            throw new ValidationError(
              `Row "${row.fullName}" requires existingPlayerId when action is link_existing`,
            );
          }
          const [existing] = await tx
            .select()
            .from(players)
            .where(eq(players.id, row.existingPlayerId))
            .limit(1);
          if (!existing) {
            throw new NotFoundError(
              `Referenced player ${row.existingPlayerId} not found`,
            );
          }
          resolvedPlayerIds.push(existing.id);
          linkedCount++;
          continue;
        }

        if (!row.fullName.trim()) {
          throw new ValidationError("Player fullName cannot be empty");
        }

        const cleanReclub = row.reclubId?.trim() || null;
        if (cleanReclub) {
          const [existingByReclub] = await tx
            .select()
            .from(players)
            .where(eq(players.reclubId, cleanReclub))
            .limit(1);
          if (existingByReclub) {
            throw new ValidationError(
              `Reclub ID "${cleanReclub}" already exists; choose Link Existing instead`,
            );
          }
        }

        const [created] = await tx
          .insert(players)
          .values({
            fullName: row.fullName.trim(),
            reclubId: cleanReclub,
            phone: row.phone?.trim() || null,
            sex: row.sex ?? null,
            skillTier: row.skillTier ?? "red",
            avatarUrl: row.avatarUrl?.trim() || null,
            notes: row.notes?.trim() || null,
          })
          .returning();
        resolvedPlayerIds.push(created.id);
        createdCount++;
      }

      let enrolledCount = 0;
      let alreadyEnrolledCount = 0;

      if (targetSession && resolvedPlayerIds.length > 0) {
        const uniqueIds = Array.from(new Set(resolvedPlayerIds));
        const existingParticipants = await tx
          .select()
          .from(sessionParticipants)
          .where(eq(sessionParticipants.sessionId, targetSession.id));

        const activeIds = new Set(
          existingParticipants
            .filter((p) => p.registrationStatus !== "removed")
            .map((p) => p.playerId),
        );
        const removedMap = new Map(
          existingParticipants
            .filter((p) => p.registrationStatus === "removed")
            .map((p) => [p.playerId, p]),
        );

        const toEnroll = uniqueIds.filter((pid) => !activeIds.has(pid));
        alreadyEnrolledCount = uniqueIds.length - toEnroll.length;

        if (activeIds.size + toEnroll.length > targetSession.maxCapacity) {
          throw new ValidationError(
            `Enrolling ${toEnroll.length} players exceeds session capacity (${activeIds.size}/${targetSession.maxCapacity})`,
          );
        }

        for (const playerId of toEnroll) {
          const [playerRow] = await tx
            .select({ isMember: players.isMember })
            .from(players)
            .where(eq(players.id, playerId))
            .limit(1);
          const isMember = playerRow?.isMember ?? false;
          const amountDue = isMember ? 0 : targetSession.ticketPrice;

          const removed = removedMap.get(playerId);
          if (removed) {
            await tx
              .update(sessionParticipants)
              .set({
                registrationStatus: "registered",
                attendanceStatus: "pending",
                version: removed.version + 1,
                updatedAt: new Date(),
              })
              .where(eq(sessionParticipants.id, removed.id));
          } else {
            const [participant] = await tx
              .insert(sessionParticipants)
              .values({
                sessionId: targetSession.id,
                playerId,
                registrationStatus: "registered",
                attendanceStatus: "pending",
              })
              .returning();

            await tx.insert(payments).values({
              sessionParticipantId: participant.id,
              amountDue,
              amountPaid: 0,
              status: "unpaid",
              verificationStatus: "unverified",
              isExempt: isMember,
              exemptReason: isMember ? "membership" : null,
            });
          }
          enrolledCount++;
        }
      }

      return {
        createdCount,
        linkedCount,
        skippedCount,
        enrolledCount,
        alreadyEnrolledCount,
        playerIds: resolvedPlayerIds,
      };
    });

    await auditService.record({
      sessionId: targetSession?.id ?? null,
      actorUserId: actor.id,
      entityType: "player_import",
      entityId: targetSession?.id ?? actor.id,
      action: "players.csv_imported",
      afterData: {
        createdCount: result.createdCount,
        linkedCount: result.linkedCount,
        skippedCount: result.skippedCount,
        enrolledCount: result.enrolledCount,
      },
    });

    return result;
  },
};
