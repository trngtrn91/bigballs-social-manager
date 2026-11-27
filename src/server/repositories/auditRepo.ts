import { db } from "../db";
import { auditLogs, type AuditLogRow } from "../db/schema";

export interface WriteAuditLogInput {
  sessionId?: string | null;
  actorUserId: string;
  entityType: string;
  entityId: string;
  action: string;
  beforeData?: Record<string, unknown> | null;
  afterData?: Record<string, unknown> | null;
}

export const auditRepo = {
  async insert(input: WriteAuditLogInput): Promise<AuditLogRow> {
    const [row] = await db
      .insert(auditLogs)
      .values({
        sessionId: input.sessionId ?? null,
        actorUserId: input.actorUserId,
        entityType: input.entityType,
        entityId: input.entityId,
        action: input.action,
        beforeData: input.beforeData ?? null,
        afterData: input.afterData ?? null,
      })
      .returning();
    return row;
  },
};
