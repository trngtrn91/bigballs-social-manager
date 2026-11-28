import type { NextRequest } from "next/server";
import { ForbiddenError, NotFoundError, UnauthorizedError } from "../http/errors";
import { sessionRepo } from "../repositories/sessionRepo";
import { toSafeUser, userRepo, type SafeUser } from "../repositories/userRepo";
import { AUTH_COOKIE_NAME, verifyAccessToken } from "./jwt";

export type SessionPermissionKey =
  | "view"
  | "canManagePlayers"
  | "canManageCourts"
  | "canManageRotations"
  | "canRecordResults"
  | "canManagePayments"
  | "manageSession"
  | "closeSession";

function extractCandidateTokens(request: NextRequest): string[] {
  const candidates: string[] = [];
  const authHeader = request.headers.get("authorization");
  if (authHeader?.startsWith("Bearer ")) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) {
      candidates.push(bearer);
    }
  }

  const cookieToken = request.cookies.get(AUTH_COOKIE_NAME)?.value?.trim();
  if (cookieToken && !candidates.includes(cookieToken)) {
    candidates.push(cookieToken);
  }

  return candidates;
}

export async function getAuthUser(
  request: NextRequest,
): Promise<SafeUser | null> {
  const tokens = extractCandidateTokens(request);
  if (tokens.length === 0) return null;

  for (const token of tokens) {
    try {
      const payload = await verifyAccessToken(token);
      const user = await userRepo.findById(payload.sub);
      if (user && user.isActive) {
        return toSafeUser(user);
      }
    } catch {
      // Ignore invalid/foreign Bearer tokens (e.g., Netlify Private SSO) and check remaining candidates.
    }
  }

  console.warn("[AUTH_REJECT]", {
    path: request.nextUrl.pathname,
    candidateCount: tokens.length,
    hasAuthHeader: Boolean(request.headers.get("authorization")),
    hasCookie: Boolean(request.cookies.get(AUTH_COOKIE_NAME)?.value),
  });
  return null;
}

export async function requireAuth(request: NextRequest): Promise<SafeUser> {
  const user = await getAuthUser(request);
  if (!user) {
    throw new UnauthorizedError("Authentication required");
  }
  return user;
}

export async function requireAdmin(request: NextRequest): Promise<SafeUser> {
  const user = await requireAuth(request);
  if (user.role !== "admin") {
    throw new ForbiddenError("Admin access required");
  }
  return user;
}

export async function requireSessionPermission(
  user: SafeUser,
  sessionId: string,
  permission: SessionPermissionKey,
  options?: { requireWritable?: boolean },
) {
  const session = await sessionRepo.findById(sessionId);
  if (!session) {
    throw new NotFoundError("Session not found");
  }

  const requireWritable = options?.requireWritable ?? permission !== "view";
  if (requireWritable && session.status === "closed") {
    throw new ForbiddenError(
      "Session is closed and read-only. Ask an Admin to reopen it.",
    );
  }

  if (user.role === "admin") {
    return { session, hostAssignment: null };
  }

  const assignment = await sessionRepo.findHostAssignment(sessionId, user.id);
  if (!assignment) {
    throw new ForbiddenError("You are not assigned to this session");
  }

  if (permission === "view") {
    return { session, hostAssignment: assignment };
  }

  if (assignment.hostRole === "main_host") {
    return { session, hostAssignment: assignment };
  }

  if (permission === "manageSession" || permission === "closeSession") {
    throw new ForbiddenError(
      "Only Main Host or Admin can perform this session-level action",
    );
  }

  if (!assignment[permission]) {
    throw new ForbiddenError(
      `Missing session permission: ${permission}`,
    );
  }

  return { session, hostAssignment: assignment };
}
