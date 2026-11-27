import { eq, inArray } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as loginRoute } from "@/app/api/auth/login/route";
import {
  DELETE as deleteCourtRoute,
  PATCH as updateCourtRoute,
} from "@/app/api/sessions/[id]/courts/[courtId]/route";
import {
  GET as listCourtsRoute,
  POST as createCourtRoute,
} from "@/app/api/sessions/[id]/courts/route";
import { POST as createSessionRoute } from "@/app/api/sessions/route";
import { db, pool } from "@/server/db";
import { matches, sessions } from "@/server/db/schema";
import { seedDatabase } from "../scripts/seed";

describe("Milestone 3: Court Management & Availability Windows", () => {
  let adminToken = "";
  let mainHostToken = "";
  let subHostToken = "";
  let thursdaySessionId = "";
  let adminId = "";
  let mainHostId = "";

  const createdSessionIds: string[] = [];

  async function loginAs(email: string, password: string): Promise<string> {
    const res = await loginRoute(
      new NextRequest("http://127.0.0.1:3000/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      }),
    );
    const json = await res.json();
    return json.token;
  }

  beforeAll(async () => {
    const seed = await seedDatabase();
    thursdaySessionId = seed.thursdaySessionId!;
    adminId = seed.adminUser.id;
    mainHostId = seed.mainHostUser.id;
    adminToken = await loginAs("admin@bigballs.local", "Admin123!");
    mainHostToken = await loginAs("mainhost@bigballs.local", "Host123!");
    subHostToken = await loginAs("subhost@bigballs.local", "Host123!");
  });

  afterAll(async () => {
    if (createdSessionIds.length > 0) {
      await db.delete(sessions).where(inArray(sessions.id, createdSessionIds));
    }
    await pool.end();
  });

  it("filters Scenario B staggered court availability accurately by atTime", async () => {
    const sessRes = await createSessionRoute(
      new NextRequest("http://127.0.0.1:3000/api/sessions", {
        method: "POST",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          name: "M3 Scenario B Isolated Session",
          sessionDate: "2026-12-14",
          startTime: "18:00",
          endTime: "22:00",
          venue: "BigBalls D2",
          ticketPrice: 150000,
          maxCapacity: 20,
          mainHostId,
          courts: [
            { name: "Court 1", availableFrom: "18:00", availableUntil: "22:00" },
            { name: "Court 2", availableFrom: "18:00", availableUntil: "22:00" },
            { name: "Court 3", availableFrom: "18:00", availableUntil: "20:00" },
            { name: "Court 4", availableFrom: "19:00", availableUntil: "22:00" },
          ],
        }),
      }),
    );
    expect(sessRes.status).toBe(201);
    const scenarioBId = (await sessRes.json()).session.id;
    createdSessionIds.push(scenarioBId);

    const at1830 = await listCourtsRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${scenarioBId}/courts?atTime=18:30`,
        { headers: { authorization: `Bearer ${mainHostToken}` } },
      ),
      { params: Promise.resolve({ id: scenarioBId }) },
    );
    expect(at1830.status).toBe(200);
    const j1830 = await at1830.json();
    expect(j1830.availableCourtIds).toHaveLength(3);

    const at1930 = await listCourtsRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${scenarioBId}/courts?atTime=19:30`,
        { headers: { authorization: `Bearer ${mainHostToken}` } },
      ),
      { params: Promise.resolve({ id: scenarioBId }) },
    );
    const j1930 = await at1930.json();
    expect(j1930.availableCourtIds).toHaveLength(4);

    const at2030 = await listCourtsRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${scenarioBId}/courts?atTime=20:30`,
        { headers: { authorization: `Bearer ${mainHostToken}` } },
      ),
      { params: Promise.resolve({ id: scenarioBId }) },
    );
    const j2030 = await at2030.json();
    expect(j2030.availableCourtIds).toHaveLength(3);
    const names2030 = j2030.courts
      .filter((c: { id: string }) => j2030.availableCourtIds.includes(c.id))
      .map((c: { name: string }) => c.name);
    expect(names2030).toEqual(["Court 1", "Court 2", "Court 4"]);
  });

  it("creates, edits multi-window courts, toggles pause/enable, and validates windows + optimistic locking", async () => {
    const sessRes = await createSessionRoute(
      new NextRequest("http://127.0.0.1:3000/api/sessions", {
        method: "POST",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          name: "M3 Court Test Session",
          sessionDate: "2026-12-15",
          startTime: "18:00",
          endTime: "22:00",
          venue: "BigBalls D2",
          ticketPrice: 150000,
          maxCapacity: 20,
          courtCount: 2,
          mainHostId,
        }),
      }),
    );
    expect(sessRes.status).toBe(201);
    const detail = await sessRes.json();
    const sid = detail.session.id;
    createdSessionIds.push(sid);

    // Add Court 3 with split availability windows
    const addRes = await createCourtRoute(
      new NextRequest(`http://127.0.0.1:3000/api/sessions/${sid}/courts`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${mainHostToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          name: "Court 3",
          availability: [
            { availableFrom: "18:00", availableUntil: "19:30" },
            { availableFrom: "20:00", availableUntil: "22:00" },
          ],
        }),
      }),
      { params: Promise.resolve({ id: sid }) },
    );
    expect(addRes.status).toBe(201);
    const { court: court3 } = await addRes.json();
    expect(court3.availability).toHaveLength(2);

    // Duplicate court name -> 409
    const dupNameRes = await createCourtRoute(
      new NextRequest(`http://127.0.0.1:3000/api/sessions/${sid}/courts`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${mainHostToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ name: "Court 3" }),
      }),
      { params: Promise.resolve({ id: sid }) },
    );
    expect(dupNameRes.status).toBe(409);

    // Overlapping windows -> 400
    const overlapRes = await updateCourtRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${sid}/courts/${court3.id}`,
        {
          method: "PATCH",
          headers: {
            authorization: `Bearer ${mainHostToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            version: court3.version,
            availability: [
              { availableFrom: "18:00", availableUntil: "20:00" },
              { availableFrom: "19:30", availableUntil: "22:00" },
            ],
          }),
        },
      ),
      { params: Promise.resolve({ id: sid, courtId: court3.id }) },
    );
    expect(overlapRes.status).toBe(400);

    // Outside session hours -> 400
    const outsideRes = await updateCourtRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${sid}/courts/${court3.id}`,
        {
          method: "PATCH",
          headers: {
            authorization: `Bearer ${mainHostToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            version: court3.version,
            availability: [{ availableFrom: "17:00", availableUntil: "22:00" }],
          }),
        },
      ),
      { params: Promise.resolve({ id: sid, courtId: court3.id }) },
    );
    expect(outsideRes.status).toBe(400);

    // Pause court -> removed from availableCourtIds at 18:30
    const pauseRes = await updateCourtRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${sid}/courts/${court3.id}`,
        {
          method: "PATCH",
          headers: {
            authorization: `Bearer ${mainHostToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            version: court3.version,
            isEnabled: false,
          }),
        },
      ),
      { params: Promise.resolve({ id: sid, courtId: court3.id }) },
    );
    expect(pauseRes.status).toBe(200);
    const { court: pausedCourt } = await pauseRes.json();
    expect(pausedCourt.isEnabled).toBe(false);
    expect(pausedCourt.version).toBe(2);

    const checkPaused = await listCourtsRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${sid}/courts?atTime=18:30`,
        { headers: { authorization: `Bearer ${mainHostToken}` } },
      ),
      { params: Promise.resolve({ id: sid }) },
    );
    const pausedJson = await checkPaused.json();
    expect(pausedJson.availableCourtIds).not.toContain(court3.id);

    // Stale version=1 -> 409 Conflict
    const staleRes = await updateCourtRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${sid}/courts/${court3.id}`,
        {
          method: "PATCH",
          headers: {
            authorization: `Bearer ${mainHostToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            version: 1,
            isEnabled: true,
          }),
        },
      ),
      { params: Promise.resolve({ id: sid, courtId: court3.id }) },
    );
    expect(staleRes.status).toBe(409);

    // Delete Court 3 cleanly (no matches)
    const delRes = await deleteCourtRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${sid}/courts/${court3.id}`,
        {
          method: "DELETE",
          headers: { authorization: `Bearer ${mainHostToken}` },
        },
      ),
      { params: Promise.resolve({ id: sid, courtId: court3.id }) },
    );
    expect(delRes.status).toBe(200);

    // Protect court that has a recorded match from deletion -> 409
    const court1 = detail.courts[0];
    await db.insert(matches).values({
      sessionId: sid,
      courtId: court1.id,
      matchNumber: 1,
      status: "completed",
      recordedBy: adminId,
    });
    const blockedDel = await deleteCourtRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${sid}/courts/${court1.id}`,
        {
          method: "DELETE",
          headers: { authorization: `Bearer ${mainHostToken}` },
        },
      ),
      { params: Promise.resolve({ id: sid, courtId: court1.id }) },
    );
    expect(blockedDel.status).toBe(409);
  });

  it("enforces canManageCourts RBAC and closed-session protection", async () => {
    // Sub-host on Thursday session has canManageCourts = false -> 403
    const subHostPost = await createCourtRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${thursdaySessionId}/courts`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${subHostToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ name: "Court 99" }),
        },
      ),
      { params: Promise.resolve({ id: thursdaySessionId }) },
    );
    expect(subHostPost.status).toBe(403);

    // Closed session rejects court creation even for Admin -> 403
    const [closedSession] = await db
      .insert(sessions)
      .values({
        name: "M3 Closed Session",
        sessionDate: "2026-11-10",
        startTime: "18:00:00",
        endTime: "21:00:00",
        venue: "BigBalls D2",
        ticketPrice: 150000,
        maxCapacity: 16,
        status: "closed",
        closedAt: new Date(),
        closedBy: adminId,
        createdBy: adminId,
      })
      .returning();
    createdSessionIds.push(closedSession.id);

    const closedRes = await createCourtRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${closedSession.id}/courts`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${adminToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ name: "Court 1" }),
        },
      ),
      { params: Promise.resolve({ id: closedSession.id }) },
    );
    expect(closedRes.status).toBe(403);
  });
});
