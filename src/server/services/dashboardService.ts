import { CURRENCY } from "../http/currency";
import { playerRepo } from "../repositories/playerRepo";
import { sessionRepo } from "../repositories/sessionRepo";

export const dashboardService = {
  async getSummary() {
    const [
      totalPlayers,
      activeSessions,
      upcomingSessions,
      recentlyClosedSessions,
    ] = await Promise.all([
      playerRepo.countAll(),
      sessionRepo.listByStatuses(["in_progress"], 10),
      sessionRepo.listByStatuses(["draft", "open"], 10),
      sessionRepo.listByStatuses(["closed"], 10),
    ]);

    const allIds = [
      ...activeSessions,
      ...upcomingSessions,
      ...recentlyClosedSessions,
    ].map((s) => s.id);
    const previewMap = await sessionRepo.getRosterPreviewsBySessionIds(allIds);

    const hydrateSession = <T extends { id: string }>(s: T) => {
      const preview = previewMap.get(s.id);
      return {
        ...s,
        participantCount: preview?.participantCount ?? 0,
        sexCounts: preview?.sexCounts ?? {
          male: 0,
          female: 0,
          other: 0,
          unknown: 0,
        },
        rosterPreview: preview?.rosterPreview ?? [],
      };
    };

    return {
      currency: CURRENCY,
      totalPlayers,
      activeSessions: activeSessions.map(hydrateSession),
      upcomingSessions: upcomingSessions.map(hydrateSession),
      recentlyClosedSessions: recentlyClosedSessions.map(hydrateSession),
    };
  },
};
