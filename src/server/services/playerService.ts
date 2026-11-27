import { ConflictError, NotFoundError } from "../http/errors";
import {
  playerRepo,
  type CreatePlayerInput,
  type UpdatePlayerInput,
} from "../repositories/playerRepo";
import type { SafeUser } from "../repositories/userRepo";
import { auditService } from "./auditService";

export const playerService = {
  async listPlayers(options?: { q?: string; limit?: number; offset?: number }) {
    return playerRepo.list(options);
  },

  async getPlayer(id: string) {
    const player = await playerRepo.findByIdWithStats(id);
    if (!player) {
      throw new NotFoundError("Player not found");
    }
    return player;
  },

  async createPlayer(actor: SafeUser, input: CreatePlayerInput) {
    if (input.reclubId?.trim()) {
      const existing = await playerRepo.findByReclubId(input.reclubId);
      if (existing) {
        throw new ConflictError(
          `A player with Reclub ID "${input.reclubId.trim()}" already exists`,
          { existingPlayer: existing },
        );
      }
    }

    const created = await playerRepo.create(input);

    await auditService.record({
      actorUserId: actor.id,
      entityType: "player",
      entityId: created.id,
      action: "player.created",
      afterData: {
        fullName: created.fullName,
        reclubId: created.reclubId,
        sex: created.sex,
        skillTier: created.skillTier,
      },
    });

    return created;
  },

  async updatePlayer(
    actor: SafeUser,
    playerId: string,
    patch: UpdatePlayerInput,
  ) {
    const existing = await playerRepo.findById(playerId);
    if (!existing) {
      throw new NotFoundError("Player not found");
    }

    if (patch.reclubId?.trim()) {
      const clash = await playerRepo.findByReclubId(patch.reclubId);
      if (clash && clash.id !== playerId) {
        throw new ConflictError(
          `Reclub ID "${patch.reclubId.trim()}" belongs to another player`,
          { existingPlayer: clash },
        );
      }
    }

    const updated = await playerRepo.update(playerId, patch);
    if (!updated) {
      throw new NotFoundError("Player not found");
    }

    await auditService.record({
      actorUserId: actor.id,
      entityType: "player",
      entityId: updated.id,
      action: "player.updated",
      beforeData: {
        fullName: existing.fullName,
        reclubId: existing.reclubId,
        phone: existing.phone,
        sex: existing.sex,
        skillTier: existing.skillTier,
      },
      afterData: {
        fullName: updated.fullName,
        reclubId: updated.reclubId,
        phone: updated.phone,
        sex: updated.sex,
        skillTier: updated.skillTier,
      },
    });

    return updated;
  },
};
