import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { requireSessionPermission } from "../auth/guards";
import { db } from "../db";
import {
  matches,
  matchPlayers,
  rotationRounds,
  sessionParticipants,
  sessions,
} from "../db/schema";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "../http/errors";
import { courtRepo } from "../repositories/courtRepo";
import { matchRepo } from "../repositories/matchRepo";
import { rotationRepo } from "../repositories/rotationRepo";
import { sessionRepo } from "../repositories/sessionRepo";
import type { SafeUser } from "../repositories/userRepo";
import { auditService } from "./auditService";
import { isCourtAvailableAt, normalizeTime } from "./courtService";
import { generateDeterministicRotation } from "./rotationEngine";
import { computeSessionPlayerStats } from "./statsService";

export const rotationService = {
  async listRotations(actor: SafeUser, sessionId: string) {
    await requireSessionPermission(actor, sessionId, "view");
    const rounds = await rotationRepo.listBySession(sessionId);
    return { rounds };
  },

  async generateRotation(
    actor: SafeUser,
    sessionId: string,
    input: { scheduledAt?: string },
  ) {
    const { session } = await requireSessionPermission(
      actor,
      sessionId,
      "canManageRotations",
      { requireWritable: true },
    );

    const existingProposed = await rotationRepo.findProposedRound(sessionId);
    if (existingProposed) {
      throw new ConflictError(
        `Proposed Round #${existingProposed.roundNumber} is already awaiting approval. Approve, edit, or discard it first.`,
      );
    }

    const scheduledAt = normalizeTime(input.scheduledAt ?? session.startTime);
    if (
      scheduledAt < normalizeTime(session.startTime) ||
      scheduledAt >= normalizeTime(session.endTime)
    ) {
      throw new ValidationError(
        `Scheduled time ${scheduledAt} must be within session hours (${session.startTime}–${session.endTime})`,
      );
    }

    const [sessionCourts, sessionMatches, participants, publishedRounds] =
      await Promise.all([
        courtRepo.listBySession(sessionId),
        matchRepo.listBySession(sessionId),
        sessionRepo.listParticipants(sessionId),
        matchRepo.listPublishedRounds(sessionId),
      ]);

    const busyCourtIds = new Set(
      sessionMatches
        .filter((m) => m.status === "scheduled" || m.status === "in_progress")
        .map((m) => m.courtId),
    );

    const availableCourts = sessionCourts.filter(
      (c) => !busyCourtIds.has(c.id) && isCourtAvailableAt(c, scheduledAt),
    );

    if (availableCourts.length === 0) {
      throw new ValidationError(
        `No courts are enabled, free, and available at ${scheduledAt}`,
      );
    }

    const stats = computeSessionPlayerStats({
      sessionId,
      targetMatchesPerPlayer: session.targetMatchesPerPlayer,
      participants,
      matches: sessionMatches,
      publishedRounds,
    });

    const eligiblePlayers = stats.players.filter(
      (p) =>
        p.attendanceStatus === "checked_in" &&
        !p.pausedForRotation &&
        !p.isPlayingNow,
    );

    if (eligiblePlayers.length < 4) {
      throw new ValidationError(
        `At least 4 checked-in, available players are required (found ${eligiblePlayers.length})`,
      );
    }

    const plan = generateDeterministicRotation({
      availableCourts,
      eligiblePlayers,
      targetMatchesPerPlayer: session.targetMatchesPerPlayer,
    });

    const createdRoundId = await db.transaction(async (tx) => {
      const roundNumber = await rotationRepo.getNextRoundNumber(sessionId);
      const [round] = await tx
        .insert(rotationRounds)
        .values({
          sessionId,
          roundNumber,
          status: "proposed",
          scheduledAt,
          generatedBy: actor.id,
        })
        .returning();

      let nextMatchNum = await matchRepo.getNextMatchNumber(sessionId);

      for (const assignment of plan.assignments) {
        const [match] = await tx
          .insert(matches)
          .values({
            sessionId,
            rotationRoundId: round.id,
            courtId: assignment.courtId,
            matchNumber: nextMatchNum++,
            status: "scheduled",
            recordedBy: actor.id,
          })
          .returning();

        await tx.insert(matchPlayers).values([
          {
            matchId: match.id,
            playerId: assignment.team1[0],
            teamNumber: 1,
            slot: 1,
          },
          {
            matchId: match.id,
            playerId: assignment.team1[1],
            teamNumber: 1,
            slot: 2,
          },
          {
            matchId: match.id,
            playerId: assignment.team2[0],
            teamNumber: 2,
            slot: 1,
          },
          {
            matchId: match.id,
            playerId: assignment.team2[1],
            teamNumber: 2,
            slot: 2,
          },
        ]);
      }

      await tx
        .update(sessions)
        .set({
          version: sql`${sessions.version} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(sessions.id, sessionId));

      return round.id;
    });

    const hydratedRound = (await rotationRepo.findById(
      sessionId,
      createdRoundId,
    ))!;

    await auditService.record({
      sessionId,
      actorUserId: actor.id,
      entityType: "rotation_round",
      entityId: createdRoundId,
      action: "rotation.generated",
      afterData: {
        roundNumber: hydratedRound.roundNumber,
        scheduledAt,
        matchCount: hydratedRound.matches.length,
        totalPenalty: plan.totalPenalty,
      },
    });

    return {
      round: hydratedRound,
      sittingOutPlayerIds: plan.sittingOutPlayerIds,
      totalPenalty: plan.totalPenalty,
      breakdown: plan.breakdown,
    };
  },

  async updateProposedRound(
    actor: SafeUser,
    sessionId: string,
    roundId: string,
    input: {
      version: number;
      matches: Array<{
        matchId: string;
        courtId: string;
        team1: [string, string];
        team2: [string, string];
      }>;
    },
  ) {
    await requireSessionPermission(actor, sessionId, "canManageRotations", {
      requireWritable: true,
    });

    const existing = await rotationRepo.findById(sessionId, roundId);
    if (!existing) {
      throw new NotFoundError("Rotation round not found");
    }
    if (existing.status !== "proposed") {
      throw new ValidationError(
        "Only proposed rotation rounds can be manually edited",
      );
    }

    if (input.matches.length !== existing.matches.length) {
      throw new ValidationError(
        "Edited matches must match the number of courts in the proposed round",
      );
    }

    const existingMatchIds = new Set(existing.matches.map((m) => m.id));
    const submittedCourtIds = new Set<string>();
    const submittedPlayerIds = new Set<string>();

    const sessionCourts = await courtRepo.listBySession(sessionId);
    const courtMap = new Map(sessionCourts.map((c) => [c.id, c]));

    const activeParticipants = await db
      .select({ playerId: sessionParticipants.playerId })
      .from(sessionParticipants)
      .where(
        and(
          eq(sessionParticipants.sessionId, sessionId),
          ne(sessionParticipants.registrationStatus, "removed"),
        ),
      );
    const activePlayerSet = new Set(activeParticipants.map((p) => p.playerId));

    for (const m of input.matches) {
      if (!existingMatchIds.has(m.matchId)) {
        throw new ValidationError(
          `Match ${m.matchId} does not belong to this rotation round`,
        );
      }
      if (submittedCourtIds.has(m.courtId)) {
        throw new ValidationError(
          "A court cannot be assigned to multiple matches in the same round",
        );
      }
      submittedCourtIds.add(m.courtId);

      const court = courtMap.get(m.courtId);
      if (!court || !isCourtAvailableAt(court, existing.scheduledAt)) {
        throw new ValidationError(
          `Court is unavailable or disabled at ${existing.scheduledAt}`,
        );
      }

      for (const pid of [...m.team1, ...m.team2]) {
        if (!activePlayerSet.has(pid)) {
          throw new ValidationError(
            `Player ${pid} is not an active session participant`,
          );
        }
        if (submittedPlayerIds.has(pid)) {
          throw new ValidationError(
            "A player cannot appear in more than one match or slot in the same round",
          );
        }
        submittedPlayerIds.add(pid);
      }
    }

    const updatedOk = await db.transaction(async (tx) => {
      const [updatedRound] = await tx
        .update(rotationRounds)
        .set({
          version: sql`${rotationRounds.version} + 1`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(rotationRounds.id, roundId),
            eq(rotationRounds.sessionId, sessionId),
            eq(rotationRounds.version, input.version),
          ),
        )
        .returning();

      if (!updatedRound) return false;

      for (const m of input.matches) {
        await tx
          .update(matches)
          .set({
            courtId: m.courtId,
            version: sql`${matches.version} + 1`,
            updatedAt: new Date(),
          })
          .where(eq(matches.id, m.matchId));

        await tx.delete(matchPlayers).where(eq(matchPlayers.matchId, m.matchId));
        await tx.insert(matchPlayers).values([
          { matchId: m.matchId, playerId: m.team1[0], teamNumber: 1, slot: 1 },
          { matchId: m.matchId, playerId: m.team1[1], teamNumber: 1, slot: 2 },
          { matchId: m.matchId, playerId: m.team2[0], teamNumber: 2, slot: 1 },
          { matchId: m.matchId, playerId: m.team2[1], teamNumber: 2, slot: 2 },
        ]);
      }

      await tx
        .update(sessions)
        .set({
          version: sql`${sessions.version} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(sessions.id, sessionId));

      return true;
    });

    if (!updatedOk) {
      const latest = await rotationRepo.findById(sessionId, roundId);
      throw new ConflictError(
        "Proposed round was modified by another host. Reload latest data.",
        { latest },
      );
    }

    await auditService.record({
      sessionId,
      actorUserId: actor.id,
      entityType: "rotation_round",
      entityId: roundId,
      action: "rotation.edited",
      afterData: { roundNumber: existing.roundNumber },
    });

    return { round: (await rotationRepo.findById(sessionId, roundId))! };
  },

  async approveRound(
    actor: SafeUser,
    sessionId: string,
    roundId: string,
    version: number,
  ) {
    await requireSessionPermission(actor, sessionId, "canManageRotations", {
      requireWritable: true,
    });

    const existing = await rotationRepo.findById(sessionId, roundId);
    if (!existing) {
      throw new NotFoundError("Rotation round not found");
    }
    if (existing.status !== "proposed") {
      throw new ValidationError(
        `Cannot approve round in status "${existing.status}"`,
      );
    }

    const sessionCourts = await courtRepo.listBySession(sessionId);
    const courtMap = new Map(sessionCourts.map((c) => [c.id, c]));
    for (const m of existing.matches) {
      const court = courtMap.get(m.courtId);
      if (!court || !isCourtAvailableAt(court, existing.scheduledAt)) {
        throw new ValidationError(
          `Court "${m.courtName}" is no longer available at ${existing.scheduledAt}. Edit or discard the draft.`,
        );
      }
    }

    const now = new Date();
    const updatedOk = await db.transaction(async (tx) => {
      const [approved] = await tx
        .update(rotationRounds)
        .set({
          status: "approved",
          approvedBy: actor.id,
          approvedAt: now,
          version: sql`${rotationRounds.version} + 1`,
          updatedAt: now,
        })
        .where(
          and(
            eq(rotationRounds.id, roundId),
            eq(rotationRounds.sessionId, sessionId),
            eq(rotationRounds.version, version),
          ),
        )
        .returning();

      if (!approved) return false;

      await tx
        .update(matches)
        .set({
          status: "in_progress",
          startedAt: now,
          version: sql`${matches.version} + 1`,
          updatedAt: now,
        })
        .where(
          and(
            eq(matches.rotationRoundId, roundId),
            eq(matches.status, "scheduled"),
          ),
        );

      await tx
        .update(sessions)
        .set({
          version: sql`${sessions.version} + 1`,
          updatedAt: now,
        })
        .where(eq(sessions.id, sessionId));

      return true;
    });

    if (!updatedOk) {
      const latest = await rotationRepo.findById(sessionId, roundId);
      throw new ConflictError(
        "Proposed round was modified by another host. Reload latest data.",
        { latest },
      );
    }

    await auditService.record({
      sessionId,
      actorUserId: actor.id,
      entityType: "rotation_round",
      entityId: roundId,
      action: "rotation.approved",
      afterData: {
        roundNumber: existing.roundNumber,
        matchCount: existing.matches.length,
      },
    });

    return { round: (await rotationRepo.findById(sessionId, roundId))! };
  },

  async cancelRound(
    actor: SafeUser,
    sessionId: string,
    roundId: string,
    version: number,
  ) {
    await requireSessionPermission(actor, sessionId, "canManageRotations", {
      requireWritable: true,
    });

    const existing = await rotationRepo.findById(sessionId, roundId);
    if (!existing) {
      throw new NotFoundError("Rotation round not found");
    }
    if (existing.status !== "proposed") {
      throw new ValidationError("Only proposed rounds can be discarded");
    }

    const now = new Date();
    const updatedOk = await db.transaction(async (tx) => {
      const [cancelled] = await tx
        .update(rotationRounds)
        .set({
          status: "cancelled",
          version: sql`${rotationRounds.version} + 1`,
          updatedAt: now,
        })
        .where(
          and(
            eq(rotationRounds.id, roundId),
            eq(rotationRounds.sessionId, sessionId),
            eq(rotationRounds.version, version),
          ),
        )
        .returning();

      if (!cancelled) return false;

      await tx
        .update(matches)
        .set({
          status: "cancelled",
          version: sql`${matches.version} + 1`,
          updatedAt: now,
        })
        .where(eq(matches.rotationRoundId, roundId));

      await tx
        .update(sessions)
        .set({
          version: sql`${sessions.version} + 1`,
          updatedAt: now,
        })
        .where(eq(sessions.id, sessionId));

      return true;
    });

    if (!updatedOk) {
      const latest = await rotationRepo.findById(sessionId, roundId);
      throw new ConflictError(
        "Proposed round was modified by another host. Reload latest data.",
        { latest },
      );
    }

    await auditService.record({
      sessionId,
      actorUserId: actor.id,
      entityType: "rotation_round",
      entityId: roundId,
      action: "rotation.cancelled",
      beforeData: { roundNumber: existing.roundNumber },
    });

    return { round: (await rotationRepo.findById(sessionId, roundId))! };
  },
};
