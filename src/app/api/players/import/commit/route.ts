import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/guards";
import { handleRouteError, jsonOk } from "@/server/http/response";
import { playerImportService } from "@/server/services/playerImportService";

const commitRowSchema = z.object({
  action: z.enum(["create_new", "link_existing", "skip"]),
  existingPlayerId: z.string().uuid().nullable().optional(),
  fullName: z.string().max(255),
  reclubId: z.string().max(128).nullable().optional(),
  phone: z.string().max(64).nullable().optional(),
  sex: z.enum(["male", "female", "other"]).nullable().optional(),
  skillTier: z.enum(["green", "red", "orange"]).optional(),
  avatarUrl: z.string().max(1000).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
});

const commitSchema = z.object({
  sessionId: z.string().uuid().nullable().optional(),
  rows: z.array(commitRowSchema).min(1),
});

export async function POST(request: NextRequest) {
  try {
    const actor = await requireAuth(request);
    const body = commitSchema.parse(await request.json());
    const result = await playerImportService.commitImport(actor, body);
    return jsonOk(result, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
