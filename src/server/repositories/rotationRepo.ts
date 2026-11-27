import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import { rotationRounds, users } from "../db/schema";
import { matchRepo, type HydratedMatch } from "./matchRepo";

export interface HydratedRotationRound {
  id: string;
  sessionId: string;
  roundNumber: number;
  status: "proposed" | "approved" | "completed" | "cancelled";
  scheduledAt: string;
  generatedBy: string;
  generatedByName: string | null;
  approvedBy: string | null;
  approvedByName: string | null;
  approvedAt: Date | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  matches: HydratedMatch[];
}

export const rotationRepo = {
  async listBySession(sessionId: string): Promise<HydratedRotationRound[]> {
    const rounds = await db
      .select()
      .from(rotationRounds)
      .where(eq(rotationRounds.sessionId, sessionId))
      .orderBy(desc(rotationRounds.roundNumber));

    if (rounds.length === 0) return [];

    const userIds = Array.from(
      new Set(
        rounds
          .flatMap((r) => [r.generatedBy, r.approvedBy])
          .filter((v): v is string => Boolean(v)),
      ),
    );

    const [userRows, allMatches] = await Promise.all([
      userIds.length > 0
        ? db
            .select({ id: users.id, fullName: users.fullName })
            .from(users)
            .where(inArray(users.id, userIds))
        : Promise.resolve([]),
      matchRepo.listBySession(sessionId),
    ]);

    const userMap = new Map(userRows.map((u) => [u.id, u.fullName]));
    const matchesByRound = new Map<string, HydratedMatch[]>();
    for (const m of allMatches) {
      if (!m.rotationRoundId) continue;
      const list = matchesByRound.get(m.rotationRoundId) ?? [];
      list.push(m);
      matchesByRound.set(m.rotationRoundId, list);
    }

    for (const list of matchesByRound.values()) {
      list.sort((a, b) => a.matchNumber - b.matchNumber);
    }

    return rounds.map((r) => ({
      ...r,
      generatedByName: userMap.get(r.generatedBy) ?? null,
      approvedByName: r.approvedBy ? (userMap.get(r.approvedBy) ?? null) : null,
      matches: matchesByRound.get(r.id) ?? [],
    }));
  },

  async findById(
    sessionId: string,
    roundId: string,
  ): Promise<HydratedRotationRound | null> {
    const all = await this.listBySession(sessionId);
    return all.find((r) => r.id === roundId) ?? null;
  },

  async findProposedRound(sessionId: string) {
    const [row] = await db
      .select()
      .from(rotationRounds)
      .where(
        and(
          eq(rotationRounds.sessionId, sessionId),
          eq(rotationRounds.status, "proposed"),
        ),
      )
      .limit(1);
    return row ?? null;
  },

  async getNextRoundNumber(sessionId: string): Promise<number> {
    const [row] = await db
      .select({
        maxNum: sql<number>`COALESCE(MAX(${rotationRounds.roundNumber}), 0)`,
      })
      .from(rotationRounds)
      .where(eq(rotationRounds.sessionId, sessionId));
    return Number(row?.maxNum ?? 0) + 1;
  },
};
