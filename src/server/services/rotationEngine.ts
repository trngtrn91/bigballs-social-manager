import type { DerivedPlayerStat } from "./statsService";

export interface MatchScoreBreakdown {
  total: number;
  repeatPartnerCost: number;
  repeatOpponentCost: number;
  skillBalanceCost: number;
}

const SKILL_WEIGHT: Record<"green" | "red" | "orange", number> = {
  green: 1,
  red: 2,
  orange: 3,
};

export interface ScoredPairing {
  team1: [string, string];
  team2: [string, string];
  score: MatchScoreBreakdown;
}

export interface RotationAssignment {
  courtId: string;
  courtName: string;
  team1: [string, string];
  team2: [string, string];
  score: MatchScoreBreakdown;
}

export interface RotationEngineResult {
  assignments: RotationAssignment[];
  sittingOutPlayerIds: string[];
  totalPenalty: number;
  breakdown: {
    repeatPartnerCost: number;
    repeatOpponentCost: number;
    skillBalanceCost: number;
  };
}

function getPairCount(
  counts: Record<string, number> | undefined,
  otherId: string,
): number {
  return counts?.[otherId] ?? 0;
}

export function scoreDoublesMatch(
  team1: [string, string],
  team2: [string, string],
  statsById: Map<string, DerivedPlayerStat>,
): MatchScoreBreakdown {
  const s1a = statsById.get(team1[0]);
  const s1b = statsById.get(team1[1]);
  const s2a = statsById.get(team2[0]);
  const s2b = statsById.get(team2[1]);

  const p1 = getPairCount(s1a?.partnerCounts, team1[1]);
  const p2 = getPairCount(s2a?.partnerCounts, team2[1]);
  const repeatPartnerCost = 1000 * (p1 * p1 + p2 * p2);

  let repeatOpponentCost = 0;
  for (const a of team1) {
    const statA = statsById.get(a);
    for (const b of team2) {
      const oppCount = getPairCount(statA?.opponentCounts, b);
      if (oppCount > 0) {
        repeatOpponentCost += 200 * oppCount * oppCount;
      }
    }
  }

  const d1a = s1a ? SKILL_WEIGHT[s1a.skillTier] : 2;
  const d1b = s1b ? SKILL_WEIGHT[s1b.skillTier] : 2;
  const d2a = s2a ? SKILL_WEIGHT[s2a.skillTier] : 2;
  const d2b = s2b ? SKILL_WEIGHT[s2b.skillTier] : 2;
  const avg1 = (d1a + d1b) / 2;
  const avg2 = (d2a + d2b) / 2;
  const skillBalanceCost = Math.round(10 * Math.abs(avg1 - avg2) * 100) / 100;

  const total =
    Math.round((repeatPartnerCost + repeatOpponentCost + skillBalanceCost) * 100) /
    100;

  return {
    total,
    repeatPartnerCost,
    repeatOpponentCost,
    skillBalanceCost,
  };
}

export function bestPairingForFour(
  fourIds: [string, string, string, string],
  statsById: Map<string, DerivedPlayerStat>,
): ScoredPairing {
  const [a, b, c, d] = fourIds;
  const candidates: Array<{ team1: [string, string]; team2: [string, string] }> = [
    { team1: [a, b], team2: [c, d] },
    { team1: [a, c], team2: [b, d] },
    { team1: [a, d], team2: [b, c] },
  ];

  let best: ScoredPairing | null = null;
  for (const cand of candidates) {
    const score = scoreDoublesMatch(cand.team1, cand.team2, statsById);
    if (!best || score.total < best.score.total) {
      best = {
        team1: cand.team1,
        team2: cand.team2,
        score,
      };
    }
  }
  return best!;
}

export function generateDeterministicRotation(input: {
  availableCourts: Array<{ id: string; name: string }>;
  eligiblePlayers: DerivedPlayerStat[];
  targetMatchesPerPlayer: number;
}): RotationEngineResult {
  const { availableCourts, eligiblePlayers, targetMatchesPerPlayer } = input;
  const courtsToFill = Math.min(
    availableCourts.length,
    Math.floor(eligiblePlayers.length / 4),
  );

  if (courtsToFill === 0) {
    return {
      assignments: [],
      sittingOutPlayerIds: eligiblePlayers.map((p) => p.playerId),
      totalPenalty: 0,
      breakdown: {
        repeatPartnerCost: 0,
        repeatOpponentCost: 0,
        skillBalanceCost: 0,
      },
    };
  }

  const sorted = [...eligiblePlayers].sort((a, b) => {
    if (a.matchesPlayed !== b.matchesPlayed) {
      return a.matchesPlayed - b.matchesPlayed;
    }
    const aBelow = a.matchesPlayed < targetMatchesPerPlayer ? 0 : 1;
    const bBelow = b.matchesPlayed < targetMatchesPerPlayer ? 0 : 1;
    if (aBelow !== bBelow) {
      return aBelow - bBelow;
    }
    if (b.consecutiveSitOuts !== a.consecutiveSitOuts) {
      return b.consecutiveSitOuts - a.consecutiveSitOuts;
    }
    if (b.roundsSinceLastMatch !== a.roundsSinceLastMatch) {
      return b.roundsSinceLastMatch - a.roundsSinceLastMatch;
    }
    return a.playerId.localeCompare(b.playerId);
  });

  const playing = sorted.slice(0, courtsToFill * 4);
  const sittingOutPlayerIds = sorted
    .slice(courtsToFill * 4)
    .map((p) => p.playerId);

  const statsById = new Map<string, DerivedPlayerStat>();
  for (const p of playing) {
    statsById.set(p.playerId, p);
  }

  // Deterministic greedy grouping into sets of 4
  const remaining = playing.map((p) => p.playerId);
  const groups: Array<[string, string, string, string]> = [];

  while (remaining.length >= 4) {
    const anchor = remaining.shift()!;
    if (remaining.length === 3) {
      groups.push([anchor, remaining[0], remaining[1], remaining[2]]);
      remaining.length = 0;
      break;
    }

    let bestTripleIdx: [number, number, number] = [0, 1, 2];
    let bestScore = Infinity;

    for (let i = 0; i < remaining.length - 2; i++) {
      for (let j = i + 1; j < remaining.length - 1; j++) {
        for (let k = j + 1; k < remaining.length; k++) {
          const cand = bestPairingForFour(
            [anchor, remaining[i], remaining[j], remaining[k]],
            statsById,
          );
          if (cand.score.total < bestScore) {
            bestScore = cand.score.total;
            bestTripleIdx = [i, j, k];
          }
        }
      }
    }

    const [i, j, k] = bestTripleIdx;
    groups.push([anchor, remaining[i], remaining[j], remaining[k]]);
    remaining.splice(k, 1);
    remaining.splice(j, 1);
    remaining.splice(i, 1);
  }

  // Deterministic 2-opt pairwise swap refinement across court groups
  let groupPairings = groups.map((g) => bestPairingForFour(g, statsById));
  for (let pass = 0; pass < 40; pass++) {
    let bestDelta = -1e-6;
    let bestMove: {
      gA: number;
      idxA: number;
      gB: number;
      idxB: number;
    } | null = null;

    for (let gA = 0; gA < groups.length - 1; gA++) {
      for (let gB = gA + 1; gB < groups.length; gB++) {
        const baseCost =
          groupPairings[gA].score.total + groupPairings[gB].score.total;

        for (let idxA = 0; idxA < 4; idxA++) {
          for (let idxB = 0; idxB < 4; idxB++) {
            const nextA = [...groups[gA]] as [string, string, string, string];
            const nextB = [...groups[gB]] as [string, string, string, string];
            const tmp = nextA[idxA];
            nextA[idxA] = nextB[idxB];
            nextB[idxB] = tmp;

            const newCost =
              bestPairingForFour(nextA, statsById).score.total +
              bestPairingForFour(nextB, statsById).score.total;
            const delta = newCost - baseCost;
            if (delta < bestDelta) {
              bestDelta = delta;
              bestMove = { gA, idxA, gB, idxB };
            }
          }
        }
      }
    }

    if (!bestMove) break;

    const { gA, idxA, gB, idxB } = bestMove;
    const tmp = groups[gA][idxA];
    groups[gA][idxA] = groups[gB][idxB];
    groups[gB][idxB] = tmp;
    groupPairings[gA] = bestPairingForFour(groups[gA], statsById);
    groupPairings[gB] = bestPairingForFour(groups[gB], statsById);
  }

  const assignments: RotationAssignment[] = groupPairings.map((pairing, idx) => ({
    courtId: availableCourts[idx].id,
    courtName: availableCourts[idx].name,
    team1: pairing.team1,
    team2: pairing.team2,
    score: pairing.score,
  }));

  const breakdown = assignments.reduce(
    (acc, a) => ({
      repeatPartnerCost: acc.repeatPartnerCost + a.score.repeatPartnerCost,
      repeatOpponentCost: acc.repeatOpponentCost + a.score.repeatOpponentCost,
      skillBalanceCost:
        Math.round((acc.skillBalanceCost + a.score.skillBalanceCost) * 100) / 100,
    }),
    { repeatPartnerCost: 0, repeatOpponentCost: 0, skillBalanceCost: 0 },
  );

  const totalPenalty =
    Math.round(
      (breakdown.repeatPartnerCost +
        breakdown.repeatOpponentCost +
        breakdown.skillBalanceCost) *
        100,
    ) / 100;

  return {
    assignments,
    sittingOutPlayerIds,
    totalPenalty,
    breakdown,
  };
}
