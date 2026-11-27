import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "../db";
import {
  courts,
  matches,
  matchPlayers,
  players,
  rotationRounds,
  users,
} from "../db/schema";

export interface HydratedMatchPlayer {
  id: string;
  matchId: string;
  playerId: string;
  teamNumber: number;
  slot: number;
  fullName: string;
  reclubId: string | null;
}

export interface HydratedMatch {
  id: string;
  sessionId: string;
  rotationRoundId: string | null;
  courtId: string;
  courtName: string;
  matchNumber: number;
  status: "scheduled" | "in_progress" | "completed" | "cancelled";
  startedAt: Date | null;
  endedAt: Date | null;
  team1Score: number | null;
  team2Score: number | null;
  winnerTeam: number | null;
  recordedBy: string | null;
  recordedByName: string | null;
  version: number;
  createdAt: Date;
  updatedAt: Date;
  players: HydratedMatchPlayer[];
}

export const matchRepo = {
  async listBySession(sessionId: string): Promise<HydratedMatch[]> {
    const matchRows = await db
      .select({
        id: matches.id,
        sessionId: matches.sessionId,
        rotationRoundId: matches.rotationRoundId,
        courtId: matches.courtId,
        courtName: courts.name,
        matchNumber: matches.matchNumber,
        status: matches.status,
        startedAt: matches.startedAt,
        endedAt: matches.endedAt,
        team1Score: matches.team1Score,
        team2Score: matches.team2Score,
        winnerTeam: matches.winnerTeam,
        recordedBy: matches.recordedBy,
        recordedByName: users.fullName,
        version: matches.version,
        createdAt: matches.createdAt,
        updatedAt: matches.updatedAt,
      })
      .from(matches)
      .innerJoin(courts, eq(matches.courtId, courts.id))
      .leftJoin(users, eq(matches.recordedBy, users.id))
      .where(eq(matches.sessionId, sessionId))
      .orderBy(desc(matches.matchNumber));

    if (matchRows.length === 0) return [];

    const matchIds = matchRows.map((m) => m.id);
    const mpRows = await db
      .select({
        id: matchPlayers.id,
        matchId: matchPlayers.matchId,
        playerId: matchPlayers.playerId,
        teamNumber: matchPlayers.teamNumber,
        slot: matchPlayers.slot,
        fullName: players.fullName,
        reclubId: players.reclubId,
      })
      .from(matchPlayers)
      .innerJoin(players, eq(matchPlayers.playerId, players.id))
      .where(inArray(matchPlayers.matchId, matchIds))
      .orderBy(asc(matchPlayers.teamNumber), asc(matchPlayers.slot));

    const mpMap = new Map<string, HydratedMatchPlayer[]>();
    for (const row of mpRows) {
      const list = mpMap.get(row.matchId) ?? [];
      list.push(row);
      mpMap.set(row.matchId, list);
    }

    return matchRows.map((m) => ({
      ...m,
      players: mpMap.get(m.id) ?? [],
    }));
  },

  async findById(
    sessionId: string,
    matchId: string,
  ): Promise<HydratedMatch | null> {
    const [row] = await db
      .select({
        id: matches.id,
        sessionId: matches.sessionId,
        rotationRoundId: matches.rotationRoundId,
        courtId: matches.courtId,
        courtName: courts.name,
        matchNumber: matches.matchNumber,
        status: matches.status,
        startedAt: matches.startedAt,
        endedAt: matches.endedAt,
        team1Score: matches.team1Score,
        team2Score: matches.team2Score,
        winnerTeam: matches.winnerTeam,
        recordedBy: matches.recordedBy,
        recordedByName: users.fullName,
        version: matches.version,
        createdAt: matches.createdAt,
        updatedAt: matches.updatedAt,
      })
      .from(matches)
      .innerJoin(courts, eq(matches.courtId, courts.id))
      .leftJoin(users, eq(matches.recordedBy, users.id))
      .where(and(eq(matches.id, matchId), eq(matches.sessionId, sessionId)))
      .limit(1);

    if (!row) return null;

    const mpRows = await db
      .select({
        id: matchPlayers.id,
        matchId: matchPlayers.matchId,
        playerId: matchPlayers.playerId,
        teamNumber: matchPlayers.teamNumber,
        slot: matchPlayers.slot,
        fullName: players.fullName,
        reclubId: players.reclubId,
      })
      .from(matchPlayers)
      .innerJoin(players, eq(matchPlayers.playerId, players.id))
      .where(eq(matchPlayers.matchId, row.id))
      .orderBy(asc(matchPlayers.teamNumber), asc(matchPlayers.slot));

    return {
      ...row,
      players: mpRows,
    };
  },

  async getNextMatchNumber(sessionId: string): Promise<number> {
    const [row] = await db
      .select({
        maxNum: sql<number>`COALESCE(MAX(${matches.matchNumber}), 0)`,
      })
      .from(matches)
      .where(eq(matches.sessionId, sessionId));
    return Number(row?.maxNum ?? 0) + 1;
  },

  async listPublishedRounds(sessionId: string) {
    return db
      .select()
      .from(rotationRounds)
      .where(
        and(
          eq(rotationRounds.sessionId, sessionId),
          inArray(rotationRounds.status, ["approved", "completed"]),
        ),
      )
      .orderBy(asc(rotationRounds.roundNumber));
  },
};
