import type { NextRequest } from "next/server";
import { requireAuth } from "@/server/auth/guards";
import { handleRouteError, jsonOk } from "@/server/http/response";
import { userRepo } from "@/server/repositories/userRepo";

export async function GET(request: NextRequest) {
  try {
    await requireAuth(request);
    const hosts = await userRepo.listActiveHosts();
    return jsonOk({ hosts });
  } catch (error) {
    return handleRouteError(error);
  }
}
