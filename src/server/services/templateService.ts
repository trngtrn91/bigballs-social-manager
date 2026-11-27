import { ForbiddenError, NotFoundError, ValidationError } from "../http/errors";
import {
  templateRepo,
  type CreateTemplateInput,
  type UpdateTemplateInput,
} from "../repositories/templateRepo";
import type { SafeUser } from "../repositories/userRepo";
import { auditService } from "./auditService";

export const templateService = {
  async listTemplates() {
    return templateRepo.listAll();
  },

  async createTemplate(
    actor: SafeUser,
    input: Omit<CreateTemplateInput, "createdBy">,
  ) {
    if (input.defaultEndTime <= input.defaultStartTime) {
      throw new ValidationError(
        "Template defaultEndTime must be after defaultStartTime",
      );
    }

    const created = await templateRepo.create({
      ...input,
      createdBy: actor.id,
    });

    await auditService.record({
      actorUserId: actor.id,
      entityType: "session_template",
      entityId: created.id,
      action: "template.created",
      afterData: {
        name: created.name,
        ticketPrice: created.ticketPrice,
        courtCount: created.courtCount,
      },
    });

    return created;
  },

  async updateTemplate(
    actor: SafeUser,
    templateId: string,
    patch: UpdateTemplateInput,
  ) {
    const existing = await templateRepo.findById(templateId);
    if (!existing) {
      throw new NotFoundError("Session template not found");
    }

    if (actor.role !== "admin" && existing.createdBy !== actor.id) {
      throw new ForbiddenError(
        "Only an Admin or the template creator can edit this template",
      );
    }

    const startTime = patch.defaultStartTime ?? existing.defaultStartTime;
    const endTime = patch.defaultEndTime ?? existing.defaultEndTime;
    if (endTime <= startTime) {
      throw new ValidationError(
        "Template defaultEndTime must be after defaultStartTime",
      );
    }

    const updated = await templateRepo.update(templateId, patch);
    if (!updated) {
      throw new NotFoundError("Session template not found");
    }

    await auditService.record({
      actorUserId: actor.id,
      entityType: "session_template",
      entityId: updated.id,
      action: "template.updated",
      beforeData: { name: existing.name, ticketPrice: existing.ticketPrice },
      afterData: { name: updated.name, ticketPrice: updated.ticketPrice },
    });

    return updated;
  },

  async deleteTemplate(actor: SafeUser, templateId: string) {
    const existing = await templateRepo.findById(templateId);
    if (!existing) {
      throw new NotFoundError("Session template not found");
    }

    if (actor.role !== "admin" && existing.createdBy !== actor.id) {
      throw new ForbiddenError(
        "Only an Admin or the template creator can delete this template",
      );
    }

    await templateRepo.delete(templateId);

    await auditService.record({
      actorUserId: actor.id,
      entityType: "session_template",
      entityId: existing.id,
      action: "template.deleted",
      beforeData: { name: existing.name },
    });

    return { deleted: true };
  },
};
