import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { ADMIN_ROLES, TRIAGE_ROLES } from '../lib/constants';
import { parseBody } from '../lib/validate';
import { AppError } from '../lib/errors';
import { writeAudit } from '../lib/audit';
import { csvEscape } from '../lib/security';
import { emitToHostelAdmins } from '../lib/realtime';
import { uploadDirResolved } from '../config/env';
import { assertHostelAccess, getParam, requireAuth, requireRole, resolveHostelScope } from '../middleware/auth';
import { safeResolveUploadPath } from '../middleware/upload';

const router = Router();
router.use(requireAuth);

const MATCH_THRESHOLD = 0.78;
const LATE_AFTER_HOUR = 9; // 09:30 local default
const LATE_AFTER_MINUTE = 30;

function getTodayDateString(timeZone = 'Asia/Kolkata'): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).formatToParts(new Date());
    const y = parts.find((p) => p.type === 'year')?.value;
    const m = parts.find((p) => p.type === 'month')?.value;
    const d = parts.find((p) => p.type === 'day')?.value;
    return `${y}-${m}-${d}`;
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function isLateNow(timeZone = 'Asia/Kolkata'): boolean {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(new Date());
    const h = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
    const m = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
    return h > LATE_AFTER_HOUR || (h === LATE_AFTER_HOUR && m > LATE_AFTER_MINUTE);
  } catch {
    return false;
  }
}

/**
 * Cosine similarity between two normalized numeric face descriptor vectors (returns 0..1).
 */
export function computeFaceSimilarity(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  const cosine = dot / (Math.sqrt(normA) * Math.sqrt(normB));
  // Map [-1, 1] safely into [0, 1]
  return Math.max(0, Math.min(1, cosine));
}

function saveBase64Snapshot(dataUrl?: string | null): string | null {
  if (!dataUrl || !dataUrl.startsWith('data:image/')) return null;
  const match = dataUrl.match(/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/);
  if (!match) return null;
  const ext = match[1] === 'jpeg' ? '.jpg' : `.${match[1]}`;
  const buffer = Buffer.from(match[2], 'base64');
  if (buffer.length > 2 * 1024 * 1024) {
    throw new AppError(400, 'Verification snapshot exceeds 2 MB limit');
  }
  if (!fs.existsSync(uploadDirResolved)) {
    fs.mkdirSync(uploadDirResolved, { recursive: true });
  }
  const filename = `face-${crypto.randomUUID()}${ext}`;
  fs.writeFileSync(path.join(uploadDirResolved, filename), buffer);
  return filename;
}

const descriptorSchema = z
  .array(z.number().finite().min(-10).max(10))
  .min(32)
  .max(512);

// Current user's face enrollment + today's attendance status
router.get('/me/status', async (req, res, next) => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      include: {
        hostel: { select: { timezone: true, name: true } },
        faceProfile: { select: { id: true, isActive: true, enrolledAt: true, updatedAt: true } },
      },
    });
    const tz = user?.hostel?.timezone || 'Asia/Kolkata';
    const today = getTodayDateString(tz);

    const record = await prisma.attendanceRecord.findUnique({
      where: { userId_date: { userId: req.user!.id, date: today } },
    });

    res.json({
      date: today,
      timezone: tz,
      threshold: MATCH_THRESHOLD,
      enrolled: Boolean(user?.faceProfile?.isActive),
      faceProfile: user?.faceProfile ?? null,
      todayRecord: record,
    });
  } catch (err) {
    next(err);
  }
});

// Enroll or re-enroll own face descriptor template
router.post('/enroll', async (req, res, next) => {
  try {
    const body = parseBody(
      z.object({
        descriptor: descriptorSchema,
        snapshotDataUrl: z.string().optional().nullable(),
        consentAccepted: z.boolean().refine((v) => v === true, 'Consent is required to store face template'),
      }),
      req.body
    );

    const snapshotName = saveBase64Snapshot(body.snapshotDataUrl);

    const profile = await prisma.faceProfile.upsert({
      where: { userId: req.user!.id },
      create: {
        userId: req.user!.id,
        hostelId: req.user!.hostelId,
        descriptorJson: JSON.stringify(body.descriptor),
        samplePhotoName: snapshotName,
        isActive: true,
      },
      update: {
        descriptorJson: JSON.stringify(body.descriptor),
        ...(snapshotName ? { samplePhotoName: snapshotName } : {}),
        isActive: true,
      },
      select: { id: true, isActive: true, enrolledAt: true, updatedAt: true },
    });

    await writeAudit({
      hostelId: req.user!.hostelId,
      actorId: req.user!.id,
      action: 'FACE_PROFILE_ENROLLED',
      entityType: 'FaceProfile',
      entityId: profile.id,
      metadata: { descriptorLength: body.descriptor.length },
      ipAddress: req.ip,
    });

    res.status(201).json({ faceProfile: profile });
  } catch (err) {
    next(err);
  }
});

// Verify face live and record CHECK_IN or CHECK_OUT
router.post('/verify', async (req, res, next) => {
  try {
    const body = parseBody(
      z.object({
        action: z.enum(['CHECK_IN', 'CHECK_OUT']).default('CHECK_IN'),
        descriptor: descriptorSchema,
        livenessPassed: z.boolean().default(false),
        motionScore: z.number().min(0).max(1).optional(),
        snapshotDataUrl: z.string().optional().nullable(),
        notes: z.string().max(300).optional(),
      }),
      req.body
    );

    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      include: {
        hostel: { select: { timezone: true } },
        faceProfile: true,
      },
    });

    if (!user?.faceProfile || !user.faceProfile.isActive) {
      throw new AppError(400, 'No face template enrolled yet. Please enroll your face first.', 'FACE_NOT_ENROLLED');
    }

    const stored = JSON.parse(user.faceProfile.descriptorJson) as number[];
    const score = computeFaceSimilarity(stored, body.descriptor);
    const matchPercent = Math.round(score * 100);

    if (score < MATCH_THRESHOLD) {
      await writeAudit({
        hostelId: user.hostelId,
        actorId: user.id,
        action: 'ATTENDANCE_FACE_MISMATCH',
        entityType: 'AttendanceRecord',
        metadata: { action: body.action, matchPercent, threshold: Math.round(MATCH_THRESHOLD * 100) },
        ipAddress: req.ip,
      });
      throw new AppError(
        401,
        `Face verification failed (${matchPercent}% match; need at least ${Math.round(MATCH_THRESHOLD * 100)}%). Ensure good lighting and face the camera directly.`,
        'FACE_MISMATCH',
        { matchScore: score, matchPercent }
      );
    }

    const tz = user.hostel?.timezone || 'Asia/Kolkata';
    const today = getTodayDateString(tz);
    const existing = await prisma.attendanceRecord.findUnique({
      where: { userId_date: { userId: user.id, date: today } },
    });

    const snapshotName = saveBase64Snapshot(body.snapshotDataUrl);
    const now = new Date();

    let record;
    if (body.action === 'CHECK_IN') {
      if (existing?.checkInAt) {
        throw new AppError(409, 'You have already checked in for today.', 'ALREADY_CHECKED_IN');
      }
      const status = isLateNow(tz) ? 'LATE' : 'PRESENT';
      record = await prisma.attendanceRecord.upsert({
        where: { userId_date: { userId: user.id, date: today } },
        create: {
          hostelId: user.hostelId,
          userId: user.id,
          date: today,
          checkInAt: now,
          status,
          verificationMethod: 'FACE_VERIFIED',
          matchScore: Number(score.toFixed(4)),
          livenessPassed: body.livenessPassed,
          snapshotName,
          notes: body.notes?.trim() || null,
        },
        update: {
          checkInAt: now,
          status,
          verificationMethod: 'FACE_VERIFIED',
          matchScore: Number(score.toFixed(4)),
          livenessPassed: body.livenessPassed,
          ...(snapshotName ? { snapshotName } : {}),
          notes: body.notes?.trim() || null,
        },
      });
    } else {
      if (!existing?.checkInAt) {
        throw new AppError(400, 'Please check in first before checking out.', 'NOT_CHECKED_IN');
      }
      if (existing.checkOutAt) {
        throw new AppError(409, 'You have already checked out for today.', 'ALREADY_CHECKED_OUT');
      }
      record = await prisma.attendanceRecord.update({
        where: { id: existing.id },
        data: {
          checkOutAt: now,
          status: 'CHECKED_OUT',
          matchScore: Number(score.toFixed(4)),
          livenessPassed: existing.livenessPassed || body.livenessPassed,
          ...(snapshotName ? { snapshotName } : {}),
          ...(body.notes?.trim() ? { notes: body.notes.trim() } : {}),
        },
      });
    }

    await writeAudit({
      hostelId: user.hostelId,
      actorId: user.id,
      action: body.action === 'CHECK_IN' ? 'ATTENDANCE_CHECK_IN' : 'ATTENDANCE_CHECK_OUT',
      entityType: 'AttendanceRecord',
      entityId: record.id,
      metadata: { date: today, matchPercent, livenessPassed: body.livenessPassed },
      ipAddress: req.ip,
    });

    if (user.hostelId) {
      emitToHostelAdmins(user.hostelId, 'attendance.updated', {
        userId: user.id,
        fullName: user.fullName,
        action: body.action,
        status: record.status,
        matchPercent,
      });
    }

    res.json({
      record,
      matchScore: score,
      matchPercent,
      verified: true,
    });
  } catch (err) {
    next(err);
  }
});

// List attendance records (strict role + hostel scoping)
router.get('/', async (req, res, next) => {
  try {
    const scopeHostelId = resolveHostelScope(req.user!, req.query.hostelId as string | undefined);
    const date = (req.query.date as string | undefined)?.trim();
    const search = (req.query.search as string | undefined)?.trim();
    const isStaffView = ['SUPER_ADMIN', 'HOSTEL_ADMIN', 'SUPERVISOR', 'SECURITY'].includes(req.user!.role);

    const where: Record<string, unknown> = {};
    if (scopeHostelId) where.hostelId = scopeHostelId;
    if (!isStaffView) {
      where.userId = req.user!.id;
    }
    if (date) {
      where.date = date;
    }
    if (search && isStaffView) {
      where.user = {
        OR: [{ fullName: { contains: search } }, { email: { contains: search } }],
      };
    }

    const [items, enrolledCount, totalUsers] = await Promise.all([
      prisma.attendanceRecord.findMany({
        where,
        orderBy: [{ date: 'desc' }, { checkInAt: 'desc' }],
        take: 200,
        include: {
          user: {
            select: {
              id: true,
              fullName: true,
              email: true,
              role: true,
              faceProfile: { select: { isActive: true } },
            },
          },
          verifiedBy: { select: { id: true, fullName: true } },
        },
      }),
      isStaffView
        ? prisma.faceProfile.count({
            where: {
              isActive: true,
              ...(scopeHostelId ? { hostelId: scopeHostelId } : {}),
            },
          })
        : Promise.resolve(0),
      isStaffView
        ? prisma.user.count({
            where: {
              isActive: true,
              ...(scopeHostelId ? { hostelId: scopeHostelId } : {}),
            },
          })
        : Promise.resolve(0),
    ]);

    const summary = {
      total: items.length,
      present: items.filter((r) => r.status === 'PRESENT').length,
      late: items.filter((r) => r.status === 'LATE').length,
      checkedOut: items.filter((r) => r.status === 'CHECKED_OUT').length,
      faceVerified: items.filter((r) => r.verificationMethod === 'FACE_VERIFIED').length,
      enrolledCount,
      totalUsers,
    };

    res.json({ items, summary });
  } catch (err) {
    next(err);
  }
});

// Admin manual attendance entry / override
router.post('/manual', requireRole(...TRIAGE_ROLES), async (req, res, next) => {
  try {
    const body = parseBody(
      z.object({
        userId: z.string().uuid(),
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        status: z.enum(['PRESENT', 'LATE', 'CHECKED_OUT', 'ABSENT']),
        notes: z.string().min(3).max(300),
      }),
      req.body
    );

    const target = await prisma.user.findUnique({ where: { id: body.userId } });
    if (!target) throw new AppError(404, 'User not found');
    if (target.hostelId) assertHostelAccess(req.user!, target.hostelId);

    const now = new Date();
    const record = await prisma.attendanceRecord.upsert({
      where: { userId_date: { userId: target.id, date: body.date } },
      create: {
        hostelId: target.hostelId,
        userId: target.id,
        date: body.date,
        checkInAt: body.status !== 'ABSENT' ? now : null,
        checkOutAt: body.status === 'CHECKED_OUT' ? now : null,
        status: body.status,
        verificationMethod: 'MANUAL_ADMIN',
        notes: body.notes.trim(),
        verifiedById: req.user!.id,
      },
      update: {
        status: body.status,
        verificationMethod: 'MANUAL_ADMIN',
        notes: body.notes.trim(),
        verifiedById: req.user!.id,
        ...(body.status === 'CHECKED_OUT' ? { checkOutAt: now } : {}),
      },
      include: { user: { select: { id: true, fullName: true, email: true, role: true } } },
    });

    await writeAudit({
      hostelId: target.hostelId,
      actorId: req.user!.id,
      action: 'ATTENDANCE_MANUAL_OVERRIDE',
      entityType: 'AttendanceRecord',
      entityId: record.id,
      metadata: { targetUser: target.email, date: body.date, status: body.status, reason: body.notes },
      ipAddress: req.ip,
    });

    res.status(201).json({ record });
  } catch (err) {
    next(err);
  }
});

// CSV export (admin/supervisor scoped to hostel)
router.get('/export.csv', requireRole(...TRIAGE_ROLES), async (req, res, next) => {
  try {
    const scopeHostelId = resolveHostelScope(req.user!, req.query.hostelId as string | undefined);
    const date = (req.query.date as string | undefined)?.trim();

    const where: Record<string, unknown> = {};
    if (scopeHostelId) where.hostelId = scopeHostelId;
    if (date) where.date = date;

    const rows = await prisma.attendanceRecord.findMany({
      where,
      orderBy: [{ date: 'desc' }, { checkInAt: 'desc' }],
      include: { user: { select: { fullName: true, email: true, role: true } } },
    });

    await writeAudit({
      hostelId: scopeHostelId,
      actorId: req.user!.id,
      action: 'ATTENDANCE_CSV_EXPORTED',
      entityType: 'AttendanceRecord',
      metadata: { rowCount: rows.length, date: date || 'all' },
      ipAddress: req.ip,
    });

    const header = ['Date', 'Name', 'Email', 'Role', 'Status', 'Method', 'Match %', 'Liveness', 'Check In', 'Check Out', 'Notes'];
    const lines = [
      header.map(csvEscape).join(','),
      ...rows.map((r) =>
        [
          r.date,
          r.user.fullName,
          r.user.email,
          r.user.role,
          r.status,
          r.verificationMethod,
          r.matchScore !== null ? Math.round(r.matchScore * 100) : '',
          r.livenessPassed ? 'YES' : 'NO',
          r.checkInAt?.toISOString() ?? '',
          r.checkOutAt?.toISOString() ?? '',
          r.notes ?? '',
        ]
          .map(csvEscape)
          .join(',')
      ),
    ];

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="hostelcare-attendance.csv"');
    res.send(lines.join('\n'));
  } catch (err) {
    next(err);
  }
});

// Authorized snapshot retrieval (never served statically)
router.get('/:id/snapshot', async (req, res, next) => {
  try {
    const id = getParam(req, 'id');
    const record = await prisma.attendanceRecord.findUnique({ where: { id } });
    if (!record || !record.snapshotName) throw new AppError(404, 'Snapshot not found');

    const isOwner = record.userId === req.user!.id;
    const isAdmin = ADMIN_ROLES.includes(req.user!.role) || req.user!.role === 'SUPERVISOR';
    if (!isOwner && !isAdmin) throw new AppError(403, 'Forbidden');
    if (!isOwner && record.hostelId) assertHostelAccess(req.user!, record.hostelId);

    const filePath = safeResolveUploadPath(record.snapshotName);
    if (!fs.existsSync(filePath)) throw new AppError(404, 'Snapshot file missing');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(filePath);
  } catch (err) {
    next(err);
  }
});

// Privacy control: delete enrolled face template
router.delete('/face/:userId', async (req, res, next) => {
  try {
    const targetUserId = getParam(req, 'userId');
    const isOwner = targetUserId === req.user!.id;
    const isAdmin = ADMIN_ROLES.includes(req.user!.role);
    if (!isOwner && !isAdmin) throw new AppError(403, 'Forbidden');

    const profile = await prisma.faceProfile.findUnique({ where: { userId: targetUserId } });
    if (!profile) throw new AppError(404, 'No enrolled face template found');
    if (!isOwner && profile.hostelId) assertHostelAccess(req.user!, profile.hostelId);

    await prisma.faceProfile.delete({ where: { userId: targetUserId } });
    await writeAudit({
      hostelId: profile.hostelId,
      actorId: req.user!.id,
      action: 'FACE_PROFILE_DELETED',
      entityType: 'FaceProfile',
      entityId: profile.id,
      ipAddress: req.ip,
    });
    res.json({ message: 'Face template deleted' });
  } catch (err) {
    next(err);
  }
});

export default router;
