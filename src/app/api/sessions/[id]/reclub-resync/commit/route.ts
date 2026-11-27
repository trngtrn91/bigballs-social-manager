import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/guards";
import { handleRouteError, jsonOk } from "@/server/http/response";
import { reclubImportService } from "@/server/services/reclubImportService";

const timeString = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/);

const commitResyncSchema = z.object({
  version: z.number().int().positive(),
  additions: z.array(
    z.object({
      key: z.string().min(1).max(255),
      action: z.enum(["create_new", "link_existing", "skip"]),
      existingPlayerId: z.string().uuid().nullable().optional(),
      fullName: z.string().max(255),
      reclubId: z.string().max(128).nullable().optional(),
      phone: z.string().max(64).nullable().optional(),
      sex: z.enum(["male", "female", "other"]).nullable().optional(),
      skillTier: z.enum(["green", "red", "orange"]).optional(),
      avatarUrl: z.string().max(1000).nullable().optional(),
      reclubCheckedIn: z.boolean().optional(),
      notes: z.string().max(500).nullable().optional(),
    }),
  ),
  profileBackfills: z
    .array(
      z.object({
        playerId: z.string().uuid(),
        avatarUrl: z.string().max(1000).nullable().optional(),
        sex: z.enum(["male", "female", "other"]).nullable().optional(),
      }),
    )
    .optional(),
  removalParticipantIds: z.array(z.string().uuid()),
  attendanceCheckInParticipantIds: z.array(z.string().uuid()).optional(),
  metadataUpdates: z
    .object({
      name: z.string().min(1).max(255).optional(),
      sessionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      startTime: timeString.optional(),
      endTime: timeString.optional(),
      venue: z.string().min(1).max(255).optional(),
      ticketPrice: z.number().int().min(0).optional(),
      maxCapacity: z.number().int().min(4).max(200).optional(),
    })
    .optional(),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(request);
    const { id } = await context.params;
    const body = commitResyncSchema.parse(await request.json());
    const result = await reclubImportService.commitResync(actor, id, body);
    return jsonOk(result);
  } catch (error) {
    return handleRouteError(error);
  }
}
