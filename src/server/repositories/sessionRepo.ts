import { and, asc, count, desc, eq, inArray, ne } from "drizzle-orm";
import { db } from "../db";
import {
  courtAvailability,
  courts,
  matches,
  payments,
  players,
  sessionHosts,
  sessionParticipants,
  sessions,
  users,
  type SessionHostRow,
  type SessionRow,
} from "../db/schema";
import { playerRepo } from "./playerRepo";

export type SessionStatusValue = "draft" | "open" | "in_progress" | "closed";

export const sessionRepo = {
  async findById(id: string): Promise<SessionRow | null> {
    const [row] = await db
      .select()
      .from(sessions)
      .where(eq(sessions.id, id))
      .limit(1);
    return row ?? null;
  },

  async findByReclubMeetCode(code: string): Promise<SessionRow | null> {
    const normalized = code.trim().toUpperCase();
    if (!normalized) return null;
    const [row] = await db
      .select()
      .from(sessions)
      .where(eq(sessions.reclubMeetCode, normalized))
      .limit(1);
    return row ?? null;
  },

  async findByReclubMeetCodes(codes: string[]): Promise<SessionRow[]> {
    const normalized = Array.from(
      new Set(codes.map((c) => c.trim().toUpperCase()).filter(Boolean)),
    );
    if (normalized.length === 0) return [];
    return db
      .select()
      .from(sessions)
      .where(inArray(sessions.reclubMeetCode, normalized));
  },

  async findHostAssignment(
    sessionId: string,
    userId: string,
  ): Promise<SessionHostRow | null> {
    const [row] = await db
      .select()
      .from(sessionHosts)
      .where(
        and(
          eq(sessionHosts.sessionId, sessionId),
          eq(sessionHosts.userId, userId),
        ),
      )
      .limit(1);
    return row ?? null;
  },

  async listByStatuses(
    statuses: SessionStatusValue[],
    limit = 10,
  ): Promise<SessionRow[]> {
    return db
      .select()
      .from(sessions)
      .where(inArray(sessions.status, statuses))
      .orderBy(desc(sessions.sessionDate), desc(sessions.startTime))
      .limit(limit);
  },

  async listWithCounts(options?: { status?: SessionStatusValue }) {
    const rows = await db
      .select()
      .from(sessions)
      .where(options?.status ? eq(sessions.status, options.status) : undefined)
      .orderBy(desc(sessions.sessionDate), desc(sessions.startTime));

    if (rows.length === 0) return [];

    const sessionIds = rows.map((r) => r.id);

    const [participantCounts, courtCounts, hostRows] = await Promise.all([
      db
        .select({
          sessionId: sessionParticipants.sessionId,
          total: count(),
        })
        .from(sessionParticipants)
        .where(
          and(
            inArray(sessionParticipants.sessionId, sessionIds),
            ne(sessionParticipants.registrationStatus, "removed"),
          ),
        )
        .groupBy(sessionParticipants.sessionId),
      db
        .select({
          sessionId: courts.sessionId,
          total: count(),
        })
        .from(courts)
        .where(inArray(courts.sessionId, sessionIds))
        .groupBy(courts.sessionId),
      db
        .select({
          sessionId: sessionHosts.sessionId,
          hostRole: sessionHosts.hostRole,
          fullName: users.fullName,
        })
        .from(sessionHosts)
        .innerJoin(users, eq(sessionHosts.userId, users.id))
        .where(inArray(sessionHosts.sessionId, sessionIds)),
    ]);

    const pMap = new Map(
      participantCounts.map((c) => [c.sessionId, Number(c.total)]),
    );
    const cMap = new Map(courtCounts.map((c) => [c.sessionId, Number(c.total)]));
    const mainHostMap = new Map(
      hostRows
        .filter((h) => h.hostRole === "main_host")
        .map((h) => [h.sessionId, h.fullName]),
    );

    return rows.map((s) => ({
      ...s,
      participantCount: pMap.get(s.id) ?? 0,
      courtCount: cMap.get(s.id) ?? 0,
      mainHostName: mainHostMap.get(s.id) ?? null,
    }));
  },

  async getDetail(sessionId: string) {
    const session = await this.findById(sessionId);
    if (!session) return null;

    const [hosts, courtRows, availabilityRows, participantCountRow] =
      await Promise.all([
        db
          .select({
            id: sessionHosts.id,
            sessionId: sessionHosts.sessionId,
            userId: sessionHosts.userId,
            hostRole: sessionHosts.hostRole,
            canManagePlayers: sessionHosts.canManagePlayers,
            canManageCourts: sessionHosts.canManageCourts,
            canManageRotations: sessionHosts.canManageRotations,
            canRecordResults: sessionHosts.canRecordResults,
            canManagePayments: sessionHosts.canManagePayments,
            fullName: users.fullName,
            email: users.email,
          })
          .from(sessionHosts)
          .innerJoin(users, eq(sessionHosts.userId, users.id))
          .where(eq(sessionHosts.sessionId, sessionId))
          .orderBy(asc(sessionHosts.hostRole), asc(users.fullName)),
        db
          .select()
          .from(courts)
          .where(eq(courts.sessionId, sessionId))
          .orderBy(asc(courts.sortOrder), asc(courts.name)),
        db
          .select({
            id: courtAvailability.id,
            courtId: courtAvailability.courtId,
            availableFrom: courtAvailability.availableFrom,
            availableUntil: courtAvailability.availableUntil,
          })
          .from(courtAvailability)
          .innerJoin(courts, eq(courtAvailability.courtId, courts.id))
          .where(eq(courts.sessionId, sessionId))
          .orderBy(asc(courtAvailability.availableFrom)),
        db
          .select({ total: count() })
          .from(sessionParticipants)
          .where(
            and(
              eq(sessionParticipants.sessionId, sessionId),
              ne(sessionParticipants.registrationStatus, "removed"),
            ),
          ),
      ]);

    const availByCourt = new Map<
      string,
      Array<{ id: string; availableFrom: string; availableUntil: string }>
    >();
    for (const av of availabilityRows) {
      const list = availByCourt.get(av.courtId) ?? [];
      list.push({
        id: av.id,
        availableFrom: av.availableFrom,
        availableUntil: av.availableUntil,
      });
      availByCourt.set(av.courtId, list);
    }

    return {
      session,
      hosts,
      courts: courtRows.map((c) => ({
        ...c,
        availability: availByCourt.get(c.id) ?? [],
      })),
      participantCount: Number(participantCountRow[0]?.total ?? 0),
    };
  },

  async countMatches(sessionId: string): Promise<number> {
    const [row] = await db
      .select({ total: count() })
      .from(matches)
      .where(eq(matches.sessionId, sessionId));
    return Number(row?.total ?? 0);
  },

  async listParticipants(sessionId: string) {
    const rows = await db
      .select({
        id: sessionParticipants.id,
        sessionId: sessionParticipants.sessionId,
        playerId: sessionParticipants.playerId,
        registrationStatus: sessionParticipants.registrationStatus,
        attendanceStatus: sessionParticipants.attendanceStatus,
        checkedInAt: sessionParticipants.checkedInAt,
        pausedForRotation: sessionParticipants.pausedForRotation,
        ticketPriceOverride: sessionParticipants.ticketPriceOverride,
        version: sessionParticipants.version,
        createdAt: sessionParticipants.createdAt,
        player: {
          id: players.id,
          fullName: players.fullName,
          reclubId: players.reclubId,
          phone: players.phone,
          sex: players.sex,
          skillTier: players.skillTier,
          avatarUrl: players.avatarUrl,
          isMember: players.isMember,
        },
        payment: {
          id: payments.id,
          amountDue: payments.amountDue,
          amountPaid: payments.amountPaid,
          status: payments.status,
          paymentMethod: payments.paymentMethod,
          verificationStatus: payments.verificationStatus,
          isExempt: payments.isExempt,
          exemptReason: payments.exemptReason,
        },
      })
      .from(sessionParticipants)
      .innerJoin(players, eq(sessionParticipants.playerId, players.id))
      .leftJoin(
        payments,
        eq(payments.sessionParticipantId, sessionParticipants.id),
      )
      .where(
        and(
          eq(sessionParticipants.sessionId, sessionId),
          ne(sessionParticipants.registrationStatus, "removed"),
        ),
      )
      .orderBy(asc(players.fullName));

    const noShowMap = await playerRepo.getNoShowCounts(
      rows.map((r) => r.playerId),
    );

    return rows.map((r) => ({
      ...r,
      player: {
        ...r.player,
        noShowCount: noShowMap.get(r.playerId) ?? 0,
      },
    }));
  },

  async getRosterPreviewsBySessionIds(sessionIds: string[]) {
    type PreviewEntry = {
      participantCount: number;
      sexCounts: { male: number; female: number; other: number; unknown: number };
      rosterPreview: Array<{
        playerId: string;
        fullName: string;
        avatarUrl: string | null;
        sex: "male" | "female" | "other" | null;
        skillTier: "green" | "red" | "orange";
      }>;
    };

    const result = new Map<string, PreviewEntry>();
    if (sessionIds.length === 0) return result;

    const rows = await db
      .select({
        sessionId: sessionParticipants.sessionId,
        playerId: players.id,
        fullName: players.fullName,
        avatarUrl: players.avatarUrl,
        sex: players.sex,
        skillTier: players.skillTier,
      })
      .from(sessionParticipants)
      .innerJoin(players, eq(sessionParticipants.playerId, players.id))
      .where(
        and(
          inArray(sessionParticipants.sessionId, sessionIds),
          ne(sessionParticipants.registrationStatus, "removed"),
        ),
      )
      .orderBy(asc(players.fullName));

    for (const row of rows) {
      let entry = result.get(row.sessionId);
      if (!entry) {
        entry = {
          participantCount: 0,
          sexCounts: { male: 0, female: 0, other: 0, unknown: 0 },
          rosterPreview: [],
        };
        result.set(row.sessionId, entry);
      }

      entry.participantCount += 1;
      if (row.sex === "male") entry.sexCounts.male += 1;
      else if (row.sex === "female") entry.sexCounts.female += 1;
      else if (row.sex === "other") entry.sexCounts.other += 1;
      else entry.sexCounts.unknown += 1;

      entry.rosterPreview.push({
        playerId: row.playerId,
        fullName: row.fullName,
        avatarUrl: row.avatarUrl,
        sex: row.sex,
        skillTier: row.skillTier,
      });
    }

    return result;
  },
};
