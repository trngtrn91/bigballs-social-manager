import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/guards";
import { handleRouteError, jsonOk } from "@/server/http/response";
import { rotationService } from "@/server/services/rotationService";

const generateSchema = z.object({
  scheduledAt: z
    .string()
    .regex(/^\d{2}:\d{2}(:\d{2})?$/)
    .optional(),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(request);
    const { id } = await context.params;
    const rawBody = await request.text();
    const body = rawBody.trim()
      ? generateSchema.parse(JSON.parse(rawBody))
      : {};
    const result = await rotationService.generateRotation(actor, id, body);
    return jsonOk(result, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
