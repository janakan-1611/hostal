import type { NextFunction, Request, Response } from 'express';
import { prisma } from '../lib/prisma';
import { verifyAccessToken } from '../lib/security';
import { AppError } from '../lib/errors';
import type { Role } from '../lib/constants';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  role: Role;
  hostelId: string | null;
  mustChangePassword: boolean;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  try {
    const authHeader = req.headers.authorization;
    const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7) : undefined;
    if (!token) {
      throw new AppError(401, 'Authentication required', 'UNAUTHORIZED');
    }

    const payload = verifyAccessToken(token);
    const user = await prisma.user.findUnique({
      where: { id: payload.sub },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        hostelId: true,
        isActive: true,
        mustChangePassword: true,
      },
    });

    if (!user || !user.isActive) {
      throw new AppError(401, 'Account is inactive or not found', 'UNAUTHORIZED');
    }

    req.user = {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role as Role,
      hostelId: user.hostelId,
      mustChangePassword: user.mustChangePassword,
    };
    next();
  } catch (err) {
    if (err instanceof AppError) return next(err);
    return next(new AppError(401, 'Invalid or expired access token', 'UNAUTHORIZED'));
  }
}

export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.user) {
      return next(new AppError(401, 'Authentication required', 'UNAUTHORIZED'));
    }
    if (!roles.includes(req.user.role)) {
      return next(new AppError(403, 'Insufficient permissions for this action', 'FORBIDDEN'));
    }
    next();
  };
}

/**
 * Resolves the effective hostel scope for queries.
 * - Non-Super-Admin users are ALWAYS locked to their own hostelId.
 * - Super Admin can optionally filter by requestedHostelId (or null for global).
 */
export function resolveHostelScope(user: AuthUser, requestedHostelId?: string | null): string | null {
  if (user.role === 'SUPER_ADMIN') {
    return requestedHostelId && requestedHostelId.trim() ? requestedHostelId.trim() : null;
  }
  if (!user.hostelId) {
    throw new AppError(403, 'No hostel scope assigned to this account', 'NO_HOSTEL_SCOPE');
  }
  if (requestedHostelId && requestedHostelId !== user.hostelId) {
    throw new AppError(403, 'Cross-hostel access is forbidden', 'CROSS_HOSTEL_FORBIDDEN');
  }
  return user.hostelId;
}

export function assertHostelAccess(user: AuthUser, targetHostelId: string) {
  if (user.role === 'SUPER_ADMIN') return;
  if (!user.hostelId || user.hostelId !== targetHostelId) {
    throw new AppError(403, 'Cross-hostel access is forbidden', 'CROSS_HOSTEL_FORBIDDEN');
  }
}

export function getParam(req: Request, name: string): string {
  const value = req.params[name];
  if (Array.isArray(value)) return value[0] ?? '';
  return value ?? '';
}
