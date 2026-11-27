import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/server/auth/guards";
import { handleRouteError, jsonOk } from "@/server/http/response";
import { userService } from "@/server/services/userService";

const updateUserSchema = z
  .object({
    fullName: z.string().min(1).max(255).optional(),
    role: z.enum(["admin", "host"]).optional(),
    isActive: z.boolean().optional(),
    password: z.string().min(8).optional(),
  })
  .refine((v) => Object.keys(v).length > 0, {
    message: "At least one field must be provided",
  });

export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const actor = await requireAdmin(request);
    const { id } = await context.params;
    const body = updateUserSchema.parse(await request.json());
    const user = await userService.updateUser(actor, id, body);
    return jsonOk({ user });
  } catch (error) {
    return handleRouteError(error);
  }
}
