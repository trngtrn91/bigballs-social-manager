import type { NextRequest } from "next/server";
import { z } from "zod";
import { requireAdmin } from "@/server/auth/guards";
import { handleRouteError, jsonOk } from "@/server/http/response";
import { userService } from "@/server/services/userService";

const createUserSchema = z.object({
  email: z.string().email(),
  password: z.string().min(8),
  fullName: z.string().min(1).max(255),
  role: z.enum(["admin", "host"]).default("host"),
});

export async function GET(request: NextRequest) {
  try {
    await requireAdmin(request);
    const users = await userService.listUsers();
    return jsonOk({ users });
  } catch (error) {
    return handleRouteError(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    const actor = await requireAdmin(request);
    const body = createUserSchema.parse(await request.json());
    const user = await userService.createUser(actor, body);
    return jsonOk({ user }, 201);
  } catch (error) {
    return handleRouteError(error);
  }
}
