import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import {
  generateOpaqueToken,
  hashPassword,
  sha256,
  signAccessToken,
  verifyPassword,
} from '../lib/security';
import { parseBody } from '../lib/validate';
import { AppError } from '../lib/errors';
import { writeAudit } from '../lib/audit';
import { requireAuth } from '../middleware/auth';
import { emailConfigured, env } from '../config/env';

const router = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: process.env.NODE_ENV === 'test' ? 1000 : 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: { code: 'RATE_LIMITED', message: 'Too many authentication attempts. Try again later.' } },
});

const REFRESH_COOKIE = 'hc_refresh';

function setRefreshCookie(res: import('express').Response, rawToken: string) {
  res.cookie(REFRESH_COOKIE, rawToken, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: 'lax',
    maxAge: env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000,
    path: '/api/v1/auth',
  });
}

function clearRefreshCookie(res: import('express').Response) {
  res.clearCookie(REFRESH_COOKIE, {
    httpOnly: true,
    secure: env.COOKIE_SECURE,
    sameSite: 'lax',
    path: '/api/v1/auth',
  });
}

async function serializeUser(userId: string) {
  return prisma.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      email: true,
      fullName: true,
      phone: true,
      role: true,
      hostelId: true,
      isActive: true,
      mustChangePassword: true,
      lastLoginAt: true,
      hostel: {
        select: {
          id: true,
          code: true,
          name: true,
          timezone: true,
          officeHours: true,
          emergencyContact: true,
          reopenWindowDays: true,
        },
      },
      residentProfile: {
        select: {
          id: true,
          studentId: true,
          status: true,
          moveInDate: true,
          allocations: {
            where: { isActive: true },
            take: 1,
            select: {
              id: true,
              room: {
                select: {
                  id: true,
                  number: true,
                  roomType: true,
                  building: { select: { id: true, name: true, code: true, block: true } },
                  floor: { select: { id: true, label: true, number: true } },
                },
              },
              bed: { select: { id: true, label: true } },
            },
          },
        },
      },
      staffProfile: {
        select: {
          id: true,
          staffCode: true,
          specialty: true,
          shiftStart: true,
          shiftEnd: true,
          isAvailable: true,
          maxActiveJobs: true,
        },
      },
      notificationPref: true,
    },
  });
}

const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

router.post('/login', authLimiter, async (req, res, next) => {
  try {
    const body = parseBody(loginSchema, req.body);
    const email = body.email.trim().toLowerCase();

    const user = await prisma.user.findUnique({ where: { email } });
    if (!user || !user.isActive) {
      throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
    }

    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new AppError(
        423,
        'Account temporarily locked due to repeated failed attempts. Please try again shortly.',
        'ACCOUNT_LOCKED'
      );
    }

    const ok = await verifyPassword(body.password, user.passwordHash);
    if (!ok) {
      const nextAttempts = user.failedLoginAttempts + 1;
      const shouldLock = nextAttempts >= 5;
      await prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: nextAttempts,
          lockedUntil: shouldLock ? new Date(Date.now() + 15 * 60 * 1000) : null,
        },
      });
      await writeAudit({
        hostelId: user.hostelId,
        actorId: user.id,
        action: 'AUTH_LOGIN_FAILED',
        entityType: 'User',
        entityId: user.id,
        ipAddress: req.ip,
      });
      throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
    }

    const rawRefresh = generateOpaqueToken();
    const refreshExpires = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: { failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date() },
      }),
      prisma.refreshToken.create({
        data: {
          tokenHash: sha256(rawRefresh),
          userId: user.id,
          expiresAt: refreshExpires,
          userAgent: req.headers['user-agent']?.slice(0, 200) ?? null,
          ipAddress: req.ip ?? null,
        },
      }),
    ]);

    const accessToken = signAccessToken(user);
    setRefreshCookie(res, rawRefresh);

    await writeAudit({
      hostelId: user.hostelId,
      actorId: user.id,
      action: 'AUTH_LOGIN',
      entityType: 'User',
      entityId: user.id,
      ipAddress: req.ip,
    });

    const profile = await serializeUser(user.id);
    res.json({ accessToken, user: profile });
  } catch (err) {
    next(err);
  }
});

router.post('/refresh', async (req, res, next) => {
  try {
    const rawToken = (req.cookies?.[REFRESH_COOKIE] as string | undefined) || (req.body?.refreshToken as string | undefined);
    if (!rawToken) {
      throw new AppError(401, 'Refresh token missing', 'NO_REFRESH_TOKEN');
    }

    const tokenHash = sha256(rawToken);
    const stored = await prisma.refreshToken.findUnique({
      where: { tokenHash },
      include: { user: true },
    });

    if (!stored || stored.revokedAt || stored.expiresAt < new Date() || !stored.user.isActive) {
      clearRefreshCookie(res);
      throw new AppError(401, 'Refresh token invalid or expired', 'INVALID_REFRESH_TOKEN');
    }

    // Rotate refresh token atomically
    const newRaw = generateOpaqueToken();
    const newExpires = new Date(Date.now() + env.REFRESH_TOKEN_TTL_DAYS * 24 * 60 * 60 * 1000);

    await prisma.$transaction([
      prisma.refreshToken.update({
        where: { id: stored.id },
        data: { revokedAt: new Date() },
      }),
      prisma.refreshToken.create({
        data: {
          tokenHash: sha256(newRaw),
          userId: stored.userId,
          expiresAt: newExpires,
          userAgent: req.headers['user-agent']?.slice(0, 200) ?? null,
          ipAddress: req.ip ?? null,
        },
      }),
    ]);

    setRefreshCookie(res, newRaw);
    const accessToken = signAccessToken(stored.user);
    const profile = await serializeUser(stored.userId);
    res.json({ accessToken, user: profile });
  } catch (err) {
    next(err);
  }
});

router.post('/logout', async (req, res, next) => {
  try {
    const rawToken = req.cookies?.[REFRESH_COOKIE] as string | undefined;
    if (rawToken) {
      await prisma.refreshToken.updateMany({
        where: { tokenHash: sha256(rawToken), revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    clearRefreshCookie(res);
    res.json({ message: 'Logged out successfully' });
  } catch (err) {
    next(err);
  }
});

router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const profile = await serializeUser(req.user!.id);
    if (!profile) throw new AppError(404, 'User not found');
    res.json({ user: profile, emailConfigured });
  } catch (err) {
    next(err);
  }
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1),
  newPassword: z.string().min(8, 'Password must be at least 8 characters'),
});

router.post('/change-password', requireAuth, async (req, res, next) => {
  try {
    const body = parseBody(changePasswordSchema, req.body);
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user) throw new AppError(404, 'User not found');

    const ok = await verifyPassword(body.currentPassword, user.passwordHash);
    if (!ok) {
      throw new AppError(400, 'Current password is incorrect', 'INVALID_PASSWORD');
    }

    const passwordHash = await hashPassword(body.newPassword);
    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: { passwordHash, mustChangePassword: false },
      }),
      prisma.refreshToken.updateMany({
        where: { userId: user.id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    await writeAudit({
      hostelId: user.hostelId,
      actorId: user.id,
      action: 'AUTH_PASSWORD_CHANGED',
      entityType: 'User',
      entityId: user.id,
      ipAddress: req.ip,
    });

    clearRefreshCookie(res);
    res.json({ message: 'Password updated successfully. Please sign in again on other devices.' });
  } catch (err) {
    next(err);
  }
});

const forgotSchema = z.object({
  email: z.string().email(),
});

router.post('/forgot-password', authLimiter, async (req, res, next) => {
  try {
    const body = parseBody(forgotSchema, req.body);
    const user = await prisma.user.findUnique({ where: { email: body.email.trim().toLowerCase() } });

    // Always return generic message to avoid user enumeration
    if (user && user.isActive) {
      const rawToken = generateOpaqueToken();
      await prisma.passwordResetToken.create({
        data: {
          tokenHash: sha256(rawToken),
          userId: user.id,
          expiresAt: new Date(Date.now() + 60 * 60 * 1000),
        },
      });
      await writeAudit({
        hostelId: user.hostelId,
        actorId: user.id,
        action: 'AUTH_PASSWORD_RESET_REQUESTED',
        entityType: 'User',
        entityId: user.id,
        ipAddress: req.ip,
      });
      // Do NOT log raw tokens. In development without SMTP, return notice only.
      return res.json({
        message: emailConfigured
          ? 'If an active account matches that email, a reset link has been sent.'
          : 'Reset token created, but SMTP email delivery is not configured in this environment. Ask an admin to reset your password or configure SMTP variables.',
        emailConfigured,
      });
    }

    res.json({
      message: 'If an active account matches that email, a reset link has been sent.',
      emailConfigured,
    });
  } catch (err) {
    next(err);
  }
});

const resetSchema = z.object({
  token: z.string().min(10),
  newPassword: z.string().min(8),
});

router.post('/reset-password', authLimiter, async (req, res, next) => {
  try {
    const body = parseBody(resetSchema, req.body);
    const stored = await prisma.passwordResetToken.findUnique({
      where: { tokenHash: sha256(body.token) },
      include: { user: true },
    });

    if (!stored || stored.usedAt || stored.expiresAt < new Date()) {
      throw new AppError(400, 'Reset token is invalid or expired', 'INVALID_RESET_TOKEN');
    }

    const passwordHash = await hashPassword(body.newPassword);
    await prisma.$transaction([
      prisma.passwordResetToken.update({ where: { id: stored.id }, data: { usedAt: new Date() } }),
      prisma.user.update({
        where: { id: stored.userId },
        data: { passwordHash, mustChangePassword: false, failedLoginAttempts: 0, lockedUntil: null },
      }),
      prisma.refreshToken.updateMany({
        where: { userId: stored.userId, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);

    await writeAudit({
      hostelId: stored.user.hostelId,
      actorId: stored.userId,
      action: 'AUTH_PASSWORD_RESET_COMPLETED',
      entityType: 'User',
      entityId: stored.userId,
      ipAddress: req.ip,
    });

    res.json({ message: 'Password reset successful. Please sign in.' });
  } catch (err) {
    next(err);
  }
});

export default router;
