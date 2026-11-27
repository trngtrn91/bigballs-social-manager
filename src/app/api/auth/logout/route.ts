import { AUTH_COOKIE_NAME } from "@/server/auth/jwt";
import { jsonOk } from "@/server/http/response";

export async function POST() {
  const response = jsonOk({ success: true });
  response.cookies.set(AUTH_COOKIE_NAME, "", {
    httpOnly: true,
    sameSite: "lax",
    path: "/",
    maxAge: 0,
  });
  return response;
}
