import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/guards";
import { handleRouteError, jsonOk } from "@/server/http/response";
import { rotationService } from "@/server/services/rotationService";

const approveSchema = z.object({
  version: z.number().int().min(1),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string; roundId: string }> },
) {
  try {
    const actor = await requireAuth(request);
    const { id, roundId } = await context.params;
    const body = approveSchema.parse(await request.json());
    const result = await rotationService.approveRound(
      actor,
      id,
      roundId,
      body.version,
    );
    return jsonOk(result);
  } catch (error) {
    return handleRouteError(error);
  }
}
