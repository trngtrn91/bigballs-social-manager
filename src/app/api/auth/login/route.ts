import type { NextRequest } from "next/server";
import { z } from "zod";
import { AUTH_COOKIE_NAME } from "@/server/auth/jwt";
import { handleRouteError, jsonOk } from "@/server/http/response";
import { authService } from "@/server/services/authService";

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function POST(request: NextRequest) {
  try {
    const body = loginSchema.parse(await request.json());
    const result = await authService.login(body.email, body.password);

    const response = jsonOk({
      token: result.token,
      user: result.user,
    });

    response.cookies.set(AUTH_COOKIE_NAME, result.token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 60 * 60 * 24 * 7,
    });

    return response;
  } catch (error) {
    return handleRouteError(error);
  }
}
