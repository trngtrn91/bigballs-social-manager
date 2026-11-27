import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  smallint,
  text,
  time,
  timestamp,
  uniqueIndex,
  uuid,
  varchar,
} from "drizzle-orm/pg-core";

export const userRoleEnum = pgEnum("user_role", ["admin", "host"]);
export const sessionStatusEnum = pgEnum("session_status", [
  "draft",
  "open",
  "in_progress",
  "closed",
]);
export const hostRoleEnum = pgEnum("host_role", ["main_host", "sub_host"]);
export const registrationStatusEnum = pgEnum("registration_status", [
  "registered",
  "walk_in",
  "removed",
]);
export const attendanceStatusEnum = pgEnum("attendance_status", [
  "pending",
  "checked_in",
  "absent",
]);
export const rotationStatusEnum = pgEnum("rotation_status", [
  "proposed",
  "approved",
  "completed",
  "cancelled",
]);
export const matchStatusEnum = pgEnum("match_status", [
  "scheduled",
  "in_progress",
  "completed",
  "cancelled",
]);
export const paymentStatusEnum = pgEnum("payment_status", ["unpaid", "paid"]);
export const paymentMethodEnum = pgEnum("payment_method", [
  "cash",
  "bank_transfer",
  "other",
]);
export const paymentVerificationStatusEnum = pgEnum(
  "payment_verification_status",
  ["unverified", "verified"],
);
export const playerSexEnum = pgEnum("player_sex", [
  "male",
  "female",
  "other",
]);
export const playerSkillTierEnum = pgEnum("player_skill_tier", [
  "green",
  "red",
  "orange",
]);

export interface TemplateCourtConfig {
  name: string;
  availableFrom: string;
  availableUntil: string;
}

export const users = pgTable("users", {
  id: uuid("id").defaultRandom().primaryKey(),
  email: varchar("email", { length: 255 }).notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  fullName: varchar("full_name", { length: 255 }).notNull(),
  role: userRoleEnum("role").notNull().default("host"),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const players = pgTable(
  "players",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    fullName: varchar("full_name", { length: 255 }).notNull(),
    reclubId: varchar("reclub_id", { length: 128 }),
    phone: varchar("phone", { length: 64 }),
    sex: playerSexEnum("sex"),
    skillTier: playerSkillTierEnum("skill_tier").notNull().default("red"),
    avatarUrl: text("avatar_url"),
    isMember: boolean("is_member").notNull().default(false),
    notes: text("notes"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("players_reclub_id_unique")
      .on(table.reclubId)
      .where(sql`${table.reclubId} IS NOT NULL`),
    index("players_full_name_lower_idx").on(sql`LOWER(${table.fullName})`),
  ],
);

export const sessionTemplates = pgTable("session_templates", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: varchar("name", { length: 255 }).notNull().unique(),
  venue: varchar("venue", { length: 255 }).notNull(),
  defaultStartTime: time("default_start_time").notNull(),
  defaultEndTime: time("default_end_time").notNull(),
  ticketPrice: integer("ticket_price").notNull(),
  maxCapacity: integer("max_capacity").notNull(),
  courtCount: integer("court_count").notNull(),
  targetMatchesPerPlayer: integer("target_matches_per_player")
    .notNull()
    .default(9),
  courtConfigs: jsonb("court_configs")
    .$type<TemplateCourtConfig[]>()
    .notNull()
    .default([]),
  createdBy: uuid("created_by")
    .notNull()
    .references(() => users.id),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
});

export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    name: varchar("name", { length: 255 }).notNull(),
    sessionDate: date("session_date").notNull(),
    startTime: time("start_time").notNull(),
    endTime: time("end_time").notNull(),
    venue: varchar("venue", { length: 255 }).notNull(),
    ticketPrice: integer("ticket_price").notNull(),
    maxCapacity: integer("max_capacity").notNull(),
    targetMatchesPerPlayer: integer("target_matches_per_player")
      .notNull()
      .default(9),
    status: sessionStatusEnum("status").notNull().default("draft"),
    version: integer("version").notNull().default(1),
    autoCloseDisabled: boolean("auto_close_disabled").notNull().default(false),
    reclubMeetCode: varchar("reclub_meet_code", { length: 32 }),
    reclubUrl: text("reclub_url"),
    reclubLastSyncedAt: timestamp("reclub_last_synced_at", {
      withTimezone: true,
    }),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    closedBy: uuid("closed_by").references(() => users.id),
    createdBy: uuid("created_by")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check("sessions_time_check", sql`${table.endTime} > ${table.startTime}`),
    check("sessions_ticket_price_check", sql`${table.ticketPrice} >= 0`),
    check("sessions_capacity_check", sql`${table.maxCapacity} > 0`),
    index("sessions_status_date_idx").on(table.status, table.sessionDate),
    uniqueIndex("sessions_reclub_meet_code_unique")
      .on(table.reclubMeetCode)
      .where(sql`${table.reclubMeetCode} IS NOT NULL`),
  ],
);

export const sessionHosts = pgTable(
  "session_hosts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id),
    hostRole: hostRoleEnum("host_role").notNull(),
    canManagePlayers: boolean("can_manage_players").notNull().default(false),
    canManageCourts: boolean("can_manage_courts").notNull().default(false),
    canManageRotations: boolean("can_manage_rotations")
      .notNull()
      .default(false),
    canRecordResults: boolean("can_record_results").notNull().default(false),
    canManagePayments: boolean("can_manage_payments").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("session_hosts_session_user_unique").on(
      table.sessionId,
      table.userId,
    ),
    uniqueIndex("session_hosts_main_host_unique")
      .on(table.sessionId)
      .where(sql`${table.hostRole} = 'main_host'`),
  ],
);

export const sessionParticipants = pgTable(
  "session_participants",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id),
    registrationStatus: registrationStatusEnum("registration_status")
      .notNull()
      .default("registered"),
    attendanceStatus: attendanceStatusEnum("attendance_status")
      .notNull()
      .default("pending"),
    checkedInAt: timestamp("checked_in_at", { withTimezone: true }),
    pausedForRotation: boolean("paused_for_rotation").notNull().default(false),
    ticketPriceOverride: integer("ticket_price_override"),
    version: integer("version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("session_participants_session_player_unique").on(
      table.sessionId,
      table.playerId,
    ),
    index("session_participants_attendance_idx").on(
      table.sessionId,
      table.attendanceStatus,
    ),
  ],
);

export const courts = pgTable(
  "courts",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    name: varchar("name", { length: 100 }).notNull(),
    sortOrder: integer("sort_order").notNull().default(0),
    isEnabled: boolean("is_enabled").notNull().default(true),
    version: integer("version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("courts_session_name_unique").on(table.sessionId, table.name),
  ],
);

export const courtAvailability = pgTable(
  "court_availability",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    courtId: uuid("court_id")
      .notNull()
      .references(() => courts.id, { onDelete: "cascade" }),
    availableFrom: time("available_from").notNull(),
    availableUntil: time("available_until").notNull(),
  },
  (table) => [
    check(
      "court_availability_window_check",
      sql`${table.availableUntil} > ${table.availableFrom}`,
    ),
    index("court_availability_court_idx").on(table.courtId),
  ],
);

export const rotationRounds = pgTable(
  "rotation_rounds",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    roundNumber: integer("round_number").notNull(),
    status: rotationStatusEnum("status").notNull().default("proposed"),
    scheduledAt: time("scheduled_at").notNull(),
    generatedBy: uuid("generated_by")
      .notNull()
      .references(() => users.id),
    approvedBy: uuid("approved_by").references(() => users.id),
    approvedAt: timestamp("approved_at", { withTimezone: true }),
    version: integer("version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("rotation_rounds_session_number_unique").on(
      table.sessionId,
      table.roundNumber,
    ),
    index("rotation_rounds_session_status_idx").on(
      table.sessionId,
      table.status,
    ),
  ],
);

export const matches = pgTable(
  "matches",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    rotationRoundId: uuid("rotation_round_id").references(
      () => rotationRounds.id,
      { onDelete: "set null" },
    ),
    courtId: uuid("court_id")
      .notNull()
      .references(() => courts.id),
    matchNumber: integer("match_number").notNull(),
    status: matchStatusEnum("status").notNull().default("scheduled"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    endedAt: timestamp("ended_at", { withTimezone: true }),
    team1Score: integer("team1_score"),
    team2Score: integer("team2_score"),
    winnerTeam: smallint("winner_team"),
    recordedBy: uuid("recorded_by").references(() => users.id),
    version: integer("version").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("matches_session_number_unique").on(
      table.sessionId,
      table.matchNumber,
    ),
    index("matches_session_status_idx").on(table.sessionId, table.status),
    check(
      "matches_winner_team_check",
      sql`${table.winnerTeam} IS NULL OR ${table.winnerTeam} IN (1, 2)`,
    ),
  ],
);

export const matchPlayers = pgTable(
  "match_players",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    matchId: uuid("match_id")
      .notNull()
      .references(() => matches.id, { onDelete: "cascade" }),
    playerId: uuid("player_id")
      .notNull()
      .references(() => players.id),
    teamNumber: smallint("team_number").notNull(),
    slot: smallint("slot").notNull(),
  },
  (table) => [
    uniqueIndex("match_players_match_player_unique").on(
      table.matchId,
      table.playerId,
    ),
    uniqueIndex("match_players_match_team_slot_unique").on(
      table.matchId,
      table.teamNumber,
      table.slot,
    ),
    index("match_players_player_match_idx").on(table.playerId, table.matchId),
    check("match_players_team_check", sql`${table.teamNumber} IN (1, 2)`),
    check("match_players_slot_check", sql`${table.slot} IN (1, 2)`),
  ],
);

export const payments = pgTable(
  "payments",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionParticipantId: uuid("session_participant_id")
      .notNull()
      .unique()
      .references(() => sessionParticipants.id, { onDelete: "cascade" }),
    amountDue: integer("amount_due").notNull(),
    amountPaid: integer("amount_paid").notNull().default(0),
    status: paymentStatusEnum("status").notNull().default("unpaid"),
    paymentMethod: paymentMethodEnum("payment_method"),
    verificationStatus: paymentVerificationStatusEnum("verification_status")
      .notNull()
      .default("unverified"),
    verifiedBy: uuid("verified_by").references(() => users.id),
    verifiedAt: timestamp("verified_at", { withTimezone: true }),
    isExempt: boolean("is_exempt").notNull().default(false),
    exemptReason: varchar("exempt_reason", { length: 100 }),
    notes: text("notes"),
    version: integer("version").notNull().default(1),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    check("payments_amount_due_check", sql`${table.amountDue} >= 0`),
    check("payments_amount_paid_check", sql`${table.amountPaid} >= 0`),
  ],
);

export const sessionExpenses = pgTable(
  "session_expenses",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    category: varchar("category", { length: 100 }).notNull(),
    description: text("description").notNull(),
    amount: integer("amount").notNull(),
    recordedBy: uuid("recorded_by")
      .notNull()
      .references(() => users.id),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [check("session_expenses_amount_check", sql`${table.amount} >= 0`)],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: uuid("session_id").references(() => sessions.id, {
      onDelete: "set null",
    }),
    actorUserId: uuid("actor_user_id")
      .notNull()
      .references(() => users.id),
    entityType: varchar("entity_type", { length: 100 }).notNull(),
    entityId: uuid("entity_id").notNull(),
    action: varchar("action", { length: 100 }).notNull(),
    beforeData: jsonb("before_data").$type<Record<string, unknown> | null>(),
    afterData: jsonb("after_data").$type<Record<string, unknown> | null>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    index("audit_logs_session_created_idx").on(
      table.sessionId,
      table.createdAt,
    ),
  ],
);

export const sessionQueues = pgTable(
  "session_queues",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => sessions.id, { onDelete: "cascade" }),
    queueNumber: integer("queue_number").notNull(),
    slots: jsonb("slots")
      .$type<[string | null, string | null, string | null, string | null]>()
      .notNull()
      .default([null, null, null, null]),
    version: integer("version").notNull().default(1),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("session_queues_session_number_unique").on(
      table.sessionId,
      table.queueNumber,
    ),
  ],
);

export type UserRow = typeof users.$inferSelect;
export type PlayerRow = typeof players.$inferSelect;
export type SessionTemplateRow = typeof sessionTemplates.$inferSelect;
export type SessionRow = typeof sessions.$inferSelect;
export type SessionHostRow = typeof sessionHosts.$inferSelect;
export type SessionParticipantRow = typeof sessionParticipants.$inferSelect;
export type CourtRow = typeof courts.$inferSelect;
export type CourtAvailabilityRow = typeof courtAvailability.$inferSelect;
export type RotationRoundRow = typeof rotationRounds.$inferSelect;
export type MatchRow = typeof matches.$inferSelect;
export type MatchPlayerRow = typeof matchPlayers.$inferSelect;
export type PaymentRow = typeof payments.$inferSelect;
export type SessionExpenseRow = typeof sessionExpenses.$inferSelect;
export type AuditLogRow = typeof auditLogs.$inferSelect;
export type SessionQueueRow = typeof sessionQueues.$inferSelect;
