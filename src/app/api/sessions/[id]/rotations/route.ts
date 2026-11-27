import type { NextRequest } from "next/server";
import { requireAuth } from "@/server/auth/guards";
import { handleRouteError, jsonOk } from "@/server/http/response";
import { rotationService } from "@/server/services/rotationService";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(request);
    const { id } = await context.params;
    const result = await rotationService.listRotations(actor, id);
    return jsonOk(result);
  } catch (error) {
    return handleRouteError(error);
  }
}
