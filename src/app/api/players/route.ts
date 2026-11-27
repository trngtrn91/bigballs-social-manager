import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/guards";
import { handleRouteError, jsonOk } from "@/server/http/response";
import { playerService } from "@/server/services/playerService";

const createPlayerSchema = z.object({
  fullName: z.string().min(1).max(255),
  reclubId: z.string().max(128).nullable().optional(),
  phone: z.string().max(64).nullable().optional(),
  sex: z.enum(["male", "female", "other"]).nullable().optional(),
  skillTier: z.enum(["green", "red", "orange"]).optional(),
  avatarUrl: z.string().url().max(1000).nullable().optional(),
  isMember: z.boolean().optional(),
  notes: z.string().max(2000).nullable().optional(),
});

export async function GET(request: NextRequest) {
  try {
    await requireAuth(request);
    const { searchParams } = request.nextUrl;
    const q = searchParams.get("q") ?? undefined;
    const limit = searchParams.get("limit")
      ? Number(searchParams.get("limit"))
      : undefined;
    const offset = searchParams.get("offset")
      ? Number(searchParams.get("offset"))
      : undefined;

    const result = await playerService.listPlayers({ q, limit, offset });
    return jsonOk(result);
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireAuth(request);
    const body = createPlayerSchema.parse(await request.json());
    const player = await playerService.createPlayer(actor, body);
    return jsonOk({ player }, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
