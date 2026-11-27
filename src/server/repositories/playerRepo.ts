import { and, asc, count, eq, ilike, inArray, ne, or, sql } from "drizzle-orm";
import { db } from "../db";
import { players, sessionParticipants, type PlayerRow } from "../db/schema";

export interface CreatePlayerInput {
  fullName: string;
  reclubId?: string | null;
  phone?: string | null;
  sex?: "male" | "female" | "other" | null;
  skillTier?: "green" | "red" | "orange";
  avatarUrl?: string | null;
  isMember?: boolean;
  notes?: string | null;
}

export interface UpdatePlayerInput {
  fullName?: string;
  reclubId?: string | null;
  phone?: string | null;
  sex?: "male" | "female" | "other" | null;
  skillTier?: "green" | "red" | "orange";
  avatarUrl?: string | null;
  isMember?: boolean;
  notes?: string | null;
}

export interface PlayerWithNoShowCount extends PlayerRow {
  noShowCount: number;
}

function cleanOptional(val: string | null | undefined): string | null | undefined {
  if (val === undefined) return undefined;
  if (val === null) return null;
  const trimmed = val.trim();
  return trimmed === "" ? null : trimmed;
}

export const playerRepo = {
  async countAll(): Promise<number> {
    const [row] = await db.select({ total: count() }).from(players);
    return Number(row?.total ?? 0);
  },

  async getNoShowCounts(playerIds: string[]): Promise<Map<string, number>> {
    if (playerIds.length === 0) return new Map();
    const rows = await db
      .select({
        playerId: sessionParticipants.playerId,
        total: count(),
      })
      .from(sessionParticipants)
      .where(
        and(
          inArray(sessionParticipants.playerId, playerIds),
          eq(sessionParticipants.attendanceStatus, "absent"),
          ne(sessionParticipants.registrationStatus, "removed"),
        ),
      )
      .groupBy(sessionParticipants.playerId);

    return new Map(rows.map((r) => [r.playerId, Number(r.total)]));
  },

  async list(options?: { q?: string; limit?: number; offset?: number }): Promise<{
    players: PlayerWithNoShowCount[];
    total: number;
  }> {
    const q = options?.q?.trim();
    const limit = Math.min(Math.max(options?.limit ?? 100, 1), 500);
    const offset = Math.max(options?.offset ?? 0, 0);

    const whereClause = q
      ? or(
          ilike(players.fullName, `%${q}%`),
          ilike(players.reclubId, `%${q}%`),
          ilike(players.phone, `%${q}%`),
        )
      : undefined;

    const [rows, totalRows] = await Promise.all([
      db
        .select()
        .from(players)
        .where(whereClause)
        .orderBy(asc(sql`LOWER(${players.fullName})`), asc(players.createdAt))
        .limit(limit)
        .offset(offset),
      db
        .select({ total: count() })
        .from(players)
        .where(whereClause),
    ]);

    const noShowMap = await this.getNoShowCounts(rows.map((r) => r.id));

    return {
      players: rows.map((r) => ({
        ...r,
        noShowCount: noShowMap.get(r.id) ?? 0,
      })),
      total: Number(totalRows[0]?.total ?? 0),
    };
  },

  async findByIdWithStats(id: string): Promise<PlayerWithNoShowCount | null> {
    const row = await this.findById(id);
    if (!row) return null;
    const noShowMap = await this.getNoShowCounts([row.id]);
    return {
      ...row,
      noShowCount: noShowMap.get(row.id) ?? 0,
    };
  },

  async findById(id: string): Promise<PlayerRow | null> {
    const [row] = await db
      .select()
      .from(players)
      .where(eq(players.id, id))
      .limit(1);
    return row ?? null;
  },

  async findByReclubId(reclubId: string): Promise<PlayerRow | null> {
    const normalized = reclubId.trim();
    if (!normalized) return null;
    const [row] = await db
      .select()
      .from(players)
      .where(eq(players.reclubId, normalized))
      .limit(1);
    return row ?? null;
  },

  async findAllForMatching(): Promise<
    Array<
      Pick<
        PlayerRow,
        "id" | "fullName" | "reclubId" | "phone" | "sex" | "skillTier" | "avatarUrl"
      >
    >
  > {
    return db
      .select({
        id: players.id,
        fullName: players.fullName,
        reclubId: players.reclubId,
        phone: players.phone,
        sex: players.sex,
        skillTier: players.skillTier,
        avatarUrl: players.avatarUrl,
      })
      .from(players)
      .orderBy(asc(players.fullName));
  },

  async create(input: CreatePlayerInput): Promise<PlayerRow> {
    const [created] = await db
      .insert(players)
      .values({
        fullName: input.fullName.trim(),
        reclubId: cleanOptional(input.reclubId) ?? null,
        phone: cleanOptional(input.phone) ?? null,
        sex: input.sex ?? null,
        skillTier: input.skillTier ?? "red",
        avatarUrl: cleanOptional(input.avatarUrl) ?? null,
        isMember: input.isMember ?? false,
        notes: cleanOptional(input.notes) ?? null,
      })
      .returning();
    return created;
  },

  async update(id: string, patch: UpdatePlayerInput): Promise<PlayerRow | null> {
    const [updated] = await db
      .update(players)
      .set({
        ...(patch.fullName !== undefined
          ? { fullName: patch.fullName.trim() }
          : {}),
        ...(patch.reclubId !== undefined
          ? { reclubId: cleanOptional(patch.reclubId) ?? null }
          : {}),
        ...(patch.phone !== undefined
          ? { phone: cleanOptional(patch.phone) ?? null }
          : {}),
        ...(patch.sex !== undefined ? { sex: patch.sex } : {}),
        ...(patch.skillTier !== undefined
          ? { skillTier: patch.skillTier }
          : {}),
        ...(patch.avatarUrl !== undefined
          ? { avatarUrl: cleanOptional(patch.avatarUrl) ?? null }
          : {}),
        ...(patch.isMember !== undefined ? { isMember: patch.isMember } : {}),
        ...(patch.notes !== undefined
          ? { notes: cleanOptional(patch.notes) ?? null }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(players.id, id))
      .returning();
    return updated ?? null;
  },
};
