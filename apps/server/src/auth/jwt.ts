import jwt from "jsonwebtoken";
import { env } from "../config/env.js";

export interface JwtPayload {
  sub: string; // userId
  email: string;
  isEval: boolean;
  iat?: number;
  exp?: number;
}

export function signUserToken(params: { userId: string; email: string; isEval?: boolean }): string {
  const payload: JwtPayload = {
    sub: params.userId,
    email: params.email,
    isEval: Boolean(params.isEval),
  };
  const expiresIn = (params.isEval ? env.EVAL_TOKEN_EXPIRES_IN : env.JWT_EXPIRES_IN) as jwt.SignOptions["expiresIn"];
  return jwt.sign(payload, env.JWT_SECRET, { expiresIn });
}

export function verifyUserToken(token: string): JwtPayload {
  const decoded = jwt.verify(token, env.JWT_SECRET);
  if (typeof decoded !== "object" || decoded === null || typeof decoded.sub !== "string") {
    throw new Error("Invalid token payload");
  }
  return decoded as JwtPayload;
}
