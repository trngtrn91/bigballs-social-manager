import "dotenv/config";
import { and, eq } from "drizzle-orm";
import { pathToFileURL } from "node:url";
import { hashPassword } from "../src/server/auth/password";
import { db, pool } from "../src/server/db";
import {
  auditLogs,
  courtAvailability,
  courts,
  payments,
  players,
  sessionHosts,
  sessionParticipants,
  sessions,
  sessionTemplates,
  users,
} from "../src/server/db/schema";

const SEED_PLAYERS: Array<{
  fullName: string;
  reclubId: string | null;
  phone: string;
  sex: "male" | "female" | "other";
  skillTier: "green" | "red" | "orange";
}> = [
  { fullName: "Minh Nguyen", reclubId: "RC-BB-001", phone: "0901000001", sex: "male", skillTier: "red" },
  { fullName: "Linh Tran", reclubId: "RC-BB-002", phone: "0901000002", sex: "female", skillTier: "red" },
  { fullName: "Khoa Le", reclubId: "RC-BB-003", phone: "0901000003", sex: "male", skillTier: "orange" },
  { fullName: "Trang Pham", reclubId: "RC-BB-004", phone: "0901000004", sex: "female", skillTier: "green" },
  { fullName: "Huy Vo", reclubId: "RC-BB-005", phone: "0901000005", sex: "male", skillTier: "orange" },
  { fullName: "An Hoang", reclubId: "RC-BB-006", phone: "0901000006", sex: "female", skillTier: "red" },
  { fullName: "Duc Bui", reclubId: "RC-BB-007", phone: "0901000007", sex: "male", skillTier: "orange" },
  { fullName: "Vy Dang", reclubId: "RC-BB-008", phone: "0901000008", sex: "female", skillTier: "green" },
  { fullName: "Nam Do", reclubId: "RC-BB-009", phone: "0901000009", sex: "male", skillTier: "red" },
  { fullName: "Mai Ngo", reclubId: "RC-BB-010", phone: "0901000010", sex: "female", skillTier: "red" },
  { fullName: "Tuan Duong", reclubId: "RC-BB-011", phone: "0901000011", sex: "male", skillTier: "orange" },
  { fullName: "Ha Vu", reclubId: "RC-BB-012", phone: "0901000012", sex: "female", skillTier: "green" },
  { fullName: "Bao Phan", reclubId: "RC-BB-013", phone: "0901000013", sex: "male", skillTier: "red" },
  { fullName: "Quynh Truong", reclubId: "RC-BB-014", phone: "0901000014", sex: "female", skillTier: "green" },
  { fullName: "Phat Dinh", reclubId: "RC-BB-015", phone: "0901000015", sex: "male", skillTier: "orange" },
  { fullName: "Nhi Huynh", reclubId: "RC-BB-016", phone: "0901000016", sex: "female", skillTier: "green" },
  { fullName: "Long Cao", reclubId: null, phone: "0901000017", sex: "male", skillTier: "red" },
  { fullName: "Thao Ly", reclubId: null, phone: "0901000018", sex: "female", skillTier: "green" },
  { fullName: "Khang Lam", reclubId: null, phone: "0901000019", sex: "male", skillTier: "orange" },
  { fullName: "Chau Mai", reclubId: null, phone: "0901000020", sex: "female", skillTier: "green" },
];

async function upsertUser(input: {
  email: string;
  password: string;
  fullName: string;
  role: "admin" | "host";
}) {
  const [existing] = await db
    .select()
    .from(users)
    .where(eq(users.email, input.email))
    .limit(1);

  if (existing) return existing;

  const passwordHash = await hashPassword(input.password);
  const [created] = await db
    .insert(users)
    .values({
      email: input.email,
      passwordHash,
      fullName: input.fullName,
      role: input.role,
      isActive: true,
    })
    .returning();
  return created;
}

async function upsertPlayer(input: (typeof SEED_PLAYERS)[number]) {
  if (input.reclubId) {
    const [existing] = await db
      .select()
      .from(players)
      .where(eq(players.reclubId, input.reclubId))
      .limit(1);
    if (existing) return existing;
  } else {
    const [existing] = await db
      .select()
      .from(players)
      .where(eq(players.fullName, input.fullName))
      .limit(1);
    if (existing) return existing;
  }

  const [created] = await db
    .insert(players)
    .values({
      fullName: input.fullName,
      reclubId: input.reclubId,
      phone: input.phone,
      sex: input.sex,
      skillTier: input.skillTier,
    })
    .returning();
  return created;
}

export async function seedDatabase() {
  const adminUser = await upsertUser({
    email: "admin@bigballs.local",
    password: "Admin123!",
    fullName: "BigBalls Admin",
    role: "admin",
  });

  const mainHostUser = await upsertUser({
    email: "mainhost@bigballs.local",
    password: "Host123!",
    fullName: "Main Host",
    role: "host",
  });

  const subHostUser = await upsertUser({
    email: "subhost@bigballs.local",
    password: "Host123!",
    fullName: "Sub Host",
    role: "host",
  });

  const seededPlayers = [];
  for (const p of SEED_PLAYERS) {
    seededPlayers.push(await upsertPlayer(p));
  }

  const templateDefs = [
    {
      name: "Weekday Evening Social",
      venue: "BigBalls Pickleball Club - District 2",
      defaultStartTime: "18:00:00",
      defaultEndTime: "22:00:00",
      ticketPrice: 150000,
      maxCapacity: 20,
      courtCount: 6,
      targetMatchesPerPlayer: 9,
      courtConfigs: [
        { name: "Court 1", availableFrom: "18:00:00", availableUntil: "22:00:00" },
        { name: "Court 2", availableFrom: "18:00:00", availableUntil: "22:00:00" },
        { name: "Court 3", availableFrom: "18:00:00", availableUntil: "20:00:00" },
        { name: "Court 4", availableFrom: "19:00:00", availableUntil: "22:00:00" },
        { name: "Court 5", availableFrom: "18:00:00", availableUntil: "22:00:00" },
        { name: "Court 6", availableFrom: "18:00:00", availableUntil: "22:00:00" },
      ],
    },
    {
      name: "Weekend Morning Social",
      venue: "BigBalls Pickleball Club - District 2",
      defaultStartTime: "07:00:00",
      defaultEndTime: "11:00:00",
      ticketPrice: 180000,
      maxCapacity: 20,
      courtCount: 6,
      targetMatchesPerPlayer: 9,
      courtConfigs: [
        { name: "Court 1", availableFrom: "07:00:00", availableUntil: "11:00:00" },
        { name: "Court 2", availableFrom: "07:00:00", availableUntil: "11:00:00" },
        { name: "Court 3", availableFrom: "07:00:00", availableUntil: "11:00:00" },
        { name: "Court 4", availableFrom: "07:00:00", availableUntil: "11:00:00" },
        { name: "Court 5", availableFrom: "07:00:00", availableUntil: "11:00:00" },
        { name: "Court 6", availableFrom: "07:00:00", availableUntil: "11:00:00" },
      ],
    },
    {
      name: "Competitive Social",
      venue: "BigBalls Pickleball Club - District 2",
      defaultStartTime: "19:00:00",
      defaultEndTime: "22:00:00",
      ticketPrice: 200000,
      maxCapacity: 16,
      courtCount: 6,
      targetMatchesPerPlayer: 9,
      courtConfigs: [
        { name: "Court 1", availableFrom: "19:00:00", availableUntil: "22:00:00" },
        { name: "Court 2", availableFrom: "19:00:00", availableUntil: "22:00:00" },
        { name: "Court 3", availableFrom: "19:00:00", availableUntil: "22:00:00" },
        { name: "Court 4", availableFrom: "19:00:00", availableUntil: "22:00:00" },
        { name: "Court 5", availableFrom: "19:00:00", availableUntil: "22:00:00" },
        { name: "Court 6", availableFrom: "19:00:00", availableUntil: "22:00:00" },
      ],
    },
  ];

  for (const tpl of templateDefs) {
    const [existingTpl] = await db
      .select()
      .from(sessionTemplates)
      .where(eq(sessionTemplates.name, tpl.name))
      .limit(1);
    if (!existingTpl) {
      await db.insert(sessionTemplates).values({
        ...tpl,
        createdBy: adminUser.id,
      });
    } else if (existingTpl.courtCount === 4) {
      await db
        .update(sessionTemplates)
        .set({
          courtCount: tpl.courtCount,
          courtConfigs: tpl.courtConfigs,
          updatedAt: new Date(),
        })
        .where(eq(sessionTemplates.id, existingTpl.id));
    }
  }

  const [existingThursday] = await db
    .select()
    .from(sessions)
    .where(eq(sessions.name, "BigBalls Thursday Evening Social"))
    .limit(1);

  let thursdaySessionId = existingThursday?.id;

  if (!thursdaySessionId) {
    const [thursdaySession] = await db
      .insert(sessions)
      .values({
        name: "BigBalls Thursday Evening Social",
        sessionDate: "2026-11-26",
        startTime: "18:00:00",
        endTime: "22:00:00",
        venue: "BigBalls Pickleball Club - District 2",
        ticketPrice: 150000,
        maxCapacity: 20,
        targetMatchesPerPlayer: 9,
        status: "in_progress",
        createdBy: adminUser.id,
      })
      .returning();

    thursdaySessionId = thursdaySession.id;

    await db.insert(sessionHosts).values([
      {
        sessionId: thursdaySessionId,
        userId: mainHostUser.id,
        hostRole: "main_host",
        canManagePlayers: true,
        canManageCourts: true,
        canManageRotations: true,
        canRecordResults: true,
        canManagePayments: true,
      },
      {
        sessionId: thursdaySessionId,
        userId: subHostUser.id,
        hostRole: "sub_host",
        canManagePlayers: true,
        canManageCourts: false,
        canManageRotations: true,
        canRecordResults: true,
        canManagePayments: false,
      },
    ]);

    const thursdayCourts = [
      { name: "Court 1", sortOrder: 1, from: "18:00:00", until: "22:00:00" },
      { name: "Court 2", sortOrder: 2, from: "18:00:00", until: "22:00:00" },
      { name: "Court 3", sortOrder: 3, from: "18:00:00", until: "20:00:00" },
      { name: "Court 4", sortOrder: 4, from: "19:00:00", until: "22:00:00" },
    ];

    for (const c of thursdayCourts) {
      const [court] = await db
        .insert(courts)
        .values({
          sessionId: thursdaySessionId,
          name: c.name,
          sortOrder: c.sortOrder,
          isEnabled: true,
        })
        .returning();

      await db.insert(courtAvailability).values({
        courtId: court.id,
        availableFrom: c.from,
        availableUntil: c.until,
      });
    }

    for (const player of seededPlayers.slice(0, 16)) {
      const [participant] = await db
        .insert(sessionParticipants)
        .values({
          sessionId: thursdaySessionId,
          playerId: player.id,
          registrationStatus: "registered",
          attendanceStatus: "checked_in",
          checkedInAt: new Date(),
        })
        .returning();

      await db.insert(payments).values({
        sessionParticipantId: participant.id,
        amountDue: 150000,
        amountPaid: 0,
        status: "unpaid",
        verificationStatus: "unverified",
      });
    }
  }

  const [existingSunday] = await db
    .select()
    .from(sessions)
    .where(eq(sessions.name, "BigBalls Sunday Morning Social"))
    .limit(1);

  if (!existingSunday) {
    const [sundaySession] = await db
      .insert(sessions)
      .values({
        name: "BigBalls Sunday Morning Social",
        sessionDate: "2026-11-29",
        startTime: "07:00:00",
        endTime: "11:00:00",
        venue: "BigBalls Pickleball Club - District 2",
        ticketPrice: 180000,
        maxCapacity: 20,
        targetMatchesPerPlayer: 9,
        status: "open",
        createdBy: adminUser.id,
      })
      .returning();

    await db.insert(sessionHosts).values({
      sessionId: sundaySession.id,
      userId: mainHostUser.id,
      hostRole: "main_host",
      canManagePlayers: true,
      canManageCourts: true,
      canManageRotations: true,
      canRecordResults: true,
      canManagePayments: true,
    });

    for (let i = 1; i <= 4; i++) {
      const [court] = await db
        .insert(courts)
        .values({
          sessionId: sundaySession.id,
          name: `Court ${i}`,
          sortOrder: i,
          isEnabled: true,
        })
        .returning();

      await db.insert(courtAvailability).values({
        courtId: court.id,
        availableFrom: "07:00:00",
        availableUntil: "11:00:00",
      });
    }
  }

  const [existingSeedAudit] = await db
    .select()
    .from(auditLogs)
    .where(
      and(
        eq(auditLogs.action, "seed.completed"),
        eq(auditLogs.entityType, "session"),
      ),
    )
    .limit(1);

  if (!existingSeedAudit && thursdaySessionId) {
    await db.insert(auditLogs).values({
      sessionId: thursdaySessionId,
      actorUserId: adminUser.id,
      entityType: "session",
      entityId: thursdaySessionId,
      action: "seed.completed",
      afterData: { currency: "VND", seededPlayers: seededPlayers.length },
    });
  }

  return {
    adminUser,
    mainHostUser,
    subHostUser,
    thursdaySessionId,
  };
}

const isCli =
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href;

if (isCli) {
  seedDatabase()
    .then((result) => {
      console.log("Seed completed:", {
        admin: result.adminUser.email,
        mainHost: result.mainHostUser.email,
        subHost: result.subHostUser.email,
        thursdaySessionId: result.thursdaySessionId,
      });
      return pool.end();
    })
    .catch((err) => {
      console.error("Seed failed:", err);
      process.exit(1);
    });
}
