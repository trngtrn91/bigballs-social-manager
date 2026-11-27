import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/guards";
import { handleRouteError, jsonOk } from "@/server/http/response";
import { queueService } from "@/server/services/queueService";

const assignSchema = z.object({
  version: z.number().int().min(1),
  courtId: z.string().uuid(),
  atTime: z
    .string()
    .regex(/^\d{2}:\d{2}(:\d{2})?$/)
    .optional(),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string; queueId: string }> },
) {
  try {
    const actor = await requireAuth(request);
    const { id, queueId } = await context.params;
    const body = assignSchema.parse(await request.json());
    const result = await queueService.assignQueueToCourt(
      actor,
      id,
      queueId,
      body,
    );
    return jsonOk(result, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
