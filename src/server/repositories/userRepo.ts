import { eq } from "drizzle-orm";
import { db } from "../db";
import { users, type UserRow } from "../db/schema";

export type SafeUser = Omit<UserRow, "passwordHash">;

export function toSafeUser(user: UserRow): SafeUser {
  const { passwordHash: _removed, ...safe } = user;
  return safe;
}

export const userRepo = {
  async findByEmail(email: string): Promise<UserRow | null> {
    const normalized = email.trim().toLowerCase();
    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.email, normalized))
      .limit(1);
    return user ?? null;
  },

  async findById(id: string): Promise<UserRow | null> {
    const [user] = await db
      .select()
      .from(users)
      .where(eq(users.id, id))
      .limit(1);
    return user ?? null;
  },

  async listAll(): Promise<SafeUser[]> {
    const rows = await db.select().from(users).orderBy(users.createdAt);
    return rows.map(toSafeUser);
  },

  async listActiveHosts(): Promise<
    Array<Pick<SafeUser, "id" | "email" | "fullName" | "role">>
  > {
    const rows = await db
      .select({
        id: users.id,
        email: users.email,
        fullName: users.fullName,
        role: users.role,
      })
      .from(users)
      .where(eq(users.isActive, true))
      .orderBy(users.fullName);
    return rows;
  },

  async create(input: {
    email: string;
    passwordHash: string;
    fullName: string;
    role: "admin" | "host";
    isActive?: boolean;
  }): Promise<SafeUser> {
    const [created] = await db
      .insert(users)
      .values({
        email: input.email.trim().toLowerCase(),
        passwordHash: input.passwordHash,
        fullName: input.fullName.trim(),
        role: input.role,
        isActive: input.isActive ?? true,
      })
      .returning();
    return toSafeUser(created);
  },

  async update(
    id: string,
    patch: {
      fullName?: string;
      role?: "admin" | "host";
      isActive?: boolean;
      passwordHash?: string;
    },
  ): Promise<SafeUser | null> {
    const [updated] = await db
      .update(users)
      .set({
        ...(patch.fullName !== undefined
          ? { fullName: patch.fullName.trim() }
          : {}),
        ...(patch.role !== undefined ? { role: patch.role } : {}),
        ...(patch.isActive !== undefined ? { isActive: patch.isActive } : {}),
        ...(patch.passwordHash !== undefined
          ? { passwordHash: patch.passwordHash }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(users.id, id))
      .returning();
    return updated ? toSafeUser(updated) : null;
  },
};
