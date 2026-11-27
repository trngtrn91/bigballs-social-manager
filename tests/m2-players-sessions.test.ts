import { eq, inArray } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { POST as loginRoute } from "@/app/api/auth/login/route";
import { POST as commitImportRoute } from "@/app/api/players/import/commit/route";
import { POST as previewImportRoute } from "@/app/api/players/import/preview/route";
import { GET as listPlayersRoute, POST as createPlayerRoute } from "@/app/api/players/route";
import { PATCH as updatePlayerRoute } from "@/app/api/players/[id]/route";
import { PUT as replaceHostsRoute } from "@/app/api/sessions/[id]/hosts/route";
import { POST as registerParticipantRoute } from "@/app/api/sessions/[id]/participants/route";
import { PATCH as updateSessionRoute } from "@/app/api/sessions/[id]/route";
import { POST as createSessionRoute } from "@/app/api/sessions/route";
import { DELETE as deleteTemplateRoute, PATCH as updateTemplateRoute } from "@/app/api/templates/[id]/route";
import { GET as listTemplatesRoute, POST as createTemplateRoute } from "@/app/api/templates/route";
import { db, pool } from "@/server/db";
import { payments, players, sessionParticipants, sessions, sessionTemplates } from "@/server/db/schema";
import { seedDatabase } from "../scripts/seed";

describe("Milestone 2: Players, Reclub CSV Import, Templates & Sessions", () => {
  let adminToken = "";
  let mainHostId = "";
  let subHostId = "";

  const createdPlayerIds: string[] = [];
  const createdTemplateIds: string[] = [];
  const createdSessionIds: string[] = [];

  beforeAll(async () => {
    const seed = await seedDatabase();
    mainHostId = seed.mainHostUser.id;
    subHostId = seed.subHostUser.id;

    const loginRes = await loginRoute(
      new NextRequest("http://127.0.0.1:3000/api/auth/login", {
        method: "POST",
        body: JSON.stringify({
          email: "admin@bigballs.local",
          password: "Admin123!",
        }),
        headers: { "content-type": "application/json" },
      }),
    );
    const loginJson = await loginRes.json();
    adminToken = loginJson.token;
  });

  afterAll(async () => {
    if (createdSessionIds.length > 0) {
      await db.delete(sessions).where(inArray(sessions.id, createdSessionIds));
    }
    if (createdTemplateIds.length > 0) {
      await db
        .delete(sessionTemplates)
        .where(inArray(sessionTemplates.id, createdTemplateIds));
    }
    if (createdPlayerIds.length > 0) {
      await db.delete(players).where(inArray(players.id, createdPlayerIds));
    }
    await pool.end();
  });

  it("supports Player CRUD, search, and rejects duplicate Reclub IDs with 409", async () => {
    const createRes = await createPlayerRoute(
      new NextRequest("http://127.0.0.1:3000/api/players", {
        method: "POST",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          fullName: "M2 Test Player",
          reclubId: "RC-M2-TEST-01",
          phone: "0908999001",
          sex: "female",
          skillTier: "orange",
        }),
      }),
    );
    expect(createRes.status).toBe(201);
    const { player } = await createRes.json();
    createdPlayerIds.push(player.id);
    expect(player.sex).toBe("female");
    expect(player.skillTier).toBe("orange");

    const dupRes = await createPlayerRoute(
      new NextRequest("http://127.0.0.1:3000/api/players", {
        method: "POST",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          fullName: "Another Player",
          reclubId: "RC-M2-TEST-01",
        }),
      }),
    );
    expect(dupRes.status).toBe(409);

    const searchRes = await listPlayersRoute(
      new NextRequest("http://127.0.0.1:3000/api/players?q=RC-M2-TEST-01", {
        headers: { authorization: `Bearer ${adminToken}` },
      }),
    );
    expect(searchRes.status).toBe(200);
    const searchJson = await searchRes.json();
    expect(searchJson.players).toHaveLength(1);

    const patchRes = await updatePlayerRoute(
      new NextRequest(`http://127.0.0.1:3000/api/players/${player.id}`, {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ notes: "Updated M2 note" }),
      }),
      { params: Promise.resolve({ id: player.id }) },
    );
    expect(patchRes.status).toBe(200);
    const patchJson = await patchRes.json();
    expect(patchJson.player.notes).toBe("Updated M2 note");
  });

  it("previews Reclub CSV with exact matches, diacritic duplicate flags (no auto-merge), and commits into session", async () => {
    const csvText = [
      "full_name,reclub_id,phone,sex,skill_tier",
      "Minh Nguyen,RC-BB-001,0901000001,male,red",
      "Mình Nguyễn,,0909888777,male,red",
      "Brand New M2 Player,RC-M2-NEW-99,0907777888,female,green",
    ].join("\n");

    const previewRes = await previewImportRoute(
      new NextRequest("http://127.0.0.1:3000/api/players/import/preview", {
        method: "POST",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ csvText }),
      }),
    );
    expect(previewRes.status).toBe(200);
    const preview = await previewRes.json();
    expect(preview.summary.exactMatchCount).toBe(1);
    expect(preview.summary.possibleDuplicateCount).toBe(1);
    expect(preview.summary.newCount).toBe(1);
    expect(preview.rows[0].matchStatus).toBe("exact_reclub_match");
    expect(preview.rows[1].matchStatus).toBe("possible_duplicate");
    expect(preview.rows[1].candidates.length).toBeGreaterThan(0);
    expect(preview.rows[2].matchStatus).toBe("new_player");

    // Create a fresh session to enroll imported players into
    const sessRes = await createSessionRoute(
      new NextRequest("http://127.0.0.1:3000/api/sessions", {
        method: "POST",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          name: "M2 CSV Import Session",
          sessionDate: "2026-12-05",
          startTime: "18:00",
          endTime: "21:00",
          venue: "BigBalls District 2",
          ticketPrice: 150000,
          maxCapacity: 20,
          courtCount: 4,
        }),
      }),
    );
    expect(sessRes.status).toBe(201);
    const sessDetail = await sessRes.json();
    createdSessionIds.push(sessDetail.session.id);

    const commitRes = await commitImportRoute(
      new NextRequest("http://127.0.0.1:3000/api/players/import/commit", {
        method: "POST",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          sessionId: sessDetail.session.id,
          rows: [
            {
              action: "link_existing",
              existingPlayerId: preview.rows[0].matchedPlayer.id,
              fullName: preview.rows[0].fullName,
              reclubId: preview.rows[0].reclubId,
            },
            {
              action: "skip",
              fullName: preview.rows[1].fullName,
            },
            {
              action: "create_new",
              fullName: preview.rows[2].fullName,
              reclubId: preview.rows[2].reclubId,
              phone: preview.rows[2].phone,
              sex: preview.rows[2].sex,
              skillTier: preview.rows[2].skillTier,
            },
          ],
        }),
      }),
    );
    expect(commitRes.status).toBe(201);
    const commitJson = await commitRes.json();
    expect(commitJson.linkedCount).toBe(1);
    expect(commitJson.skippedCount).toBe(1);
    expect(commitJson.createdCount).toBe(1);
    expect(commitJson.enrolledCount).toBe(2);

    const newPid = commitJson.playerIds[1];
    createdPlayerIds.push(newPid);

    const enrolled = await db
      .select()
      .from(sessionParticipants)
      .where(eq(sessionParticipants.sessionId, sessDetail.session.id));
    expect(enrolled).toHaveLength(2);

    const paymentRows = await db
      .select()
      .from(payments)
      .where(
        inArray(
          payments.sessionParticipantId,
          enrolled.map((e) => e.id),
        ),
      );
    expect(paymentRows).toHaveLength(2);
    expect(paymentRows[0].amountDue).toBe(150000);
  });

  it("supports Session Templates CRUD and creating a Session from a template", async () => {
    const createTplRes = await createTemplateRoute(
      new NextRequest("http://127.0.0.1:3000/api/templates", {
        method: "POST",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          name: "M2 Test Template",
          venue: "BigBalls D2",
          defaultStartTime: "19:00",
          defaultEndTime: "22:00",
          ticketPrice: 175000,
          maxCapacity: 16,
          courtCount: 4,
          targetMatchesPerPlayer: 9,
        }),
      }),
    );
    expect(createTplRes.status).toBe(201);
    const { template } = await createTplRes.json();
    createdTemplateIds.push(template.id);

    const listTplRes = await listTemplatesRoute(
      new NextRequest("http://127.0.0.1:3000/api/templates", {
        headers: { authorization: `Bearer ${adminToken}` },
      }),
    );
    expect(listTplRes.status).toBe(200);

    const patchTplRes = await updateTemplateRoute(
      new NextRequest(`http://127.0.0.1:3000/api/templates/${template.id}`, {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({ ticketPrice: 185000 }),
      }),
      { params: Promise.resolve({ id: template.id }) },
    );
    expect(patchTplRes.status).toBe(200);

    const fromTplRes = await createSessionRoute(
      new NextRequest("http://127.0.0.1:3000/api/sessions", {
        method: "POST",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          templateId: template.id,
          sessionDate: "2026-12-10",
          mainHostId,
          subHosts: [
            {
              userId: subHostId,
              canManagePlayers: true,
              canManageRotations: true,
            },
          ],
        }),
      }),
    );
    expect(fromTplRes.status).toBe(201);
    const detail = await fromTplRes.json();
    createdSessionIds.push(detail.session.id);
    expect(detail.session.ticketPrice).toBe(185000);
    expect(detail.courts).toHaveLength(4);
    expect(detail.hosts).toHaveLength(2);

    const delTplRes = await deleteTemplateRoute(
      new NextRequest(`http://127.0.0.1:3000/api/templates/${template.id}`, {
        method: "DELETE",
        headers: { authorization: `Bearer ${adminToken}` },
      }),
      { params: Promise.resolve({ id: template.id }) },
    );
    expect(delTplRes.status).toBe(200);
  });

  it("enforces optimistic concurrency (409 Conflict), host updates, and participant registration", async () => {
    const sessRes = await createSessionRoute(
      new NextRequest("http://127.0.0.1:3000/api/sessions", {
        method: "POST",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          name: "M2 Concurrency Session",
          sessionDate: "2026-12-12",
          startTime: "18:00",
          endTime: "21:00",
          venue: "BigBalls D2",
          ticketPrice: 160000,
          maxCapacity: 16,
          courtCount: 2,
          mainHostId,
        }),
      }),
    );
    const detail = await sessRes.json();
    createdSessionIds.push(detail.session.id);

    const okPatch = await updateSessionRoute(
      new NextRequest(`http://127.0.0.1:3000/api/sessions/${detail.session.id}`, {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          version: 1,
          name: "M2 Concurrency Session v2",
        }),
      }),
      { params: Promise.resolve({ id: detail.session.id }) },
    );
    expect(okPatch.status).toBe(200);

    // Stale version=1 must return 409 Conflict
    const stalePatch = await updateSessionRoute(
      new NextRequest(`http://127.0.0.1:3000/api/sessions/${detail.session.id}`, {
        method: "PATCH",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          version: 1,
          name: "Should Fail",
        }),
      }),
      { params: Promise.resolve({ id: detail.session.id }) },
    );
    expect(stalePatch.status).toBe(409);

    const replaceRes = await replaceHostsRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${detail.session.id}/hosts`,
        {
          method: "PUT",
          headers: {
            authorization: `Bearer ${adminToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            mainHostId,
            subHosts: [
              {
                userId: subHostId,
                canManagePlayers: true,
                canManagePayments: true,
              },
            ],
          }),
        },
      ),
      { params: Promise.resolve({ id: detail.session.id }) },
    );
    expect(replaceRes.status).toBe(200);
    const replaced = await replaceRes.json();
    expect(replaced.hosts).toHaveLength(2);

    const [p1] = await db.select().from(players).limit(1);
    const regRes = await registerParticipantRoute(
      new NextRequest(
        `http://127.0.0.1:3000/api/sessions/${detail.session.id}/participants`,
        {
          method: "POST",
          headers: {
            authorization: `Bearer ${adminToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({
            playerId: p1.id,
            registrationStatus: "walk_in",
          }),
        },
      ),
      { params: Promise.resolve({ id: detail.session.id }) },
    );
    expect(regRes.status).toBe(201);
  });
});
