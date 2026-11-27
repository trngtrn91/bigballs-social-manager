import { eq, inArray } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as loginRoute } from "@/app/api/auth/login/route";
import { PATCH as updatePlayerRoute } from "@/app/api/players/[id]/route";
import { GET as listPlayersRoute, POST as createPlayerRoute } from "@/app/api/players/route";
import {
  findRepeatPartnersForPlacement,
  findRepeatPartnersForSwap,
  findRepeatPartnersInSlots,
} from "@/lib/rotations/repeatPartnerCheck";
import { PATCH as updateMatchRoute } from "@/app/api/sessions/[id]/matches/[matchId]/route";
import { PATCH as updateParticipantRoute } from "@/app/api/sessions/[id]/participants/[participantId]/route";
import {
  GET as listParticipantsRoute,
  POST as registerParticipantRoute,
} from "@/app/api/sessions/[id]/participants/route";
import { POST as assignQueueRoute } from "@/app/api/sessions/[id]/queues/[queueId]/assign/route";
import { PUT as updateQueueRoute } from "@/app/api/sessions/[id]/queues/[queueId]/route";
import { GET as listQueuesRoute } from "@/app/api/sessions/[id]/queues/route";
import { POST as swapQueuesRoute } from "@/app/api/sessions/[id]/queues/swap/route";
import { GET as getStatsRoute } from "@/app/api/sessions/[id]/stats/route";
import { POST as createSessionRoute } from "@/app/api/sessions/route";
import { db, pool } from "@/server/db";
import { payments, players, sessions } from "@/server/db/schema";
import { seedDatabase } from "../scripts/seed";

describe("Increment A: 6-Queue Staging Rack, Member Exemption & No-Show Counts", () => {
  let adminToken = "";
  let mainHostToken = "";
  let mainHostId = "";
  let existingPlayerIds: string[] = [];
  const createdSessionIds: string[] = [];
  const createdPlayerIds: string[] = [];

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
    mainHostId = seed.mainHostUser.id;
    adminToken = await loginAs("admin@bigballs.local", "Admin123!");
    mainHostToken = await loginAs("mainhost@bigballs.local", "Host123!");

    const rows = await db.select({ id: players.id }).from(players).limit(8);
    existingPlayerIds = rows.map((r) => r.id);
  });

  afterAll(async () => {
    if (createdSessionIds.length > 0) {
      await db.delete(sessions).where(inArray(sessions.id, createdSessionIds));
    }
    if (createdPlayerIds.length > 0) {
      await db.delete(players).where(inArray(players.id, createdPlayerIds));
    }
    await pool.end();
  });

  it("initializes 6 queues, enforces strict 1-place rule, swaps, assigns to court, and frees all 4 on Finish", async () => {
    const sessRes = await createSessionRoute(
      new NextRequest("http://127.0.0.1:3000/api/sessions", {
        method: "POST",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          name: "M5B 6-Queue Session",
          sessionDate: "2026-12-26",
          startTime: "18:00",
          endTime: "22:00",
          venue: "BigBalls D2",
          ticketPrice: 150000,
          maxCapacity: 24,
          courtCount: 6,
          mainHostId,
        }),
      }),
    );
    expect(sessRes.status).toBe(201);
    const detail = await sessRes.json();
    const sid = detail.session.id;
    const court1Id = detail.courts[0].id;
    const court2Id = detail.courts[1].id;
    createdSessionIds.push(sid);

    for (const pid of existingPlayerIds.slice(0, 6)) {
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

    const qListRes = await listQueuesRoute(
      new NextRequest(`http://127.0.0.1:3000/api/sessions/${sid}/queues`, {
        headers: { authorization: `Bearer ${mainHostToken}` },
      }),
      { params: Promise.resolve({ id: sid }) },
    );
    expect(qListRes.status).toBe(200);
    const { queues } = await qListRes.json();
    expect(queues).toHaveLength(6);
    expect(queues[0].queueNumber).toBe(1);
    expect(queues[5].queueNumber).toBe(6);

    const q1 = queues[0];
    const q2 = queues[1];

    // Place 4 players into Queue 1
    const putQ1 = await updateQueueRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${sid}/queues/${q1.id}`,
        {
          method: "PUT",
          headers: {
            authorization: `Bearer ${mainHostToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            version: q1.version,
            slots: [
              existingPlayerIds[0],
              existingPlayerIds[1],
              existingPlayerIds[2],
              existingPlayerIds[3],
            ],
          }),
        },
      ),
      { params: Promise.resolve({ id: sid, queueId: q1.id }) },
    );
    expect(putQ1.status).toBe(200);
    const afterPutQ1 = (await putQ1.json()).queues;
    expect(afterPutQ1[0].slots).toEqual(existingPlayerIds.slice(0, 4));
    expect(afterPutQ1[0].version).toBe(2);

    // Stale version -> 409 Conflict
    const stalePut = await updateQueueRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${sid}/queues/${q1.id}`,
        {
          method: "PUT",
          headers: {
            authorization: `Bearer ${mainHostToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            version: 1,
            slots: [null, null, null, null],
          }),
        },
      ),
      { params: Promise.resolve({ id: sid, queueId: q1.id }) },
    );
    expect(stalePut.status).toBe(409);

    // Flexible pre-queueing: placing player[0] into Queue 2 keeps player[0] in BOTH Queue 1 and Queue 2
    const putQ2 = await updateQueueRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${sid}/queues/${q2.id}`,
        {
          method: "PUT",
          headers: {
            authorization: `Bearer ${mainHostToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            version: q2.version,
            slots: [existingPlayerIds[0], existingPlayerIds[4], null, null],
          }),
        },
      ),
      { params: Promise.resolve({ id: sid, queueId: q2.id }) },
    );
    expect(putQ2.status).toBe(200);
    const afterPutQ2 = (await putQ2.json()).queues;
    expect(afterPutQ2[0].slots[0]).toBe(existingPlayerIds[0]);
    expect(afterPutQ2[1].slots[0]).toBe(existingPlayerIds[0]);

    // Same-queue duplicate player is rejected with 400
    const sameQueueDup = await updateQueueRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${sid}/queues/${q2.id}`,
        {
          method: "PUT",
          headers: {
            authorization: `Bearer ${mainHostToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            version: afterPutQ2[1].version,
            slots: [existingPlayerIds[0], existingPlayerIds[0], null, null],
          }),
        },
      ),
      { params: Promise.resolve({ id: sid, queueId: q2.id }) },
    );
    expect(sameQueueDup.status).toBe(400);

    // Cross-queue swap that would place player[4] in Queue 1 when player[4] is not in Q1 succeeds,
    // whereas swapping player[4] (Q2 slot 1) with player[1] (Q1 slot 1) when Q2 slot 0 already has player[0]
    // and moving player[0] into Q1? Wait: test invalid duplicate swap (Q2[0]=p0 with Q1[1]=p1 when Q1[0]=p0 -> p0 twice in Q1 -> 400)
    const dupSwapRes = await swapQueuesRoute(
      new NextRequest(`http://127.0.0.1:3000/api/sessions/${sid}/queues/swap`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${mainHostToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          fromQueueId: q2.id,
          fromSlot: 0,
          toQueueId: q1.id,
          toSlot: 1,
        }),
      }),
      { params: Promise.resolve({ id: sid }) },
    );
    expect(dupSwapRes.status).toBe(400);

    // Clear Queue 2 slot 0 before assigning Queue 1
    const clearQ2 = await updateQueueRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${sid}/queues/${q2.id}`,
        {
          method: "PUT",
          headers: {
            authorization: `Bearer ${mainHostToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            version: afterPutQ2[1].version,
            slots: [null, existingPlayerIds[4], null, null],
          }),
        },
      ),
      { params: Promise.resolve({ id: sid, queueId: q2.id }) },
    );
    expect(clearQ2.status).toBe(200);
    const afterClearQ2 = (await clearQ2.json()).queues;
    expect(afterClearQ2[0].slots).toEqual(existingPlayerIds.slice(0, 4));
    expect(afterClearQ2[1].slots[0]).toBeNull();

    // Assign Queue 1 -> Court 1
    const assignRes = await assignQueueRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${sid}/queues/${q1.id}/assign`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${mainHostToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            version: afterClearQ2[0].version,
            courtId: court1Id,
          }),
        },
      ),
      { params: Promise.resolve({ id: sid, queueId: q1.id }) },
    );
    expect(assignRes.status).toBe(201);
    const assignJson = await assignRes.json();
    expect(assignJson.match.status).toBe("in_progress");
    expect(assignJson.match.courtId).toBe(court1Id);
    expect(assignJson.queues[0].slots).toEqual([null, null, null, null]);

    // Pre-queueing live players (player[0], player[1]) into Queue 1 while match is running succeeds!
    const preQueueLive = await updateQueueRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${sid}/queues/${q1.id}`,
        {
          method: "PUT",
          headers: {
            authorization: `Bearer ${mainHostToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            version: assignJson.queues[0].version,
            slots: [
              existingPlayerIds[0],
              existingPlayerIds[1],
              existingPlayerIds[4],
              existingPlayerIds[5],
            ],
          }),
        },
      ),
      { params: Promise.resolve({ id: sid, queueId: q1.id }) },
    );
    expect(preQueueLive.status).toBe(200);
    const preQueuedQ1 = (await preQueueLive.json()).queues[0];

    // Attempting to ASSIGN that pre-queued Queue 1 to Court 2 while players are still live on Court 1 -> 409
    const liveAssignConflict = await assignQueueRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${sid}/queues/${q1.id}/assign`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${mainHostToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            version: preQueuedQ1.version,
            courtId: court2Id,
          }),
        },
      ),
      { params: Promise.resolve({ id: sid, queueId: q1.id }) },
    );
    expect(liveAssignConflict.status).toBe(409);

    // Finish Court 1 match -> pre-staged Queue 1 can immediately be assigned to Court 2!
    const finishRes = await updateMatchRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${sid}/matches/${assignJson.match.id}`,
        {
          method: "PATCH",
          headers: {
            authorization: `Bearer ${mainHostToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            version: assignJson.match.version,
            status: "completed",
            team1Score: 11,
            team2Score: 6,
          }),
        },
      ),
      { params: Promise.resolve({ id: sid, matchId: assignJson.match.id }) },
    );
    expect(finishRes.status).toBe(200);

    const assign2 = await assignQueueRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${sid}/queues/${q1.id}/assign`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${mainHostToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            version: preQueuedQ1.version,
            courtId: court2Id,
          }),
        },
      ),
      { params: Promise.resolve({ id: sid, queueId: q1.id }) },
    );
    expect(assign2.status).toBe(201);
  });

  it("exempts club members from expected ticket fees and computes lifetime noShowCount across sessions", async () => {
    const createMemberRes = await createPlayerRoute(
      new NextRequest("http://127.0.0.1:3000/api/players", {
        method: "POST",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          fullName: "VIP Member Test",
          reclubId: "RC-VIP-M5B",
          isMember: true,
        }),
      }),
    );
    expect(createMemberRes.status).toBe(201);
    const { player: memberPlayer } = await createMemberRes.json();
    createdPlayerIds.push(memberPlayer.id);
    expect(memberPlayer.isMember).toBe(true);

    // Create 2 sessions and mark memberPlayer absent in both
    const sessionIdsForNoShow: string[] = [];
    for (const label of ["M5B NoShow S1", "M5B NoShow S2"]) {
      const sRes = await createSessionRoute(
        new NextRequest("http://127.0.0.1:3000/api/sessions", {
          method: "POST",
          headers: {
            authorization: `Bearer ${adminToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            name: label,
            sessionDate: "2026-12-27",
            startTime: "18:00",
            endTime: "21:00",
            venue: "BigBalls D2",
            ticketPrice: 150000,
            maxCapacity: 16,
            mainHostId,
          }),
        }),
      );
      const sid = (await sRes.json()).session.id;
      sessionIdsForNoShow.push(sid);
      createdSessionIds.push(sid);

      const regRes = await registerParticipantRoute(
        new NextRequest(
          `http://127.0.0.1:3000/api/sessions/${sid}/participants`,
          {
            method: "POST",
            headers: {
              authorization: `Bearer ${mainHostToken}`,
              "content-type": "application/json",
            },
            body: JSON.stringify({
              playerId: memberPlayer.id,
              registrationStatus: "registered",
            }),
          },
        ),
        { params: Promise.resolve({ id: sid }) },
      );
      const { participant } = await regRes.json();

      // Payment row must be exempt (0 VND) because isMember = true
      const [payRow] = await db
        .select()
        .from(payments)
        .where(eq(payments.sessionParticipantId, participant.id));
      expect(payRow.amountDue).toBe(0);
      expect(payRow.isExempt).toBe(true);
      expect(payRow.exemptReason).toBe("membership");

      // Mark absent
      await updateParticipantRoute(
        new NextRequest(
          `http://127.0.0.1:3000/api/sessions/${sid}/participants/${participant.id}`,
          {
            method: "PATCH",
            headers: {
              authorization: `Bearer ${mainHostToken}`,
              "content-type": "application/json",
            },
            body: JSON.stringify({
              version: participant.version,
              attendanceStatus: "absent",
            }),
          },
        ),
        { params: Promise.resolve({ id: sid, participantId: participant.id }) },
      );
    }

    // Check lifetime noShowCount = 2 in Players API, Participants API, and Stats API
    const playersRes = await listPlayersRoute(
      new NextRequest("http://127.0.0.1:3000/api/players?q=RC-VIP-M5B", {
        headers: { authorization: `Bearer ${mainHostToken}` },
      }),
    );
    const foundPlayer = (await playersRes.json()).players[0];
    expect(foundPlayer.noShowCount).toBe(2);

    const partRes = await listParticipantsRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${sessionIdsForNoShow[1]}/participants`,
        { headers: { authorization: `Bearer ${mainHostToken}` } },
      ),
      { params: Promise.resolve({ id: sessionIdsForNoShow[1] }) },
    );
    const partRow = (await partRes.json()).participants[0];
    expect(partRow.player.noShowCount).toBe(2);
    expect(partRow.payment.isExempt).toBe(true);
    expect(partRow.payment.amountDue).toBe(0);

    const statsRes = await getStatsRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${sessionIdsForNoShow[1]}/stats`,
        { headers: { authorization: `Bearer ${mainHostToken}` } },
      ),
      { params: Promise.resolve({ id: sessionIdsForNoShow[1] }) },
    );
    const statsRow = (await statsRes.json()).players[0];
    expect(statsRow.noShowCount).toBe(2);
    expect(statsRow.isMember).toBe(true);
  });

  it("allows hosts to update player sex and 3-color skill tier and detects repeat partners on queue placement/swap", async () => {
    const createRes = await createPlayerRoute(
      new NextRequest("http://127.0.0.1:3000/api/players", {
        method: "POST",
        headers: {
          authorization: `Bearer ${mainHostToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          fullName: "Skill Tier Test Player",
          sex: null,
        }),
      }),
    );
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()).player;
    createdPlayerIds.push(created.id);
    expect(created.sex).toBeNull();
    expect(created.skillTier).toBe("red");

    for (const nextTier of ["green", "orange", "red"] as const) {
      const patchRes = await updatePlayerRoute(
        new NextRequest(`http://127.0.0.1:3000/api/players/${created.id}`, {
          method: "PATCH",
          headers: {
            authorization: `Bearer ${mainHostToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ sex: "male", skillTier: nextTier }),
        }),
        { params: Promise.resolve({ id: created.id }) },
      );
      expect(patchRes.status).toBe(200);
      const patched = (await patchRes.json()).player;
      expect(patched.sex).toBe("male");
      expect(patched.skillTier).toBe(nextTier);
    }

    // Repeat-partner detection checks for QueueBoard placements and swaps
    const statsById = new Map<string, { partnerCounts: Record<string, number> }>([
      ["p1", { partnerCounts: { p2: 2 } }],
      ["p2", { partnerCounts: { p1: 2 } }],
      ["p3", { partnerCounts: { p4: 1 } }],
      ["p4", { partnerCounts: { p3: 1 } }],
      ["p5", { partnerCounts: {} }],
    ]);

    // Placing p2 into Team 1 slot 1 when p1 is in slot 0 -> triggers warning
    const placeWarn = findRepeatPartnersForPlacement({
      queueNumber: 1,
      currentSlots: ["p1", null, null, null],
      slotIndex: 1,
      playerId: "p2",
      statsById,
    });
    expect(placeWarn).toHaveLength(1);
    expect(placeWarn[0]).toMatchObject({
      queueNumber: 1,
      teamNumber: 1,
      previousMatchCount: 2,
    });

    // Placing non-repeat player p5 into Team 2 when Team 1 already holds confirmed [p1, p2] -> no new warning
    const noExtraWarn = findRepeatPartnersForPlacement({
      queueNumber: 1,
      currentSlots: ["p1", "p2", "p5", null],
      slotIndex: 3,
      playerId: "p3",
      statsById,
    });
    expect(noExtraWarn).toHaveLength(0);

    // Full slot inspection still reports existing repeat team for card badge
    expect(
      findRepeatPartnersInSlots(1, ["p1", "p2", "p5", "p3"], statsById),
    ).toHaveLength(1);

    // Cross-queue swap pairing p3 + p4 triggers warning on destination queue
    const swapWarn = findRepeatPartnersForSwap({
      fromQueue: { id: "q1", queueNumber: 1, slots: ["p3", "p5", null, null] },
      fromSlot: 0,
      toQueue: { id: "q2", queueNumber: 2, slots: ["p4", null, null, null] },
      toSlot: 1,
      statsById,
    });
    expect(swapWarn).toHaveLength(1);
    expect(swapWarn[0]).toMatchObject({
      queueNumber: 2,
      teamNumber: 1,
      previousMatchCount: 1,
    });
  });
});
