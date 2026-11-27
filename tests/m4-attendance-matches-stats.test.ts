import { eq, inArray } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as loginRoute } from "@/app/api/auth/login/route";
import { PATCH as updateMatchRoute } from "@/app/api/sessions/[id]/matches/[matchId]/route";
import {
  GET as listMatchesRoute,
  POST as createMatchRoute,
} from "@/app/api/sessions/[id]/matches/route";
import {
  DELETE as deleteParticipantRoute,
  PATCH as updateParticipantRoute,
} from "@/app/api/sessions/[id]/participants/[participantId]/route";
import {
  GET as listParticipantsRoute,
  POST as registerParticipantRoute,
} from "@/app/api/sessions/[id]/participants/route";
import { GET as getStatsRoute } from "@/app/api/sessions/[id]/stats/route";
import { POST as createSessionRoute } from "@/app/api/sessions/route";
import { db, pool } from "@/server/db";
import { payments, players, sessions } from "@/server/db/schema";
import { seedDatabase } from "../scripts/seed";

describe("Milestone 4: Attendance Management, Match History & Derived Stats", () => {
  let adminToken = "";
  let mainHostToken = "";
  let subHostToken = "";
  let adminId = "";
  let mainHostId = "";
  let subHostId = "";
  let playerIds: string[] = [];
  const createdSessionIds: string[] = [];

  async function loginAs(email: string, password: string): Promise<string> {
    const res = await loginRoute(
      new NextRequest("http://127.0.0.1:3000/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password }),
      }),
    );
    return (await res.json()).token;
  }

  beforeAll(async () => {
    const seed = await seedDatabase();
    adminId = seed.adminUser.id;
    mainHostId = seed.mainHostUser.id;
    subHostId = seed.subHostUser.id;

    adminToken = await loginAs("admin@bigballs.local", "Admin123!");
    mainHostToken = await loginAs("mainhost@bigballs.local", "Host123!");
    subHostToken = await loginAs("subhost@bigballs.local", "Host123!");

    const allPlayers = await db.select({ id: players.id }).from(players).limit(8);
    playerIds = allPlayers.map((p) => p.id);
  });

  afterAll(async () => {
    if (createdSessionIds.length > 0) {
      await db.delete(sessions).where(inArray(sessions.id, createdSessionIds));
    }
    await pool.end();
  });

  it("manages attendance lifecycle, price override, optimistic conflict, and soft-removal", async () => {
    const sessRes = await createSessionRoute(
      new NextRequest("http://127.0.0.1:3000/api/sessions", {
        method: "POST",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          name: "M4 Attendance Session",
          sessionDate: "2026-12-18",
          startTime: "18:00",
          endTime: "21:00",
          venue: "BigBalls D2",
          ticketPrice: 150000,
          maxCapacity: 12,
          courtCount: 2,
          mainHostId,
          subHosts: [
            {
              userId: subHostId,
              canManagePlayers: true,
              canRecordResults: true,
            },
          ],
        }),
      }),
    );
    const detail = await sessRes.json();
    const sid = detail.session.id;
    createdSessionIds.push(sid);

    const regRes = await registerParticipantRoute(
      new NextRequest(`http://127.0.0.1:3000/api/sessions/${sid}/participants`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${mainHostToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          playerId: playerIds[0],
          registrationStatus: "registered",
        }),
      }),
      { params: Promise.resolve({ id: sid }) },
    );
    expect(regRes.status).toBe(201);
    const { participant } = await regRes.json();
    expect(participant.attendanceStatus).toBe("pending");

    // Check in + pause + override ticket price -> updates unpaid payment row
    const checkInRes = await updateParticipantRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${sid}/participants/${participant.id}`,
        {
          method: "PATCH",
          headers: {
            authorization: `Bearer ${subHostToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            version: participant.version,
            attendanceStatus: "checked_in",
            pausedForRotation: true,
            ticketPriceOverride: 120000,
          }),
        },
      ),
      { params: Promise.resolve({ id: sid, participantId: participant.id }) },
    );
    expect(checkInRes.status).toBe(200);
    const { participant: updated } = await checkInRes.json();
    expect(updated.attendanceStatus).toBe("checked_in");
    expect(updated.checkedInAt).toBeTruthy();
    expect(updated.pausedForRotation).toBe(true);
    expect(updated.version).toBe(2);

    const [payRow] = await db
      .select()
      .from(payments)
      .where(eq(payments.sessionParticipantId, participant.id));
    expect(payRow.amountDue).toBe(120000);

    // Stale version -> 409 Conflict
    const staleRes = await updateParticipantRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${sid}/participants/${participant.id}`,
        {
          method: "PATCH",
          headers: {
            authorization: `Bearer ${mainHostToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            version: 1,
            attendanceStatus: "absent",
          }),
        },
      ),
      { params: Promise.resolve({ id: sid, participantId: participant.id }) },
    );
    expect(staleRes.status).toBe(409);

    // Soft remove
    const delRes = await deleteParticipantRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${sid}/participants/${participant.id}`,
        {
          method: "DELETE",
          headers: { authorization: `Bearer ${mainHostToken}` },
        },
      ),
      { params: Promise.resolve({ id: sid, participantId: participant.id }) },
    );
    expect(delRes.status).toBe(200);

    const listRes = await listParticipantsRoute(
      new NextRequest(`http://127.0.0.1:3000/api/sessions/${sid}/participants`, {
        headers: { authorization: `Bearer ${mainHostToken}` },
      }),
      { params: Promise.resolve({ id: sid }) },
    );
    const listJson = await listRes.json();
    expect(listJson.participants).toHaveLength(0);
  });

  it("records match history and derives exact player statistics without independent counters", async () => {
    const sessRes = await createSessionRoute(
      new NextRequest("http://127.0.0.1:3000/api/sessions", {
        method: "POST",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          name: "M4 Match & Stats Session",
          sessionDate: "2026-12-19",
          startTime: "18:00",
          endTime: "22:00",
          venue: "BigBalls D2",
          ticketPrice: 150000,
          maxCapacity: 16,
          targetMatchesPerPlayer: 2,
          courtCount: 2,
          mainHostId,
          subHosts: [{ userId: subHostId, canRecordResults: true }],
        }),
      }),
    );
    const detail = await sessRes.json();
    const sid = detail.session.id;
    const court1Id = detail.courts[0].id;
    const court2Id = detail.courts[1].id;
    createdSessionIds.push(sid);

    // Register 6 players as walk_in (auto checked_in)
    const sixPlayers = playerIds.slice(0, 6);
    for (const pid of sixPlayers) {
      await registerParticipantRoute(
        new NextRequest(
          `http://127.0.0.1:3000/api/sessions/${sid}/participants`,
          {
            method: "POST",
            headers: {
              authorization: `Bearer ${mainHostToken}`,
              "content-type": "application/json",
            },
            body: JSON.stringify({
              playerId: pid,
              registrationStatus: "walk_in",
            }),
          },
        ),
        { params: Promise.resolve({ id: sid }) },
      );
    }

    // Duplicate player in same match -> 400
    const badMatchRes = await createMatchRoute(
      new NextRequest(`http://127.0.0.1:3000/api/sessions/${sid}/matches`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${subHostToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          courtId: court1Id,
          team1: [sixPlayers[0], sixPlayers[1]],
          team2: [sixPlayers[1], sixPlayers[2]],
        }),
      }),
      { params: Promise.resolve({ id: sid }) },
    );
    expect(badMatchRes.status).toBe(400);

    // Match 1: [0,1] vs [2,3] -> 11:5 (Team 1 wins)
    const m1Res = await createMatchRoute(
      new NextRequest(`http://127.0.0.1:3000/api/sessions/${sid}/matches`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${subHostToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          courtId: court1Id,
          team1: [sixPlayers[0], sixPlayers[1]],
          team2: [sixPlayers[2], sixPlayers[3]],
          status: "completed",
          team1Score: 11,
          team2Score: 5,
        }),
      }),
      { params: Promise.resolve({ id: sid }) },
    );
    expect(m1Res.status).toBe(201);
    const { match: m1 } = await m1Res.json();
    expect(m1.winnerTeam).toBe(1);

    // Match 2: [0,4] vs [2,5] -> initially in_progress, then updated to completed 8:11
    const m2Create = await createMatchRoute(
      new NextRequest(`http://127.0.0.1:3000/api/sessions/${sid}/matches`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${mainHostToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          courtId: court2Id,
          team1: [sixPlayers[0], sixPlayers[4]],
          team2: [sixPlayers[2], sixPlayers[5]],
          status: "in_progress",
        }),
      }),
      { params: Promise.resolve({ id: sid }) },
    );
    expect(m2Create.status).toBe(201);
    const { match: m2Draft } = await m2Create.json();

    const m2Patch = await updateMatchRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${sid}/matches/${m2Draft.id}`,
        {
          method: "PATCH",
          headers: {
            authorization: `Bearer ${mainHostToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            version: m2Draft.version,
            status: "completed",
            team1Score: 8,
            team2Score: 11,
          }),
        },
      ),
      { params: Promise.resolve({ id: sid, matchId: m2Draft.id }) },
    );
    expect(m2Patch.status).toBe(200);
    const { match: m2 } = await m2Patch.json();
    expect(m2.winnerTeam).toBe(2);

    // Stale match update -> 409 Conflict
    const staleMatch = await updateMatchRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${sid}/matches/${m2Draft.id}`,
        {
          method: "PATCH",
          headers: {
            authorization: `Bearer ${mainHostToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            version: 1,
            team1Score: 15,
          }),
        },
      ),
      { params: Promise.resolve({ id: sid, matchId: m2Draft.id }) },
    );
    expect(staleMatch.status).toBe(409);

    // Match 3: [1,4] vs [3,5] -> 11:9 (Team 1 wins)
    const m3Res = await createMatchRoute(
      new NextRequest(`http://127.0.0.1:3000/api/sessions/${sid}/matches`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${mainHostToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          courtId: court1Id,
          team1: [sixPlayers[1], sixPlayers[4]],
          team2: [sixPlayers[3], sixPlayers[5]],
          status: "completed",
          team1Score: 11,
          team2Score: 9,
        }),
      }),
      { params: Promise.resolve({ id: sid }) },
    );
    expect(m3Res.status).toBe(201);

    // Check listMatches returns all 3
    const listRes = await listMatchesRoute(
      new NextRequest(`http://127.0.0.1:3000/api/sessions/${sid}/matches`, {
        headers: { authorization: `Bearer ${mainHostToken}` },
      }),
      { params: Promise.resolve({ id: sid }) },
    );
    const listJson = await listRes.json();
    expect(listJson.matches).toHaveLength(3);

    // Check derived stats!
    const statsRes = await getStatsRoute(
      new NextRequest(`http://127.0.0.1:3000/api/sessions/${sid}/stats`, {
        headers: { authorization: `Bearer ${mainHostToken}` },
      }),
      { params: Promise.resolve({ id: sid }) },
    );
    expect(statsRes.status).toBe(200);
    const stats = await statsRes.json();
    expect(stats.totalCompletedMatches).toBe(3);
    expect(stats.averageMatchesPerPlayer).toBe(2);
    expect(stats.playersBelowTarget).toBe(0);

    const p0 = stats.players.find(
      (p: { playerId: string }) => p.playerId === sixPlayers[0],
    );
    expect(p0.matchesPlayed).toBe(2);
    expect(p0.wins).toBe(1);
    expect(p0.losses).toBe(1);
    expect(p0.lastMatchNumber).toBe(2);
    expect(p0.sitOuts).toBe(1);
    expect(p0.consecutiveSitOuts).toBe(1);
    expect(p0.previousPartners).toEqual(
      expect.arrayContaining([sixPlayers[1], sixPlayers[4]]),
    );
    expect(p0.opponentCounts[sixPlayers[2]]).toBe(2);

    // Closed session rejects match creation -> 403
    await db
      .update(sessions)
      .set({ status: "closed", closedAt: new Date(), closedBy: adminId })
      .where(eq(sessions.id, sid));

    const closedMatchRes = await createMatchRoute(
      new NextRequest(`http://127.0.0.1:3000/api/sessions/${sid}/matches`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          courtId: court1Id,
          team1: [sixPlayers[0], sixPlayers[1]],
          team2: [sixPlayers[2], sixPlayers[3]],
        }),
      }),
      { params: Promise.resolve({ id: sid }) },
    );
    expect(closedMatchRes.status).toBe(403);
  });
});
