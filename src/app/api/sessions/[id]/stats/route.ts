import type { NextRequest } from "next/server";
import { requireAuth } from "@/server/auth/guards";
import { handleRouteError, jsonOk } from "@/server/http/response";
import { statsService } from "@/server/services/statsService";

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(request);
    const { id } = await context.params;
    const stats = await statsService.getSessionStats(actor, id);
    return jsonOk(stats);
  } catch (error) {
    return handleRouteError(error);
  }
}
