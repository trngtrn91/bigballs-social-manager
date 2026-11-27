import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/guards";
import { handleRouteError, jsonOk } from "@/server/http/response";
import { queueService } from "@/server/services/queueService";

const slotIndex = z.union([
  z.literal(0),
  z.literal(1),
  z.literal(2),
  z.literal(3),
]);

const swapSchema = z.object({
  fromQueueId: z.string().uuid(),
  fromSlot: slotIndex,
  toQueueId: z.string().uuid(),
  toSlot: slotIndex,
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(request);
    const { id } = await context.params;
    const body = swapSchema.parse(await request.json());
    const result = await queueService.swapQueueSlots(actor, id, body);
    return jsonOk(result);
  } catch (error) {
    return handleRouteError(error);
  }
}
