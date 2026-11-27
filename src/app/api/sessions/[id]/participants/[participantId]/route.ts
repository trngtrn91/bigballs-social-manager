import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/guards";
import { handleRouteError, jsonOk } from "@/server/http/response";
import { sessionService } from "@/server/services/sessionService";

const updateParticipantSchema = z
  .object({
    version: z.number().int().min(1),
    attendanceStatus: z.enum(["pending", "checked_in", "absent"]).optional(),
    pausedForRotation: z.boolean().optional(),
    ticketPriceOverride: z.number().int().min(0).nullable().optional(),
  })
  .refine(
    (v) =>
      v.attendanceStatus !== undefined ||
      v.pausedForRotation !== undefined ||
      v.ticketPriceOverride !== undefined,
    { message: "At least one field must be updated" },
  );

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string; participantId: string }> },
) {
  try {
    const actor = await requireAuth(request);
    const { id, participantId } = await context.params;
    const body = updateParticipantSchema.parse(await request.json());
    const participant = await sessionService.updateParticipant(
      actor,
      id,
      participantId,
      body,
    );
    return jsonOk({ participant });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function DELETE(
  request: NextRequest,
  context: { params: Promise<{ id: string; participantId: string }> },
) {
  try {
    const actor = await requireAuth(request);
    const { id, participantId } = await context.params;
    const result = await sessionService.removeParticipant(
      actor,
      id,
      participantId,
    );
    return jsonOk(result);
  } catch (error) {
    return handleRouteError(error);
  }
}
