import { inArray } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as loginRoute } from "@/app/api/auth/login/route";
import { PATCH as updateMatchRoute } from "@/app/api/sessions/[id]/matches/[matchId]/route";
import { POST as registerParticipantRoute } from "@/app/api/sessions/[id]/participants/route";
import { POST as approveRoundRoute } from "@/app/api/sessions/[id]/rotations/[roundId]/approve/route";
import { POST as cancelRoundRoute } from "@/app/api/sessions/[id]/rotations/[roundId]/cancel/route";
import { PUT as updateRoundRoute } from "@/app/api/sessions/[id]/rotations/[roundId]/route";
import { POST as generateRotationRoute } from "@/app/api/sessions/[id]/rotations/generate/route";
import { GET as listRotationsRoute } from "@/app/api/sessions/[id]/rotations/route";
import { POST as createSessionRoute } from "@/app/api/sessions/route";
import { db, pool } from "@/server/db";
import { players, sessions } from "@/server/db/schema";
import { generateDeterministicRotation } from "@/server/services/rotationEngine";
import type { DerivedPlayerStat } from "@/server/services/statsService";
import { seedDatabase } from "../scripts/seed";

function makeSimPlayers(count: number): DerivedPlayerStat[] {
  const tiers: Array<"green" | "red" | "orange"> = ["green", "red", "orange"];
  return Array.from({ length: count }, (_, i) => ({
    playerId: `p-${String(i + 1).padStart(2, "0")}`,
    fullName: `Player ${i + 1}`,
    reclubId: null,
    sex: i % 2 === 0 ? "male" : "female",
    skillTier: tiers[i % tiers.length],
    avatarUrl: null,
    registrationStatus: "registered",
    attendanceStatus: "checked_in",
    pausedForRotation: false,
    matchesPlayed: 0,
    wins: 0,
    losses: 0,
    sitOuts: 0,
    consecutiveSitOuts: 0,
    roundsSinceLastMatch: 0,
    lastMatchNumber: null,
    lastMatchEndedAt: null,
    isPlayingNow: false,
    partnerCounts: {},
    opponentCounts: {},
    previousPartners: [],
    previousOpponents: [],
  }));
}

function applySimulatedRound(
  playersList: DerivedPlayerStat[],
  result: ReturnType<typeof generateDeterministicRotation>,
) {
  const playingIds = new Set<string>();
  const byId = new Map(playersList.map((p) => [p.playerId, p]));

  for (const a of result.assignments) {
    for (const id of [...a.team1, ...a.team2]) playingIds.add(id);

    const recordPair = (
      id: string,
      partner: string,
      opps: [string, string],
    ) => {
      const st = byId.get(id)!;
      st.matchesPlayed += 1;
      st.partnerCounts[partner] = (st.partnerCounts[partner] ?? 0) + 1;
      for (const opp of opps) {
        st.opponentCounts[opp] = (st.opponentCounts[opp] ?? 0) + 1;
      }
    };

    recordPair(a.team1[0], a.team1[1], a.team2);
    recordPair(a.team1[1], a.team1[0], a.team2);
    recordPair(a.team2[0], a.team2[1], a.team1);
    recordPair(a.team2[1], a.team2[0], a.team1);
  }

  for (const p of playersList) {
    if (playingIds.has(p.playerId)) {
      p.consecutiveSitOuts = 0;
      p.roundsSinceLastMatch = 0;
    } else {
      p.sitOuts += 1;
      p.consecutiveSitOuts += 1;
      p.roundsSinceLastMatch += 1;
    }
  }
}

describe("Milestone 5: Deterministic Rotation Engine & Host Approval Flow", () => {
  let adminToken = "";
  let mainHostToken = "";
  let subHostToken = "";
  let mainHostId = "";
  let subHostId = "";
  let dbPlayerIds: string[] = [];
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
    mainHostId = seed.mainHostUser.id;
    subHostId = seed.subHostUser.id;
    adminToken = await loginAs("admin@bigballs.local", "Admin123!");
    mainHostToken = await loginAs("mainhost@bigballs.local", "Host123!");
    subHostToken = await loginAs("subhost@bigballs.local", "Host123!");

    const rows = await db.select({ id: players.id }).from(players).limit(12);
    dbPlayerIds = rows.map((r) => r.id);
  });

  afterAll(async () => {
    if (createdSessionIds.length > 0) {
      await db.delete(sessions).where(inArray(sessions.id, createdSessionIds));
    }
    await pool.end();
  });

  it("is 100% deterministic for identical inputs", () => {
    const simPlayers = makeSimPlayers(16);
    const courts = [
      { id: "c1", name: "Court 1" },
      { id: "c2", name: "Court 2" },
      { id: "c3", name: "Court 3" },
      { id: "c4", name: "Court 4" },
    ];
    const r1 = generateDeterministicRotation({
      availableCourts: courts,
      eligiblePlayers: simPlayers,
      targetMatchesPerPlayer: 9,
    });
    const r2 = generateDeterministicRotation({
      availableCourts: courts,
      eligiblePlayers: simPlayers,
      targetMatchesPerPlayer: 9,
    });
    expect(r1).toEqual(r2);
  });

  it("satisfies Scenario A: 16 players, 4 courts, 9 rounds = 9 matches each with minimal partner repeats", () => {
    const simPlayers = makeSimPlayers(16);
    const courts = [
      { id: "c1", name: "Court 1" },
      { id: "c2", name: "Court 2" },
      { id: "c3", name: "Court 3" },
      { id: "c4", name: "Court 4" },
    ];

    for (let round = 1; round <= 9; round++) {
      const res = generateDeterministicRotation({
        availableCourts: courts,
        eligiblePlayers: simPlayers,
        targetMatchesPerPlayer: 9,
      });
      expect(res.assignments).toHaveLength(4);
      expect(res.sittingOutPlayerIds).toHaveLength(0);
      applySimulatedRound(simPlayers, res);
    }

    const counts = simPlayers.map((p) => p.matchesPlayed);
    expect(Math.min(...counts)).toBe(9);
    expect(Math.max(...counts)).toBe(9);

    const maxPartnerCount = Math.max(
      ...simPlayers.flatMap((p) => Object.values(p.partnerCounts)),
    );
    expect(maxPartnerCount).toBeLessThanOrEqual(2);
  });

  it("satisfies Scenario B: 20 players with 2 courts dropping after 2 hours", () => {
    const simPlayers = makeSimPlayers(20);
    const fourCourts = [
      { id: "c1", name: "Court 1" },
      { id: "c2", name: "Court 2" },
      { id: "c3", name: "Court 3" },
      { id: "c4", name: "Court 4" },
    ];
    const twoCourts = [
      { id: "c1", name: "Court 1" },
      { id: "c2", name: "Court 2" },
    ];

    // Phase 1: 4 rounds on 4 courts (4 sit-outs per round -> no consecutive sit-outs)
    for (let r = 1; r <= 4; r++) {
      const res = generateDeterministicRotation({
        availableCourts: fourCourts,
        eligiblePlayers: simPlayers,
        targetMatchesPerPlayer: 9,
      });
      expect(res.assignments).toHaveLength(4);
      applySimulatedRound(simPlayers, res);
      expect(Math.max(...simPlayers.map((p) => p.consecutiveSitOuts))).toBeLessThanOrEqual(1);
    }

    // Phase 2: Courts 3 & 4 unavailable after 2 hours -> 4 rounds on 2 courts
    for (let r = 5; r <= 8; r++) {
      const res = generateDeterministicRotation({
        availableCourts: twoCourts,
        eligiblePlayers: simPlayers,
        targetMatchesPerPlayer: 9,
      });
      expect(res.assignments).toHaveLength(2);
      expect(res.assignments.every((a) => a.courtId === "c1" || a.courtId === "c2")).toBe(true);
      applySimulatedRound(simPlayers, res);
    }

    const counts = simPlayers.map((p) => p.matchesPlayed);
    expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
  });

  it("enforces generate (proposed) -> manual swap -> approve -> match complete -> round auto-complete, cancel, and RBAC", async () => {
    const sessRes = await createSessionRoute(
      new NextRequest("http://127.0.0.1:3000/api/sessions", {
        method: "POST",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          name: "M5 Lifecycle Session",
          sessionDate: "2026-12-22",
          startTime: "18:00",
          endTime: "22:00",
          venue: "BigBalls D2",
          ticketPrice: 150000,
          maxCapacity: 16,
          targetMatchesPerPlayer: 9,
          mainHostId,
          subHosts: [
            {
              userId: subHostId,
              canManageRotations: false,
              canRecordResults: true,
            },
          ],
          courts: [
            { name: "Court 1", availableFrom: "18:00", availableUntil: "22:00" },
            { name: "Court 2", availableFrom: "18:00", availableUntil: "22:00" },
            { name: "Court 3", availableFrom: "18:00", availableUntil: "20:00" },
          ],
        }),
      }),
    );
    expect(sessRes.status).toBe(201);
    const detail = await sessRes.json();
    const sid = detail.session.id;
    createdSessionIds.push(sid);

    // Register 10 walk-in players (2 courts filled at 18:00? Wait: 3 courts open at 18:00, 10 players -> 2 courts filled, 2 sit out)
    for (const pid of dbPlayerIds.slice(0, 10)) {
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

    // Sub-host without canManageRotations -> 403
    const subHostGen = await generateRotationRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${sid}/rotations/generate`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${subHostToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ scheduledAt: "20:30" }),
        },
      ),
      { params: Promise.resolve({ id: sid }) },
    );
    expect(subHostGen.status).toBe(403);

    // Main host generates at 20:30 (Court 3 is closed at 20:30, so only Court 1 & Court 2 available!)
    const genRes = await generateRotationRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${sid}/rotations/generate`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${mainHostToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ scheduledAt: "20:30" }),
        },
      ),
      { params: Promise.resolve({ id: sid }) },
    );
    expect(genRes.status).toBe(201);
    const genJson = await genRes.json();
    expect(genJson.round.status).toBe("proposed");
    expect(genJson.round.matches).toHaveLength(2);
    expect(genJson.round.matches[0].status).toBe("scheduled");
    expect(genJson.sittingOutPlayerIds).toHaveLength(2);
    const court3Id = detail.courts[2].id;
    expect(
      genJson.round.matches.every((m: { courtId: string }) => m.courtId !== court3Id),
    ).toBe(true);

    // Generating a second round while proposed exists -> 409 Conflict
    const secondGen = await generateRotationRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${sid}/rotations/generate`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${mainHostToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ scheduledAt: "20:30" }),
        },
      ),
      { params: Promise.resolve({ id: sid }) },
    );
    expect(secondGen.status).toBe(409);

    // Manual swap between Match 1 team1[0] and sittingOutPlayerIds[0]
    const round = genJson.round;
    const m0 = round.matches[0];
    const m1 = round.matches[1];
    const m0t1 = m0.players
      .filter((p: { teamNumber: number }) => p.teamNumber === 1)
      .map((p: { playerId: string }) => p.playerId);
    const m0t2 = m0.players
      .filter((p: { teamNumber: number }) => p.teamNumber === 2)
      .map((p: { playerId: string }) => p.playerId);
    const m1t1 = m1.players
      .filter((p: { teamNumber: number }) => p.teamNumber === 1)
      .map((p: { playerId: string }) => p.playerId);
    const m1t2 = m1.players
      .filter((p: { teamNumber: number }) => p.teamNumber === 2)
      .map((p: { playerId: string }) => p.playerId);

    const benchPlayer = genJson.sittingOutPlayerIds[0];
    const swapRes = await updateRoundRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${sid}/rotations/${round.id}`,
        {
          method: "PUT",
          headers: {
            authorization: `Bearer ${mainHostToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            version: round.version,
            matches: [
              {
                matchId: m0.id,
                courtId: m0.courtId,
                team1: [benchPlayer, m0t1[1]],
                team2: m0t2,
              },
              {
                matchId: m1.id,
                courtId: m1.courtId,
                team1: m1t1,
                team2: m1t2,
              },
            ],
          }),
        },
      ),
      { params: Promise.resolve({ id: sid, roundId: round.id }) },
    );
    expect(swapRes.status).toBe(200);
    const swapped = await swapRes.json();
    expect(swapped.round.version).toBe(2);

    // Approve & Publish
    const approveRes = await approveRoundRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${sid}/rotations/${round.id}/approve`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${mainHostToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ version: swapped.round.version }),
        },
      ),
      { params: Promise.resolve({ id: sid, roundId: round.id }) },
    );
    expect(approveRes.status).toBe(200);
    const approved = await approveRes.json();
    expect(approved.round.status).toBe("approved");
    expect(approved.round.matches.every((m: { status: string }) => m.status === "in_progress")).toBe(true);

    // Complete both matches -> round auto-completes!
    for (const m of approved.round.matches) {
      const doneRes = await updateMatchRoute(
        new NextRequest(
          `http://127.0.0.1:3000/api/sessions/${sid}/matches/${m.id}`,
          {
            method: "PATCH",
            headers: {
              authorization: `Bearer ${subHostToken}`,
              "content-type": "application/json",
            },
            body: JSON.stringify({
              version: m.version,
              status: "completed",
              team1Score: 11,
              team2Score: 8,
            }),
          },
        ),
        { params: Promise.resolve({ id: sid, matchId: m.id }) },
      );
      expect(doneRes.status).toBe(200);
    }

    const listAfterDone = await listRotationsRoute(
      new NextRequest(`http://127.0.0.1:3000/api/sessions/${sid}/rotations`, {
        headers: { authorization: `Bearer ${mainHostToken}` },
      }),
      { params: Promise.resolve({ id: sid }) },
    );
    const roundsAfter = (await listAfterDone.json()).rounds;
    expect(roundsAfter[0].status).toBe("completed");

    // Generate Round 2 and cancel/discard it cleanly
    const gen2 = await generateRotationRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${sid}/rotations/generate`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${mainHostToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ scheduledAt: "21:00" }),
        },
      ),
      { params: Promise.resolve({ id: sid }) },
    );
    expect(gen2.status).toBe(201);
    const r2 = (await gen2.json()).round;

    const cancelRes = await cancelRoundRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${sid}/rotations/${r2.id}/cancel`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${mainHostToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ version: r2.version }),
        },
      ),
      { params: Promise.resolve({ id: sid, roundId: r2.id }) },
    );
    expect(cancelRes.status).toBe(200);
    expect((await cancelRes.json()).round.status).toBe("cancelled");
  });
});
