export interface RepeatPartnerWarning {
  queueNumber: number;
  teamNumber: 1 | 2;
  playerId: string;
  partnerId: string;
  previousMatchCount: number;
}

export interface PartnerCountSource {
  partnerCounts: Record<string, number>;
}

export type QueueSlotsTuple = [
  string | null,
  string | null,
  string | null,
  string | null,
];

function getPairCount(
  statsById: Map<string, PartnerCountSource>,
  a: string,
  b: string,
): number {
  return statsById.get(a)?.partnerCounts[b] ?? 0;
}

function teamKey(a: string | null, b: string | null): string | null {
  if (!a || !b || a === b) return null;
  return a < b ? `${a}::${b}` : `${b}::${a}`;
}

export function findRepeatPartnersInSlots(
  queueNumber: number,
  slots: QueueSlotsTuple,
  statsById: Map<string, PartnerCountSource>,
): RepeatPartnerWarning[] {
  const warnings: RepeatPartnerWarning[] = [];
  const pairs: Array<{ teamNumber: 1 | 2; a: string | null; b: string | null }> = [
    { teamNumber: 1, a: slots[0], b: slots[1] },
    { teamNumber: 2, a: slots[2], b: slots[3] },
  ];

  for (const { teamNumber, a, b } of pairs) {
    if (!a || !b || a === b) continue;
    const count = getPairCount(statsById, a, b);
    if (count > 0) {
      warnings.push({
        queueNumber,
        teamNumber,
        playerId: a,
        partnerId: b,
        previousMatchCount: count,
      });
    }
  }

  return warnings;
}

function findNewlyFormedRepeatPartners(
  queueNumber: number,
  beforeSlots: QueueSlotsTuple,
  afterSlots: QueueSlotsTuple,
  statsById: Map<string, PartnerCountSource>,
): RepeatPartnerWarning[] {
  const beforeKeys = new Set(
    [
      teamKey(beforeSlots[0], beforeSlots[1]),
      teamKey(beforeSlots[2], beforeSlots[3]),
    ].filter((k): k is string => Boolean(k)),
  );

  return findRepeatPartnersInSlots(queueNumber, afterSlots, statsById).filter(
    (w) => {
      const key = teamKey(w.playerId, w.partnerId);
      return key !== null && !beforeKeys.has(key);
    },
  );
}

export function computePlacementSlots(
  currentSlots: QueueSlotsTuple,
  slotIndex: 0 | 1 | 2 | 3,
  playerId: string,
): QueueSlotsTuple {
  const nextSlots = [...currentSlots] as QueueSlotsTuple;
  const existingIdx = nextSlots.indexOf(playerId);
  if (existingIdx !== -1 && existingIdx !== slotIndex) {
    nextSlots[existingIdx] = nextSlots[slotIndex];
  }
  nextSlots[slotIndex] = playerId;
  return nextSlots;
}

export function findRepeatPartnersForPlacement(params: {
  queueNumber: number;
  currentSlots: QueueSlotsTuple;
  slotIndex: 0 | 1 | 2 | 3;
  playerId: string;
  statsById: Map<string, PartnerCountSource>;
}): RepeatPartnerWarning[] {
  const { queueNumber, currentSlots, slotIndex, playerId, statsById } = params;
  const afterSlots = computePlacementSlots(currentSlots, slotIndex, playerId);
  return findNewlyFormedRepeatPartners(
    queueNumber,
    currentSlots,
    afterSlots,
    statsById,
  );
}

export function findRepeatPartnersForSwap(params: {
  fromQueue: { id: string; queueNumber: number; slots: QueueSlotsTuple };
  fromSlot: 0 | 1 | 2 | 3;
  toQueue: { id: string; queueNumber: number; slots: QueueSlotsTuple };
  toSlot: 0 | 1 | 2 | 3;
  statsById: Map<string, PartnerCountSource>;
}): RepeatPartnerWarning[] {
  const { fromQueue, fromSlot, toQueue, toSlot, statsById } = params;

  if (fromQueue.id === toQueue.id) {
    if (fromSlot === toSlot) return [];
    const afterSlots = [...fromQueue.slots] as QueueSlotsTuple;
    const tmp = afterSlots[fromSlot];
    afterSlots[fromSlot] = afterSlots[toSlot];
    afterSlots[toSlot] = tmp;
    return findNewlyFormedRepeatPartners(
      fromQueue.queueNumber,
      fromQueue.slots,
      afterSlots,
      statsById,
    );
  }

  const nextFrom = [...fromQueue.slots] as QueueSlotsTuple;
  const nextTo = [...toQueue.slots] as QueueSlotsTuple;
  const tmp = nextFrom[fromSlot];
  nextFrom[fromSlot] = nextTo[toSlot];
  nextTo[toSlot] = tmp;

  return [
    ...findNewlyFormedRepeatPartners(
      fromQueue.queueNumber,
      fromQueue.slots,
      nextFrom,
      statsById,
    ),
    ...findNewlyFormedRepeatPartners(
      toQueue.queueNumber,
      toQueue.slots,
      nextTo,
      statsById,
    ),
  ];
}
