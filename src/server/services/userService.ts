import { hashPassword } from "../auth/password";
import { ConflictError, NotFoundError } from "../http/errors";
import { userRepo, type SafeUser } from "../repositories/userRepo";
import { auditService } from "./auditService";

export const userService = {
  async listUsers(): Promise<SafeUser[]> {
    return userRepo.listAll();
  },

  async createUser(
    actor: SafeUser,
    input: {
      email: string;
      password: string;
      fullName: string;
      role: "admin" | "host";
    },
  ): Promise<SafeUser> {
    const existing = await userRepo.findByEmail(input.email);
    if (existing) {
      throw new ConflictError("A user with this email already exists");
    }

    const passwordHash = await hashPassword(input.password);
    const created = await userRepo.create({
      email: input.email,
      passwordHash,
      fullName: input.fullName,
      role: input.role,
    });

    await auditService.record({
      actorUserId: actor.id,
      entityType: "user",
      entityId: created.id,
      action: "user.created",
      afterData: {
        email: created.email,
        fullName: created.fullName,
        role: created.role,
        isActive: created.isActive,
      },
    });

    return created;
  },

  async updateUser(
    actor: SafeUser,
    userId: string,
    patch: {
      fullName?: string;
      role?: "admin" | "host";
      isActive?: boolean;
      password?: string;
    },
  ): Promise<SafeUser> {
    const existing = await userRepo.findById(userId);
    if (!existing) {
      throw new NotFoundError("User not found");
    }

    const passwordHash = patch.password
      ? await hashPassword(patch.password)
      : undefined;

    const updated = await userRepo.update(userId, {
      fullName: patch.fullName,
      role: patch.role,
      isActive: patch.isActive,
      passwordHash,
    });
    if (!updated) {
      throw new NotFoundError("User not found");
    }

    await auditService.record({
      actorUserId: actor.id,
      entityType: "user",
      entityId: updated.id,
      action: "user.updated",
      beforeData: {
        fullName: existing.fullName,
        role: existing.role,
        isActive: existing.isActive,
      },
      afterData: {
        fullName: updated.fullName,
        role: updated.role,
        isActive: updated.isActive,
      },
    });

    return updated;
  },
};
