import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/guards";
import { handleRouteError, jsonOk } from "@/server/http/response";
import { sessionService } from "@/server/services/sessionService";

const timeString = z.string().regex(/^\d{2}:\d{2}(:\d{2})?$/);

const updateSessionSchema = z.object({
  version: z.number().int().min(1),
  name: z.string().min(1).max(255).optional(),
  sessionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  startTime: timeString.optional(),
  endTime: timeString.optional(),
  venue: z.string().min(1).max(255).optional(),
  ticketPrice: z.number().int().min(0).optional(),
  maxCapacity: z.number().int().min(4).max(200).optional(),
  targetMatchesPerPlayer: z.number().int().min(1).max(30).optional(),
});

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(request);
    const { id } = await context.params;
    const detail = await sessionService.getSessionDetail(actor, id);
    return jsonOk(detail);
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(request);
    const { id } = await context.params;
    const body = updateSessionSchema.parse(await request.json());
    const session = await sessionService.updateSession(actor, id, body);
    return jsonOk({ session });
  } catch (error) {
    return handleRouteError(error);
  }
}
