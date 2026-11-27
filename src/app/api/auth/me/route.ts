import type { NextRequest } from "next/server";
import { requireAuth } from "@/server/auth/guards";
import { handleRouteError, jsonOk } from "@/server/http/response";

export async function GET(request: NextRequest) {
  try {
    const user = await requireAuth(request);
    return jsonOk({ user });
  } catch (error) {
    return handleRouteError(error);
  }
}
