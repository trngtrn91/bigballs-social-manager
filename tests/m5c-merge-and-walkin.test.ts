import { eq } from "drizzle-orm";
import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";
import {
  GET as mergeSessionPreviewGet,
  POST as mergeSessionPost,
} from "@/app/api/sessions/[id]/merge/route";
import { POST as registerParticipantRoute } from "@/app/api/sessions/[id]/participants/route";
import { PUT as updateQueueRoute } from "@/app/api/sessions/[id]/queues/[queueId]/route";
import { GET as getQueuesRoute } from "@/app/api/sessions/[id]/queues/route";
import { POST as createSessionRoute } from "@/app/api/sessions/route";
import { signAccessToken } from "@/server/auth/jwt";
import { db } from "@/server/db";
import { players, sessionParticipants, sessions } from "@/server/db/schema";
import { matchService } from "@/server/services/matchService";
import { seedDatabase } from "../scripts/seed";

describe("Session Merge & Inline Walk-In Creation", () => {
  it("merges a 1:30 PM session into an active 12:00 PM workspace with deduplication, check-in sync, schedule extension, and unified queueing", async () => {
    const seeded = await seedDatabase();
    const adminToken = await signAccessToken({
      sub: seeded.adminUser.id,
      email: "admin@bigballs.local",
      role: "admin",
    });

    const createdPlayers: string[] = [];
    const createdSessions: string[] = [];

    try {
      const [pTargetOnly, pOverlap, pCheckedInSrc, pPendingSrc, pMemberSrc] =
        await db
          .insert(players)
          .values([
            { fullName: "Merge Target Only", sex: "female", skillTier: "red" },
            { fullName: "Merge Overlap Player", sex: "male", skillTier: "red" },
            {
              fullName: "Merge Late CheckedIn",
              sex: "female",
              skillTier: "green",
            },
            { fullName: "Merge Late Pending", sex: "male", skillTier: "orange" },
            {
              fullName: "Merge Late Member",
              sex: "female",
              skillTier: "red",
              isMember: true,
            },
          ])
          .returning();

      createdPlayers.push(
        pTargetOnly.id,
        pOverlap.id,
        pCheckedInSrc.id,
        pPendingSrc.id,
        pMemberSrc.id,
      );

      // 12:00 PM target session (capacity 4 so 2 + 3 incoming = 5 triggers capacity expansion)
      const targetRes = await createSessionRoute(
        new NextRequest("http://127.0.0.1:3000/api/sessions", {
          method: "POST",
          body: JSON.stringify({
            name: "12:00 PM Early Social",
            sessionDate: "2026-11-30",
            startTime: "12:00:00",
            endTime: "13:30:00",
            venue: "Test Club",
            ticketPrice: 120000,
            maxCapacity: 4,
            status: "open",
            courtCount: 2,
          }),
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${adminToken}`,
          },
        }),
      );
      expect(targetRes.status).toBe(201);
      const targetJson = await targetRes.json();
      const targetId = targetJson.session.id as string;
      createdSessions.push(targetId);

      // 1:30 PM source session (different ticketPrice + later endTime)
      const sourceRes = await createSessionRoute(
        new NextRequest("http://127.0.0.1:3000/api/sessions", {
          method: "POST",
          body: JSON.stringify({
            name: "1:30 PM Afternoon Social",
            sessionDate: "2026-11-30",
            startTime: "13:30:00",
            endTime: "15:30:00",
            venue: "Test Club",
            ticketPrice: 150000,
            maxCapacity: 8,
            status: "open",
            courtCount: 2,
          }),
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${adminToken}`,
          },
        }),
      );
      expect(sourceRes.status).toBe(201);
      const sourceJson = await sourceRes.json();
      const sourceId = sourceJson.session.id as string;
      createdSessions.push(sourceId);

      // Enroll 2 players in target (pOverlap starts pending)
      await db.insert(sessionParticipants).values([
        {
          sessionId: targetId,
          playerId: pTargetOnly.id,
          registrationStatus: "registered",
          attendanceStatus: "checked_in",
          checkedInAt: new Date(),
        },
        {
          sessionId: targetId,
          playerId: pOverlap.id,
          registrationStatus: "registered",
          attendanceStatus: "pending",
        },
      ]);

      // Enroll 4 in source (3 checked in including overlap, 1 pending)
      await db.insert(sessionParticipants).values([
        {
          sessionId: sourceId,
          playerId: pOverlap.id,
          registrationStatus: "registered",
          attendanceStatus: "checked_in",
          checkedInAt: new Date(),
        },
        {
          sessionId: sourceId,
          playerId: pCheckedInSrc.id,
          registrationStatus: "registered",
          attendanceStatus: "checked_in",
          checkedInAt: new Date(),
        },
        {
          sessionId: sourceId,
          playerId: pPendingSrc.id,
          registrationStatus: "registered",
          attendanceStatus: "pending",
        },
        {
          sessionId: sourceId,
          playerId: pMemberSrc.id,
          registrationStatus: "walk_in",
          attendanceStatus: "checked_in",
          checkedInAt: new Date(),
        },
      ]);

      // 1. Preview merge
      const previewRes = await mergeSessionPreviewGet(
        new NextRequest(
          `http://127.0.0.1:3000/api/sessions/${targetId}/merge?sourceSessionId=${sourceId}`,
          { headers: { authorization: `Bearer ${adminToken}` } },
        ),
        { params: Promise.resolve({ id: targetId }) },
      );
      expect(previewRes.status).toBe(200);
      const preview = await previewRes.json();
      expect(preview.newPlayersCount).toBe(3);
      expect(preview.overlapPlayersCount).toBe(1);
      expect(preview.projectedTotalPlayers).toBe(5);
      expect(preview.projectedMaxCapacity).toBe(5);
      expect(preview.projectedEndTime).toBe("15:30:00");

      // 2. Commit merge
      const mergeRes = await mergeSessionPost(
        new NextRequest(
          `http://127.0.0.1:3000/api/sessions/${targetId}/merge`,
          {
            method: "POST",
            body: JSON.stringify({
              sourceSessionId: sourceId,
              closeSourceSession: true,
              extendSchedule: true,
              checkInAllIncoming: false,
            }),
            headers: {
              "content-type": "application/json",
              authorization: `Bearer ${adminToken}`,
            },
          },
        ),
        { params: Promise.resolve({ id: targetId }) },
      );
      expect(mergeRes.status).toBe(200);
      const mergeResult = await mergeRes.json();
      expect(mergeResult.addedCount).toBe(3);
      expect(mergeResult.overlapCount).toBe(1);
      expect(mergeResult.promotedCheckInCount).toBe(1);
      expect(mergeResult.closedSource).toBe(true);
      expect(mergeResult.targetEndTime).toBe("15:30:00");
      expect(mergeResult.targetMaxCapacity).toBe(5);

      const [updatedSource] = await db
        .select()
        .from(sessions)
        .where(eq(sessions.id, sourceId));
      expect(updatedSource.status).toBe("closed");

      // 3. Queue a mix of target + source checked-in players in Queue 1 of target session
      const queuesRes = await getQueuesRoute(
        new NextRequest(
          `http://127.0.0.1:3000/api/sessions/${targetId}/queues`,
          { headers: { authorization: `Bearer ${adminToken}` } },
        ),
        { params: Promise.resolve({ id: targetId }) },
      );
      const queuesJson = await queuesRes.json();
      const q1 = queuesJson.queues[0];

      const stageRes = await updateQueueRoute(
        new NextRequest(
          `http://127.0.0.1:3000/api/sessions/${targetId}/queues/${q1.id}`,
          {
            method: "PUT",
            body: JSON.stringify({
              version: q1.version,
              slots: [
                pTargetOnly.id,
                pOverlap.id,
                pCheckedInSrc.id,
                pMemberSrc.id,
              ],
            }),
            headers: {
              "content-type": "application/json",
              authorization: `Bearer ${adminToken}`,
            },
          },
        ),
        { params: Promise.resolve({ id: targetId, queueId: q1.id }) },
      );
      expect(stageRes.status).toBe(200);
    } finally {
      for (const sid of createdSessions) {
        await db.delete(sessions).where(eq(sessions.id, sid));
      }
      for (const pid of createdPlayers) {
        await db.delete(players).where(eq(players.id, pid));
      }
    }
  });

  it("blocks closing a source session that still has an in_progress match unless closeSourceSession is false", async () => {
    const seeded = await seedDatabase();
    const adminToken = await signAccessToken({
      sub: seeded.adminUser.id,
      email: "admin@bigballs.local",
      role: "admin",
    });

    const createdPlayers: string[] = [];
    const createdSessions: string[] = [];

    try {
      const srcPlayers = await db
        .insert(players)
        .values([
          { fullName: "LiveSrc P1", skillTier: "red" },
          { fullName: "LiveSrc P2", skillTier: "red" },
          { fullName: "LiveSrc P3", skillTier: "red" },
          { fullName: "LiveSrc P4", skillTier: "red" },
        ])
        .returning();
      createdPlayers.push(...srcPlayers.map((p) => p.id));

      const targetRes = await createSessionRoute(
        new NextRequest("http://127.0.0.1:3000/api/sessions", {
          method: "POST",
          body: JSON.stringify({
            name: "Merge Target",
            sessionDate: "2026-12-01",
            startTime: "12:00:00",
            endTime: "14:00:00",
            venue: "Test Club",
            status: "open",
            courtCount: 1,
          }),
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${adminToken}`,
          },
        }),
      );
      expect(targetRes.status).toBe(201);
      const targetId = (await targetRes.json()).session.id as string;
      createdSessions.push(targetId);

      const sourceRes = await createSessionRoute(
        new NextRequest("http://127.0.0.1:3000/api/sessions", {
          method: "POST",
          body: JSON.stringify({
            name: "Merge Live Source",
            sessionDate: "2026-12-01",
            startTime: "13:00:00",
            endTime: "15:00:00",
            venue: "Test Club",
            status: "open",
            courtCount: 1,
          }),
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${adminToken}`,
          },
        }),
      );
      expect(sourceRes.status).toBe(201);
      const sourceDetail = await sourceRes.json();
      const sourceId = sourceDetail.session.id as string;
      const sourceCourtId = sourceDetail.courts[0].id as string;
      createdSessions.push(sourceId);

      await db.insert(sessionParticipants).values(
        srcPlayers.map((p) => ({
          sessionId: sourceId,
          playerId: p.id,
          registrationStatus: "registered" as const,
          attendanceStatus: "checked_in" as const,
          checkedInAt: new Date(),
        })),
      );

      await matchService.createMatch(
        {
          id: seeded.adminUser.id,
          email: "admin@bigballs.local",
          fullName: "BigBalls Admin",
          role: "admin",
          isActive: true,
          createdAt: seeded.adminUser.createdAt,
          updatedAt: seeded.adminUser.updatedAt,
        },
        sourceId,
        {
          courtId: sourceCourtId,
          status: "in_progress",
          team1: [srcPlayers[0].id, srcPlayers[1].id],
          team2: [srcPlayers[2].id, srcPlayers[3].id],
        },
      );

      // Should fail with 400 if closeSourceSession=true
      const blockedRes = await mergeSessionPost(
        new NextRequest(
          `http://127.0.0.1:3000/api/sessions/${targetId}/merge`,
          {
            method: "POST",
            body: JSON.stringify({
              sourceSessionId: sourceId,
              closeSourceSession: true,
            }),
            headers: {
              "content-type": "application/json",
              authorization: `Bearer ${adminToken}`,
            },
          },
        ),
        { params: Promise.resolve({ id: targetId }) },
      );
      expect(blockedRes.status).toBe(400);

      // Should succeed if closeSourceSession=false
      const okRes = await mergeSessionPost(
        new NextRequest(
          `http://127.0.0.1:3000/api/sessions/${targetId}/merge`,
          {
            method: "POST",
            body: JSON.stringify({
              sourceSessionId: sourceId,
              closeSourceSession: false,
            }),
            headers: {
              "content-type": "application/json",
              authorization: `Bearer ${adminToken}`,
            },
          },
        ),
        { params: Promise.resolve({ id: targetId }) },
      );
      expect(okRes.status).toBe(200);
      const okJson = await okRes.json();
      expect(okJson.addedCount).toBe(4);
      expect(okJson.closedSource).toBe(false);
    } finally {
      for (const sid of createdSessions) {
        await db.delete(sessions).where(eq(sessions.id, sid));
      }
      for (const pid of createdPlayers) {
        await db.delete(players).where(eq(players.id, pid));
      }
    }
  });

  it("creates and checks in a brand-new walk-in player directly inside a full session when autoExpandCapacity is true", async () => {
    const seeded = await seedDatabase();
    const adminToken = await signAccessToken({
      sub: seeded.adminUser.id,
      email: "admin@bigballs.local",
      role: "admin",
    });

    const createdPlayers: string[] = [];
    const createdSessions: string[] = [];

    try {
      const fillers = await db
        .insert(players)
        .values([
          { fullName: "CapFiller P1", skillTier: "red" },
          { fullName: "CapFiller P2", skillTier: "red" },
          { fullName: "CapFiller P3", skillTier: "red" },
          { fullName: "CapFiller P4", skillTier: "red" },
        ])
        .returning();
      createdPlayers.push(...fillers.map((p) => p.id));

      const sessionRes = await createSessionRoute(
        new NextRequest("http://127.0.0.1:3000/api/sessions", {
          method: "POST",
          body: JSON.stringify({
            name: "Walk-In Cap Test",
            sessionDate: "2026-12-02",
            startTime: "18:00:00",
            endTime: "20:00:00",
            venue: "Test Club",
            maxCapacity: 4,
            status: "open",
            courtCount: 1,
          }),
          headers: {
            "content-type": "application/json",
            authorization: `Bearer ${adminToken}`,
          },
        }),
      );
      expect(sessionRes.status).toBe(201);
      const sessionId = (await sessionRes.json()).session.id as string;
      createdSessions.push(sessionId);

      // Fill capacity 4/4
      await db.insert(sessionParticipants).values(
        fillers.map((p) => ({
          sessionId,
          playerId: p.id,
          registrationStatus: "registered" as const,
          attendanceStatus: "checked_in" as const,
        })),
      );

      // Inline walk-in creation + autoExpandCapacity
      const walkInRes = await registerParticipantRoute(
        new NextRequest(
          `http://127.0.0.1:3000/api/sessions/${sessionId}/participants`,
          {
            method: "POST",
            body: JSON.stringify({
              newPlayer: {
                fullName: "Brand New WalkIn",
                sex: "female",
                skillTier: "green",
                phone: "0909123456",
              },
              registrationStatus: "walk_in",
              autoExpandCapacity: true,
            }),
            headers: {
              "content-type": "application/json",
              authorization: `Bearer ${adminToken}`,
            },
          },
        ),
        { params: Promise.resolve({ id: sessionId }) },
      );

      expect(walkInRes.status).toBe(201);
      const walkInJson = await walkInRes.json();
      expect(walkInJson.participant.registrationStatus).toBe("walk_in");
      expect(walkInJson.participant.attendanceStatus).toBe("checked_in");
      createdPlayers.push(walkInJson.participant.playerId);

      const [updatedSession] = await db
        .select()
        .from(sessions)
        .where(eq(sessions.id, sessionId));
      expect(updatedSession.maxCapacity).toBe(5);
    } finally {
      for (const sid of createdSessions) {
        await db.delete(sessions).where(eq(sessions.id, sid));
      }
      for (const pid of createdPlayers) {
        await db.delete(players).where(eq(players.id, pid));
      }
    }
  });
});
