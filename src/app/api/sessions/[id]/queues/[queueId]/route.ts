import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/guards";
import { handleRouteError, jsonOk } from "@/server/http/response";
import { queueService } from "@/server/services/queueService";

const updateQueueSchema = z.object({
  version: z.number().int().min(1),
  slots: z.tuple([
    z.string().uuid().nullable(),
    z.string().uuid().nullable(),
    z.string().uuid().nullable(),
    z.string().uuid().nullable(),
  ]),
});

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string; queueId: string }> },
) {
  try {
    const actor = await requireAuth(request);
    const { id, queueId } = await context.params;
    const body = updateQueueSchema.parse(await request.json());
    const result = await queueService.updateQueueSlots(actor, id, queueId, body);
    return jsonOk(result);
  } catch (error) {
    return handleRouteError(error);
  }
}
