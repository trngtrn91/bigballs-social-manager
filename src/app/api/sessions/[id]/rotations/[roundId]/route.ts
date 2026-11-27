import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/guards";
import { handleRouteError, jsonOk } from "@/server/http/response";
import { rotationService } from "@/server/services/rotationService";

const updateRoundSchema = z.object({
  version: z.number().int().min(1),
  matches: z
    .array(
      z.object({
        matchId: z.string().uuid(),
        courtId: z.string().uuid(),
        team1: z.tuple([z.string().uuid(), z.string().uuid()]),
        team2: z.tuple([z.string().uuid(), z.string().uuid()]),
      }),
    )
    .min(1),
});

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string; roundId: string }> },
) {
  try {
    const actor = await requireAuth(request);
    const { id, roundId } = await context.params;
    const body = updateRoundSchema.parse(await request.json());
    const result = await rotationService.updateProposedRound(
      actor,
      id,
      roundId,
      body,
    );
    return jsonOk(result);
  } catch (error) {
    return handleRouteError(error);
  }
}
