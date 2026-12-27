import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { ADMIN_ROLES, TRIAGE_ROLES } from '../lib/constants';
import { parseBody } from '../lib/validate';
import { AppError } from '../lib/errors';
import { writeAudit } from '../lib/audit';
import { emitToHostel } from '../lib/realtime';
import { assertHostelAccess, getParam, requireAuth, requireRole, resolveHostelScope } from '../middleware/auth';

const router = Router();
router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const scopeHostelId = resolveHostelScope(req.user!, req.query.hostelId as string | undefined);
    const now = new Date();

    const where: Record<string, unknown> = {};
    if (scopeHostelId) where.hostelId = scopeHostelId;
    if (req.user!.role === 'RESIDENT') {
      where.isActive = true;
      where.startsAt = { lte: now };
      where.OR = [{ expiresAt: null }, { expiresAt: { gt: now } }];
    }

    let items = await prisma.announcement.findMany({
      where,
      orderBy: [{ severity: 'desc' }, { startsAt: 'desc' }],
      include: {
        author: { select: { id: true, fullName: true, role: true } },
        targetBuilding: { select: { id: true, name: true, code: true } },
        targetFloor: { select: { id: true, label: true } },
        targetRoom: { select: { id: true, number: true } },
      },
    });

    // Audience targeting for residents
    if (req.user!.role === 'RESIDENT') {
      const profile = await prisma.residentProfile.findUnique({
        where: { userId: req.user!.id },
        include: {
          allocations: { where: { isActive: true }, take: 1, include: { room: true } },
        },
      });
      const alloc = profile?.allocations[0];
      items = items.filter((a) => {
        if (a.targetScope === 'ALL') return true;
        if (!alloc) return false;
        if (a.targetScope === 'BUILDING') return a.targetBuildingId === alloc.room.buildingId;
        if (a.targetScope === 'FLOOR') return a.targetFloorId === alloc.room.floorId;
        if (a.targetScope === 'ROOM') return a.targetRoomId === alloc.roomId;
        return false;
      });
    }

    res.json({ items });
  } catch (err) {
    next(err);
  }
});

router.post('/', requireRole(...TRIAGE_ROLES), async (req, res, next) => {
  try {
    const body = parseBody(
      z.object({
        hostelId: z.string().uuid().optional(),
        title: z.string().min(3).max(160),
        body: z.string().min(5).max(3000),
        targetScope: z.enum(['ALL', 'BUILDING', 'FLOOR', 'ROOM']).default('ALL'),
        targetBuildingId: z.string().uuid().optional().nullable(),
        targetFloorId: z.string().uuid().optional().nullable(),
        targetRoomId: z.string().uuid().optional().nullable(),
        severity: z.enum(['INFO', 'WARNING', 'URGENT']).default('INFO'),
        startsAt: z.string().optional(),
        expiresAt: z.string().optional().nullable(),
      }),
      req.body
    );

    const hostelId = resolveHostelScope(req.user!, body.hostelId);
    if (!hostelId) throw new AppError(400, 'Hostel is required');

    const announcement = await prisma.announcement.create({
      data: {
        hostelId,
        authorId: req.user!.id,
        title: body.title.trim(),
        body: body.body.trim(),
        targetScope: body.targetScope,
        targetBuildingId: body.targetBuildingId || null,
        targetFloorId: body.targetFloorId || null,
        targetRoomId: body.targetRoomId || null,
        severity: body.severity,
        startsAt: body.startsAt ? new Date(body.startsAt) : new Date(),
        expiresAt: body.expiresAt ? new Date(body.expiresAt) : null,
      },
      include: {
        author: { select: { id: true, fullName: true } },
        targetBuilding: { select: { name: true } },
        targetRoom: { select: { number: true } },
      },
    });

    await writeAudit({
      hostelId,
      actorId: req.user!.id,
      action: 'ANNOUNCEMENT_CREATED',
      entityType: 'Announcement',
      entityId: announcement.id,
      metadata: { title: announcement.title, severity: announcement.severity, scope: announcement.targetScope },
      ipAddress: req.ip,
    });

    emitToHostel(hostelId, 'announcement.created', {
      id: announcement.id,
      title: announcement.title,
      severity: announcement.severity,
    });

    res.status(201).json({ announcement });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', requireRole(...ADMIN_ROLES), async (req, res, next) => {
  try {
    const id = getParam(req, 'id');
    const existing = await prisma.announcement.findUnique({ where: { id } });
    if (!existing) throw new AppError(404, 'Announcement not found');
    assertHostelAccess(req.user!, existing.hostelId);
    await prisma.announcement.delete({ where: { id } });
    res.json({ message: 'Announcement removed' });
  } catch (err) {
    next(err);
  }
});

export default router;
