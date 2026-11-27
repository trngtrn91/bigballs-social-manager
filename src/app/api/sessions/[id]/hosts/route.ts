import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAuth } from "@/server/auth/guards";
import { handleRouteError, jsonOk } from "@/server/http/response";
import { sessionService } from "@/server/services/sessionService";

const replaceHostsSchema = z.object({
  mainHostId: z.string().uuid(),
  subHosts: z
    .array(
      z.object({
        userId: z.string().uuid(),
        canManagePlayers: z.boolean().optional(),
        canManageCourts: z.boolean().optional(),
        canManageRotations: z.boolean().optional(),
        canRecordResults: z.boolean().optional(),
        canManagePayments: z.boolean().optional(),
      }),
    )
    .default([]),
});

export async function PUT(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAuth(request);
    const { id } = await context.params;
    const body = replaceHostsSchema.parse(await request.json());
    const detail = await sessionService.replaceHosts(actor, id, body);
    return jsonOk(detail);
  } catch (error) {
    return handleRouteError(error);
  }
}
