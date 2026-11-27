import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { requireSessionPermission } from "../auth/guards";
import { db } from "../db";
import {
  matches,
  matchPlayers,
  sessionParticipants,
  sessionQueues,
  sessions,
} from "../db/schema";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "../http/errors";
import { courtRepo } from "../repositories/courtRepo";
import { matchRepo } from "../repositories/matchRepo";
import { queueRepo, type QueueSlotsTuple } from "../repositories/queueRepo";
import type { SafeUser } from "../repositories/userRepo";
import { auditService } from "./auditService";
import { isCourtAvailableAt } from "./courtService";

export const queueService = {
  async listQueues(actor: SafeUser, sessionId: string) {
    await requireSessionPermission(actor, sessionId, "view");
    const queues = await queueRepo.listBySession(sessionId);
    return { queues };
  },

  async updateQueueSlots(
    actor: SafeUser,
    sessionId: string,
    queueId: string,
    input: {
      version: number;
      slots: QueueSlotsTuple;
    },
  ) {
    await requireSessionPermission(actor, sessionId, "canManageRotations", {
      requireWritable: true,
    });

    const targetQueue = await queueRepo.findById(sessionId, queueId);
    if (!targetQueue) {
      throw new NotFoundError("Queue not found");
    }

    const placedIds = input.slots.filter((v): v is string => Boolean(v));
    if (new Set(placedIds).size !== placedIds.length) {
      throw new ValidationError(
        "A player cannot occupy multiple slots in the same queue",
      );
    }

    if (placedIds.length > 0) {
      const participants = await db
        .select({
          playerId: sessionParticipants.playerId,
          attendanceStatus: sessionParticipants.attendanceStatus,
          pausedForRotation: sessionParticipants.pausedForRotation,
          registrationStatus: sessionParticipants.registrationStatus,
        })
        .from(sessionParticipants)
        .where(
          and(
            eq(sessionParticipants.sessionId, sessionId),
            inArray(sessionParticipants.playerId, placedIds),
            ne(sessionParticipants.registrationStatus, "removed"),
          ),
        );

      const pMap = new Map(participants.map((p) => [p.playerId, p]));
      for (const pid of placedIds) {
        const p = pMap.get(pid);
        if (!p) {
          throw new ValidationError(
            `Player ${pid} is not an active participant in this session`,
          );
        }
        if (p.attendanceStatus !== "checked_in") {
          throw new ValidationError(
            "Only checked-in players can be placed into a queue",
          );
        }
        if (p.pausedForRotation) {
          throw new ValidationError(
            "Paused players must be resumed before placing into a queue",
          );
        }
      }
    }

    const now = new Date();

    const updatedOk = await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(sessionQueues)
        .set({
          slots: input.slots,
          version: sql`${sessionQueues.version} + 1`,
          updatedAt: now,
        })
        .where(
          and(
            eq(sessionQueues.id, queueId),
            eq(sessionQueues.sessionId, sessionId),
            eq(sessionQueues.version, input.version),
          ),
        )
        .returning();

      if (!updated) return false;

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
      const latest = await queueRepo.findById(sessionId, queueId);
      throw new ConflictError(
        "Queue was updated by another host. Reload latest data and retry.",
        { latest },
      );
    }

    const queues = await queueRepo.listBySession(sessionId);
    return { queues };
  },

  async swapQueueSlots(
    actor: SafeUser,
    sessionId: string,
    input: {
      fromQueueId: string;
      fromSlot: 0 | 1 | 2 | 3;
      toQueueId: string;
      toSlot: 0 | 1 | 2 | 3;
    },
  ) {
    await requireSessionPermission(actor, sessionId, "canManageRotations", {
      requireWritable: true,
    });

    const now = new Date();
    await db.transaction(async (tx) => {
      const [fromQueue] = await tx
        .select()
        .from(sessionQueues)
        .where(
          and(
            eq(sessionQueues.id, input.fromQueueId),
            eq(sessionQueues.sessionId, sessionId),
          ),
        )
        .limit(1);

      const [toQueue] = await tx
        .select()
        .from(sessionQueues)
        .where(
          and(
            eq(sessionQueues.id, input.toQueueId),
            eq(sessionQueues.sessionId, sessionId),
          ),
        )
        .limit(1);

      if (!fromQueue || !toQueue) {
        throw new NotFoundError("Source or destination queue not found");
      }

      if (fromQueue.id === toQueue.id) {
        const nextSlots = [...fromQueue.slots] as QueueSlotsTuple;
        const tmp = nextSlots[input.fromSlot];
        nextSlots[input.fromSlot] = nextSlots[input.toSlot];
        nextSlots[input.toSlot] = tmp;

        await tx
          .update(sessionQueues)
          .set({
            slots: nextSlots,
            version: sql`${sessionQueues.version} + 1`,
            updatedAt: now,
          })
          .where(eq(sessionQueues.id, fromQueue.id));
      } else {
        const nextFrom = [...fromQueue.slots] as QueueSlotsTuple;
        const nextTo = [...toQueue.slots] as QueueSlotsTuple;
        const tmp = nextFrom[input.fromSlot];
        nextFrom[input.fromSlot] = nextTo[input.toSlot];
        nextTo[input.toSlot] = tmp;

        const fromIds = nextFrom.filter((v): v is string => Boolean(v));
        const toIds = nextTo.filter((v): v is string => Boolean(v));
        if (
          new Set(fromIds).size !== fromIds.length ||
          new Set(toIds).size !== toIds.length
        ) {
          throw new ValidationError(
            "A player cannot occupy multiple slots in the same queue",
          );
        }

        await tx
          .update(sessionQueues)
          .set({
            slots: nextFrom,
            version: sql`${sessionQueues.version} + 1`,
            updatedAt: now,
          })
          .where(eq(sessionQueues.id, fromQueue.id));

        await tx
          .update(sessionQueues)
          .set({
            slots: nextTo,
            version: sql`${sessionQueues.version} + 1`,
            updatedAt: now,
          })
          .where(eq(sessionQueues.id, toQueue.id));
      }

      await tx
        .update(sessions)
        .set({
          version: sql`${sessions.version} + 1`,
          updatedAt: now,
        })
        .where(eq(sessions.id, sessionId));
    });

    const queues = await queueRepo.listBySession(sessionId);
    return { queues };
  },

  async assignQueueToCourt(
    actor: SafeUser,
    sessionId: string,
    queueId: string,
    input: {
      version: number;
      courtId: string;
      atTime?: string;
    },
  ) {
    await requireSessionPermission(actor, sessionId, "canManageRotations", {
      requireWritable: true,
    });

    const queue = await queueRepo.findById(sessionId, queueId);
    if (!queue) {
      throw new NotFoundError("Queue not found");
    }

    const slotPlayerIds = queue.slots.filter((v): v is string => Boolean(v));
    if (slotPlayerIds.length !== 4 || new Set(slotPlayerIds).size !== 4) {
      throw new ValidationError(
        "A queue must have 4 distinct players before assigning to a court",
      );
    }

    const court = await courtRepo.findById(sessionId, input.courtId);
    if (!court) {
      throw new NotFoundError("Court not found in this session");
    }
    if (!court.isEnabled) {
      throw new ValidationError(
        `Court "${court.name}" is currently paused and cannot accept matches`,
      );
    }
    if (input.atTime && !isCourtAvailableAt(court, input.atTime)) {
      throw new ValidationError(
        `Court "${court.name}" is outside its availability window at ${input.atTime}`,
      );
    }

    const activeMatches = await db
      .select({ id: matches.id, courtId: matches.courtId })
      .from(matches)
      .where(
        and(
          eq(matches.sessionId, sessionId),
          inArray(matches.status, ["scheduled", "in_progress"]),
        ),
      );

    if (activeMatches.some((m) => m.courtId === court.id)) {
      throw new ConflictError(
        `Court "${court.name}" already has an active match running`,
      );
    }

    if (activeMatches.length > 0) {
      const activePlayers = await db
        .select({ playerId: matchPlayers.playerId })
        .from(matchPlayers)
        .where(
          inArray(
            matchPlayers.matchId,
            activeMatches.map((m) => m.id),
          ),
        );
      const liveSet = new Set(activePlayers.map((mp) => mp.playerId));
      for (const pid of slotPlayerIds) {
        if (liveSet.has(pid)) {
          throw new ConflictError(
            "One of the queued players is already playing on another court",
          );
        }
      }
    }

    const now = new Date();
    const createdMatchId = await db.transaction(async (tx) => {
      const [resetQueue] = await tx
        .update(sessionQueues)
        .set({
          slots: [null, null, null, null],
          version: sql`${sessionQueues.version} + 1`,
          updatedAt: now,
        })
        .where(
          and(
            eq(sessionQueues.id, queueId),
            eq(sessionQueues.sessionId, sessionId),
            eq(sessionQueues.version, input.version),
          ),
        )
        .returning();

      if (!resetQueue) return null;

      const matchNumber = await matchRepo.getNextMatchNumber(sessionId);
      const [createdMatch] = await tx
        .insert(matches)
        .values({
          sessionId,
          courtId: court.id,
          matchNumber,
          status: "in_progress",
          startedAt: now,
          recordedBy: actor.id,
        })
        .returning();

      await tx.insert(matchPlayers).values([
        {
          matchId: createdMatch.id,
          playerId: slotPlayerIds[0],
          teamNumber: 1,
          slot: 1,
        },
        {
          matchId: createdMatch.id,
          playerId: slotPlayerIds[1],
          teamNumber: 1,
          slot: 2,
        },
        {
          matchId: createdMatch.id,
          playerId: slotPlayerIds[2],
          teamNumber: 2,
          slot: 1,
        },
        {
          matchId: createdMatch.id,
          playerId: slotPlayerIds[3],
          teamNumber: 2,
          slot: 2,
        },
      ]);

      await tx
        .update(sessions)
        .set({
          version: sql`${sessions.version} + 1`,
          updatedAt: now,
        })
        .where(eq(sessions.id, sessionId));

      return createdMatch.id;
    });

    if (!createdMatchId) {
      const latest = await queueRepo.findById(sessionId, queueId);
      throw new ConflictError(
        "Queue was updated by another host before assignment. Reload latest data.",
        { latest },
      );
    }

    await auditService.record({
      sessionId,
      actorUserId: actor.id,
      entityType: "match",
      entityId: createdMatchId,
      action: "queue.assigned_to_court",
      afterData: {
        queueNumber: queue.queueNumber,
        courtId: court.id,
        courtName: court.name,
        players: slotPlayerIds,
      },
    });

    const [match, queues] = await Promise.all([
      matchRepo.findById(sessionId, createdMatchId),
      queueRepo.listBySession(sessionId),
    ]);

    return { match: match!, queues };
  },
};
