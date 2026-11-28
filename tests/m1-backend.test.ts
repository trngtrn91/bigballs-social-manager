import { count, eq, sql } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET as getMeRoute } from "@/app/api/auth/me/route";
import { POST as loginRoute } from "@/app/api/auth/login/route";
import { GET as getDashboardRoute } from "@/app/api/dashboard/route";
import { GET as getHealthRoute } from "@/app/api/health/route";
import { GET as listUsersRoute } from "@/app/api/users/route";
import { seedDatabase } from "../scripts/seed";
import { requireSessionPermission } from "@/server/auth/guards";
import { db, pool } from "@/server/db";
import {
  courtAvailability,
  courts,
  matchPlayers,
  matches,
  payments,
  players,
  sessionParticipants,
  sessions,
  sessionTemplates,
  users,
} from "@/server/db/schema";
import { ForbiddenError } from "@/server/http/errors";
import { toSafeUser, userRepo } from "@/server/repositories/userRepo";

const EXPECTED_TABLES = [
  "users",
  "players",
  "session_templates",
  "sessions",
  "session_hosts",
  "session_participants",
  "courts",
  "court_availability",
  "rotation_rounds",
  "matches",
  "match_players",
  "payments",
  "session_expenses",
  "audit_logs",
];

describe("Milestone 1: DB Schema, Seed, Auth & RBAC", () => {
  let thursdaySessionId = "";

  beforeAll(async () => {
    const res = await seedDatabase();
    await seedDatabase();
    thursdaySessionId = res.thursdaySessionId!;
  });

  afterAll(async () => {
    await pool.end();
  });

  it("has all 14 normalized tables created in PostgreSQL", async () => {
    const result = await db.execute(sql`
      SELECT table_name
      FROM information_schema.tables
      WHERE table_schema = 'public'
      AND table_type = 'BASE TABLE'
    `);
    const tableNames = result.rows.map((r) => String(r.table_name));
    for (const expected of EXPECTED_TABLES) {
      expect(tableNames).toContain(expected);
    }
  });

  it("seeds idempotently with VND pricing and Scenario A/B demo data", async () => {
    const [{ total: userCount }] = await db.select({ total: count() }).from(users);
    const [{ total: playerCount }] = await db.select({ total: count() }).from(players);
    const [{ total: templateCount }] = await db
      .select({ total: count() })
      .from(sessionTemplates);
    const [{ total: sessionCount }] = await db
      .select({ total: count() })
      .from(sessions);
    const [{ total: courtCount }] = await db
      .select({ total: count() })
      .from(courts)
      .where(eq(courts.sessionId, thursdaySessionId));
    const [{ total: participantCount }] = await db
      .select({ total: count() })
      .from(sessionParticipants)
      .where(eq(sessionParticipants.sessionId, thursdaySessionId));

    expect(Number(userCount)).toBeGreaterThanOrEqual(3);
    expect(Number(playerCount)).toBeGreaterThanOrEqual(20);
    expect(Number(templateCount)).toBeGreaterThanOrEqual(3);
    expect(Number(sessionCount)).toBeGreaterThanOrEqual(2);
    expect(Number(courtCount)).toBeGreaterThanOrEqual(4);
    expect(Number(participantCount)).toBeGreaterThanOrEqual(16);

    // Re-running seedDatabase must not duplicate any rows
    await seedDatabase();
    const [{ total: courtCountAfter }] = await db
      .select({ total: count() })
      .from(courts)
      .where(eq(courts.sessionId, thursdaySessionId));
    expect(Number(courtCountAfter)).toBe(Number(courtCount));

    const [thursday] = await db
      .select()
      .from(sessions)
      .where(eq(sessions.id, thursdaySessionId));
    expect(thursday.ticketPrice).toBe(150000);
    expect(thursday.targetMatchesPerPlayer).toBe(9);

    const paymentRows = await db
      .select()
      .from(payments)
      .innerJoin(
        sessionParticipants,
        eq(payments.sessionParticipantId, sessionParticipants.id),
      )
      .where(eq(sessionParticipants.sessionId, thursdaySessionId));
    expect(paymentRows.length).toBeGreaterThanOrEqual(16);
    expect(paymentRows[0].payments.amountDue).toBe(150000);
  });

  it("enforces database constraints (unique reclub_id, time windows, match_players slots)", async () => {
    await expect(
      db.insert(players).values({
        fullName: "Duplicate Reclub Test",
        reclubId: "RC-BB-001",
      }),
    ).rejects.toThrow();

    const admin = await userRepo.findByEmail("admin@bigballs.local");
    await expect(
      db.insert(sessions).values({
        name: "Invalid Time Session",
        sessionDate: "2026-12-01",
        startTime: "20:00:00",
        endTime: "18:00:00",
        venue: "Test",
        ticketPrice: 150000,
        maxCapacity: 16,
        createdBy: admin!.id,
      }),
    ).rejects.toThrow();

    const [court] = await db
      .select()
      .from(courts)
      .where(eq(courts.sessionId, thursdaySessionId))
      .limit(1);

    await expect(
      db.insert(courtAvailability).values({
        courtId: court.id,
        availableFrom: "22:00:00",
        availableUntil: "18:00:00",
      }),
    ).rejects.toThrow();

    const [p1] = await db.select().from(players).limit(1);
    const [createdMatch] = await db
      .insert(matches)
      .values({
        sessionId: thursdaySessionId,
        courtId: court.id,
        matchNumber: 9999,
        status: "scheduled",
      })
      .returning();

    try {
      await db.insert(matchPlayers).values({
        matchId: createdMatch.id,
        playerId: p1.id,
        teamNumber: 1,
        slot: 1,
      });

      await expect(
        db.insert(matchPlayers).values({
          matchId: createdMatch.id,
          playerId: p1.id,
          teamNumber: 2,
          slot: 1,
        }),
      ).rejects.toThrow();
    } finally {
      await db.delete(matches).where(eq(matches.id, createdMatch.id));
    }
  });

  it("authenticates via /api/auth/login, /api/auth/me, and serves /api/health & /api/dashboard", async () => {
    const healthRes = await getHealthRoute();
    expect(healthRes.status).toBe(200);
    const healthJson = await healthRes.json();
    expect(healthJson).toEqual({
      status: "ok",
      db: "connected",
      currency: "VND",
    });

    const badLoginReq = new NextRequest("http://127.0.0.1:3000/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: "admin@bigballs.local",
        password: "WrongPassword",
      }),
      headers: { "content-type": "application/json" },
    });
    const badLoginRes = await loginRoute(badLoginReq);
    expect(badLoginRes.status).toBe(401);

    const loginReq = new NextRequest("http://127.0.0.1:3000/api/auth/login", {
      method: "POST",
      body: JSON.stringify({
        email: "admin@bigballs.local",
        password: "Admin123!",
      }),
      headers: { "content-type": "application/json" },
    });
    const loginRes = await loginRoute(loginReq);
    expect(loginRes.status).toBe(200);
    const loginJson = await loginRes.json();
    expect(loginJson.token).toBeTruthy();
    expect(loginJson.user.role).toBe("admin");

    const unauthMe = await getMeRoute(
      new NextRequest("http://127.0.0.1:3000/api/auth/me"),
    );
    expect(unauthMe.status).toBe(401);

    const meRes = await getMeRoute(
      new NextRequest("http://127.0.0.1:3000/api/auth/me", {
        headers: { authorization: `Bearer ${loginJson.token}` },
      }),
    );
    expect(meRes.status).toBe(200);
    const meJson = await meRes.json();
    expect(meJson.user.email).toBe("admin@bigballs.local");

    const dashRes = await getDashboardRoute(
      new NextRequest("http://127.0.0.1:3000/api/dashboard", {
        headers: { authorization: `Bearer ${loginJson.token}` },
      }),
    );
    expect(dashRes.status).toBe(200);
    const dashJson = await dashRes.json();
    expect(dashJson.currency).toBe("VND");
    expect(dashJson.totalPlayers).toBeGreaterThanOrEqual(20);
    expect(dashJson.activeSessions.length).toBeGreaterThanOrEqual(1);
    expect(dashJson.upcomingSessions.length).toBeGreaterThanOrEqual(1);

    // Regression: foreign Bearer header (e.g., Netlify Private SSO) must fall back to valid bb_token cookie
    const ssoShadowRes = await getDashboardRoute(
      new NextRequest("http://127.0.0.1:3000/api/dashboard", {
        headers: {
          authorization: "Bearer external.netlify.sso.token",
          cookie: `bb_token=${loginJson.token}`,
        },
      }),
    );
    expect(ssoShadowRes.status).toBe(200);
    const ssoShadowJson = await ssoShadowRes.json();
    expect(ssoShadowJson.currency).toBe("VND");
  });

  it("enforces Admin vs Main Host vs Sub-host permissions and closed-session lock", async () => {
    const hostLoginRes = await loginRoute(
      new NextRequest("http://127.0.0.1:3000/api/auth/login", {
        method: "POST",
        body: JSON.stringify({
          email: "subhost@bigballs.local",
          password: "Host123!",
        }),
        headers: { "content-type": "application/json" },
      }),
    );
    const { token: subHostToken } = await hostLoginRes.json();

    const hostUsersRes = await listUsersRoute(
      new NextRequest("http://127.0.0.1:3000/api/users", {
        headers: { authorization: `Bearer ${subHostToken}` },
      }),
    );
    expect(hostUsersRes.status).toBe(403);

    const mainHost = toSafeUser((await userRepo.findByEmail("mainhost@bigballs.local"))!);
    const subHost = toSafeUser((await userRepo.findByEmail("subhost@bigballs.local"))!);

    await expect(
      requireSessionPermission(mainHost, thursdaySessionId, "canManagePayments"),
    ).resolves.toBeTruthy();

    await expect(
      requireSessionPermission(subHost, thursdaySessionId, "canManageRotations"),
    ).resolves.toBeTruthy();

    await expect(
      requireSessionPermission(subHost, thursdaySessionId, "canManagePayments"),
    ).rejects.toBeInstanceOf(ForbiddenError);

    const admin = await userRepo.findByEmail("admin@bigballs.local");
    const [closedSession] = await db
      .insert(sessions)
      .values({
        name: "Closed Session Guard Test",
        sessionDate: "2026-11-20",
        startTime: "18:00:00",
        endTime: "21:00:00",
        venue: "Test",
        ticketPrice: 150000,
        maxCapacity: 16,
        status: "closed",
        closedAt: new Date(),
        closedBy: admin!.id,
        createdBy: admin!.id,
      })
      .returning();

    try {
      await expect(
        requireSessionPermission(
          toSafeUser(admin!),
          closedSession.id,
          "canManagePlayers",
        ),
      ).rejects.toBeInstanceOf(ForbiddenError);

      await expect(
        requireSessionPermission(toSafeUser(admin!), closedSession.id, "view"),
      ).resolves.toBeTruthy();
    } finally {
      await db.delete(sessions).where(eq(sessions.id, closedSession.id));
    }
  });
});
