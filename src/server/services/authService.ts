import { signAccessToken } from "../auth/jwt";
import { verifyPassword } from "../auth/password";
import { UnauthorizedError } from "../http/errors";
import { toSafeUser, userRepo, type SafeUser } from "../repositories/userRepo";

export interface LoginResult {
  token: string;
  user: SafeUser;
}

export const authService = {
  async login(email: string, password: string): Promise<LoginResult> {
    const user = await userRepo.findByEmail(email);
    if (!user || !user.isActive) {
      throw new UnauthorizedError("Invalid email or password");
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      throw new UnauthorizedError("Invalid email or password");
    }

    const token = await signAccessToken({
      sub: user.id,
      email: user.email,
      role: user.role,
    });

    return {
      token,
      user: toSafeUser(user),
    };
  },
};
