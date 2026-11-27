import { auditRepo, type WriteAuditLogInput } from "../repositories/auditRepo";

export const auditService = {
  async record(input: WriteAuditLogInput) {
    return auditRepo.insert(input);
  },
};
