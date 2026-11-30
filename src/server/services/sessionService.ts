import { and, eq, inArray, ne, sql } from "drizzle-orm";
import { requireSessionPermission } from "../auth/guards";
import { db } from "../db";
import {
  courtAvailability,
  courts,
  matches,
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
      playerId?: string;
      newPlayer?: {
        fullName: string;
        sex?: "male" | "female" | "other" | null;
        skillTier?: "green" | "red" | "orange";
        phone?: string | null;
        isMember?: boolean;
        notes?: string | null;
      };
      registrationStatus?: "registered" | "walk_in";
      ticketPriceOverride?: number | null;
      autoExpandCapacity?: boolean;
    },
  ) {
    const { session } = await requireSessionPermission(
      actor,
      sessionId,
      "canManagePlayers",
      { requireWritable: true },
    );

    let existingPlayerRow: typeof players.$inferSelect | null = null;
    if (!input.newPlayer) {
      if (!input.playerId) {
        throw new ValidationError("Either playerId or newPlayer is required");
      }
      const [found] = await db
        .select()
        .from(players)
        .where(eq(players.id, input.playerId))
        .limit(1);
      if (!found) {
        throw new NotFoundError("Player not found");
      }
      existingPlayerRow = found;
    } else if (!input.newPlayer.fullName.trim()) {
      throw new ValidationError("Player full name is required");
    }

    const existingRows = await db
      .select()
      .from(sessionParticipants)
      .where(eq(sessionParticipants.sessionId, sessionId));

    const activeCount = existingRows.filter(
      (r) => r.registrationStatus !== "removed",
    ).length;
    const existingForPlayer = existingPlayerRow
      ? existingRows.find((r) => r.playerId === existingPlayerRow.id)
      : undefined;

    if (
      existingForPlayer &&
      existingForPlayer.registrationStatus !== "removed"
    ) {
      throw new ConflictError("Player is already registered in this session");
    }

    const needsCapacityBump = activeCount >= session.maxCapacity;
    if (needsCapacityBump && !input.autoExpandCapacity) {
      throw new ValidationError(
        `Session is at maximum capacity (${activeCount}/${session.maxCapacity})`,
      );
    }

    const regStatus = input.registrationStatus ?? "registered";

    const { participant, resolvedPlayerId, amountDue } = await db.transaction(
      async (tx) => {
        let playerRow = existingPlayerRow;
        if (!playerRow && input.newPlayer) {
          const [createdPlayer] = await tx
            .insert(players)
            .values({
              fullName: input.newPlayer.fullName.trim(),
              phone: input.newPlayer.phone?.trim() || null,
              sex: input.newPlayer.sex ?? null,
              skillTier: input.newPlayer.skillTier ?? "red",
              isMember: input.newPlayer.isMember ?? false,
              notes: input.newPlayer.notes?.trim() || null,
            })
            .returning();
          playerRow = createdPlayer;
        }

        if (!playerRow) {
          throw new ValidationError("Failed to resolve player");
        }

        const isExemptByMembership =
          playerRow.isMember &&
          (input.ticketPriceOverride === undefined ||
            input.ticketPriceOverride === null);
        const computedDue = isExemptByMembership
          ? 0
          : (input.ticketPriceOverride ?? session.ticketPrice);
        const exemptReason = isExemptByMembership ? "membership" : null;

        if (needsCapacityBump && input.autoExpandCapacity) {
          await tx
            .update(sessions)
            .set({
              maxCapacity: activeCount + 1,
              version: sql`${sessions.version} + 1`,
              updatedAt: new Date(),
            })
            .where(eq(sessions.id, sessionId));
        }

        if (existingForPlayer) {
          const [reactivated] = await tx
            .update(sessionParticipants)
            .set({
              registrationStatus: regStatus,
              attendanceStatus:
                regStatus === "walk_in" ? "checked_in" : "pending",
              checkedInAt: regStatus === "walk_in" ? new Date() : null,
              pausedForRotation: false,
              ticketPriceOverride: input.ticketPriceOverride ?? null,
              version: existingForPlayer.version + 1,
              updatedAt: new Date(),
            })
            .where(eq(sessionParticipants.id, existingForPlayer.id))
            .returning();

          await tx
            .update(payments)
            .set({
              amountDue: computedDue,
              isExempt: isExemptByMembership,
              exemptReason,
              updatedAt: new Date(),
            })
            .where(eq(payments.sessionParticipantId, reactivated.id));

          return {
            participant: reactivated,
            resolvedPlayerId: playerRow.id,
            amountDue: computedDue,
          };
        }

        const [created] = await tx
          .insert(sessionParticipants)
          .values({
            sessionId,
            playerId: playerRow.id,
            registrationStatus: regStatus,
            attendanceStatus:
              regStatus === "walk_in" ? "checked_in" : "pending",
            checkedInAt: regStatus === "walk_in" ? new Date() : null,
            ticketPriceOverride: input.ticketPriceOverride ?? null,
          })
          .returning();

        await tx.insert(payments).values({
          sessionParticipantId: created.id,
          amountDue: computedDue,
          amountPaid: 0,
          status: "unpaid",
          verificationStatus: "unverified",
          isExempt: isExemptByMembership,
          exemptReason,
        });

        return {
          participant: created,
          resolvedPlayerId: playerRow.id,
          amountDue: computedDue,
        };
      },
    );

    await auditService.record({
      sessionId,
      actorUserId: actor.id,
      entityType: "session_participant",
      entityId: participant.id,
      action: "participant.registered",
      afterData: {
        playerId: resolvedPlayerId,
        registrationStatus: regStatus,
        amountDue,
        createdInlinePlayer: Boolean(input.newPlayer),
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

  async previewMergeSession(
    actor: SafeUser,
    targetSessionId: string,
    sourceSessionId: string,
  ) {
    if (targetSessionId === sourceSessionId) {
      throw new ValidationError("Cannot merge a session into itself");
    }

    const { session: target } = await requireSessionPermission(
      actor,
      targetSessionId,
      "manageSession",
      { requireWritable: true },
    );
    const { session: source } = await requireSessionPermission(
      actor,
      sourceSessionId,
      "view",
      { requireWritable: false },
    );

    const [targetActiveRows, sourceRows, sourceInProgressMatches] =
      await Promise.all([
        db
          .select({ playerId: sessionParticipants.playerId })
          .from(sessionParticipants)
          .where(
            and(
              eq(sessionParticipants.sessionId, targetSessionId),
              ne(sessionParticipants.registrationStatus, "removed"),
            ),
          ),
        db
          .select({
            playerId: sessionParticipants.playerId,
            attendanceStatus: sessionParticipants.attendanceStatus,
            fullName: players.fullName,
            sex: players.sex,
            skillTier: players.skillTier,
            isMember: players.isMember,
          })
          .from(sessionParticipants)
          .innerJoin(players, eq(sessionParticipants.playerId, players.id))
          .where(
            and(
              eq(sessionParticipants.sessionId, sourceSessionId),
              ne(sessionParticipants.registrationStatus, "removed"),
            ),
          ),
        db
          .select({ id: matches.id })
          .from(matches)
          .where(
            and(
              eq(matches.sessionId, sourceSessionId),
              eq(matches.status, "in_progress"),
            ),
          ),
      ]);

    const targetPlayerIds = new Set(targetActiveRows.map((r) => r.playerId));
    const newPlayers = sourceRows.filter(
      (r) => !targetPlayerIds.has(r.playerId),
    );
    const overlapPlayersCount = sourceRows.length - newPlayers.length;
    const incomingCheckedInCount = sourceRows.filter(
      (r) => r.attendanceStatus === "checked_in",
    ).length;

    const projectedTotalPlayers = targetActiveRows.length + newPlayers.length;
    const projectedMaxCapacity = Math.max(
      target.maxCapacity,
      projectedTotalPlayers,
    );
    const projectedEndTime =
      source.endTime > target.endTime ? source.endTime : target.endTime;

    return {
      sourceSession: {
        id: source.id,
        name: source.name,
        sessionDate: source.sessionDate,
        startTime: source.startTime,
        endTime: source.endTime,
        ticketPrice: source.ticketPrice,
        status: source.status,
        reclubMeetCode: source.reclubMeetCode,
      },
      targetSession: {
        id: target.id,
        name: target.name,
        endTime: target.endTime,
        maxCapacity: target.maxCapacity,
        activeCount: targetActiveRows.length,
      },
      newPlayersCount: newPlayers.length,
      overlapPlayersCount,
      incomingCheckedInCount,
      sourceInProgressMatchesCount: sourceInProgressMatches.length,
      projectedTotalPlayers,
      projectedMaxCapacity,
      projectedEndTime,
      newPlayersPreview: newPlayers,
    };
  },

  async mergeSessionInto(
    actor: SafeUser,
    targetSessionId: string,
    input: {
      sourceSessionId: string;
      closeSourceSession?: boolean;
      extendSchedule?: boolean;
      checkInAllIncoming?: boolean;
    },
  ) {
    if (targetSessionId === input.sourceSessionId) {
      throw new ValidationError("Cannot merge a session into itself");
    }

    const closeSource = input.closeSourceSession !== false;
    const extendSchedule = input.extendSchedule !== false;
    const checkInAllIncoming = Boolean(input.checkInAllIncoming);

    const { session: target } = await requireSessionPermission(
      actor,
      targetSessionId,
      "manageSession",
      { requireWritable: true },
    );
    const { session: source } = await requireSessionPermission(
      actor,
      input.sourceSessionId,
      closeSource ? "manageSession" : "view",
      { requireWritable: closeSource },
    );

    if (closeSource) {
      const liveSourceMatches = await db
        .select({ id: matches.id })
        .from(matches)
        .where(
          and(
            eq(matches.sessionId, input.sourceSessionId),
            eq(matches.status, "in_progress"),
          ),
        );
      if (liveSourceMatches.length > 0) {
        throw new ValidationError(
          "Finish or cancel active matches in the source session before closing it, or uncheck 'Close source session'.",
        );
      }
    }

    const now = new Date();

    const summary = await db.transaction(async (tx) => {
      const [sourceRows, targetAllRows, targetCourts] = await Promise.all([
        tx
          .select({
            participant: sessionParticipants,
            player: players,
            payment: payments,
          })
          .from(sessionParticipants)
          .innerJoin(players, eq(sessionParticipants.playerId, players.id))
          .leftJoin(
            payments,
            eq(payments.sessionParticipantId, sessionParticipants.id),
          )
          .where(
            and(
              eq(sessionParticipants.sessionId, input.sourceSessionId),
              ne(sessionParticipants.registrationStatus, "removed"),
            ),
          ),
        tx
          .select()
          .from(sessionParticipants)
          .where(eq(sessionParticipants.sessionId, targetSessionId)),
        tx
          .select({ id: courts.id })
          .from(courts)
          .where(eq(courts.sessionId, targetSessionId)),
      ]);

      const targetByPlayerId = new Map(
        targetAllRows.map((row) => [row.playerId, row]),
      );
      const targetActiveCount = targetAllRows.filter(
        (r) => r.registrationStatus !== "removed",
      ).length;

      let addedCount = 0;
      let overlapCount = 0;
      let promotedCheckInCount = 0;

      for (const src of sourceRows) {
        const sp = src.participant;
        const targetExisting = targetByPlayerId.get(sp.playerId);
        const wantCheckedIn =
          checkInAllIncoming || sp.attendanceStatus === "checked_in";

        if (targetExisting && targetExisting.registrationStatus !== "removed") {
          overlapCount++;
          if (
            wantCheckedIn &&
            targetExisting.attendanceStatus === "pending"
          ) {
            await tx
              .update(sessionParticipants)
              .set({
                attendanceStatus: "checked_in",
                checkedInAt: sp.checkedInAt ?? now,
                version: targetExisting.version + 1,
                updatedAt: now,
              })
              .where(eq(sessionParticipants.id, targetExisting.id));
            promotedCheckInCount++;
          }
          continue;
        }

        addedCount++;
        const nextAttendance = checkInAllIncoming
          ? "checked_in"
          : sp.attendanceStatus;
        const nextCheckedInAt =
          nextAttendance === "checked_in" ? (sp.checkedInAt ?? now) : null;

        const priceOverride =
          sp.ticketPriceOverride !== null
            ? sp.ticketPriceOverride
            : source.ticketPrice !== target.ticketPrice
              ? source.ticketPrice
              : null;

        const isExempt = src.payment?.isExempt ?? src.player.isMember;
        const exemptReason =
          src.payment?.exemptReason ??
          (src.player.isMember ? "membership" : null);
        const amountDue = isExempt
          ? 0
          : (src.payment?.amountDue ?? priceOverride ?? target.ticketPrice);
        const amountPaid = src.payment?.amountPaid ?? 0;
        const payStatus = src.payment?.status ?? "unpaid";
        const payMethod = src.payment?.paymentMethod ?? null;
        const verifyStatus = src.payment?.verificationStatus ?? "unverified";

        if (targetExisting) {
          const [reactivated] = await tx
            .update(sessionParticipants)
            .set({
              registrationStatus: sp.registrationStatus,
              attendanceStatus: nextAttendance,
              checkedInAt: nextCheckedInAt,
              pausedForRotation: sp.pausedForRotation,
              ticketPriceOverride: priceOverride,
              version: targetExisting.version + 1,
              updatedAt: now,
            })
            .where(eq(sessionParticipants.id, targetExisting.id))
            .returning();

          await tx
            .update(payments)
            .set({
              amountDue,
              amountPaid,
              status: payStatus,
              paymentMethod: payMethod,
              verificationStatus: verifyStatus,
              isExempt,
              exemptReason,
              updatedAt: now,
            })
            .where(eq(payments.sessionParticipantId, reactivated.id));
        } else {
          const [created] = await tx
            .insert(sessionParticipants)
            .values({
              sessionId: targetSessionId,
              playerId: sp.playerId,
              registrationStatus: sp.registrationStatus,
              attendanceStatus: nextAttendance,
              checkedInAt: nextCheckedInAt,
              pausedForRotation: sp.pausedForRotation,
              ticketPriceOverride: priceOverride,
            })
            .returning();

          await tx.insert(payments).values({
            sessionParticipantId: created.id,
            amountDue,
            amountPaid,
            status: payStatus,
            paymentMethod: payMethod,
            verificationStatus: verifyStatus,
            isExempt,
            exemptReason,
          });
        }
      }

      const newActiveTotal = targetActiveCount + addedCount;
      const nextMaxCapacity = Math.max(target.maxCapacity, newActiveTotal);
      const nextEndTime =
        extendSchedule && source.endTime > target.endTime
          ? source.endTime
          : target.endTime;

      await tx
        .update(sessions)
        .set({
          maxCapacity: nextMaxCapacity,
          endTime: nextEndTime,
          version: sql`${sessions.version} + 1`,
          updatedAt: now,
        })
        .where(eq(sessions.id, targetSessionId));

      if (nextEndTime > target.endTime && targetCourts.length > 0) {
        await tx
          .update(courtAvailability)
          .set({ availableUntil: nextEndTime })
          .where(
            and(
              inArray(
                courtAvailability.courtId,
                targetCourts.map((c) => c.id),
              ),
              eq(courtAvailability.availableUntil, target.endTime),
            ),
          );
      }

      const shouldCloseSource = closeSource && source.status !== "closed";
      if (shouldCloseSource) {
        await tx
          .update(sessions)
          .set({
            status: "closed",
            closedAt: now,
            closedBy: actor.id,
            version: sql`${sessions.version} + 1`,
            updatedAt: now,
          })
          .where(eq(sessions.id, source.id));
      }

      return {
        addedCount,
        overlapCount,
        promotedCheckInCount,
        closedSource: shouldCloseSource,
        targetEndTime: nextEndTime,
        targetMaxCapacity: nextMaxCapacity,
      };
    });

    await auditService.record({
      sessionId: targetSessionId,
      actorUserId: actor.id,
      entityType: "session",
      entityId: targetSessionId,
      action: "session.merged",
      afterData: {
        sourceSessionId: input.sourceSessionId,
        sourceName: source.name,
        ...summary,
      },
    });

    if (summary.closedSource) {
      await auditService.record({
        sessionId: input.sourceSessionId,
        actorUserId: actor.id,
        entityType: "session",
        entityId: input.sourceSessionId,
        action: "session.merged_into",
        afterData: {
          targetSessionId,
          targetName: target.name,
        },
      });
    }

    return summary;
  },
};
