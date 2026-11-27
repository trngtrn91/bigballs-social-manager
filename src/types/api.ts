export type UserRole = "admin" | "host";
export type SessionStatus = "draft" | "open" | "in_progress" | "closed";
export type HostRole = "main_host" | "sub_host";
export type PlayerSex = "male" | "female" | "other";
export type PlayerSkillTier = "green" | "red" | "orange";

export interface UserDto {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SelectableHostDto {
  id: string;
  email: string;
  fullName: string;
  role: UserRole;
}

export interface PlayerDto {
  id: string;
  fullName: string;
  reclubId: string | null;
  phone: string | null;
  sex: PlayerSex | null;
  skillTier: PlayerSkillTier;
  avatarUrl: string | null;
  isMember?: boolean;
  noShowCount?: number;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DuplicateCandidateDto {
  id: string;
  fullName: string;
  reclubId: string | null;
  phone: string | null;
  sex: PlayerSex | null;
  skillTier: PlayerSkillTier;
  avatarUrl: string | null;
  reason: string;
  score: number;
}

export interface ImportPreviewRowDto {
  rowNumber: number;
  fullName: string;
  reclubId: string | null;
  phone: string | null;
  sex: PlayerSex | null;
  skillTier: PlayerSkillTier;
  avatarUrl: string | null;
  isMember?: boolean;
  noShowCount?: number;
  notes: string | null;
  matchStatus:
    | "exact_reclub_match"
    | "possible_duplicate"
    | "new_player"
    | "invalid";
  suggestedAction: "link_existing" | "needs_review" | "create_new" | "skip";
  matchedPlayer: DuplicateCandidateDto | null;
  candidates: DuplicateCandidateDto[];
  error: string | null;
}

export interface TemplateCourtConfigDto {
  name: string;
  availableFrom: string;
  availableUntil: string;
}

export interface SessionTemplateDto {
  id: string;
  name: string;
  venue: string;
  defaultStartTime: string;
  defaultEndTime: string;
  ticketPrice: number;
  maxCapacity: number;
  courtCount: number;
  targetMatchesPerPlayer: number;
  courtConfigs: TemplateCourtConfigDto[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface SessionRosterPreviewPlayerDto {
  playerId: string;
  fullName: string;
  avatarUrl: string | null;
  sex: PlayerSex | null;
  skillTier: PlayerSkillTier;
}

export interface SessionSexCountsDto {
  male: number;
  female: number;
  other: number;
  unknown: number;
}

export interface SessionDto {
  id: string;
  name: string;
  sessionDate: string;
  startTime: string;
  endTime: string;
  venue: string;
  ticketPrice: number;
  maxCapacity: number;
  targetMatchesPerPlayer: number;
  status: SessionStatus;
  version: number;
  reclubMeetCode: string | null;
  reclubUrl: string | null;
  reclubLastSyncedAt: string | null;
  closedAt: string | null;
  closedBy: string | null;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  participantCount?: number;
  courtCount?: number;
  mainHostName?: string | null;
  sexCounts?: SessionSexCountsDto;
  rosterPreview?: SessionRosterPreviewPlayerDto[];
}

export interface SessionHostDto {
  id: string;
  sessionId: string;
  userId: string;
  hostRole: HostRole;
  canManagePlayers: boolean;
  canManageCourts: boolean;
  canManageRotations: boolean;
  canRecordResults: boolean;
  canManagePayments: boolean;
  fullName: string;
  email: string;
}

export interface CourtDto {
  id: string;
  sessionId: string;
  name: string;
  sortOrder: number;
  isEnabled: boolean;
  version: number;
  availability: Array<{
    id: string;
    availableFrom: string;
    availableUntil: string;
  }>;
}

export interface SessionDetailDto {
  session: SessionDto;
  hosts: SessionHostDto[];
  courts: CourtDto[];
  participantCount: number;
}

export interface SessionParticipantDto {
  id: string;
  sessionId: string;
  playerId: string;
  registrationStatus: "registered" | "walk_in" | "removed";
  attendanceStatus: "pending" | "checked_in" | "absent";
  checkedInAt: string | null;
  pausedForRotation: boolean;
  ticketPriceOverride: number | null;
  version: number;
  createdAt: string;
  player: {
    id: string;
    fullName: string;
    reclubId: string | null;
    phone: string | null;
    sex: PlayerSex | null;
    skillTier: PlayerSkillTier;
    avatarUrl: string | null;
    isMember?: boolean;
    noShowCount?: number;
  };
  payment: {
    id: string | null;
    amountDue: number | null;
    amountPaid: number | null;
    status: "unpaid" | "paid" | null;
    paymentMethod: "cash" | "bank_transfer" | "other" | null;
    verificationStatus: "unverified" | "verified" | null;
    isExempt?: boolean;
    exemptReason?: string | null;
  } | null;
}

export interface DashboardSummaryDto {
  currency: string;
  totalPlayers: number;
  activeSessions: SessionDto[];
  upcomingSessions: SessionDto[];
  recentlyClosedSessions: SessionDto[];
}

export interface MatchPlayerDto {
  id: string;
  matchId: string;
  playerId: string;
  teamNumber: number;
  slot: number;
  fullName: string;
  reclubId: string | null;
}

export interface MatchDto {
  id: string;
  sessionId: string;
  rotationRoundId: string | null;
  courtId: string;
  courtName: string;
  matchNumber: number;
  status: "scheduled" | "in_progress" | "completed" | "cancelled";
  startedAt: string | null;
  endedAt: string | null;
  team1Score: number | null;
  team2Score: number | null;
  winnerTeam: number | null;
  recordedBy: string | null;
  recordedByName: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  players: MatchPlayerDto[];
}

export interface DerivedPlayerStatDto {
  playerId: string;
  fullName: string;
  reclubId: string | null;
  sex: PlayerSex | null;
  skillTier: PlayerSkillTier;
  avatarUrl: string | null;
  isMember?: boolean;
  noShowCount?: number;
  registrationStatus: "registered" | "walk_in" | "removed";
  attendanceStatus: "pending" | "checked_in" | "absent";
  pausedForRotation: boolean;
  matchesPlayed: number;
  wins: number;
  losses: number;
  sitOuts: number;
  consecutiveSitOuts: number;
  roundsSinceLastMatch: number;
  lastMatchNumber: number | null;
  lastMatchEndedAt: string | null;
  isPlayingNow: boolean;
  partnerCounts: Record<string, number>;
  opponentCounts: Record<string, number>;
  previousPartners: string[];
  previousOpponents: string[];
}

export interface SessionStatsDto {
  sessionId: string;
  targetMatchesPerPlayer: number;
  totalCompletedMatches: number;
  averageMatchesPerPlayer: number;
  playersBelowTarget: number;
  players: DerivedPlayerStatDto[];
}

export interface RotationRoundDto {
  id: string;
  sessionId: string;
  roundNumber: number;
  status: "proposed" | "approved" | "completed" | "cancelled";
  scheduledAt: string;
  generatedBy: string;
  generatedByName: string | null;
  approvedBy: string | null;
  approvedByName: string | null;
  approvedAt: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  matches: MatchDto[];
}

export type ReclubParticipantKind = "member" | "host" | "plus_one" | "guest";

export interface ReclubPreviewParticipantDto extends ImportPreviewRowDto {
  key: string;
  isHost: boolean;
  participantKind: ReclubParticipantKind;
  reclubUsername: string | null;
  reclubTags: string[];
  selected: boolean;
  meetCodes?: string[];
}

export interface ReclubMeetMetadataDto {
  reclubMeetCode: string | null;
  reclubUrl: string | null;
  name: string;
  sessionDate: string;
  startTime: string;
  endTime: string;
  venue: string;
  ticketPrice: number;
  maxCapacity: number;
  targetMatchesPerPlayer: number;
  courtCount: number;
  status: "draft" | "open";
  clubSlug: string | null;
  clubName: string | null;
}

export interface ReclubMeetPreviewDto {
  kind: "meet";
  meet: ReclubMeetMetadataDto;
  existingSessionId: string | null;
  existingSessionStatus: SessionStatus | null;
  suggestedTemplateId: string | null;
  templates: SessionTemplateDto[];
  warnings: string[];
  participants: ReclubPreviewParticipantDto[];
  summary: {
    total: number;
    newCount: number;
    exactMatchCount: number;
    possibleDuplicateCount: number;
    invalidCount: number;
  };
}

export interface ReclubClubMeetSummaryDto {
  reclubMeetCode: string;
  reclubUrl: string;
  name: string;
  sessionDate: string;
  startTime: string;
  endTime: string;
  venue: string;
  ticketPrice: number;
  maxCapacity: number;
  confirmedCount: number;
  existingSessionId: string | null;
  existingSessionStatus: SessionStatus | null;
  suggestedTemplateId: string | null;
  warnings: string[];
}

export interface ReclubClubPreviewDto {
  kind: "club";
  club: {
    name: string;
    slug: string;
    refCode: string | null;
    canonicalUrl: string;
  };
  templates: SessionTemplateDto[];
  meets: ReclubClubMeetSummaryDto[];
}

export interface ReclubBatchMeetPreviewItemDto {
  meet: ReclubMeetMetadataDto;
  existingSessionId: string | null;
  existingSessionStatus: SessionStatus | null;
  suggestedTemplateId: string | null;
  warnings: string[];
  participantKeys: string[];
  checkedInParticipantKeys?: string[];
}

export interface ReclubBatchPreviewDto {
  kind: "batch";
  meets: ReclubBatchMeetPreviewItemDto[];
  templates: SessionTemplateDto[];
  players: ReclubPreviewParticipantDto[];
  summary: {
    totalMeets: number;
    importableMeets: number;
    alreadyImportedMeets: number;
    totalUniquePlayers: number;
    newCount: number;
    exactMatchCount: number;
    possibleDuplicateCount: number;
  };
}

export interface ReclubResyncDropoutDto {
  participantId: string;
  playerId: string;
  fullName: string;
  reclubId: string | null;
  attendanceStatus: "pending" | "checked_in" | "absent";
  paymentStatus: "unpaid" | "paid" | null;
  amountPaid: number;
  inMatches: boolean;
  canRemove: boolean;
  lockReasons: Array<"checked_in" | "paid" | "in_match">;
  selected: boolean;
}

export interface ReclubResyncMetadataDiffDto {
  field:
    | "name"
    | "sessionDate"
    | "startTime"
    | "endTime"
    | "venue"
    | "ticketPrice"
    | "maxCapacity";
  label: string;
  currentValue: string | number;
  reclubValue: string | number;
  selected: boolean;
}

export interface ReclubResyncProfileBackfillDto {
  playerId: string;
  fullName: string;
  avatarUrl: string | null;
  sex: PlayerSex | null;
}

export interface ReclubResyncAttendanceCheckInDto {
  participantId: string;
  playerId: string;
  fullName: string;
}

export interface ReclubResyncPreviewDto {
  session: SessionDto;
  reclubMeet: ReclubMeetMetadataDto;
  alreadyEnrolledCount: number;
  newParticipants: ReclubPreviewParticipantDto[];
  missingParticipants: ReclubResyncDropoutDto[];
  metadataDiffs: ReclubResyncMetadataDiffDto[];
  profileBackfills?: ReclubResyncProfileBackfillDto[];
  attendanceCheckIns?: ReclubResyncAttendanceCheckInDto[];
  warnings: string[];
}

export interface SessionQueueDto {
  id: string;
  sessionId: string;
  queueNumber: number;
  slots: [string | null, string | null, string | null, string | null];
  version: number;
  updatedAt: string;
}
