import { and, asc, eq } from "drizzle-orm";
import { db } from "../db";
import { sessionQueues, type SessionQueueRow } from "../db/schema";

export type QueueSlotsTuple = [
  string | null,
  string | null,
  string | null,
  string | null,
];

export const queueRepo = {
  async ensureDefaultQueues(sessionId: string, count = 6): Promise<void> {
    const existing = await db
      .select({ queueNumber: sessionQueues.queueNumber })
      .from(sessionQueues)
      .where(eq(sessionQueues.sessionId, sessionId));

    const existingNums = new Set(existing.map((r) => r.queueNumber));
    const missing: Array<{
      sessionId: string;
      queueNumber: number;
      slots: QueueSlotsTuple;
    }> = [];

    for (let num = 1; num <= count; num++) {
      if (!existingNums.has(num)) {
        missing.push({
          sessionId,
          queueNumber: num,
          slots: [null, null, null, null],
        });
      }
    }

    if (missing.length > 0) {
      await db
        .insert(sessionQueues)
        .values(missing)
        .onConflictDoNothing();
    }
  },

  async listBySession(sessionId: string): Promise<SessionQueueRow[]> {
    await this.ensureDefaultQueues(sessionId, 6);
    return db
      .select()
      .from(sessionQueues)
      .where(eq(sessionQueues.sessionId, sessionId))
      .orderBy(asc(sessionQueues.queueNumber));
  },

  async findById(
    sessionId: string,
    queueId: string,
  ): Promise<SessionQueueRow | null> {
    const [row] = await db
      .select()
      .from(sessionQueues)
      .where(
        and(
          eq(sessionQueues.id, queueId),
          eq(sessionQueues.sessionId, sessionId),
        ),
      )
      .limit(1);
    return row ?? null;
  },
};
