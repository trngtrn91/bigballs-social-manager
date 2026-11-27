import type { NextRequest } from "next/server";
import { requireAuth } from "@/server/auth/guards";
import { handleRouteError, jsonOk } from "@/server/http/response";
import { reclubImportService } from "@/server/services/reclubImportService";

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(request);
    const { id } = await context.params;
    const preview = await reclubImportService.previewResync(actor, id);
    return jsonOk(preview);
  } catch (error) {
    return handleRouteError(error);
  }
}
