import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { requireSessionPermission } from "../auth/guards";
import { db } from "../db";
import {
  courtAvailability,
  courts,
  payments,
  players,
  sessionHosts,
  sessionParticipants,
  sessionQueues,
  sessions,
  users,
} from "../db/schema";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "../http/errors";
import {
  sessionRepo,
  type SessionStatusValue,
} from "../repositories/sessionRepo";
import { templateRepo } from "../repositories/templateRepo";
import type { SafeUser } from "../repositories/userRepo";
import { auditService } from "./auditService";

export interface CourtConfigInput {
  name: string;
  availableFrom: string;
  availableUntil: string;
}

export interface SubHostInput {
  userId: string;
  canManagePlayers?: boolean;
  canManageCourts?: boolean;
  canManageRotations?: boolean;
  canRecordResults?: boolean;
  canManagePayments?: boolean;
}

export interface CreateSessionInput {
  templateId?: string | null;
  name?: string;
  sessionDate: string;
  startTime?: string;
  endTime?: string;
  venue?: string;
  ticketPrice?: number;
  maxCapacity?: number;
  targetMatchesPerPlayer?: number;
  status?: "draft" | "open";
  mainHostId?: string;
  subHosts?: SubHostInput[];
  courtCount?: number;
  courts?: CourtConfigInput[];
}

export interface UpdateSessionInput {
  version: number;
  name?: string;
  sessionDate?: string;
  startTime?: string;
  endTime?: string;
  venue?: string;
  ticketPrice?: number;
  maxCapacity?: number;
  targetMatchesPerPlayer?: number;
}

export const sessionService = {
  async listSessions(status?: SessionStatusValue) {
    return sessionRepo.listWithCounts(status ? { status } : undefined);
  },

  async getSessionDetail(actor: SafeUser, sessionId: string) {
    if (actor.role !== "admin") {
      await requireSessionPermission(actor, sessionId, "view");
    }
    const detail = await sessionRepo.getDetail(sessionId);
    if (!detail) {
      throw new NotFoundError("Session not found");
    }
    return detail;
  },

  async createSession(actor: SafeUser, input: CreateSessionInput) {
    const template = input.templateId
      ? await templateRepo.findById(input.templateId)
      : null;
    if (input.templateId && !template) {
      throw new NotFoundError("Selected session template not found");
    }

    const name = (input.name ?? template?.name ?? "").trim();
    const venue = (input.venue ?? template?.venue ?? "").trim();
    const startTime = input.startTime ?? template?.defaultStartTime ?? "18:00:00";
    const endTime = input.endTime ?? template?.defaultEndTime ?? "22:00:00";
    const ticketPrice = input.ticketPrice ?? template?.ticketPrice ?? 150000;
    const maxCapacity = input.maxCapacity ?? template?.maxCapacity ?? 20;
    const targetMatchesPerPlayer =
      input.targetMatchesPerPlayer ?? template?.targetMatchesPerPlayer ?? 9;

    if (!name || !venue) {
      throw new ValidationError("Session name and venue are required");
    }
    if (endTime <= startTime) {
      throw new ValidationError("Session endTime must be after startTime");
    }

    const mainHostId = input.mainHostId ?? actor.id;
    const subHosts = (input.subHosts ?? []).filter(
      (sh) => sh.userId !== mainHostId,
    );
    const allHostIds = Array.from(
      new Set([mainHostId, ...subHosts.map((s) => s.userId)]),
    );

    const hostUsers = await db
      .select({ id: users.id, isActive: users.isActive })
      .from(users)
      .where(inArray(users.id, allHostIds));
    const activeSet = new Set(
      hostUsers.filter((u) => u.isActive).map((u) => u.id),
    );
    for (const uid of allHostIds) {
      if (!activeSet.has(uid)) {
        throw new ValidationError(
          `Assigned host user ${uid} does not exist or is inactive`,
        );
      }
    }

    let courtConfigs: CourtConfigInput[];
    if (input.courts && input.courts.length > 0) {
      courtConfigs = input.courts;
    } else if (template && template.courtConfigs.length > 0 && !input.courtCount) {
      courtConfigs = template.courtConfigs;
    } else {
      const count = input.courtCount ?? template?.courtCount ?? 6;
      courtConfigs = Array.from({ length: count }, (_, idx) => ({
        name: `Court ${idx + 1}`,
        availableFrom: startTime,
        availableUntil: endTime,
      }));
    }

    for (const c of courtConfigs) {
      if (c.availableUntil <= c.availableFrom) {
        throw new ValidationError(
          `Court "${c.name}" availableUntil must be after availableFrom`,
        );
      }
    }

    const created = await db.transaction(async (tx) => {
      const [session] = await tx
        .insert(sessions)
        .values({
          name,
          sessionDate: input.sessionDate,
          startTime,
          endTime,
          venue,
          ticketPrice,
          maxCapacity,
          targetMatchesPerPlayer,
          status: input.status ?? "draft",
          createdBy: actor.id,
        })
        .returning();

      await tx.insert(sessionHosts).values([
        {
          sessionId: session.id,
          userId: mainHostId,
          hostRole: "main_host",
          canManagePlayers: true,
          canManageCourts: true,
          canManageRotations: true,
          canRecordResults: true,
          canManagePayments: true,
        },
        ...subHosts.map((sh) => ({
          sessionId: session.id,
          userId: sh.userId,
          hostRole: "sub_host" as const,
          canManagePlayers: sh.canManagePlayers ?? false,
          canManageCourts: sh.canManageCourts ?? false,
          canManageRotations: sh.canManageRotations ?? false,
          canRecordResults: sh.canRecordResults ?? false,
          canManagePayments: sh.canManagePayments ?? false,
        })),
      ]);

      for (let i = 0; i < courtConfigs.length; i++) {
        const cfg = courtConfigs[i];
        const [court] = await tx
          .insert(courts)
          .values({
            sessionId: session.id,
            name: cfg.name.trim(),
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

      await tx.insert(sessionQueues).values(
        Array.from({ length: 6 }, (_, idx) => ({
          sessionId: session.id,
          queueNumber: idx + 1,
          slots: [null, null, null, null] as [null, null, null, null],
        })),
      );

      return session;
    });

    await auditService.record({
      sessionId: created.id,
      actorUserId: actor.id,
      entityType: "session",
      entityId: created.id,
      action: "session.created",
      afterData: {
        name: created.name,
        status: created.status,
        ticketPrice: created.ticketPrice,
        templateId: template?.id ?? null,
      },
    });

    return sessionRepo.getDetail(created.id);
  },

  async updateSession(
    actor: SafeUser,
    sessionId: string,
    input: UpdateSessionInput,
  ) {
    const { session: existing } = await requireSessionPermission(
      actor,
      sessionId,
      "manageSession",
      { requireWritable: true },
    );

    const nextStart = input.startTime ?? existing.startTime;
    const nextEnd = input.endTime ?? existing.endTime;
    if (nextEnd <= nextStart) {
      throw new ValidationError("Session endTime must be after startTime");
    }

    const [updated] = await db
      .update(sessions)
      .set({
        ...(input.name !== undefined ? { name: input.name.trim() } : {}),
        ...(input.sessionDate !== undefined
          ? { sessionDate: input.sessionDate }
          : {}),
        ...(input.startTime !== undefined ? { startTime: input.startTime } : {}),
        ...(input.endTime !== undefined ? { endTime: input.endTime } : {}),
        ...(input.venue !== undefined ? { venue: input.venue.trim() } : {}),
        ...(input.ticketPrice !== undefined
          ? { ticketPrice: input.ticketPrice }
          : {}),
        ...(input.maxCapacity !== undefined
          ? { maxCapacity: input.maxCapacity }
          : {}),
        ...(input.targetMatchesPerPlayer !== undefined
          ? { targetMatchesPerPlayer: input.targetMatchesPerPlayer }
          : {}),
        version: sql`${sessions.version} + 1`,
        updatedAt: new Date(),
      })
      .where(
        and(eq(sessions.id, sessionId), eq(sessions.version, input.version)),
      )
      .returning();

    if (!updated) {
      const latest = await sessionRepo.findById(sessionId);
      throw new ConflictError(
        "Session was updated by another host. Reload latest data and retry.",
        { latest },
      );
    }

    await auditService.record({
      sessionId,
      actorUserId: actor.id,
      entityType: "session",
      entityId: sessionId,
      action: "session.updated",
      beforeData: {
        name: existing.name,
        ticketPrice: existing.ticketPrice,
        version: existing.version,
      },
      afterData: {
        name: updated.name,
        ticketPrice: updated.ticketPrice,
        version: updated.version,
      },
    });

    return updated;
  },

  async transitionStatus(
    actor: SafeUser,
    sessionId: string,
    nextStatus: "draft" | "open" | "in_progress",
    version: number,
  ) {
    const { session: existing } = await requireSessionPermission(
      actor,
      sessionId,
      "manageSession",
      { requireWritable: true },
    );

    const allowed: Record<string, string[]> = {
      draft: ["open", "in_progress"],
      open: ["draft", "in_progress"],
      in_progress: ["open"],
    };

    if (!allowed[existing.status]?.includes(nextStatus)) {
      throw new ValidationError(
        `Cannot transition session from "${existing.status}" to "${nextStatus}"`,
      );
    }

    if (nextStatus === "draft") {
      const matchCount = await sessionRepo.countMatches(sessionId);
      if (matchCount > 0) {
        throw new ValidationError(
          "Cannot revert session to draft once matches exist",
        );
      }
    }

    const [updated] = await db
      .update(sessions)
      .set({
        status: nextStatus,
        version: sql`${sessions.version} + 1`,
        updatedAt: new Date(),
      })
      .where(and(eq(sessions.id, sessionId), eq(sessions.version, version)))
      .returning();

    if (!updated) {
      const latest = await sessionRepo.findById(sessionId);
      throw new ConflictError(
        "Session status was changed concurrently. Reload latest data.",
        { latest },
      );
    }

    await auditService.record({
      sessionId,
      actorUserId: actor.id,
      entityType: "session",
      entityId: sessionId,
      action: "session.status_changed",
      beforeData: { status: existing.status },
      afterData: { status: updated.status },
    });

    return updated;
  },

  async replaceHosts(
    actor: SafeUser,
    sessionId: string,
    input: {
      mainHostId: string;
      subHosts: SubHostInput[];
    },
  ) {
    await requireSessionPermission(actor, sessionId, "manageSession", {
      requireWritable: true,
    });

    const filteredSubs = input.subHosts.filter(
      (sh) => sh.userId !== input.mainHostId,
    );
    const seen = new Set<string>([input.mainHostId]);
    for (const sh of filteredSubs) {
      if (seen.has(sh.userId)) {
        throw new ValidationError("Duplicate host user ID in host list");
      }
      seen.add(sh.userId);
    }

    const allIds = Array.from(seen);
    const foundUsers = await db
      .select({ id: users.id, isActive: users.isActive })
      .from(users)
      .where(inArray(users.id, allIds));
    const activeIds = new Set(
      foundUsers.filter((u) => u.isActive).map((u) => u.id),
    );
    for (const id of allIds) {
      if (!activeIds.has(id)) {
        throw new ValidationError(`User ${id} is missing or inactive`);
      }
    }

    await db.transaction(async (tx) => {
      await tx.delete(sessionHosts).where(eq(sessionHosts.sessionId, sessionId));
      await tx.insert(sessionHosts).values([
        {
          sessionId,
          userId: input.mainHostId,
          hostRole: "main_host",
          canManagePlayers: true,
          canManageCourts: true,
          canManageRotations: true,
          canRecordResults: true,
          canManagePayments: true,
        },
        ...filteredSubs.map((sh) => ({
          sessionId,
          userId: sh.userId,
          hostRole: "sub_host" as const,
          canManagePlayers: sh.canManagePlayers ?? false,
          canManageCourts: sh.canManageCourts ?? false,
          canManageRotations: sh.canManageRotations ?? false,
          canRecordResults: sh.canRecordResults ?? false,
          canManagePayments: sh.canManagePayments ?? false,
        })),
      ]);
      await tx
        .update(sessions)
        .set({
          version: sql`${sessions.version} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(sessions.id, sessionId));
    });

    await auditService.record({
      sessionId,
      actorUserId: actor.id,
      entityType: "session_hosts",
      entityId: sessionId,
      action: "session.hosts_updated",
      afterData: {
        mainHostId: input.mainHostId,
        subHostCount: filteredSubs.length,
      },
    });

    return sessionRepo.getDetail(sessionId);
  },

  async listParticipants(actor: SafeUser, sessionId: string) {
    await requireSessionPermission(actor, sessionId, "view");
    return sessionRepo.listParticipants(sessionId);
  },

  async registerParticipant(
    actor: SafeUser,
    sessionId: string,
    input: {
      playerId: string;
      registrationStatus?: "registered" | "walk_in";
      ticketPriceOverride?: number | null;
    },
  ) {
    const { session } = await requireSessionPermission(
      actor,
      sessionId,
      "canManagePlayers",
      { requireWritable: true },
    );

    const [player] = await db
      .select()
      .from(players)
      .where(eq(players.id, input.playerId))
      .limit(1);
    if (!player) {
      throw new NotFoundError("Player not found");
    }

    const existingRows = await db
      .select()
      .from(sessionParticipants)
      .where(eq(sessionParticipants.sessionId, sessionId));

    const activeCount = existingRows.filter(
      (r) => r.registrationStatus !== "removed",
    ).length;
    const existingForPlayer = existingRows.find(
      (r) => r.playerId === input.playerId,
    );

    if (
      existingForPlayer &&
      existingForPlayer.registrationStatus !== "removed"
    ) {
      throw new ConflictError("Player is already registered in this session");
    }

    if (activeCount >= session.maxCapacity) {
      throw new ValidationError(
        `Session is at maximum capacity (${activeCount}/${session.maxCapacity})`,
      );
    }

    const regStatus = input.registrationStatus ?? "registered";
    const isExemptByMembership =
      player.isMember && input.ticketPriceOverride === undefined;
    const amountDue = isExemptByMembership
      ? 0
      : (input.ticketPriceOverride ?? session.ticketPrice);
    const exemptReason = isExemptByMembership ? "membership" : null;

    const participant = await db.transaction(async (tx) => {
      if (existingForPlayer) {
        const [reactivated] = await tx
          .update(sessionParticipants)
          .set({
            registrationStatus: regStatus,
            attendanceStatus:
              regStatus === "walk_in" ? "checked_in" : "pending",
            checkedInAt: regStatus === "walk_in" ? new Date() : null,
            ticketPriceOverride: input.ticketPriceOverride ?? null,
            version: existingForPlayer.version + 1,
            updatedAt: new Date(),
          })
          .where(eq(sessionParticipants.id, existingForPlayer.id))
          .returning();

        await tx
          .update(payments)
          .set({
            amountDue,
            isExempt: isExemptByMembership,
            exemptReason,
            updatedAt: new Date(),
          })
          .where(eq(payments.sessionParticipantId, reactivated.id));

        return reactivated;
      }

      const [created] = await tx
        .insert(sessionParticipants)
        .values({
          sessionId,
          playerId: input.playerId,
          registrationStatus: regStatus,
          attendanceStatus: regStatus === "walk_in" ? "checked_in" : "pending",
          checkedInAt: regStatus === "walk_in" ? new Date() : null,
          ticketPriceOverride: input.ticketPriceOverride ?? null,
        })
        .returning();

      await tx.insert(payments).values({
        sessionParticipantId: created.id,
        amountDue,
        amountPaid: 0,
        status: "unpaid",
        verificationStatus: "unverified",
        isExempt: isExemptByMembership,
        exemptReason,
      });

      return created;
    });

    await auditService.record({
      sessionId,
      actorUserId: actor.id,
      entityType: "session_participant",
      entityId: participant.id,
      action: "participant.registered",
      afterData: {
        playerId: input.playerId,
        registrationStatus: regStatus,
        amountDue,
      },
    });

    return participant;
  },

  async updateParticipant(
    actor: SafeUser,
    sessionId: string,
    participantId: string,
    input: {
      version: number;
      attendanceStatus?: "pending" | "checked_in" | "absent";
      pausedForRotation?: boolean;
      ticketPriceOverride?: number | null;
    },
  ) {
    const { session } = await requireSessionPermission(
      actor,
      sessionId,
      "canManagePlayers",
      { requireWritable: true },
    );

    const [existing] = await db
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

    if (!existing) {
      throw new NotFoundError("Session participant not found");
    }

    const now = new Date();
    const nextAttendance = input.attendanceStatus ?? existing.attendanceStatus;
    const nextCheckedInAt =
      input.attendanceStatus === undefined
        ? existing.checkedInAt
        : input.attendanceStatus === "checked_in"
          ? (existing.checkedInAt ?? now)
          : null;

    const updated = await db.transaction(async (tx) => {
      const [row] = await tx
        .update(sessionParticipants)
        .set({
          ...(input.attendanceStatus !== undefined
            ? {
                attendanceStatus: nextAttendance,
                checkedInAt: nextCheckedInAt,
              }
            : {}),
          ...(input.pausedForRotation !== undefined
            ? { pausedForRotation: input.pausedForRotation }
            : {}),
          ...(input.ticketPriceOverride !== undefined
            ? { ticketPriceOverride: input.ticketPriceOverride }
            : {}),
          version: sql`${sessionParticipants.version} + 1`,
          updatedAt: now,
        })
        .where(
          and(
            eq(sessionParticipants.id, participantId),
            eq(sessionParticipants.sessionId, sessionId),
            eq(sessionParticipants.version, input.version),
          ),
        )
        .returning();

      if (!row) {
        return null;
      }

      if (input.ticketPriceOverride !== undefined) {
        const nextAmountDue = input.ticketPriceOverride ?? session.ticketPrice;
        await tx
          .update(payments)
          .set({
            amountDue: nextAmountDue,
            updatedAt: now,
          })
          .where(
            and(
              eq(payments.sessionParticipantId, participantId),
              eq(payments.status, "unpaid"),
            ),
          );
      }

      await tx
        .update(sessions)
        .set({
          version: sql`${sessions.version} + 1`,
          updatedAt: now,
        })
        .where(eq(sessions.id, sessionId));

      return row;
    });

    if (!updated) {
      const [latest] = await db
        .select()
        .from(sessionParticipants)
        .where(eq(sessionParticipants.id, participantId))
        .limit(1);
      throw new ConflictError(
        "Participant was modified by another host. Reload latest data and retry.",
        { latest },
      );
    }

    await auditService.record({
      sessionId,
      actorUserId: actor.id,
      entityType: "session_participant",
      entityId: participantId,
      action: "participant.attendance_updated",
      beforeData: {
        attendanceStatus: existing.attendanceStatus,
        pausedForRotation: existing.pausedForRotation,
        ticketPriceOverride: existing.ticketPriceOverride,
      },
      afterData: {
        attendanceStatus: updated.attendanceStatus,
        pausedForRotation: updated.pausedForRotation,
        ticketPriceOverride: updated.ticketPriceOverride,
      },
    });

    return updated;
  },

  async removeParticipant(
    actor: SafeUser,
    sessionId: string,
    participantId: string,
  ) {
    await requireSessionPermission(actor, sessionId, "canManagePlayers", {
      requireWritable: true,
    });

    const [existing] = await db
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

    if (!existing) {
      throw new NotFoundError("Session participant not found");
    }

    const now = new Date();
    await db.transaction(async (tx) => {
      await tx
        .update(sessionParticipants)
        .set({
          registrationStatus: "removed",
          pausedForRotation: true,
          version: sql`${sessionParticipants.version} + 1`,
          updatedAt: now,
        })
        .where(eq(sessionParticipants.id, participantId));

      await tx
        .update(sessions)
        .set({
          version: sql`${sessions.version} + 1`,
          updatedAt: now,
        })
        .where(eq(sessions.id, sessionId));
    });

    await auditService.record({
      sessionId,
      actorUserId: actor.id,
      entityType: "session_participant",
      entityId: participantId,
      action: "participant.removed",
      beforeData: {
        playerId: existing.playerId,
        registrationStatus: existing.registrationStatus,
      },
    });

    return { removed: true, participantId };
  },
};
