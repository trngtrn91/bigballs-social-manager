import type { NextRequest } from "next/server";
import { requireAuth } from "@/server/auth/guards";
import { handleRouteError, jsonOk } from "@/server/http/response";
import { dashboardService } from "@/server/services/dashboardService";

export async function GET(request: NextRequest) {
  try {
    await requireAuth(request);
    const summary = await dashboardService.getSummary();
    return jsonOk(summary);
  } catch (error) {
    return handleRouteError(error);
  }
}
