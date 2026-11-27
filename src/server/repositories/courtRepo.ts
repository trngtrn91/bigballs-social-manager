import { and, asc, count, eq, inArray } from "drizzle-orm";
import { db } from "../db";
import {
  courtAvailability,
  courts,
  matches,
  type CourtAvailabilityRow,
  type CourtRow,
} from "../db/schema";

export interface CourtWithAvailability extends CourtRow {
  availability: Array<
    Pick<CourtAvailabilityRow, "id" | "courtId" | "availableFrom" | "availableUntil">
  >;
}

export const courtRepo = {
  async listBySession(sessionId: string): Promise<CourtWithAvailability[]> {
    const courtRows = await db
      .select()
      .from(courts)
      .where(eq(courts.sessionId, sessionId))
      .orderBy(asc(courts.sortOrder), asc(courts.name));

    if (courtRows.length === 0) return [];

    const courtIds = courtRows.map((c) => c.id);
    const availRows = await db
      .select({
        id: courtAvailability.id,
        courtId: courtAvailability.courtId,
        availableFrom: courtAvailability.availableFrom,
        availableUntil: courtAvailability.availableUntil,
      })
      .from(courtAvailability)
      .where(inArray(courtAvailability.courtId, courtIds))
      .orderBy(asc(courtAvailability.availableFrom));

    const availMap = new Map<string, CourtWithAvailability["availability"]>();
    for (const row of availRows) {
      const list = availMap.get(row.courtId) ?? [];
      list.push(row);
      availMap.set(row.courtId, list);
    }

    return courtRows.map((c) => ({
      ...c,
      availability: availMap.get(c.id) ?? [],
    }));
  },

  async findById(
    sessionId: string,
    courtId: string,
  ): Promise<CourtWithAvailability | null> {
    const [court] = await db
      .select()
      .from(courts)
      .where(and(eq(courts.id, courtId), eq(courts.sessionId, sessionId)))
      .limit(1);

    if (!court) return null;

    const availability = await db
      .select({
        id: courtAvailability.id,
        courtId: courtAvailability.courtId,
        availableFrom: courtAvailability.availableFrom,
        availableUntil: courtAvailability.availableUntil,
      })
      .from(courtAvailability)
      .where(eq(courtAvailability.courtId, court.id))
      .orderBy(asc(courtAvailability.availableFrom));

    return {
      ...court,
      availability,
    };
  },

  async findByName(sessionId: string, name: string): Promise<CourtRow | null> {
    const [row] = await db
      .select()
      .from(courts)
      .where(and(eq(courts.sessionId, sessionId), eq(courts.name, name.trim())))
      .limit(1);
    return row ?? null;
  },

  async countMatchesOnCourt(courtId: string): Promise<number> {
    const [row] = await db
      .select({ total: count() })
      .from(matches)
      .where(eq(matches.courtId, courtId));
    return Number(row?.total ?? 0);
  },
};
