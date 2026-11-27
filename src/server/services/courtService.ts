import { and, eq, sql } from "drizzle-orm";
import { requireSessionPermission } from "../auth/guards";
import { db } from "../db";
import { courtAvailability, courts, sessions } from "../db/schema";
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from "../http/errors";
import { courtRepo } from "../repositories/courtRepo";
import type { SafeUser } from "../repositories/userRepo";
import { auditService } from "./auditService";

export interface CourtAvailabilityWindowInput {
  availableFrom: string;
  availableUntil: string;
}

export function normalizeTime(raw: string): string {
  const trimmed = raw.trim();
  if (/^\d{2}:\d{2}$/.test(trimmed)) {
    return `${trimmed}:00`;
  }
  return trimmed;
}

export function isCourtAvailableAt(
  court: {
    isEnabled: boolean;
    availability: Array<{ availableFrom: string; availableUntil: string }>;
  },
  atTime: string,
): boolean {
  if (!court.isEnabled) return false;
  const target = normalizeTime(atTime);
  return court.availability.some(
    (w) =>
      normalizeTime(w.availableFrom) <= target &&
      target < normalizeTime(w.availableUntil),
  );
}

export function validateWindows(
  windows: CourtAvailabilityWindowInput[],
  sessionStart: string,
  sessionEnd: string,
): Array<{ availableFrom: string; availableUntil: string }> {
  if (windows.length === 0) {
    throw new ValidationError(
      "At least one availability window is required per court",
    );
  }

  const sessStart = normalizeTime(sessionStart);
  const sessEnd = normalizeTime(sessionEnd);

  const normalized = windows
    .map((w) => ({
      availableFrom: normalizeTime(w.availableFrom),
      availableUntil: normalizeTime(w.availableUntil),
    }))
    .sort((a, b) => a.availableFrom.localeCompare(b.availableFrom));

  for (let i = 0; i < normalized.length; i++) {
    const win = normalized[i];
    if (win.availableUntil <= win.availableFrom) {
      throw new ValidationError(
        `Invalid court window ${win.availableFrom}–${win.availableUntil}: end time must be after start time`,
      );
    }
    if (win.availableFrom < sessStart || win.availableUntil > sessEnd) {
      throw new ValidationError(
        `Court window ${win.availableFrom}–${win.availableUntil} must fall within session hours (${sessStart}–${sessEnd})`,
      );
    }
    if (i > 0 && normalized[i - 1].availableUntil > win.availableFrom) {
      throw new ValidationError(
        `Overlapping court availability windows: ${normalized[i - 1].availableFrom}–${normalized[i - 1].availableUntil} and ${win.availableFrom}–${win.availableUntil}`,
      );
    }
  }

  return normalized;
}

export const courtService = {
  async listCourts(actor: SafeUser, sessionId: string, atTime?: string) {
    await requireSessionPermission(actor, sessionId, "view");
    const list = await courtRepo.listBySession(sessionId);

    if (!atTime) {
      return { courts: list };
    }

    const normalizedAt = normalizeTime(atTime);
    const availableCourtIds = list
      .filter((c) => isCourtAvailableAt(c, normalizedAt))
      .map((c) => c.id);

    return {
      courts: list,
      atTime: normalizedAt,
      availableCourtIds,
    };
  },

  async createCourt(
    actor: SafeUser,
    sessionId: string,
    input: {
      name: string;
      sortOrder?: number;
      isEnabled?: boolean;
      availability?: CourtAvailabilityWindowInput[];
    },
  ) {
    const { session } = await requireSessionPermission(
      actor,
      sessionId,
      "canManageCourts",
      { requireWritable: true },
    );

    const cleanName = input.name.trim();
    const existingByName = await courtRepo.findByName(sessionId, cleanName);
    if (existingByName) {
      throw new ConflictError(
        `A court named "${cleanName}" already exists in this session`,
      );
    }

    const windows = validateWindows(
      input.availability && input.availability.length > 0
        ? input.availability
        : [
            {
              availableFrom: session.startTime,
              availableUntil: session.endTime,
            },
          ],
      session.startTime,
      session.endTime,
    );

    const existingList = await courtRepo.listBySession(sessionId);
    const sortOrder = input.sortOrder ?? existingList.length + 1;

    const createdId = await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(courts)
        .values({
          sessionId,
          name: cleanName,
          sortOrder,
          isEnabled: input.isEnabled ?? true,
        })
        .returning();

      await tx.insert(courtAvailability).values(
        windows.map((w) => ({
          courtId: created.id,
          availableFrom: w.availableFrom,
          availableUntil: w.availableUntil,
        })),
      );

      await tx
        .update(sessions)
        .set({
          version: sql`${sessions.version} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(sessions.id, sessionId));

      return created.id;
    });

    await auditService.record({
      sessionId,
      actorUserId: actor.id,
      entityType: "court",
      entityId: createdId,
      action: "court.created",
      afterData: {
        name: cleanName,
        isEnabled: input.isEnabled ?? true,
        windows,
      },
    });

    return (await courtRepo.findById(sessionId, createdId))!;
  },

  async updateCourt(
    actor: SafeUser,
    sessionId: string,
    courtId: string,
    input: {
      version: number;
      name?: string;
      sortOrder?: number;
      isEnabled?: boolean;
      availability?: CourtAvailabilityWindowInput[];
    },
  ) {
    const { session } = await requireSessionPermission(
      actor,
      sessionId,
      "canManageCourts",
      { requireWritable: true },
    );

    const existing = await courtRepo.findById(sessionId, courtId);
    if (!existing) {
      throw new NotFoundError("Court not found");
    }

    const nextName = input.name !== undefined ? input.name.trim() : undefined;
    if (nextName !== undefined && nextName !== existing.name) {
      const clash = await courtRepo.findByName(sessionId, nextName);
      if (clash && clash.id !== courtId) {
        throw new ConflictError(
          `A court named "${nextName}" already exists in this session`,
        );
      }
    }

    const validatedWindows = input.availability
      ? validateWindows(input.availability, session.startTime, session.endTime)
      : null;

    const updatedOk = await db.transaction(async (tx) => {
      const [updated] = await tx
        .update(courts)
        .set({
          ...(nextName !== undefined ? { name: nextName } : {}),
          ...(input.sortOrder !== undefined
            ? { sortOrder: input.sortOrder }
            : {}),
          ...(input.isEnabled !== undefined
            ? { isEnabled: input.isEnabled }
            : {}),
          version: sql`${courts.version} + 1`,
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(courts.id, courtId),
            eq(courts.sessionId, sessionId),
            eq(courts.version, input.version),
          ),
        )
        .returning();

      if (!updated) {
        return false;
      }

      if (validatedWindows) {
        await tx
          .delete(courtAvailability)
          .where(eq(courtAvailability.courtId, courtId));
        await tx.insert(courtAvailability).values(
          validatedWindows.map((w) => ({
            courtId,
            availableFrom: w.availableFrom,
            availableUntil: w.availableUntil,
          })),
        );
      }

      await tx
        .update(sessions)
        .set({
          version: sql`${sessions.version} + 1`,
          updatedAt: new Date(),
        })
        .where(eq(sessions.id, sessionId));

      return true;
    });

    if (!updatedOk) {
      const latest = await courtRepo.findById(sessionId, courtId);
      throw new ConflictError(
        "Court was modified by another host. Reload latest data and retry.",
        { latest },
      );
    }

    const updated = (await courtRepo.findById(sessionId, courtId))!;
    const isToggleOnly =
      input.isEnabled !== undefined &&
      input.name === undefined &&
      input.sortOrder === undefined &&
      input.availability === undefined;

    await auditService.record({
      sessionId,
      actorUserId: actor.id,
      entityType: "court",
      entityId: courtId,
      action: isToggleOnly ? "court.toggled" : "court.updated",
      beforeData: {
        name: existing.name,
        isEnabled: existing.isEnabled,
        availability: existing.availability.map((a) => ({
          availableFrom: a.availableFrom,
          availableUntil: a.availableUntil,
        })),
      },
      afterData: {
        name: updated.name,
        isEnabled: updated.isEnabled,
        availability: updated.availability.map((a) => ({
          availableFrom: a.availableFrom,
          availableUntil: a.availableUntil,
        })),
      },
    });

    return updated;
  },

  async deleteCourt(actor: SafeUser, sessionId: string, courtId: string) {
    await requireSessionPermission(actor, sessionId, "canManageCourts", {
      requireWritable: true,
    });

    const existing = await courtRepo.findById(sessionId, courtId);
    if (!existing) {
      throw new NotFoundError("Court not found");
    }

    const matchCount = await courtRepo.countMatchesOnCourt(courtId);
    if (matchCount > 0) {
      throw new ConflictError(
        "Cannot delete a court that already has matches recorded. Pause or disable it instead.",
      );
    }

    await db.transaction(async (tx) => {
      await tx
        .delete(courts)
        .where(and(eq(courts.id, courtId), eq(courts.sessionId, sessionId)));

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
      entityType: "court",
      entityId: courtId,
      action: "court.deleted",
      beforeData: { name: existing.name },
    });

    return { deleted: true, courtId };
  },
};
