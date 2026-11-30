import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/guards";
import { handleRouteError, jsonOk } from "@/server/http/response";
import { sessionService } from "@/server/services/sessionService";

const querySchema = z.object({
  sourceSessionId: z.string().uuid(),
});

const mergeSchema = z.object({
  sourceSessionId: z.string().uuid(),
  closeSourceSession: z.boolean().optional(),
  extendSchedule: z.boolean().optional(),
  checkInAllIncoming: z.boolean().optional(),
});

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(request);
    const { id } = await context.params;
    const { sourceSessionId } = querySchema.parse({
      sourceSessionId: request.nextUrl.searchParams.get("sourceSessionId"),
    });
    const preview = await sessionService.previewMergeSession(
      actor,
      id,
      sourceSessionId,
    );
    return jsonOk(preview);
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(request);
    const { id } = await context.params;
    const body = mergeSchema.parse(await request.json());
    const result = await sessionService.mergeSessionInto(actor, id, body);
    return jsonOk(result);
  } catch (error) {
    return handleRouteError(error);
  }
}
