import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/guards";
import { handleRouteError, jsonOk } from "@/server/http/response";
import { matchService } from "@/server/services/matchService";

const updateMatchSchema = z
  .object({
    version: z.number().int().min(1),
    status: z
      .enum(["scheduled", "in_progress", "completed", "cancelled"])
      .optional(),
    team1Score: z.number().int().min(0).max(99).nullable().optional(),
    team2Score: z.number().int().min(0).max(99).nullable().optional(),
    winnerTeam: z.union([z.literal(1), z.literal(2)]).nullable().optional(),
  })
  .refine(
    (v) =>
      v.status !== undefined ||
      v.team1Score !== undefined ||
      v.team2Score !== undefined ||
      v.winnerTeam !== undefined,
    { message: "At least one field must be updated" },
  );

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string; matchId: string }> },
) {
  try {
    const actor = await requireAuth(request);
    const { id, matchId } = await context.params;
    const body = updateMatchSchema.parse(await request.json());
    const match = await matchService.updateMatch(actor, id, matchId, body);
    return jsonOk({ match });
  } catch (error) {
    return handleRouteError(error);
  }
}
