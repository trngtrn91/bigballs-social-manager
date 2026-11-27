import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { requireSessionPermission } from "../auth/guards";
import { db } from "../db";
import {
  courts,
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
import { matchRepo } from "../repositories/matchRepo";
import type { SafeUser } from "../repositories/userRepo";
import { auditService } from "./auditService";

export function deriveWinnerTeam(
  team1Score: number | null | undefined,
  team2Score: number | null | undefined,
  explicitWinner: number | null | undefined,
): number | null {
  if (explicitWinner === 1 || explicitWinner === 2) {
    return explicitWinner;
  }
  if (
    typeof team1Score === "number" &&
    typeof team2Score === "number" &&
    team1Score !== team2Score
  ) {
    return team1Score > team2Score ? 1 : 2;
  }
  return null;
}

export const matchService = {
  async listMatches(actor: SafeUser, sessionId: string) {
    await requireSessionPermission(actor, sessionId, "view");
    return matchRepo.listBySession(sessionId);
  },

  async createMatch(
    actor: SafeUser,
    sessionId: string,
    input: {
      courtId: string;
      team1: [string, string];
      team2: [string, string];
      status?: "scheduled" | "in_progress" | "completed";
      team1Score?: number | null;
      team2Score?: number | null;
      winnerTeam?: 1 | 2 | null;
      startedAt?: string | null;
      endedAt?: string | null;
    },
  ) {
    await requireSessionPermission(actor, sessionId, "canRecordResults", {
      requireWritable: true,
    });

    const allIds = [...input.team1, ...input.team2];
    if (new Set(allIds).size !== 4) {
      throw new ValidationError(
        "A doubles match requires 4 distinct players",
      );
    }

    const [court] = await db
      .select()
      .from(courts)
      .where(and(eq(courts.id, input.courtId), eq(courts.sessionId, sessionId)))
      .limit(1);
    if (!court) {
      throw new NotFoundError("Court not found in this session");
    }

    const activeParticipants = await db
      .select({ playerId: sessionParticipants.playerId })
      .from(sessionParticipants)
      .where(
        and(
          eq(sessionParticipants.sessionId, sessionId),
          ne(sessionParticipants.registrationStatus, "removed"),
        ),
      );
    const activeSet = new Set(activeParticipants.map((p) => p.playerId));
    for (const pid of allIds) {
      if (!activeSet.has(pid)) {
        throw new ValidationError(
          `Player ${pid} is not an active participant in this session`,
        );
      }
    }

    const status = input.status ?? "completed";
    const now = new Date();
    const startedAt = input.startedAt
      ? new Date(input.startedAt)
      : status === "in_progress" || status === "completed"
        ? now
        : null;
    const endedAt = input.endedAt
      ? new Date(input.endedAt)
      : status === "completed"
        ? now
        : null;

    const winnerTeam = deriveWinnerTeam(
      input.team1Score,
      input.team2Score,
      input.winnerTeam,
    );

    const createdId = await db.transaction(async (tx) => {
      const nextNum = await matchRepo.getNextMatchNumber(sessionId);
      const [created] = await tx
        .insert(matches)
        .values({
          sessionId,
          courtId: input.courtId,
          matchNumber: nextNum,
          status,
          startedAt,
          endedAt,
          team1Score: input.team1Score ?? null,
          team2Score: input.team2Score ?? null,
          winnerTeam,
          recordedBy: actor.id,
        })
        .returning();

      await tx.insert(matchPlayers).values([
        { matchId: created.id, playerId: input.team1[0], teamNumber: 1, slot: 1 },
        { matchId: created.id, playerId: input.team1[1], teamNumber: 1, slot: 2 },
        { matchId: created.id, playerId: input.team2[0], teamNumber: 2, slot: 1 },
        { matchId: created.id, playerId: input.team2[1], teamNumber: 2, slot: 2 },
      ]);

      await tx
        .update(sessions)
        .set({
          version: sql`${sessions.version} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(sessions.id, sessionId));

      return created.id;
    });

    await auditService.record({
      sessionId,
      actorUserId: actor.id,
      entityType: "match",
      entityId: createdId,
      action: "match.recorded",
      afterData: {
        courtId: input.courtId,
        status,
        team1: input.team1,
        team2: input.team2,
        team1Score: input.team1Score ?? null,
        team2Score: input.team2Score ?? null,
      },
    });

    return (await matchRepo.findById(sessionId, createdId))!;
  },

  async updateMatch(
    actor: SafeUser,
    sessionId: string,
    matchId: string,
    input: {
      version: number;
      status?: "scheduled" | "in_progress" | "completed" | "cancelled";
      team1Score?: number | null;
      team2Score?: number | null;
      winnerTeam?: 1 | 2 | null;
    },
  ) {
    await requireSessionPermission(actor, sessionId, "canRecordResults", {
      requireWritable: true,
    });

    const existing = await matchRepo.findById(sessionId, matchId);
    if (!existing) {
      throw new NotFoundError("Match not found");
    }

    const nextStatus = input.status ?? existing.status;
    const nextT1 =
      input.team1Score !== undefined ? input.team1Score : existing.team1Score;
    const nextT2 =
      input.team2Score !== undefined ? input.team2Score : existing.team2Score;
    const nextWinner =
      input.winnerTeam !== undefined
        ? input.winnerTeam
        : deriveWinnerTeam(nextT1, nextT2, null);

    const now = new Date();
    const nextStartedAt =
      existing.startedAt ??
      (nextStatus === "in_progress" || nextStatus === "completed" ? now : null);
    const nextEndedAt =
      nextStatus === "completed" ? (existing.endedAt ?? now) : existing.endedAt;

    const updatedOk = await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(matches)
        .set({
          status: nextStatus,
          team1Score: nextT1,
          team2Score: nextT2,
          winnerTeam: nextWinner,
          startedAt: nextStartedAt,
          endedAt: nextEndedAt,
          recordedBy: actor.id,
          version: sql`${matches.version} + 1`,
          updatedAt: now,
        })
        .where(
          and(
            eq(matches.id, matchId),
            eq(matches.sessionId, sessionId),
            eq(matches.version, input.version),
          ),
        )
        .returning();

      if (!updated) return false;

      if (
        existing.rotationRoundId &&
        (nextStatus === "completed" || nextStatus === "cancelled")
      ) {
        const remainingActive = await tx
          .select({ id: matches.id })
          .from(matches)
          .where(
            and(
              eq(matches.rotationRoundId, existing.rotationRoundId),
              inArray(matches.status, ["scheduled", "in_progress"]),
            ),
          )
          .limit(1);

        if (remainingActive.length === 0) {
          await tx
            .update(rotationRounds)
            .set({
              status: "completed",
              version: sql`${rotationRounds.version} + 1`,
              updatedAt: now,
            })
            .where(
              and(
                eq(rotationRounds.id, existing.rotationRoundId),
                eq(rotationRounds.status, "approved"),
              ),
            );
        }
      }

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
      const latest = await matchRepo.findById(sessionId, matchId);
      throw new ConflictError(
        "Match was modified by another host. Reload latest data and retry.",
        { latest },
      );
    }

    const updated = (await matchRepo.findById(sessionId, matchId))!;

    await auditService.record({
      sessionId,
      actorUserId: actor.id,
      entityType: "match",
      entityId: matchId,
      action: "match.updated",
      beforeData: {
        status: existing.status,
        team1Score: existing.team1Score,
        team2Score: existing.team2Score,
      },
      afterData: {
        status: updated.status,
        team1Score: updated.team1Score,
        team2Score: updated.team2Score,
        winnerTeam: updated.winnerTeam,
      },
    });

    return updated;
  },
};
