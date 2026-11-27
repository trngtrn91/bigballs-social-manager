import { SignJWT, jwtVerify } from "jose";
import { config } from "../config";

export const AUTH_COOKIE_NAME = "bb_token";

export interface JwtPayloadData {
  sub: string;
  email: string;
  role: "admin" | "host";
}

function getSecretKey(): Uint8Array {
  return new TextEncoder().encode(config.jwtSecret);
}

export async function signAccessToken(payload: JwtPayloadData): Promise<string> {
  return new SignJWT({
    email: payload.email,
    role: payload.role,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(payload.sub)
    .setIssuedAt()
    .setExpirationTime(config.jwtExpiresIn)
    .sign(getSecretKey());
}

export async function verifyAccessToken(
  token: string,
): Promise<JwtPayloadData> {
  const { payload } = await jwtVerify(token, getSecretKey(), {
    algorithms: ["HS256"],
  });

  if (
    typeof payload.sub !== "string" ||
    typeof payload.email !== "string" ||
    (payload.role !== "admin" && payload.role !== "host")
  ) {
    throw new Error("Invalid token payload");
  }

  return {
    sub: payload.sub,
    email: payload.email,
    role: payload.role,
  };
}
