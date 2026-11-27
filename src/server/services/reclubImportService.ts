import { and, count, eq, inArray, ne, sql } from "drizzle-orm";
import { requireSessionPermission } from "../auth/guards";
import { db } from "../db";
import {
  courtAvailability,
  courts,
  matches,
  matchPlayers,
  payments,
  players,
  sessionHosts,
  sessionParticipants,
  sessions,
  users,
  type SessionTemplateRow,
} from "../db/schema";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "../http/errors";
import { sessionRepo } from "../repositories/sessionRepo";
import { templateRepo } from "../repositories/templateRepo";
import type { SafeUser } from "../repositories/userRepo";
import type {
  ReclubBatchMeetPreviewItemDto,
  ReclubBatchPreviewDto,
  ReclubClubPreviewDto,
  ReclubMeetPreviewDto,
  ReclubPreviewParticipantDto,
  ReclubResyncDropoutDto,
  ReclubResyncMetadataDiffDto,
  ReclubResyncPreviewDto,
} from "@/types/api";
import { auditService } from "./auditService";
import {
  matchCandidateRowsAgainstDb,
  normalizeName,
  type CandidatePlayerRowInput,
} from "./playerImportService";
import {
  fetchReclubPageHtml,
  parseFallbackRosterText,
  parseReclubClubHtml,
  parseReclubInputUrl,
  parseReclubMeetHtml,
  type ReclubParsedMeet,
  type ReclubParsedParticipant,
} from "./reclubParser";

async function syncExistingPlayerReclubProfile(
  tx: Parameters<Parameters<typeof db.transaction>[0]>[0],
  existing: {
    id: string;
    sex: "male" | "female" | "other" | null;
    avatarUrl: string | null;
  },
  incoming: {
    sex?: "male" | "female" | "other" | null;
    avatarUrl?: string | null;
  },
): Promise<boolean> {
  const nextAvatar = incoming.avatarUrl?.trim() || null;
  const shouldUpdateAvatar = Boolean(
    nextAvatar && nextAvatar !== existing.avatarUrl,
  );
  const shouldBackfillSex = Boolean(!existing.sex && incoming.sex);
  if (!shouldUpdateAvatar && !shouldBackfillSex) return false;

  await tx
    .update(players)
    .set({
      ...(shouldUpdateAvatar ? { avatarUrl: nextAvatar } : {}),
      ...(shouldBackfillSex ? { sex: incoming.sex! } : {}),
      updatedAt: new Date(),
    })
    .where(eq(players.id, existing.id));
  return true;
}

function hasReclubCheckedInTag(tags: string[] | undefined): boolean {
  return Boolean(
    tags?.some((t) => t.trim().toLowerCase() === "checked_in"),
  );
}

function normalizeTimeHms(raw: string): string {
  const trimmed = raw.trim();
  if (/^\d{2}:\d{2}:\d{2}$/.test(trimmed)) return trimmed;
  if (/^\d{2}:\d{2}$/.test(trimmed)) return `${trimmed}:00`;
  throw new ValidationError(`Invalid time value "${raw}"`);
}

function suggestTemplateId(
  venue: string,
  templates: SessionTemplateRow[],
): string | null {
  const normVenue = normalizeName(venue);
  if (normVenue.length < 3) return null;
  const venueTokens = new Set(normVenue.split(" ").filter((t) => t.length >= 2));

  let bestId: string | null = null;
  let bestScore = 0;

  for (const tpl of templates) {
    const normTplVenue = normalizeName(tpl.venue);
    if (normTplVenue.length < 3) continue;

    if (
      normVenue.includes(normTplVenue) ||
      normTplVenue.includes(normVenue)
    ) {
      return tpl.id;
    }

    const tplTokens = new Set(
      normTplVenue.split(" ").filter((t) => t.length >= 2),
    );
    let overlap = 0;
    for (const t of venueTokens) {
      if (tplTokens.has(t)) overlap++;
    }
    const union = new Set([...venueTokens, ...tplTokens]).size;
    const score = union > 0 ? overlap / union : 0;
    if (score >= 0.5 && score > bestScore) {
      bestScore = score;
      bestId = tpl.id;
    }
  }

  return bestId;
}

function buildCourtConfigs(
  startTime: string,
  endTime: string,
  template: SessionTemplateRow | null,
  courtCountOverride?: number,
): Array<{ name: string; availableFrom: string; availableUntil: string }> {
  const start = normalizeTimeHms(startTime);
  const end = normalizeTimeHms(endTime);

  if (
    template &&
    template.courtConfigs.length > 0 &&
    (!courtCountOverride || courtCountOverride === template.courtConfigs.length)
  ) {
    return template.courtConfigs.map((cfg) => {
      const cfgFrom = normalizeTimeHms(cfg.availableFrom);
      const cfgUntil = normalizeTimeHms(cfg.availableUntil);
      const clampedFrom = cfgFrom > start ? cfgFrom : start;
      const clampedUntil = cfgUntil < end ? cfgUntil : end;
      if (clampedUntil > clampedFrom) {
        return {
          name: cfg.name.trim(),
          availableFrom: clampedFrom,
          availableUntil: clampedUntil,
        };
      }
      return {
        name: cfg.name.trim(),
        availableFrom: start,
        availableUntil: end,
      };
    });
  }

  const count = courtCountOverride ?? template?.courtCount ?? 6;
  return Array.from({ length: Math.max(1, Math.min(32, count)) }, (_, idx) => ({
    name: `Court ${idx + 1}`,
    availableFrom: start,
    availableUntil: end,
  }));
}

function makeParticipantKey(
  p: Pick<ReclubParsedParticipant, "reclubId" | "fullName" | "notes">,
  disambiguator?: number,
): string {
  if (p.reclubId) {
    return `id:${p.reclubId.toLowerCase()}`;
  }
  const base = `name:${normalizeName(p.fullName)}|${(p.notes ?? "").toLowerCase()}`;
  return disambiguator !== undefined ? `${base}#${disambiguator}` : base;
}

function serializeTemplates(templates: SessionTemplateRow[]) {
  return templates.map((t) => ({
    ...t,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  }));
}

async function buildMeetPreviewDto(
  meet: ReclubParsedMeet,
  templates: SessionTemplateRow[],
): Promise<ReclubMeetPreviewDto> {
  const existing = await sessionRepo.findByReclubMeetCode(meet.reclubMeetCode);
  const suggestedTemplateId = suggestTemplateId(meet.venue, templates);
  const suggestedTpl = templates.find((t) => t.id === suggestedTemplateId) ?? null;

  const candidateInputs: CandidatePlayerRowInput[] = meet.participants.map(
    (p, idx) => ({
      rowNumber: idx + 1,
      fullName: p.fullName,
      reclubId: p.reclubId,
      phone: null,
      sex: p.sex,
      skillTier: "red",
      avatarUrl: p.avatarUrl,
      notes: p.notes,
    }),
  );

  const matched = await matchCandidateRowsAgainstDb(candidateInputs);
  const participants: ReclubPreviewParticipantDto[] = matched.rows.map(
    (row, idx) => {
      const src = meet.participants[idx];
      return {
        ...row,
        key: makeParticipantKey(src, idx),
        isHost: src.isHost,
        participantKind: src.participantKind,
        reclubUsername: src.reclubUsername,
        reclubTags: src.reclubTags,
        selected: row.matchStatus !== "invalid",
      };
    },
  );

  return {
    kind: "meet",
    meet: {
      reclubMeetCode: meet.reclubMeetCode,
      reclubUrl: meet.reclubUrl,
      name: meet.name,
      sessionDate: meet.sessionDate,
      startTime: meet.startTime,
      endTime: meet.endTime,
      venue: meet.venue,
      ticketPrice: meet.ticketPrice,
      maxCapacity: Math.max(meet.maxCapacity, participants.length, 4),
      targetMatchesPerPlayer: suggestedTpl?.targetMatchesPerPlayer ?? 9,
      courtCount: suggestedTpl?.courtCount ?? 6,
      status: "open",
      clubSlug: meet.clubSlug,
      clubName: meet.clubName,
    },
    existingSessionId: existing?.id ?? null,
    existingSessionStatus: existing?.status ?? null,
    suggestedTemplateId,
    templates: serializeTemplates(templates),
    warnings: meet.warnings,
    participants,
    summary: matched.summary,
  };
}

export interface CommitReclubPlayerInput {
  key: string;
  action: "create_new" | "link_existing" | "skip";
  existingPlayerId?: string | null;
  fullName: string;
  reclubId?: string | null;
  phone?: string | null;
  sex?: "male" | "female" | "other" | null;
  skillTier?: "green" | "red" | "orange";
  avatarUrl?: string | null;
  reclubCheckedIn?: boolean;
  notes?: string | null;
}

export interface CommitReclubMeetInput {
  reclubMeetCode?: string | null;
  reclubUrl?: string | null;
  name: string;
  sessionDate: string;
  startTime: string;
  endTime: string;
  venue: string;
  ticketPrice: number;
  maxCapacity: number;
  targetMatchesPerPlayer?: number;
  status?: "draft" | "open";
  templateId?: string | null;
  courtCount?: number;
  mainHostId?: string;
  participantKeys: string[];
  checkedInParticipantKeys?: string[];
}

export const reclubImportService = {
  async previewUrl(
    url: string,
  ): Promise<ReclubClubPreviewDto | ReclubMeetPreviewDto> {
    const parsed = parseReclubInputUrl(url);
    const [html, templates] = await Promise.all([
      fetchReclubPageHtml(parsed.canonicalUrl),
      templateRepo.listAll(),
    ]);

    if (parsed.kind === "club") {
      const clubData = parseReclubClubHtml(html, parsed.slug);
      const existingList = await sessionRepo.findByReclubMeetCodes(
        clubData.meets.map((m) => m.reclubMeetCode),
      );
      const existingMap = new Map(
        existingList.map((s) => [(s.reclubMeetCode ?? "").toUpperCase(), s]),
      );

      return {
        kind: "club",
        club: clubData.club,
        templates: serializeTemplates(templates),
        meets: clubData.meets.map((m) => {
          const ex = existingMap.get(m.reclubMeetCode.toUpperCase());
          return {
            ...m,
            existingSessionId: ex?.id ?? null,
            existingSessionStatus: ex?.status ?? null,
            suggestedTemplateId: suggestTemplateId(m.venue, templates),
          };
        }),
      };
    }

    const meet = parseReclubMeetHtml(html, parsed.code);
    return buildMeetPreviewDto(meet, templates);
  },

  async previewBatch(meetCodes: string[]): Promise<ReclubBatchPreviewDto> {
    const uniqueCodes = Array.from(
      new Set(
        meetCodes
          .map((c) => c.trim().toUpperCase())
          .filter((c) => /^[A-Z0-9]+$/.test(c)),
      ),
    );
    if (uniqueCodes.length === 0) {
      throw new ValidationError("Select at least one Reclub meet to preview");
    }
    if (uniqueCodes.length > 15) {
      throw new ValidationError("Batch import is limited to 15 meets at a time");
    }

    const [templates, existingList] = await Promise.all([
      templateRepo.listAll(),
      sessionRepo.findByReclubMeetCodes(uniqueCodes),
    ]);
    const existingMap = new Map(
      existingList.map((s) => [(s.reclubMeetCode ?? "").toUpperCase(), s]),
    );

    const parsedMeets: ReclubParsedMeet[] = [];
    for (let i = 0; i < uniqueCodes.length; i += 4) {
      const chunk = uniqueCodes.slice(i, i + 4);
      const chunkResults = await Promise.all(
        chunk.map(async (code) => {
          const html = await fetchReclubPageHtml(`https://reclub.co/m/${code}`);
          return parseReclubMeetHtml(html, code);
        }),
      );
      parsedMeets.push(...chunkResults);
    }

    const combinedMap = new Map<
      string,
      {
        key: string;
        src: ReclubParsedParticipant;
        meetCodes: Set<string>;
      }
    >();

    const meetItems: ReclubBatchMeetPreviewItemDto[] = [];

    for (const meet of parsedMeets) {
      const existing = existingMap.get(meet.reclubMeetCode.toUpperCase()) ?? null;
      const suggestedTemplateId = suggestTemplateId(meet.venue, templates);
      const suggestedTpl =
        templates.find((t) => t.id === suggestedTemplateId) ?? null;

      const keysForMeet: string[] = [];
      const checkedInKeysForMeet: string[] = [];
      const seenKeysInMeet = new Set<string>();

      for (const p of meet.participants) {
        let key = makeParticipantKey(p);
        if (seenKeysInMeet.has(key)) {
          let suffix = 2;
          while (seenKeysInMeet.has(`${key}#${suffix}`)) suffix++;
          key = `${key}#${suffix}`;
        }
        seenKeysInMeet.add(key);
        keysForMeet.push(key);
        if (hasReclubCheckedInTag(p.reclubTags)) {
          checkedInKeysForMeet.push(key);
        }

        if (!existing) {
          const entry = combinedMap.get(key);
          if (entry) {
            entry.meetCodes.add(meet.reclubMeetCode);
            if (hasReclubCheckedInTag(p.reclubTags)) {
              for (const t of p.reclubTags) {
                if (!entry.src.reclubTags.includes(t)) {
                  entry.src.reclubTags.push(t);
                }
              }
            }
          } else {
            combinedMap.set(key, {
              key,
              src: { ...p, reclubTags: [...p.reclubTags] },
              meetCodes: new Set([meet.reclubMeetCode]),
            });
          }
        }
      }

      meetItems.push({
        meet: {
          reclubMeetCode: meet.reclubMeetCode,
          reclubUrl: meet.reclubUrl,
          name: meet.name,
          sessionDate: meet.sessionDate,
          startTime: meet.startTime,
          endTime: meet.endTime,
          venue: meet.venue,
          ticketPrice: meet.ticketPrice,
          maxCapacity: Math.max(meet.maxCapacity, keysForMeet.length, 4),
          targetMatchesPerPlayer: suggestedTpl?.targetMatchesPerPlayer ?? 9,
          courtCount: suggestedTpl?.courtCount ?? 6,
          status: "open",
          clubSlug: meet.clubSlug,
          clubName: meet.clubName,
        },
        existingSessionId: existing?.id ?? null,
        existingSessionStatus: existing?.status ?? null,
        suggestedTemplateId,
        warnings: meet.warnings,
        participantKeys: keysForMeet,
        checkedInParticipantKeys: checkedInKeysForMeet,
      });
    }

    const combinedEntries = Array.from(combinedMap.values());
    const matched = await matchCandidateRowsAgainstDb(
      combinedEntries.map((entry, idx) => ({
        rowNumber: idx + 1,
        fullName: entry.src.fullName,
        reclubId: entry.src.reclubId,
        phone: null,
        sex: entry.src.sex,
        skillTier: "red",
        avatarUrl: entry.src.avatarUrl,
        notes: entry.src.notes,
      })),
    );

    const playersOut: ReclubPreviewParticipantDto[] = matched.rows.map(
      (row, idx) => {
        const entry = combinedEntries[idx];
        return {
          ...row,
          key: entry.key,
          isHost: entry.src.isHost,
          participantKind: entry.src.participantKind,
          reclubUsername: entry.src.reclubUsername,
          reclubTags: entry.src.reclubTags,
          selected: row.matchStatus !== "invalid",
          meetCodes: Array.from(entry.meetCodes),
        };
      },
    );

    const alreadyImportedMeets = meetItems.filter(
      (m) => m.existingSessionId !== null,
    ).length;

    return {
      kind: "batch",
      meets: meetItems,
      templates: serializeTemplates(templates),
      players: playersOut,
      summary: {
        totalMeets: meetItems.length,
        importableMeets: meetItems.length - alreadyImportedMeets,
        alreadyImportedMeets,
        totalUniquePlayers: playersOut.length,
        newCount: matched.summary.newCount,
        exactMatchCount: matched.summary.exactMatchCount,
        possibleDuplicateCount: matched.summary.possibleDuplicateCount,
      },
    };
  },

  async previewFallback(input: {
    name: string;
    sessionDate: string;
    startTime: string;
    endTime: string;
    venue: string;
    ticketPrice: number;
    maxCapacity: number;
    reclubUrl?: string | null;
    rosterText: string;
  }): Promise<ReclubMeetPreviewDto> {
    const startTime = normalizeTimeHms(input.startTime);
    const endTime = normalizeTimeHms(input.endTime);
    if (endTime <= startTime) {
      throw new ValidationError("Session endTime must be after startTime");
    }

    let reclubMeetCode: string | null = null;
    let reclubUrl: string | null = null;
    if (input.reclubUrl?.trim()) {
      try {
        const parsed = parseReclubInputUrl(input.reclubUrl);
        if (parsed.kind === "meet") {
          reclubMeetCode = parsed.code;
          reclubUrl = parsed.canonicalUrl;
        }
      } catch {
        // Keep null if user pasted a non-standard note/link
      }
    }

    const [templates, existing] = await Promise.all([
      templateRepo.listAll(),
      reclubMeetCode
        ? sessionRepo.findByReclubMeetCode(reclubMeetCode)
        : Promise.resolve(null),
    ]);

    const parsedRoster = parseFallbackRosterText(input.rosterText);
    const matched = await matchCandidateRowsAgainstDb(parsedRoster);

    const suggestedTemplateId = suggestTemplateId(input.venue, templates);
    const suggestedTpl =
      templates.find((t) => t.id === suggestedTemplateId) ?? null;

    const participants: ReclubPreviewParticipantDto[] = matched.rows.map(
      (row, idx) => ({
        ...row,
        key: `fallback:${idx}:${normalizeName(row.fullName)}`,
        isHost: false,
        participantKind: "guest",
        reclubUsername: null,
        reclubTags: [],
        selected: row.matchStatus !== "invalid",
      }),
    );

    return {
      kind: "meet",
      meet: {
        reclubMeetCode,
        reclubUrl,
        name: input.name.trim(),
        sessionDate: input.sessionDate,
        startTime,
        endTime,
        venue: input.venue.trim(),
        ticketPrice: Math.max(0, Math.round(input.ticketPrice)),
        maxCapacity: Math.max(input.maxCapacity, participants.length, 4),
        targetMatchesPerPlayer: suggestedTpl?.targetMatchesPerPlayer ?? 9,
        courtCount: suggestedTpl?.courtCount ?? 6,
        status: "open",
        clubSlug: null,
        clubName: null,
      },
      existingSessionId: existing?.id ?? null,
      existingSessionStatus: existing?.status ?? null,
      suggestedTemplateId,
      templates: serializeTemplates(templates),
      warnings: [],
      participants,
      summary: matched.summary,
    };
  },

  async commitImport(
    actor: SafeUser,
    input: {
      players: CommitReclubPlayerInput[];
      meets: CommitReclubMeetInput[];
    },
  ) {
    if (input.meets.length === 0) {
      throw new ValidationError("At least one session is required to import");
    }
    if (input.meets.length > 15) {
      throw new ValidationError("Cannot import more than 15 sessions at once");
    }

    // Validate host IDs & template IDs up front
    const mainHostIds = Array.from(
      new Set(input.meets.map((m) => m.mainHostId ?? actor.id)),
    );
    const hostUsers = await db
      .select({ id: users.id, isActive: users.isActive })
      .from(users)
      .where(inArray(users.id, mainHostIds));
    const activeHostIds = new Set(
      hostUsers.filter((u) => u.isActive).map((u) => u.id),
    );
    for (const hid of mainHostIds) {
      if (!activeHostIds.has(hid)) {
        throw new ValidationError(`Host user ${hid} is missing or inactive`);
      }
    }

    const templateIds = Array.from(
      new Set(
        input.meets
          .map((m) => m.templateId)
          .filter((id): id is string => Boolean(id)),
      ),
    );
    const templatesMap = new Map<string, SessionTemplateRow>();
    if (templateIds.length > 0) {
      const allTpls = await templateRepo.listAll();
      for (const tpl of allTpls) {
        templatesMap.set(tpl.id, tpl);
      }
      for (const tid of templateIds) {
        if (!templatesMap.has(tid)) {
          throw new NotFoundError(`Template ${tid} not found`);
        }
      }
    }

    const seenMeetCodes = new Set<string>();
    for (const m of input.meets) {
      const start = normalizeTimeHms(m.startTime);
      const end = normalizeTimeHms(m.endTime);
      if (end <= start) {
        throw new ValidationError(
          `Session "${m.name}" endTime must be after startTime`,
        );
      }
      const code = m.reclubMeetCode?.trim().toUpperCase() || null;
      if (code) {
        if (seenMeetCodes.has(code)) {
          throw new ValidationError(`Duplicate Reclub meet code "${code}" in batch`);
        }
        seenMeetCodes.add(code);
      }
    }

    const txResult = await db.transaction(async (tx) => {
      if (seenMeetCodes.size > 0) {
        const existingSessions = await tx
          .select({
            id: sessions.id,
            reclubMeetCode: sessions.reclubMeetCode,
            name: sessions.name,
          })
          .from(sessions)
          .where(inArray(sessions.reclubMeetCode, Array.from(seenMeetCodes)));

        if (existingSessions.length > 0) {
          const first = existingSessions[0];
          throw new ConflictError(
            `Reclub meet ${first.reclubMeetCode} is already imported as "${first.name}". Open that session to Re-sync instead.`,
            {
              existingSessionId: first.id,
              reclubMeetCode: first.reclubMeetCode,
            },
          );
        }
      }

      const keyToPlayerId = new Map<string, string>();
      const createdReclubIdMap = new Map<string, string>();
      let createdPlayersCount = 0;
      let linkedPlayersCount = 0;

      for (const p of input.players) {
        if (p.action === "skip") continue;

        if (p.action === "link_existing") {
          if (!p.existingPlayerId) {
            throw new ValidationError(
              `Player "${p.fullName}" requires existingPlayerId when action is link_existing`,
            );
          }
          const [existing] = await tx
            .select({
              id: players.id,
              sex: players.sex,
              avatarUrl: players.avatarUrl,
            })
            .from(players)
            .where(eq(players.id, p.existingPlayerId))
            .limit(1);
          if (!existing) {
            throw new NotFoundError(
              `Referenced player ${p.existingPlayerId} not found`,
            );
          }
          await syncExistingPlayerReclubProfile(tx, existing, p);
          keyToPlayerId.set(p.key, existing.id);
          linkedPlayersCount++;
          continue;
        }

        const cleanName = p.fullName.trim();
        if (!cleanName) {
          throw new ValidationError("Player fullName cannot be empty");
        }
        const cleanReclub = p.reclubId?.trim() || null;

        if (cleanReclub) {
          const cachedId = createdReclubIdMap.get(cleanReclub.toLowerCase());
          if (cachedId) {
            keyToPlayerId.set(p.key, cachedId);
            continue;
          }
          const [existingByReclub] = await tx
            .select({
              id: players.id,
              sex: players.sex,
              avatarUrl: players.avatarUrl,
            })
            .from(players)
            .where(eq(players.reclubId, cleanReclub))
            .limit(1);
          if (existingByReclub) {
            await syncExistingPlayerReclubProfile(tx, existingByReclub, p);
            keyToPlayerId.set(p.key, existingByReclub.id);
            createdReclubIdMap.set(cleanReclub.toLowerCase(), existingByReclub.id);
            linkedPlayersCount++;
            continue;
          }
        }

        const [createdPlayer] = await tx
          .insert(players)
          .values({
            fullName: cleanName,
            reclubId: cleanReclub,
            phone: p.phone?.trim() || null,
            sex: p.sex ?? null,
            skillTier: p.skillTier ?? "red",
            avatarUrl: p.avatarUrl?.trim() || null,
            notes: p.notes?.trim() || null,
          })
          .returning();

        keyToPlayerId.set(p.key, createdPlayer.id);
        if (cleanReclub) {
          createdReclubIdMap.set(cleanReclub.toLowerCase(), createdPlayer.id);
        }
        createdPlayersCount++;
      }

      const createdSessions: Array<{
        id: string;
        name: string;
        reclubMeetCode: string | null;
        enrolledCount: number;
      }> = [];
      let totalEnrolled = 0;
      const now = new Date();

      for (const meet of input.meets) {
        const startTime = normalizeTimeHms(meet.startTime);
        const endTime = normalizeTimeHms(meet.endTime);
        const code = meet.reclubMeetCode?.trim().toUpperCase() || null;
        const tpl = meet.templateId
          ? (templatesMap.get(meet.templateId) ?? null)
          : null;

        const enrolledPlayerIds = Array.from(
          new Set(
            meet.participantKeys
              .map((k) => keyToPlayerId.get(k))
              .filter((id): id is string => Boolean(id)),
          ),
        );

        const maxCapacity = Math.max(
          meet.maxCapacity,
          enrolledPlayerIds.length,
          4,
        );
        const mainHostId = meet.mainHostId ?? actor.id;

        const [createdSession] = await tx
          .insert(sessions)
          .values({
            name: meet.name.trim(),
            sessionDate: meet.sessionDate,
            startTime,
            endTime,
            venue: meet.venue.trim(),
            ticketPrice: Math.max(0, Math.round(meet.ticketPrice)),
            maxCapacity,
            targetMatchesPerPlayer:
              meet.targetMatchesPerPlayer ?? tpl?.targetMatchesPerPlayer ?? 9,
            status: meet.status ?? "open",
            reclubMeetCode: code,
            reclubUrl: meet.reclubUrl?.trim() || (code ? `https://reclub.co/m/${code}` : null),
            reclubLastSyncedAt: code ? now : null,
            createdBy: actor.id,
          })
          .returning();

        await tx.insert(sessionHosts).values({
          sessionId: createdSession.id,
          userId: mainHostId,
          hostRole: "main_host",
          canManagePlayers: true,
          canManageCourts: true,
          canManageRotations: true,
          canRecordResults: true,
          canManagePayments: true,
        });

        const courtConfigs = buildCourtConfigs(
          startTime,
          endTime,
          tpl,
          meet.courtCount,
        );

        for (let i = 0; i < courtConfigs.length; i++) {
          const cfg = courtConfigs[i];
          const [court] = await tx
            .insert(courts)
            .values({
              sessionId: createdSession.id,
              name: cfg.name,
              sortOrder: i + 1,
              isEnabled: true,
            })
            .returning();

          await tx.insert(courtAvailability).values({
            courtId: court.id,
            availableFrom: cfg.availableFrom,
            availableUntil: cfg.availableUntil,
          });
        }

        const checkedInPlayerIdSet = new Set(
          (meet.checkedInParticipantKeys ?? [])
            .map((k) => keyToPlayerId.get(k))
            .filter((id): id is string => Boolean(id)),
        );
        if (meet.checkedInParticipantKeys === undefined) {
          for (const p of input.players) {
            if (p.action !== "skip" && p.reclubCheckedIn) {
              const pid = keyToPlayerId.get(p.key);
              if (pid) checkedInPlayerIdSet.add(pid);
            }
          }
        }

        for (const playerId of enrolledPlayerIds) {
          const isCheckedIn = checkedInPlayerIdSet.has(playerId);
          const [participant] = await tx
            .insert(sessionParticipants)
            .values({
              sessionId: createdSession.id,
              playerId,
              registrationStatus: "registered",
              attendanceStatus: isCheckedIn ? "checked_in" : "pending",
              checkedInAt: isCheckedIn ? now : null,
            })
            .returning();

          await tx.insert(payments).values({
            sessionParticipantId: participant.id,
            amountDue: createdSession.ticketPrice,
            amountPaid: 0,
            status: "unpaid",
            verificationStatus: "unverified",
          });
        }

        totalEnrolled += enrolledPlayerIds.length;
        createdSessions.push({
          id: createdSession.id,
          name: createdSession.name,
          reclubMeetCode: createdSession.reclubMeetCode,
          enrolledCount: enrolledPlayerIds.length,
        });
      }

      return {
        createdSessions,
        totalEnrolled,
        createdPlayersCount,
        linkedPlayersCount,
      };
    });

    for (const s of txResult.createdSessions) {
      await auditService.record({
        sessionId: s.id,
        actorUserId: actor.id,
        entityType: "session",
        entityId: s.id,
        action: "session.reclub_imported",
        afterData: {
          name: s.name,
          reclubMeetCode: s.reclubMeetCode,
          enrolledCount: s.enrolledCount,
        },
      });
    }

    const details = (
      await Promise.all(
        txResult.createdSessions.map((s) => sessionRepo.getDetail(s.id)),
      )
    ).filter((d): d is NonNullable<typeof d> => Boolean(d));

    return {
      sessions: details,
      summary: {
        createdSessions: details.length,
        totalEnrolled: txResult.totalEnrolled,
        createdPlayersCount: txResult.createdPlayersCount,
        linkedPlayersCount: txResult.linkedPlayersCount,
      },
    };
  },

  async previewResync(
    actor: SafeUser,
    sessionId: string,
  ): Promise<ReclubResyncPreviewDto> {
    const { session } = await requireSessionPermission(
      actor,
      sessionId,
      "canManagePlayers",
      { requireWritable: true },
    );

    if (!session.reclubMeetCode) {
      throw new ValidationError(
        "This session is not linked to a Reclub meet",
      );
    }

    const targetUrl =
      session.reclubUrl || `https://reclub.co/m/${session.reclubMeetCode}`;
    const html = await fetchReclubPageHtml(targetUrl);
    const reclubMeet = parseReclubMeetHtml(html, session.reclubMeetCode);

    const [activeParticipants, matchPlayerRows] = await Promise.all([
      sessionRepo.listParticipants(sessionId),
      db
        .select({ playerId: matchPlayers.playerId })
        .from(matchPlayers)
        .innerJoin(matches, eq(matchPlayers.matchId, matches.id))
        .where(
          and(
            eq(matches.sessionId, sessionId),
            ne(matches.status, "cancelled"),
          ),
        ),
    ]);

    const playerIdsInMatches = new Set(matchPlayerRows.map((r) => r.playerId));

    const matchedParticipantIds = new Set<string>();
    const unmatchedReclub: ReclubParsedParticipant[] = [];
    const attendanceCheckInMap = new Map<
      string,
      { participantId: string; playerId: string; fullName: string }
    >();
    const backfillMap = new Map<
      string,
      {
        playerId: string;
        fullName: string;
        avatarUrl: string | null;
        sex: "male" | "female" | "other" | null;
      }
    >();

    const recordMatchedSignals = (
      ap: (typeof activeParticipants)[number],
      rp: ReclubParsedParticipant,
    ) => {
      const nextAvatar =
        rp.avatarUrl && rp.avatarUrl !== ap.player.avatarUrl
          ? rp.avatarUrl
          : null;
      const nextSex = !ap.player.sex && rp.sex ? rp.sex : null;
      if ((nextAvatar || nextSex) && !backfillMap.has(ap.playerId)) {
        backfillMap.set(ap.playerId, {
          playerId: ap.playerId,
          fullName: ap.player.fullName,
          avatarUrl: nextAvatar,
          sex: nextSex,
        });
      }
      if (
        ap.attendanceStatus === "pending" &&
        hasReclubCheckedInTag(rp.reclubTags) &&
        !attendanceCheckInMap.has(ap.id)
      ) {
        attendanceCheckInMap.set(ap.id, {
          participantId: ap.id,
          playerId: ap.playerId,
          fullName: ap.player.fullName,
        });
      }
    };

    const byReclubId = new Map<string, (typeof activeParticipants)[number]>();
    for (const ap of activeParticipants) {
      if (ap.player.reclubId) {
        byReclubId.set(ap.player.reclubId.trim().toLowerCase(), ap);
      }
    }

    // Pass 1: exact Reclub ID matching
    const pass1Remaining: ReclubParsedParticipant[] = [];
    for (const rp of reclubMeet.participants) {
      if (rp.reclubId) {
        const hit = byReclubId.get(rp.reclubId.toLowerCase());
        if (hit && !matchedParticipantIds.has(hit.id)) {
          matchedParticipantIds.add(hit.id);
          recordMatchedSignals(hit, rp);
          continue;
        }
      }
      pass1Remaining.push(rp);
    }

    // Pass 2: greedy 1-to-1 normalized-name matching for guests or unlinked players
    for (const rp of pass1Remaining) {
      const rpNorm = normalizeName(rp.fullName);
      const hit = activeParticipants.find(
        (ap) =>
          !matchedParticipantIds.has(ap.id) &&
          normalizeName(ap.player.fullName) === rpNorm,
      );
      if (hit) {
        matchedParticipantIds.add(hit.id);
        recordMatchedSignals(hit, rp);
      } else {
        unmatchedReclub.push(rp);
      }
    }

    const matchedNew = await matchCandidateRowsAgainstDb(
      unmatchedReclub.map((rp, idx) => ({
        rowNumber: idx + 1,
        fullName: rp.fullName,
        reclubId: rp.reclubId,
        phone: null,
        sex: rp.sex,
        skillTier: "red",
        avatarUrl: rp.avatarUrl,
        notes: rp.notes,
      })),
    );

    const newParticipants: ReclubPreviewParticipantDto[] = matchedNew.rows.map(
      (row, idx) => {
        const src = unmatchedReclub[idx];
        return {
          ...row,
          key: makeParticipantKey(src, idx),
          isHost: src.isHost,
          participantKind: src.participantKind,
          reclubUsername: src.reclubUsername,
          reclubTags: src.reclubTags,
          selected: row.matchStatus !== "invalid",
        };
      },
    );

    const missingParticipants: ReclubResyncDropoutDto[] = activeParticipants
      .filter((ap) => !matchedParticipantIds.has(ap.id))
      .map((ap) => {
        const lockReasons: Array<"checked_in" | "paid" | "in_match"> = [];
        if (ap.attendanceStatus === "checked_in") {
          lockReasons.push("checked_in");
        }
        const paidAmt = ap.payment?.amountPaid ?? 0;
        if (ap.payment?.status === "paid" || paidAmt > 0) {
          lockReasons.push("paid");
        }
        const inMatches = playerIdsInMatches.has(ap.playerId);
        if (inMatches) {
          lockReasons.push("in_match");
        }

        return {
          participantId: ap.id,
          playerId: ap.playerId,
          fullName: ap.player.fullName,
          reclubId: ap.player.reclubId,
          attendanceStatus: ap.attendanceStatus,
          paymentStatus: ap.payment?.status ?? null,
          amountPaid: paidAmt,
          inMatches,
          canRemove: lockReasons.length === 0,
          lockReasons,
          selected: false,
        };
      });

    const metadataDiffs: ReclubResyncMetadataDiffDto[] = [];
    if (session.name !== reclubMeet.name) {
      metadataDiffs.push({
        field: "name",
        label: "Session Name",
        currentValue: session.name,
        reclubValue: reclubMeet.name,
        selected: false,
      });
    }
    if (session.sessionDate !== reclubMeet.sessionDate) {
      metadataDiffs.push({
        field: "sessionDate",
        label: "Session Date",
        currentValue: session.sessionDate,
        reclubValue: reclubMeet.sessionDate,
        selected: false,
      });
    }
    if (session.startTime.slice(0, 5) !== reclubMeet.startTime.slice(0, 5)) {
      metadataDiffs.push({
        field: "startTime",
        label: "Start Time",
        currentValue: session.startTime.slice(0, 5),
        reclubValue: reclubMeet.startTime.slice(0, 5),
        selected: false,
      });
    }
    if (session.endTime.slice(0, 5) !== reclubMeet.endTime.slice(0, 5)) {
      metadataDiffs.push({
        field: "endTime",
        label: "End Time",
        currentValue: session.endTime.slice(0, 5),
        reclubValue: reclubMeet.endTime.slice(0, 5),
        selected: false,
      });
    }
    if (session.venue !== reclubMeet.venue) {
      metadataDiffs.push({
        field: "venue",
        label: "Venue",
        currentValue: session.venue,
        reclubValue: reclubMeet.venue,
        selected: false,
      });
    }
    if (session.ticketPrice !== reclubMeet.ticketPrice) {
      metadataDiffs.push({
        field: "ticketPrice",
        label: "Ticket Price (VND)",
        currentValue: session.ticketPrice,
        reclubValue: reclubMeet.ticketPrice,
        selected: false,
      });
    }
    const effectiveReclubCap = Math.max(
      reclubMeet.maxCapacity,
      reclubMeet.participants.length,
      4,
    );
    if (session.maxCapacity !== effectiveReclubCap) {
      metadataDiffs.push({
        field: "maxCapacity",
        label: "Max Capacity",
        currentValue: session.maxCapacity,
        reclubValue: effectiveReclubCap,
        selected: false,
      });
    }

    return {
      session: {
        ...session,
        reclubLastSyncedAt: session.reclubLastSyncedAt?.toISOString() ?? null,
        closedAt: session.closedAt?.toISOString() ?? null,
        createdAt: session.createdAt.toISOString(),
        updatedAt: session.updatedAt.toISOString(),
      },
      reclubMeet: {
        reclubMeetCode: reclubMeet.reclubMeetCode,
        reclubUrl: reclubMeet.reclubUrl,
        name: reclubMeet.name,
        sessionDate: reclubMeet.sessionDate,
        startTime: reclubMeet.startTime,
        endTime: reclubMeet.endTime,
        venue: reclubMeet.venue,
        ticketPrice: reclubMeet.ticketPrice,
        maxCapacity: effectiveReclubCap,
        targetMatchesPerPlayer: session.targetMatchesPerPlayer,
        courtCount: 6,
        status: session.status === "draft" ? "draft" : "open",
        clubSlug: reclubMeet.clubSlug,
        clubName: reclubMeet.clubName,
      },
      alreadyEnrolledCount: matchedParticipantIds.size,
      newParticipants,
      missingParticipants,
      metadataDiffs,
      profileBackfills: Array.from(backfillMap.values()),
      attendanceCheckIns: Array.from(attendanceCheckInMap.values()),
      warnings: reclubMeet.warnings,
    };
  },

  async commitResync(
    actor: SafeUser,
    sessionId: string,
    input: {
      version: number;
      additions: CommitReclubPlayerInput[];
      removalParticipantIds: string[];
      attendanceCheckInParticipantIds?: string[];
      profileBackfills?: Array<{
        playerId: string;
        avatarUrl?: string | null;
        sex?: "male" | "female" | "other" | null;
      }>;
      metadataUpdates?: {
        name?: string;
        sessionDate?: string;
        startTime?: string;
        endTime?: string;
        venue?: string;
        ticketPrice?: number;
        maxCapacity?: number;
      };
    },
  ) {
    const { session: existing } = await requireSessionPermission(
      actor,
      sessionId,
      "canManagePlayers",
      { requireWritable: true },
    );

    if (!existing.reclubMeetCode) {
      throw new ValidationError(
        "This session is not linked to a Reclub meet",
      );
    }

    const meta = input.metadataUpdates ?? {};
    const metadataUpdatedFields = Object.entries(meta)
      .filter(([, v]) => v !== undefined)
      .map(([k]) => k);

    if (metadataUpdatedFields.length > 0) {
      await requireSessionPermission(actor, sessionId, "manageSession", {
        requireWritable: true,
      });
    }

    if (existing.version !== input.version) {
      throw new ConflictError(
        "Session was updated by another host. Reload latest data and retry.",
        { latest: existing },
      );
    }

    const nextStartTime = meta.startTime
      ? normalizeTimeHms(meta.startTime)
      : existing.startTime;
    const nextEndTime = meta.endTime
      ? normalizeTimeHms(meta.endTime)
      : existing.endTime;
    if (nextEndTime <= nextStartTime) {
      throw new ValidationError("Session endTime must be after startTime");
    }

    const nextTicketPrice =
      meta.ticketPrice !== undefined
        ? Math.max(0, Math.round(meta.ticketPrice))
        : existing.ticketPrice;

    const now = new Date();

    const summary = await db.transaction(async (tx) => {
      let addedCount = 0;
      let removedCount = 0;
      let profileUpdatedCount = 0;
      let checkedInCount = 0;

      // 0a. Sync Reclub "checked_in" onto pending enrolled participants (never overwrite checked_in/absent)
      for (const participantId of Array.from(
        new Set(input.attendanceCheckInParticipantIds ?? []),
      )) {
        const [checked] = await tx
          .update(sessionParticipants)
          .set({
            attendanceStatus: "checked_in",
            checkedInAt: now,
            version: sql`${sessionParticipants.version} + 1`,
            updatedAt: now,
          })
          .where(
            and(
              eq(sessionParticipants.id, participantId),
              eq(sessionParticipants.sessionId, sessionId),
              ne(sessionParticipants.registrationStatus, "removed"),
              eq(sessionParticipants.attendanceStatus, "pending"),
            ),
          )
          .returning({ id: sessionParticipants.id });
        if (checked) checkedInCount++;
      }

      // 0. Backfill avatarUrl / missing sex on already-enrolled matched players
      for (const bf of input.profileBackfills ?? []) {
        const [existingPlayer] = await tx
          .select({
            id: players.id,
            sex: players.sex,
            avatarUrl: players.avatarUrl,
          })
          .from(players)
          .where(eq(players.id, bf.playerId))
          .limit(1);
        if (existingPlayer) {
          const changed = await syncExistingPlayerReclubProfile(
            tx,
            existingPlayer,
            bf,
          );
          if (changed) profileUpdatedCount++;
        }
      }

      // 1. Safe removals first
      const uniqueRemovalIds = Array.from(new Set(input.removalParticipantIds));
      for (const participantId of uniqueRemovalIds) {
        const [participant] = await tx
          .select()
          .from(sessionParticipants)
          .where(
            and(
              eq(sessionParticipants.id, participantId),
              eq(sessionParticipants.sessionId, sessionId),
              ne(sessionParticipants.registrationStatus, "removed"),
            ),
          )
          .limit(1);

        if (!participant) {
          throw new NotFoundError(
            `Participant ${participantId} not found in this session`,
          );
        }

        if (participant.attendanceStatus === "checked_in") {
          throw new ValidationError(
            "Cannot remove a player who is already checked in",
          );
        }

        const [payment] = await tx
          .select()
          .from(payments)
          .where(eq(payments.sessionParticipantId, participantId))
          .limit(1);

        if (
          payment &&
          (payment.status === "paid" || payment.amountPaid > 0)
        ) {
          throw new ValidationError(
            "Cannot remove a player who already has a recorded payment",
          );
        }

        const [matchCountRow] = await tx
          .select({ total: count() })
          .from(matchPlayers)
          .innerJoin(matches, eq(matchPlayers.matchId, matches.id))
          .where(
            and(
              eq(matches.sessionId, sessionId),
              ne(matches.status, "cancelled"),
              eq(matchPlayers.playerId, participant.playerId),
            ),
          );

        if (Number(matchCountRow?.total ?? 0) > 0) {
          throw new ValidationError(
            "Cannot remove a player who already has matches in this session",
          );
        }

        await tx
          .update(sessionParticipants)
          .set({
            registrationStatus: "removed",
            pausedForRotation: true,
            version: sql`${sessionParticipants.version} + 1`,
            updatedAt: now,
          })
          .where(eq(sessionParticipants.id, participantId));

        removedCount++;
      }

      // 2. Resolve & enroll new additions
      const resolvedPlayerIds: string[] = [];
      const checkedInNewPlayerIds = new Set<string>();
      for (const p of input.additions) {
        if (p.action === "skip") continue;

        if (p.action === "link_existing") {
          if (!p.existingPlayerId) {
            throw new ValidationError(
              `Player "${p.fullName}" requires existingPlayerId`,
            );
          }
          const [found] = await tx
            .select({
              id: players.id,
              sex: players.sex,
              avatarUrl: players.avatarUrl,
            })
            .from(players)
            .where(eq(players.id, p.existingPlayerId))
            .limit(1);
          if (!found) {
            throw new NotFoundError(
              `Referenced player ${p.existingPlayerId} not found`,
            );
          }
          const changed = await syncExistingPlayerReclubProfile(tx, found, p);
          if (changed) profileUpdatedCount++;
          resolvedPlayerIds.push(found.id);
          if (p.reclubCheckedIn) checkedInNewPlayerIds.add(found.id);
          continue;
        }

        const cleanName = p.fullName.trim();
        if (!cleanName) {
          throw new ValidationError("Player fullName cannot be empty");
        }
        const cleanReclub = p.reclubId?.trim() || null;

        if (cleanReclub) {
          const [existingByReclub] = await tx
            .select({
              id: players.id,
              sex: players.sex,
              avatarUrl: players.avatarUrl,
            })
            .from(players)
            .where(eq(players.reclubId, cleanReclub))
            .limit(1);
          if (existingByReclub) {
            const changed = await syncExistingPlayerReclubProfile(
              tx,
              existingByReclub,
              p,
            );
            if (changed) profileUpdatedCount++;
            resolvedPlayerIds.push(existingByReclub.id);
            if (p.reclubCheckedIn) checkedInNewPlayerIds.add(existingByReclub.id);
            continue;
          }
        }

        const [created] = await tx
          .insert(players)
          .values({
            fullName: cleanName,
            reclubId: cleanReclub,
            phone: p.phone?.trim() || null,
            sex: p.sex ?? null,
            skillTier: p.skillTier ?? "red",
            avatarUrl: p.avatarUrl?.trim() || null,
            notes: p.notes?.trim() || null,
          })
          .returning();
        resolvedPlayerIds.push(created.id);
        if (p.reclubCheckedIn) checkedInNewPlayerIds.add(created.id);
      }

      const uniquePlayerIds = Array.from(new Set(resolvedPlayerIds));
      if (uniquePlayerIds.length > 0) {
        const currentParticipants = await tx
          .select()
          .from(sessionParticipants)
          .where(eq(sessionParticipants.sessionId, sessionId));

        const activeSet = new Set(
          currentParticipants
            .filter((r) => r.registrationStatus !== "removed")
            .map((r) => r.playerId),
        );
        const removedMap = new Map(
          currentParticipants
            .filter((r) => r.registrationStatus === "removed")
            .map((r) => [r.playerId, r]),
        );

        for (const playerId of uniquePlayerIds) {
          if (activeSet.has(playerId)) continue;

          const isReclubCheckedIn = checkedInNewPlayerIds.has(playerId);
          const removedRow = removedMap.get(playerId);
          if (removedRow) {
            await tx
              .update(sessionParticipants)
              .set({
                registrationStatus: "registered",
                attendanceStatus: isReclubCheckedIn ? "checked_in" : "pending",
                pausedForRotation: false,
                checkedInAt: isReclubCheckedIn ? now : null,
                version: sql`${sessionParticipants.version} + 1`,
                updatedAt: now,
              })
              .where(eq(sessionParticipants.id, removedRow.id));

            await tx
              .update(payments)
              .set({
                amountDue: nextTicketPrice,
                updatedAt: now,
              })
              .where(
                and(
                  eq(payments.sessionParticipantId, removedRow.id),
                  eq(payments.status, "unpaid"),
                ),
              );
          } else {
            const [createdPart] = await tx
              .insert(sessionParticipants)
              .values({
                sessionId,
                playerId,
                registrationStatus: "registered",
                attendanceStatus: isReclubCheckedIn ? "checked_in" : "pending",
                checkedInAt: isReclubCheckedIn ? now : null,
              })
              .returning();

            await tx.insert(payments).values({
              sessionParticipantId: createdPart.id,
              amountDue: nextTicketPrice,
              amountPaid: 0,
              status: "unpaid",
              verificationStatus: "unverified",
            });
          }

          if (isReclubCheckedIn) checkedInCount++;
          activeSet.add(playerId);
          addedCount++;
        }
      }

      const [activeCountRow] = await tx
        .select({ total: count() })
        .from(sessionParticipants)
        .where(
          and(
            eq(sessionParticipants.sessionId, sessionId),
            ne(sessionParticipants.registrationStatus, "removed"),
          ),
        );
      const activeTotal = Number(activeCountRow?.total ?? 0);
      const requestedMaxCap = meta.maxCapacity ?? existing.maxCapacity;
      const finalMaxCapacity = Math.max(requestedMaxCap, activeTotal, 4);

      const [updatedSession] = await tx
        .update(sessions)
        .set({
          ...(meta.name !== undefined ? { name: meta.name.trim() } : {}),
          ...(meta.sessionDate !== undefined
            ? { sessionDate: meta.sessionDate }
            : {}),
          ...(meta.startTime !== undefined ? { startTime: nextStartTime } : {}),
          ...(meta.endTime !== undefined ? { endTime: nextEndTime } : {}),
          ...(meta.venue !== undefined ? { venue: meta.venue.trim() } : {}),
          ...(meta.ticketPrice !== undefined
            ? { ticketPrice: nextTicketPrice }
            : {}),
          ...(meta.maxCapacity !== undefined || finalMaxCapacity !== existing.maxCapacity
            ? { maxCapacity: finalMaxCapacity }
            : {}),
          reclubLastSyncedAt: now,
          version: sql`${sessions.version} + 1`,
          updatedAt: now,
        })
        .where(
          and(
            eq(sessions.id, sessionId),
            eq(sessions.version, input.version),
          ),
        )
        .returning();

      if (!updatedSession) {
        const latest = await sessionRepo.findById(sessionId);
        throw new ConflictError(
          "Session was modified by another host. Reload latest data and retry.",
          { latest },
        );
      }

      return {
        addedCount,
        removedCount,
        checkedInCount,
        profileUpdatedCount,
        metadataUpdatedFields,
      };
    });

    await auditService.record({
      sessionId,
      actorUserId: actor.id,
      entityType: "session",
      entityId: sessionId,
      action: "session.reclub_resynced",
      afterData: summary,
    });

    const detail = await sessionRepo.getDetail(sessionId);
    return {
      detail,
      summary,
    };
  },
};
