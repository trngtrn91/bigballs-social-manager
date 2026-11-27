import { asc, eq } from "drizzle-orm";
import { db } from "../db";
import {
  sessionTemplates,
  type SessionTemplateRow,
  type TemplateCourtConfig,
} from "../db/schema";

export interface CreateTemplateInput {
  name: string;
  venue: string;
  defaultStartTime: string;
  defaultEndTime: string;
  ticketPrice: number;
  maxCapacity: number;
  courtCount: number;
  targetMatchesPerPlayer: number;
  courtConfigs: TemplateCourtConfig[];
  createdBy: string;
}

export interface UpdateTemplateInput {
  name?: string;
  venue?: string;
  defaultStartTime?: string;
  defaultEndTime?: string;
  ticketPrice?: number;
  maxCapacity?: number;
  courtCount?: number;
  targetMatchesPerPlayer?: number;
  courtConfigs?: TemplateCourtConfig[];
}

export const templateRepo = {
  async listAll(): Promise<SessionTemplateRow[]> {
    return db
      .select()
      .from(sessionTemplates)
      .orderBy(asc(sessionTemplates.name));
  },

  async findById(id: string): Promise<SessionTemplateRow | null> {
    const [row] = await db
      .select()
      .from(sessionTemplates)
      .where(eq(sessionTemplates.id, id))
      .limit(1);
    return row ?? null;
  },

  async create(input: CreateTemplateInput): Promise<SessionTemplateRow> {
    const [created] = await db
      .insert(sessionTemplates)
      .values({
        name: input.name.trim(),
        venue: input.venue.trim(),
        defaultStartTime: input.defaultStartTime,
        defaultEndTime: input.defaultEndTime,
        ticketPrice: input.ticketPrice,
        maxCapacity: input.maxCapacity,
        courtCount: input.courtCount,
        targetMatchesPerPlayer: input.targetMatchesPerPlayer,
        courtConfigs: input.courtConfigs,
        createdBy: input.createdBy,
      })
      .returning();
    return created;
  },

  async update(
    id: string,
    patch: UpdateTemplateInput,
  ): Promise<SessionTemplateRow | null> {
    const [updated] = await db
      .update(sessionTemplates)
      .set({
        ...(patch.name !== undefined ? { name: patch.name.trim() } : {}),
        ...(patch.venue !== undefined ? { venue: patch.venue.trim() } : {}),
        ...(patch.defaultStartTime !== undefined
          ? { defaultStartTime: patch.defaultStartTime }
          : {}),
        ...(patch.defaultEndTime !== undefined
          ? { defaultEndTime: patch.defaultEndTime }
          : {}),
        ...(patch.ticketPrice !== undefined
          ? { ticketPrice: patch.ticketPrice }
          : {}),
        ...(patch.maxCapacity !== undefined
          ? { maxCapacity: patch.maxCapacity }
          : {}),
        ...(patch.courtCount !== undefined
          ? { courtCount: patch.courtCount }
          : {}),
        ...(patch.targetMatchesPerPlayer !== undefined
          ? { targetMatchesPerPlayer: patch.targetMatchesPerPlayer }
          : {}),
        ...(patch.courtConfigs !== undefined
          ? { courtConfigs: patch.courtConfigs }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(sessionTemplates.id, id))
      .returning();
    return updated ?? null;
  },

  async delete(id: string): Promise<boolean> {
    const deleted = await db
      .delete(sessionTemplates)
      .where(eq(sessionTemplates.id, id))
      .returning({ id: sessionTemplates.id });
    return deleted.length > 0;
  },
};
