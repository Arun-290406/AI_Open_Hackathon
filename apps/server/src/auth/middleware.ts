import type { Request, Response, NextFunction } from "express";
import { verifyUserToken } from "./jwt.js";
import { prisma } from "../db.js";

export interface AuthenticatedRequest extends Request {
  auth?: {
    userId: string;
    email: string;
    isEval: boolean;
    token: string;
  };
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header) return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1].trim() : null;
}

export async function requireAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Missing Authorization Bearer token." } });
    return;
  }

  try {
    const payload = verifyUserToken(token);
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, email: true, isEvalUser: true },
    });
    if (!user) {
      res.status(401).json({ error: { code: "UNAUTHORIZED", message: "User account not found." } });
      return;
    }

    req.auth = {
      userId: user.id,
      email: user.email,
      isEval: user.isEvalUser,
      token,
    };
    next();
  } catch {
    res.status(401).json({ error: { code: "UNAUTHORIZED", message: "Invalid or expired bearer token." } });
  }
}

export async function authenticateTokenString(token: string | null) {
  if (!token) return null;
  try {
    const payload = verifyUserToken(token);
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: { id: true, email: true, name: true, isEvalUser: true },
    });
    if (!user) return null;
    return {
      userId: user.id,
      email: user.email,
      name: user.name,
      isEval: user.isEvalUser,
      token,
    };
  } catch {
    return null;
  }
}
