import { eq, inArray } from "drizzle-orm";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, afterEach, describe, expect, it, vi } from "vitest";
import { POST as loginRoute } from "@/app/api/auth/login/route";
import { GET as dashboardRoute } from "@/app/api/dashboard/route";
import { POST as reclubImportRoute } from "@/app/api/reclub/import/route";
import { POST as reclubPreviewRoute } from "@/app/api/reclub/preview/route";
import { POST as resyncCommitRoute } from "@/app/api/sessions/[id]/reclub-resync/commit/route";
import { POST as resyncPreviewRoute } from "@/app/api/sessions/[id]/reclub-resync/preview/route";
import { db, pool } from "@/server/db";
import {
  courts,
  matches,
  matchPlayers,
  payments,
  players,
  sessionParticipants,
  sessions,
} from "@/server/db/schema";
import {
  decodeNuxtData,
  parseFallbackRosterText,
  parseReclubClubHtml,
  parseReclubInputUrl,
  parseReclubMeetHtml,
} from "@/server/services/reclubParser";
import { seedDatabase } from "../scripts/seed";

function buildMeetNuxtHtml(opts: {
  code: string;
  name: string;
  startDatetime: number;
  endDatetime: number;
  venueName: string;
  feeAmount: number;
  numPlayers: number;
  usersMap: Record<
    string,
    {
      userId: number;
      username: string;
      name: string;
      gender?: string | null;
      imageUrl?: string | null;
    }
  >;
  participants: Array<{
    referenceType: number;
    referenceId: number | null;
    externalReference: { name: string } | null;
    status: number;
    isHost: boolean;
    tags: string[];
  }>;
  clubSlug?: string;
  clubName?: string;
}) {
  const nuxtArr = [
    ["ShallowReactive", 1],
    { data: 2 },
    ["ShallowReactive", 3],
    { [`meet-${opts.code}`]: 4 },
    { meet: 5, usersMap: 6, group: 7 },
    [
      "Reactive",
      {
        referenceCode: opts.code,
        name: opts.name,
        startDatetime: opts.startDatetime,
        endDatetime: opts.endDatetime,
        duration: opts.endDatetime - opts.startDatetime,
        feeAmount: opts.feeAmount,
        feeCurrency: "VND",
        numPlayers: opts.numPlayers,
        venue: {
          name: opts.venueName,
          location: { timezone: "Asia/Ho_Chi_Minh" },
        },
        participants: opts.participants,
      },
    ],
    opts.usersMap,
    {
      slug: opts.clubSlug ?? "bigballs",
      name: opts.clubName ?? "Big Balls Pickle Club",
      refCode: "TPIXT",
    },
  ];
  return `<!doctype html><html><head><title>Reclub</title></head><body><script type="application/json" id="__NUXT_DATA__">${JSON.stringify(nuxtArr)}</script></body></html>`;
}

function buildClubNuxtHtml(
  slug: string,
  activities: Array<{
    referenceCode: string;
    name: string;
    startDatetime: number;
    endDatetime: number;
    venueName: string;
    feeAmount: number;
    numPlayers: number;
    confirmedCount: number;
    isCancelled?: boolean;
  }>,
) {
  const nuxtArr = [
    ["ShallowReactive", 1],
    { data: 2 },
    ["ShallowReactive", 3],
    { [`club-${slug}`]: 4 },
    {
      status: 200,
      club: {
        name: "Big Balls Pickle Club",
        slug: slug.replace(/^@/, ""),
        refCode: "TPIXT",
      },
      activities: activities.map((a) => ({
        referenceCode: a.referenceCode,
        name: a.name,
        startDatetime: a.startDatetime,
        endDatetime: a.endDatetime,
        duration: a.endDatetime - a.startDatetime,
        feeAmount: a.feeAmount,
        feeCurrency: "VND",
        numPlayers: a.numPlayers,
        isCancelled: a.isCancelled ? true : ["EmptyRef", "false"],
        venue: {
          name: a.venueName,
          location: { timezone: "Asia/Ho_Chi_Minh" },
        },
        participants: Array.from({ length: a.confirmedCount }, () => ({
          status: 1,
        })),
      })),
    },
  ];
  return `<!doctype html><html><body><script type="application/json" id="__NUXT_DATA__">${JSON.stringify(nuxtArr)}</script></body></html>`;
}

describe("Reclub Session Import & Re-sync", () => {
  let adminToken = "";
  let mainHostToken = "";
  let subHostToken = "";
  const createdSessionIds: string[] = [];
  const createdPlayerReclubIds: string[] = [];
  const createdPlayerNames: string[] = [];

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
    await seedDatabase();
    adminToken = await loginAs("admin@bigballs.local", "Admin123!");
    mainHostToken = await loginAs("mainhost@bigballs.local", "Host123!");
    subHostToken = await loginAs("subhost@bigballs.local", "Host123!");
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    if (createdSessionIds.length > 0) {
      await db.delete(sessions).where(inArray(sessions.id, createdSessionIds));
    }
    if (createdPlayerReclubIds.length > 0) {
      await db
        .delete(players)
        .where(inArray(players.reclubId, createdPlayerReclubIds));
    }
    if (createdPlayerNames.length > 0) {
      await db
        .delete(players)
        .where(inArray(players.fullName, createdPlayerNames));
    }
    await pool.end();
  });

  it("parses and validates Reclub URLs with SSRF protection", () => {
    expect(parseReclubInputUrl("https://reclub.co/vi/m/LKUM3F")).toEqual({
      kind: "meet",
      code: "LKUM3F",
      canonicalUrl: "https://reclub.co/m/LKUM3F",
    });

    expect(parseReclubInputUrl("reclub.co/m/abc123")).toEqual({
      kind: "meet",
      code: "ABC123",
      canonicalUrl: "https://reclub.co/m/ABC123",
    });

    expect(parseReclubInputUrl("https://reclub.co/clubs/bigballs")).toEqual({
      kind: "club",
      slug: "@bigballs",
      canonicalUrl: "https://reclub.co/clubs/@bigballs",
    });

    expect(parseReclubInputUrl("@bigballs")).toEqual({
      kind: "club",
      slug: "@bigballs",
      canonicalUrl: "https://reclub.co/clubs/@bigballs",
    });

    expect(() =>
      parseReclubInputUrl("http://reclub.co/m/LKUM3F"),
    ).toThrow();
    expect(() =>
      parseReclubInputUrl("https://169.254.169.254/latest/meta-data"),
    ).toThrow();
    expect(() =>
      parseReclubInputUrl("https://evil.com/m/LKUM3F"),
    ).toThrow();
  });

  it("decodes Nuxt meet payload, timezone, hosts, manual guests, and +1 guests safely", () => {
    // 2026-11-26T11:55:00Z = 18:55 Asia/Ho_Chi_Minh, +3h = 21:55
    const html = buildMeetNuxtHtml({
      code: "LKUM3F",
      name: "BB Social x Franklin",
      startDatetime: 1795694100,
      endDatetime: 1795704900,
      venueName: "Bảo Hưng Pickleball Station",
      feeAmount: 130000,
      numPlayers: 55,
      usersMap: {
        "101": {
          userId: 101,
          username: "cee-tran",
          name: "Cee Tran",
          gender: "F",
          imageUrl: "https://assets.reclub.co/user-avatars/101.webp",
        },
        "202": {
          userId: 202,
          username: "hoang-phat",
          name: "Phát Tăng",
          gender: "M",
          imageUrl: "https://assets.reclub.co/user-avatars/202.webp",
        },
      },
      participants: [
        {
          referenceType: 1,
          referenceId: 101,
          externalReference: null,
          status: 1,
          isHost: true,
          tags: ["checked_in"],
        },
        {
          referenceType: 1,
          referenceId: 202,
          externalReference: null,
          status: 1,
          isHost: false,
          tags: ["digital"],
        },
        {
          // +1 guest shares inviter's referenceId=202!
          referenceType: 3,
          referenceId: 202,
          externalReference: { name: "Bim( Hưng)" },
          status: 1,
          isHost: false,
          tags: [],
        },
        {
          referenceType: 2,
          referenceId: null,
          externalReference: { name: "Anh Sa" },
          status: 1,
          isHost: false,
          tags: [],
        },
        {
          // Unconfirmed/waitlisted player should be excluded
          referenceType: 1,
          referenceId: 999,
          externalReference: null,
          status: 0,
          isHost: false,
          tags: [],
        },
      ],
    });

    const parsed = parseReclubMeetHtml(html, "LKUM3F");
    expect(parsed.sessionDate).toBe("2026-11-26");
    expect(parsed.startTime).toBe("18:55:00");
    expect(parsed.endTime).toBe("21:55:00");
    expect(parsed.ticketPrice).toBe(130000);
    expect(parsed.maxCapacity).toBe(55);
    expect(parsed.warnings).toEqual([]);
    expect(parsed.participants).toHaveLength(4);

    const host = parsed.participants[0];
    expect(host.reclubId).toBe("reclub:101");
    expect(host.isHost).toBe(true);
    expect(host.participantKind).toBe("host");
    expect(host.sex).toBe("female");
    expect(host.avatarUrl).toBe("https://assets.reclub.co/user-avatars/101.webp");

    const plusOne = parsed.participants[2];
    expect(plusOne.fullName).toBe("Bim( Hưng)");
    expect(plusOne.reclubId).toBeNull();
    expect(plusOne.sex).toBeNull();
    expect(plusOne.avatarUrl).toBeNull();
    expect(plusOne.notes).toBe("+1 of Phát Tăng");
    expect(plusOne.participantKind).toBe("plus_one");

    const manualGuest = parsed.participants[3];
    expect(manualGuest.fullName).toBe("Anh Sa");
    expect(manualGuest.reclubId).toBeNull();
    expect(manualGuest.participantKind).toBe("guest");
  });

  it("clamps midnight-crossing Reclub sessions to 23:59:00 with a warning", () => {
    // 22:00 UTC+7 -> 01:00 UTC+7 next day
    const start = Math.floor(Date.parse("2026-12-01T15:00:00Z") / 1000);
    const end = start + 3 * 3600;
    const html = buildMeetNuxtHtml({
      code: "MIDN1",
      name: "Late Night Social",
      startDatetime: start,
      endDatetime: end,
      venueName: "Bảo Hưng Pickleball Station",
      feeAmount: 100000,
      numPlayers: 20,
      usersMap: {},
      participants: [],
    });

    const parsed = parseReclubMeetHtml(html, "MIDN1");
    expect(parsed.startTime).toBe("22:00:00");
    expect(parsed.endTime).toBe("23:59:00");
    expect(parsed.warnings.length).toBe(1);
  });

  it("decodes EmptyRef values in club HTML and parses fallback text/CSV rosters", () => {
    const start = Math.floor(Date.parse("2026-12-05T11:55:00Z") / 1000);
    const clubHtml = buildClubNuxtHtml("@bigballs", [
      {
        referenceCode: "AAA111",
        name: "Session A",
        startDatetime: start,
        endDatetime: start + 10800,
        venueName: "Bảo Hưng",
        feeAmount: 130000,
        numPlayers: 40,
        confirmedCount: 18,
      },
      {
        referenceCode: "CANC99",
        name: "Cancelled Session",
        startDatetime: start,
        endDatetime: start + 10800,
        venueName: "Bảo Hưng",
        feeAmount: 130000,
        numPlayers: 40,
        confirmedCount: 5,
        isCancelled: true,
      },
    ]);

    const club = parseReclubClubHtml(clubHtml, "@bigballs");
    expect(club.meets).toHaveLength(1);
    expect(club.meets[0].reclubMeetCode).toBe("AAA111");
    expect(club.meets[0].confirmedCount).toBe(18);

    expect(decodeNuxtData([["EmptyRef", "false"]])).toBe(false);
    expect(decodeNuxtData([["EmptyRef", "null"]])).toBeNull();

    const plainList = parseFallbackRosterText("1. Player One\n- Player Two\n+1");
    expect(plainList.map((r) => r.fullName)).toEqual([
      "Player One",
      "Player Two",
    ]);

    const csvList = parseFallbackRosterText(
      "full_name,reclub_id,sex,skill_tier\nJane Doe,rc-99,female,orange",
    );
    expect(csvList[0]).toMatchObject({
      fullName: "Jane Doe",
      reclubId: "rc-99",
      sex: "female",
      skillTier: "orange",
    });
  });

  it("imports a single Reclub meet, prevents duplicate import (409), and handles +1 guests cleanly", async () => {
    const meetCode = "TST901";
    const inviterReclubId = "reclub:990001";
    const hostReclubId = "reclub:990002";
    const plusOneName = "Test PlusOne Guest 901";
    createdPlayerReclubIds.push(inviterReclubId, hostReclubId);
    createdPlayerNames.push(plusOneName);

    const html = buildMeetNuxtHtml({
      code: meetCode,
      name: "Test Reclub Single Import 901",
      startDatetime: 1795694100,
      endDatetime: 1795704900,
      venueName: "BigBalls Pickleball Club - District 2",
      feeAmount: 130000,
      numPlayers: 24,
      usersMap: {
        "990001": {
          userId: 990001,
          username: "inviter901",
          name: "Test Inviter 901",
          gender: "F",
          imageUrl: "https://assets.reclub.co/user-avatars/990001.webp",
        },
        "990002": {
          userId: 990002,
          username: "host902",
          name: "Test Host 902",
          gender: "M",
          imageUrl: "https://assets.reclub.co/user-avatars/990002.webp",
        },
      },
      participants: [
        {
          referenceType: 1,
          referenceId: 990002,
          externalReference: null,
          status: 1,
          isHost: true,
          tags: ["checked_in"],
        },
        {
          referenceType: 1,
          referenceId: 990001,
          externalReference: null,
          status: 1,
          isHost: false,
          tags: ["digital"],
        },
        {
          referenceType: 3,
          referenceId: 990001,
          externalReference: { name: plusOneName },
          status: 1,
          isHost: false,
          tags: [],
        },
      ],
    });

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(html, { status: 200 }),
    );

    const previewRes = await reclubPreviewRoute(
      new NextRequest("http://127.0.0.1:3000/api/reclub/preview", {
        method: "POST",
        headers: {
          authorization: `Bearer ${mainHostToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          mode: "url",
          url: `https://reclub.co/vi/m/${meetCode}`,
        }),
      }),
    );
    expect(previewRes.status).toBe(200);
    const previewBody = await previewRes.json();
    expect(previewBody.kind).toBe("meet");
    expect(previewBody.suggestedTemplateId).toBeTruthy();
    expect(previewBody.participants).toHaveLength(3);

    const commitPayload = {
      players: previewBody.participants.map(
        (p: {
          key: string;
          fullName: string;
          reclubId: string | null;
          sex: "male" | "female" | "other" | null;
          avatarUrl: string | null;
          notes: string | null;
        }) => ({
          key: p.key,
          action: "create_new",
          fullName: p.fullName,
          reclubId: p.reclubId,
          sex: p.sex,
          avatarUrl: p.avatarUrl,
          notes: p.notes,
        }),
      ),
      meets: [
        {
          ...previewBody.meet,
          templateId: previewBody.suggestedTemplateId,
          participantKeys: previewBody.participants.map((p: { key: string }) => p.key),
          checkedInParticipantKeys: previewBody.participants
            .filter((p: { reclubTags: string[] }) => p.reclubTags.includes("checked_in"))
            .map((p: { key: string }) => p.key),
        },
      ],
    };

    const importRes = await reclubImportRoute(
      new NextRequest("http://127.0.0.1:3000/api/reclub/import", {
        method: "POST",
        headers: {
          authorization: `Bearer ${mainHostToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(commitPayload),
      }),
    );
    expect(importRes.status).toBe(201);
    const importBody = await importRes.json();
    const createdSession = importBody.sessions[0].session;
    createdSessionIds.push(createdSession.id);

    expect(createdSession.reclubMeetCode).toBe(meetCode);
    expect(createdSession.status).toBe("open");
    expect(importBody.sessions[0].participantCount).toBe(3);
    expect(importBody.sessions[0].courts).toHaveLength(6);

    // Attendance syncs Reclub "checked_in" tag while keeping non-checked-in as pending & unpaid
    const partRows = await db
      .select({
        id: sessionParticipants.id,
        attendanceStatus: sessionParticipants.attendanceStatus,
        checkedInAt: sessionParticipants.checkedInAt,
        reclubId: players.reclubId,
      })
      .from(sessionParticipants)
      .innerJoin(players, eq(sessionParticipants.playerId, players.id))
      .where(eq(sessionParticipants.sessionId, createdSession.id));

    const hostPart = partRows.find((r) => r.reclubId === hostReclubId);
    const inviterPart = partRows.find((r) => r.reclubId === inviterReclubId);
    const guestPart = partRows.find((r) => r.reclubId === null);
    expect(hostPart?.attendanceStatus).toBe("checked_in");
    expect(hostPart?.checkedInAt).toBeTruthy();
    expect(inviterPart?.attendanceStatus).toBe("pending");
    expect(guestPart?.attendanceStatus).toBe("pending");

    const payRows = await db
      .select()
      .from(payments)
      .where(
        inArray(
          payments.sessionParticipantId,
          partRows.map((p) => p.id),
        ),
      );
    expect(payRows.every((p) => p.status === "unpaid" && p.amountDue === 130000)).toBe(
      true,
    );

    // Dashboard includes player avatarUrl & sex counts on session card data
    const dashRes = await dashboardRoute(
      new NextRequest("http://127.0.0.1:3000/api/dashboard", {
        headers: { authorization: `Bearer ${mainHostToken}` },
      }),
    );
    expect(dashRes.status).toBe(200);
    const dashBody = await dashRes.json();
    const dashSession = dashBody.upcomingSessions.find(
      (s: { id: string }) => s.id === createdSession.id,
    );
    expect(dashSession).toBeTruthy();
    expect(dashSession.sexCounts).toEqual({
      male: 1,
      female: 1,
      other: 0,
      unknown: 1,
    });
    expect(dashSession.rosterPreview).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          fullName: "Test Inviter 901",
          sex: "female",
          avatarUrl: "https://assets.reclub.co/user-avatars/990001.webp",
        }),
        expect.objectContaining({
          fullName: "Test Host 902",
          sex: "male",
          avatarUrl: "https://assets.reclub.co/user-avatars/990002.webp",
        }),
        expect.objectContaining({
          fullName: plusOneName,
          sex: null,
          avatarUrl: null,
        }),
      ]),
    );

    // Duplicate import returns 409 Conflict
    const dupRes = await reclubImportRoute(
      new NextRequest("http://127.0.0.1:3000/api/reclub/import", {
        method: "POST",
        headers: {
          authorization: `Bearer ${mainHostToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify(commitPayload),
      }),
    );
    expect(dupRes.status).toBe(409);
  });

  it("batch-imports multiple meets from a club link with combined player deduplication", async () => {
    const codeA = "BAT801";
    const codeB = "BAT802";
    const sharedReclubId = "reclub:880001";
    const onlyBReclubId = "reclub:880002";
    createdPlayerReclubIds.push(sharedReclubId, onlyBReclubId);

    const clubHtml = buildClubNuxtHtml("@bigballs", [
      {
        referenceCode: codeA,
        name: "Batch Meet A",
        startDatetime: 1795694100,
        endDatetime: 1795704900,
        venueName: "Bảo Hưng",
        feeAmount: 130000,
        numPlayers: 30,
        confirmedCount: 1,
      },
      {
        referenceCode: codeB,
        name: "Batch Meet B",
        startDatetime: 1795780500,
        endDatetime: 1795791300,
        venueName: "Bảo Hưng",
        feeAmount: 140000,
        numPlayers: 30,
        confirmedCount: 2,
      },
    ]);

    const meetAHtml = buildMeetNuxtHtml({
      code: codeA,
      name: "Batch Meet A",
      startDatetime: 1795694100,
      endDatetime: 1795704900,
      venueName: "Bảo Hưng",
      feeAmount: 130000,
      numPlayers: 30,
      usersMap: {
        "880001": { userId: 880001, username: "shared88", name: "Shared Player 88" },
      },
      participants: [
        {
          referenceType: 1,
          referenceId: 880001,
          externalReference: null,
          status: 1,
          isHost: false,
          tags: [],
        },
      ],
    });

    const meetBHtml = buildMeetNuxtHtml({
      code: codeB,
      name: "Batch Meet B",
      startDatetime: 1795780500,
      endDatetime: 1795791300,
      venueName: "Bảo Hưng",
      feeAmount: 140000,
      numPlayers: 30,
      usersMap: {
        "880001": { userId: 880001, username: "shared88", name: "Shared Player 88" },
        "880002": { userId: 880002, username: "onlyb88", name: "Only B Player 88" },
      },
      participants: [
        {
          referenceType: 1,
          referenceId: 880001,
          externalReference: null,
          status: 1,
          isHost: false,
          tags: [],
        },
        {
          referenceType: 1,
          referenceId: 880002,
          externalReference: null,
          status: 1,
          isHost: false,
          tags: [],
        },
      ],
    });

    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/clubs/@bigballs")) {
        return new Response(clubHtml, { status: 200 });
      }
      if (url.includes(codeA)) {
        return new Response(meetAHtml, { status: 200 });
      }
      if (url.includes(codeB)) {
        return new Response(meetBHtml, { status: 200 });
      }
      return new Response("Not found", { status: 404 });
    });

    const clubRes = await reclubPreviewRoute(
      new NextRequest("http://127.0.0.1:3000/api/reclub/preview", {
        method: "POST",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          mode: "url",
          url: "https://reclub.co/clubs/@bigballs",
        }),
      }),
    );
    expect(clubRes.status).toBe(200);
    const clubBody = await clubRes.json();
    expect(clubBody.kind).toBe("club");
    expect(clubBody.meets).toHaveLength(2);

    const batchPrevRes = await reclubPreviewRoute(
      new NextRequest("http://127.0.0.1:3000/api/reclub/preview", {
        method: "POST",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          mode: "batch",
          meetCodes: [codeA, codeB],
        }),
      }),
    );
    expect(batchPrevRes.status).toBe(200);
    const batchPrevBody = await batchPrevRes.json();
    expect(batchPrevBody.kind).toBe("batch");
    // Shared player deduplicated to 2 unique players total
    expect(batchPrevBody.players).toHaveLength(2);

    const commitRes = await reclubImportRoute(
      new NextRequest("http://127.0.0.1:3000/api/reclub/import", {
        method: "POST",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          players: batchPrevBody.players.map(
            (p: {
              key: string;
              fullName: string;
              reclubId: string | null;
              notes: string | null;
            }) => ({
              key: p.key,
              action: "create_new",
              fullName: p.fullName,
              reclubId: p.reclubId,
              notes: p.notes,
            }),
          ),
          meets: batchPrevBody.meets.map(
            (m: { meet: Record<string, unknown>; participantKeys: string[] }) => ({
              ...m.meet,
              participantKeys: m.participantKeys,
            }),
          ),
        }),
      }),
    );
    expect(commitRes.status).toBe(201);
    const commitBody = await commitRes.json();
    expect(commitBody.summary.createdSessions).toBe(2);
    expect(commitBody.summary.createdPlayersCount).toBe(2);
    expect(commitBody.summary.totalEnrolled).toBe(3);
    for (const s of commitBody.sessions) {
      createdSessionIds.push(s.session.id);
    }

    // Re-checking club preview marks both as already imported
    const clubRes2 = await reclubPreviewRoute(
      new NextRequest("http://127.0.0.1:3000/api/reclub/preview", {
        method: "POST",
        headers: {
          authorization: `Bearer ${adminToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          mode: "url",
          url: "https://reclub.co/clubs/@bigballs",
        }),
      }),
    );
    const clubBody2 = await clubRes2.json();
    expect(clubBody2.meets.every((m: { existingSessionId: string | null }) => Boolean(m.existingSessionId))).toBe(true);
  });

  it("re-syncs roster additions, protects checked-in/paid/match dropouts, and applies opt-in metadata diff", async () => {
    const code = "RSY701";
    const keepId = "reclub:770001";
    const dropOkId = "reclub:770002";
    const dropCheckedId = "reclub:770003";
    const dropMatchId = "reclub:770004";
    const newId = "reclub:770005";
    createdPlayerReclubIds.push(
      keepId,
      dropOkId,
      dropCheckedId,
      dropMatchId,
      newId,
    );

    const initialHtml = buildMeetNuxtHtml({
      code,
      name: "Resync Initial Name",
      startDatetime: 1795694100,
      endDatetime: 1795704900,
      venueName: "Original Venue",
      feeAmount: 130000,
      numPlayers: 20,
      usersMap: {
        "770001": { userId: 770001, username: "k1", name: "Keep Player" },
        "770002": { userId: 770002, username: "d2", name: "Drop Eligible" },
        "770003": { userId: 770003, username: "d3", name: "Drop CheckedIn" },
        "770004": { userId: 770004, username: "d4", name: "Drop InMatch" },
      },
      participants: [
        { referenceType: 1, referenceId: 770001, externalReference: null, status: 1, isHost: false, tags: [] },
        { referenceType: 1, referenceId: 770002, externalReference: null, status: 1, isHost: false, tags: [] },
        { referenceType: 1, referenceId: 770003, externalReference: null, status: 1, isHost: false, tags: [] },
        { referenceType: 1, referenceId: 770004, externalReference: null, status: 1, isHost: false, tags: [] },
      ],
    });

    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      new Response(initialHtml, { status: 200 }),
    );

    const prevInit = await (
      await reclubPreviewRoute(
        new NextRequest("http://127.0.0.1:3000/api/reclub/preview", {
          method: "POST",
          headers: {
            authorization: `Bearer ${mainHostToken}`,
            "content-type": "application/json",
          },
          body: JSON.stringify({ mode: "url", url: `https://reclub.co/m/${code}` }),
        }),
      )
    ).json();

    const impRes = await reclubImportRoute(
      new NextRequest("http://127.0.0.1:3000/api/reclub/import", {
        method: "POST",
        headers: {
          authorization: `Bearer ${mainHostToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          players: prevInit.participants.map(
            (p: { key: string; fullName: string; reclubId: string | null; notes: string | null }) => ({
              key: p.key,
              action: "create_new",
              fullName: p.fullName,
              reclubId: p.reclubId,
              notes: p.notes,
            }),
          ),
          meets: [
            {
              ...prevInit.meet,
              participantKeys: prevInit.participants.map((p: { key: string }) => p.key),
            },
          ],
        }),
      }),
    );
    expect(impRes.status).toBe(201);
    const impBody = await impRes.json();
    const sessionId: string = impBody.sessions[0].session.id;
    createdSessionIds.push(sessionId);

    // Mark Drop CheckedIn as checked_in and put Drop InMatch in a match
    const [checkedPlayer] = await db
      .select()
      .from(players)
      .where(eq(players.reclubId, dropCheckedId));
    const [matchPlayer] = await db
      .select()
      .from(players)
      .where(eq(players.reclubId, dropMatchId));
    const [keepPlayer] = await db
      .select()
      .from(players)
      .where(eq(players.reclubId, keepId));
    const [dropOkPlayer] = await db
      .select()
      .from(players)
      .where(eq(players.reclubId, dropOkId));

    await db
      .update(sessionParticipants)
      .set({ attendanceStatus: "checked_in" })
      .where(eq(sessionParticipants.playerId, checkedPlayer.id));

    const [sessionCourt] = await db
      .select()
      .from(courts)
      .where(eq(courts.sessionId, sessionId))
      .limit(1);

    const [createdMatch] = await db
      .insert(matches)
      .values({
        sessionId,
        courtId: sessionCourt.id,
        matchNumber: 1,
        status: "completed",
      })
      .returning();

    await db.insert(matchPlayers).values([
      { matchId: createdMatch.id, playerId: matchPlayer.id, teamNumber: 1, slot: 1 },
      { matchId: createdMatch.id, playerId: keepPlayer.id, teamNumber: 1, slot: 2 },
      { matchId: createdMatch.id, playerId: checkedPlayer.id, teamNumber: 2, slot: 1 },
      { matchId: createdMatch.id, playerId: dropOkPlayer.id, teamNumber: 2, slot: 2 },
    ]);
    // Wait: remove dropOkPlayer from match so dropOkPlayer remains eligible for removal!
    await db
      .delete(matchPlayers)
      .where(eq(matchPlayers.playerId, dropOkPlayer.id));

    // Updated Reclub HTML: only Keep Player + New Player 705; price & name changed
    const updatedHtml = buildMeetNuxtHtml({
      code,
      name: "Resync Updated Name",
      startDatetime: 1795694100,
      endDatetime: 1795704900,
      venueName: "Updated Venue",
      feeAmount: 160000,
      numPlayers: 20,
      usersMap: {
        "770001": {
          userId: 770001,
          username: "k1",
          name: "Keep Player",
          gender: "M",
          imageUrl: "https://assets.reclub.co/user-avatars/770001.webp",
        },
        "770005": {
          userId: 770005,
          username: "n5",
          name: "New Player 705",
          gender: "F",
          imageUrl: "https://assets.reclub.co/user-avatars/770005.webp",
        },
      },
      participants: [
        { referenceType: 1, referenceId: 770001, externalReference: null, status: 1, isHost: false, tags: ["checked_in"] },
        { referenceType: 1, referenceId: 770005, externalReference: null, status: 1, isHost: false, tags: ["checked_in"] },
      ],
    });

    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(updatedHtml, { status: 200 }),
    );

    // Unassigned subHost is denied (403)
    const unauthRes = await resyncPreviewRoute(
      new NextRequest(`http://127.0.0.1:3000/api/sessions/${sessionId}/reclub-resync/preview`, {
        method: "POST",
        headers: { authorization: `Bearer ${subHostToken}` },
      }),
      { params: Promise.resolve({ id: sessionId }) },
    );
    expect(unauthRes.status).toBe(403);

    const previewRes = await resyncPreviewRoute(
      new NextRequest(`http://127.0.0.1:3000/api/sessions/${sessionId}/reclub-resync/preview`, {
        method: "POST",
        headers: { authorization: `Bearer ${mainHostToken}` },
      }),
      { params: Promise.resolve({ id: sessionId }) },
    );
    expect(previewRes.status).toBe(200);
    const previewBody = await previewRes.json();

    expect(previewBody.alreadyEnrolledCount).toBe(1);
    expect(previewBody.newParticipants).toHaveLength(1);
    expect(previewBody.newParticipants[0].reclubId).toBe(newId);
    expect(previewBody.newParticipants[0].sex).toBe("female");
    expect(previewBody.newParticipants[0].avatarUrl).toBe(
      "https://assets.reclub.co/user-avatars/770005.webp",
    );
    expect(previewBody.profileBackfills).toEqual([
      expect.objectContaining({
        playerId: keepPlayer.id,
        sex: "male",
        avatarUrl: "https://assets.reclub.co/user-avatars/770001.webp",
      }),
    ]);
    expect(previewBody.attendanceCheckIns).toEqual([
      expect.objectContaining({
        playerId: keepPlayer.id,
        fullName: "Keep Player",
      }),
    ]);
    expect(previewBody.missingParticipants).toHaveLength(3);

    const eligibleDropout = previewBody.missingParticipants.find(
      (d: { playerId: string }) => d.playerId === dropOkPlayer.id,
    );
    const checkedDropout = previewBody.missingParticipants.find(
      (d: { playerId: string }) => d.playerId === checkedPlayer.id,
    );
    const matchDropout = previewBody.missingParticipants.find(
      (d: { playerId: string }) => d.playerId === matchPlayer.id,
    );
    expect(eligibleDropout.canRemove).toBe(true);
    expect(checkedDropout.canRemove).toBe(false);
    expect(checkedDropout.lockReasons).toContain("checked_in");
    expect(matchDropout.canRemove).toBe(false);
    expect(matchDropout.lockReasons).toContain("in_match");

    // Attempting to remove a protected participant is blocked with 400
    const blockedCommit = await resyncCommitRoute(
      new NextRequest(`http://127.0.0.1:3000/api/sessions/${sessionId}/reclub-resync/commit`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${mainHostToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          version: previewBody.session.version,
          additions: [],
          removalParticipantIds: [checkedDropout.participantId],
        }),
      }),
      { params: Promise.resolve({ id: sessionId }) },
    );
    expect(blockedCommit.status).toBe(400);

    // Commit valid resync: add New Player, remove eligible dropout, opt-in ticketPrice ONLY (keep name & venue)
    const okCommit = await resyncCommitRoute(
      new NextRequest(`http://127.0.0.1:3000/api/sessions/${sessionId}/reclub-resync/commit`, {
        method: "POST",
        headers: {
          authorization: `Bearer ${mainHostToken}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          version: previewBody.session.version,
          additions: previewBody.newParticipants.map(
            (p: {
              key: string;
              fullName: string;
              reclubId: string | null;
              sex: "male" | "female" | "other" | null;
              avatarUrl: string | null;
              reclubTags?: string[];
              notes: string | null;
            }) => ({
              key: p.key,
              action: "create_new",
              fullName: p.fullName,
              reclubId: p.reclubId,
              sex: p.sex,
              avatarUrl: p.avatarUrl,
              reclubCheckedIn: Boolean(p.reclubTags?.includes("checked_in")),
              notes: p.notes,
            }),
          ),
          removalParticipantIds: [eligibleDropout.participantId],
          attendanceCheckInParticipantIds: (
            previewBody.attendanceCheckIns ?? []
          ).map((c: { participantId: string }) => c.participantId),
          profileBackfills: previewBody.profileBackfills,
          metadataUpdates: { ticketPrice: 160000 },
        }),
      }),
      { params: Promise.resolve({ id: sessionId }) },
    );
    expect(okCommit.status).toBe(200);
    const okBody = await okCommit.json();
    expect(okBody.summary).toEqual({
      addedCount: 1,
      removedCount: 1,
      checkedInCount: 2,
      profileUpdatedCount: 1,
      metadataUpdatedFields: ["ticketPrice"],
    });
    const resyncedParts = await db
      .select({
        reclubId: players.reclubId,
        attendanceStatus: sessionParticipants.attendanceStatus,
      })
      .from(sessionParticipants)
      .innerJoin(players, eq(sessionParticipants.playerId, players.id))
      .where(eq(sessionParticipants.sessionId, sessionId));
    expect(
      resyncedParts.find((p) => p.reclubId === keepId)?.attendanceStatus,
    ).toBe("checked_in");
    expect(
      resyncedParts.find((p) => p.reclubId === newId)?.attendanceStatus,
    ).toBe("checked_in");
    const [updatedKeep] = await db
      .select()
      .from(players)
      .where(eq(players.id, keepPlayer.id));
    expect(updatedKeep.sex).toBe("male");
    expect(updatedKeep.avatarUrl).toBe(
      "https://assets.reclub.co/user-avatars/770001.webp",
    );
    expect(okBody.detail.session.ticketPrice).toBe(160000);
    expect(okBody.detail.session.name).toBe("Resync Initial Name");
    expect(okBody.detail.session.venue).toBe("Original Venue");
    expect(okBody.detail.participantCount).toBe(4);
  });
});
