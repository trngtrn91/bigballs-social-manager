import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/guards";
import { handleRouteError, jsonOk } from "@/server/http/response";
import { sessionService } from "@/server/services/sessionService";

const statusSchema = z.object({
  status: z.enum(["draft", "open", "in_progress"]),
  version: z.number().int().min(1),
});

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(request);
    const { id } = await context.params;
    const body = statusSchema.parse(await request.json());
    const session = await sessionService.transitionStatus(
      actor,
      id,
      body.status,
      body.version,
    );
    return jsonOk({ session });
  } catch (error) {
    return handleRouteError(error);
  }
}
