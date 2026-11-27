import { requireSessionPermission } from "../auth/guards";
import type { RotationRoundRow } from "../db/schema";
import { matchRepo, type HydratedMatch } from "../repositories/matchRepo";
import { sessionRepo } from "../repositories/sessionRepo";
import type { SafeUser } from "../repositories/userRepo";

export interface DerivedPlayerStat {
  playerId: string;
  fullName: string;
  reclubId: string | null;
  sex: "male" | "female" | "other" | null;
  skillTier: "green" | "red" | "orange";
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

export interface ParticipantForStats {
  playerId: string;
  registrationStatus: "registered" | "walk_in" | "removed";
  attendanceStatus: "pending" | "checked_in" | "absent";
  pausedForRotation: boolean;
  player: {
    id: string;
    fullName: string;
    reclubId: string | null;
    sex?: "male" | "female" | "other" | null;
    skillTier?: "green" | "red" | "orange";
    avatarUrl?: string | null;
    isMember?: boolean;
    noShowCount?: number;
  };
}

export function computeSessionPlayerStats(params: {
  sessionId: string;
  targetMatchesPerPlayer: number;
  participants: ParticipantForStats[];
  matches: HydratedMatch[];
  publishedRounds: RotationRoundRow[];
}) {
  const {
    sessionId,
    targetMatchesPerPlayer,
    participants,
    matches,
    publishedRounds,
  } = params;

  const activeParticipants = participants.filter(
    (p) => p.registrationStatus !== "removed",
  );

  const completedMatches = [...matches]
    .filter((m) => m.status === "completed")
    .sort((a, b) => a.matchNumber - b.matchNumber);

  const activeMatches = matches.filter(
    (m) => m.status === "scheduled" || m.status === "in_progress",
  );

  const playingNowSet = new Set<string>();
  for (const m of activeMatches) {
    for (const mp of m.players) {
      playingNowSet.add(mp.playerId);
    }
  }

  // Build ordered play slots for sit-out & waiting-time tracking
  const slots: Array<Set<string>> = [];
  if (publishedRounds.length > 0) {
    for (const round of publishedRounds) {
      const roundPlayerIds = new Set<string>();
      for (const m of matches) {
        if (m.rotationRoundId === round.id && m.status !== "cancelled") {
          for (const mp of m.players) {
            roundPlayerIds.add(mp.playerId);
          }
        }
      }
      if (roundPlayerIds.size > 0) {
        slots.push(roundPlayerIds);
      }
    }
  } else {
    // Fallback when only manual matches exist: each completed match counts as a play step
    for (const m of completedMatches) {
      slots.push(new Set(m.players.map((mp) => mp.playerId)));
    }
  }

  const statMap = new Map<string, DerivedPlayerStat>();
  for (const p of activeParticipants) {
    statMap.set(p.playerId, {
      playerId: p.playerId,
      fullName: p.player.fullName,
      reclubId: p.player.reclubId,
      sex: p.player.sex ?? null,
      skillTier: p.player.skillTier ?? "red",
      avatarUrl: p.player.avatarUrl ?? null,
      isMember: p.player.isMember ?? false,
      noShowCount: p.player.noShowCount ?? 0,
      registrationStatus: p.registrationStatus,
      attendanceStatus: p.attendanceStatus,
      pausedForRotation: p.pausedForRotation,
      matchesPlayed: 0,
      wins: 0,
      losses: 0,
      sitOuts: 0,
      consecutiveSitOuts: 0,
      roundsSinceLastMatch: 0,
      lastMatchNumber: null,
      lastMatchEndedAt: null,
      isPlayingNow: playingNowSet.has(p.playerId),
      partnerCounts: {},
      opponentCounts: {},
      previousPartners: [],
      previousOpponents: [],
    });
  }

  for (const m of completedMatches) {
    const team1 = m.players.filter((p) => p.teamNumber === 1);
    const team2 = m.players.filter((p) => p.teamNumber === 2);

    const applyTeam = (
      ownTeam: typeof team1,
      oppTeam: typeof team1,
      teamNum: number,
    ) => {
      for (const p of ownTeam) {
        const stat = statMap.get(p.playerId);
        if (!stat) continue;

        stat.matchesPlayed += 1;
        stat.lastMatchNumber = m.matchNumber;
        stat.lastMatchEndedAt = m.endedAt ? m.endedAt.toISOString() : null;

        if (m.winnerTeam === 1 || m.winnerTeam === 2) {
          if (m.winnerTeam === teamNum) stat.wins += 1;
          else stat.losses += 1;
        }

        for (const mate of ownTeam) {
          if (mate.playerId === p.playerId) continue;
          stat.partnerCounts[mate.playerId] =
            (stat.partnerCounts[mate.playerId] ?? 0) + 1;
          if (!stat.previousPartners.includes(mate.playerId)) {
            stat.previousPartners.push(mate.playerId);
          }
        }

        for (const opp of oppTeam) {
          stat.opponentCounts[opp.playerId] =
            (stat.opponentCounts[opp.playerId] ?? 0) + 1;
          if (!stat.previousOpponents.includes(opp.playerId)) {
            stat.previousOpponents.push(opp.playerId);
          }
        }
      }
    };

    applyTeam(team1, team2, 1);
    applyTeam(team2, team1, 2);
  }

  for (const stat of statMap.values()) {
    if (stat.attendanceStatus !== "checked_in") continue;
    let totalSit = 0;
    let streak = 0;
    let hasPlayedYet = false;

    for (const slot of slots) {
      if (slot.has(stat.playerId)) {
        hasPlayedYet = true;
        streak = 0;
      } else {
        totalSit += 1;
        streak += 1;
      }
    }

    stat.sitOuts = totalSit;
    stat.consecutiveSitOuts = streak;
    stat.roundsSinceLastMatch = hasPlayedYet ? streak : slots.length;
  }

  const playersList = Array.from(statMap.values()).sort((a, b) => {
    if (b.matchesPlayed !== a.matchesPlayed) {
      return b.matchesPlayed - a.matchesPlayed;
    }
    return a.fullName.localeCompare(b.fullName);
  });

  const totalMatchesAcrossPlayers = playersList.reduce(
    (sum, p) => sum + p.matchesPlayed,
    0,
  );
  const checkedInCount = playersList.filter(
    (p) => p.attendanceStatus === "checked_in",
  ).length;

  const averageMatchesPerPlayer =
    checkedInCount > 0
      ? Number((totalMatchesAcrossPlayers / checkedInCount).toFixed(2))
      : 0;

  const playersBelowTarget = playersList.filter(
    (p) =>
      p.attendanceStatus === "checked_in" &&
      p.matchesPlayed < targetMatchesPerPlayer,
  ).length;

  return {
    sessionId,
    targetMatchesPerPlayer,
    totalCompletedMatches: completedMatches.length,
    averageMatchesPerPlayer,
    playersBelowTarget,
    players: playersList,
  };
}

export const statsService = {
  async getSessionStats(actor: SafeUser, sessionId: string) {
    const { session } = await requireSessionPermission(actor, sessionId, "view");

    const [participants, sessionMatches, publishedRounds] = await Promise.all([
      sessionRepo.listParticipants(sessionId),
      matchRepo.listBySession(sessionId),
      matchRepo.listPublishedRounds(sessionId),
    ]);

    return computeSessionPlayerStats({
      sessionId,
      targetMatchesPerPlayer: session.targetMatchesPerPlayer,
      participants,
      matches: sessionMatches,
      publishedRounds,
    });
  },
};
