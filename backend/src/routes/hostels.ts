import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { ADMIN_ROLES, DEFAULT_CATEGORIES, NON_RESIDENT_ROLES } from '../lib/constants';
import { parseBody } from '../lib/validate';
import { AppError } from '../lib/errors';
import { writeAudit } from '../lib/audit';
import { assertHostelAccess, getParam, requireAuth, requireRole, resolveHostelScope } from '../middleware/auth';

const router = Router();
router.use(requireAuth);

// List hostels (Super Admin sees all, others see only their hostel)
router.get('/', async (req, res, next) => {
  try {
    const scopeHostelId = resolveHostelScope(req.user!, req.query.hostelId as string | undefined);
    const hostels = await prisma.hostel.findMany({
      where: scopeHostelId ? { id: scopeHostelId } : undefined,
      orderBy: { name: 'asc' },
      include: {
        _count: {
          select: {
            buildings: true,
            rooms: true,
            users: true,
            tickets: true,
          },
        },
      },
    });
    res.json({ items: hostels });
  } catch (err) {
    next(err);
  }
});

const hostelSchema = z.object({
  code: z.string().min(2).max(20),
  name: z.string().min(2).max(120),
  address: z.string().max(250).optional().nullable(),
  timezone: z.string().default('Asia/Kolkata'),
  officeHours: z.string().default('Mon-Sat 08:00 - 20:00'),
  emergencyContact: z.string().max(120).optional().nullable(),
  reopenWindowDays: z.coerce.number().int().min(1).max(30).default(7),
});

router.post('/', requireRole('SUPER_ADMIN'), async (req, res, next) => {
  try {
    const body = parseBody(hostelSchema, req.body);
    const hostel = await prisma.$transaction(async (tx) => {
      const h = await tx.hostel.create({
        data: {
          ...body,
          code: body.code.trim().toUpperCase(),
        },
      });
      await tx.maintenanceCategory.createMany({
        data: DEFAULT_CATEGORIES.map((c) => ({ ...c, hostelId: h.id })),
      });
      return h;
    });
    await writeAudit({
      hostelId: hostel.id,
      actorId: req.user!.id,
      action: 'HOSTEL_CREATED',
      entityType: 'Hostel',
      entityId: hostel.id,
      metadata: { name: hostel.name, code: hostel.code },
      ipAddress: req.ip,
    });
    res.status(201).json({ hostel });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', requireRole(...ADMIN_ROLES), async (req, res, next) => {
  try {
    const id = getParam(req, 'id');
    assertHostelAccess(req.user!, id);
    const body = parseBody(hostelSchema.partial(), req.body);
    const hostel = await prisma.hostel.update({
      where: { id },
      data: body,
    });
    await writeAudit({
      hostelId: id,
      actorId: req.user!.id,
      action: 'HOSTEL_UPDATED',
      entityType: 'Hostel',
      entityId: id,
      metadata: body as Record<string, unknown>,
      ipAddress: req.ip,
    });
    res.json({ hostel });
  } catch (err) {
    next(err);
  }
});

// Full hostel structure tree (buildings -> floors -> rooms -> beds + active resident count)
router.get('/structure', async (req, res, next) => {
  try {
    const scopeHostelId = resolveHostelScope(req.user!, req.query.hostelId as string | undefined);
    const buildings = await prisma.building.findMany({
      where: scopeHostelId ? { hostelId: scopeHostelId } : undefined,
      orderBy: [{ hostelId: 'asc' }, { name: 'asc' }],
      include: {
        hostel: { select: { id: true, name: true, code: true } },
        floors: {
          orderBy: { number: 'asc' },
          include: {
            rooms: {
              orderBy: { number: 'asc' },
              include: {
                beds: {
                  orderBy: { label: 'asc' },
                  include: {
                    allocations: {
                      where: { isActive: true },
                      take: 1,
                      include: {
                        residentProfile: {
                          include: {
                            user: { select: { id: true, fullName: true, email: true } },
                          },
                        },
                      },
                    },
                  },
                },
                _count: {
                  select: {
                    tickets: {
                      where: { status: { in: ['SUBMITTED', 'UNDER_REVIEW', 'ASSIGNED', 'IN_PROGRESS', 'REOPENED'] } },
                    },
                    assets: true,
                  },
                },
              },
            },
          },
        },
      },
    });
    res.json({ items: buildings });
  } catch (err) {
    next(err);
  }
});

// Categories (accessible to all authenticated users in hostel scope)
router.get('/categories', async (req, res, next) => {
  try {
    const scopeHostelId = resolveHostelScope(req.user!, req.query.hostelId as string | undefined);
    const categories = await prisma.maintenanceCategory.findMany({
      where: {
        ...(scopeHostelId ? { hostelId: scopeHostelId } : {}),
        isActive: true,
      },
      orderBy: { name: 'asc' },
    });
    res.json({ items: categories });
  } catch (err) {
    next(err);
  }
});

const categorySchema = z.object({
  hostelId: z.string().uuid().optional(),
  name: z.string().min(2).max(60),
  description: z.string().max(200).optional().nullable(),
  defaultPriority: z.enum(['EMERGENCY', 'HIGH', 'NORMAL', 'LOW']).default('NORMAL'),
  slaResponseMinutes: z.coerce.number().int().min(5).max(10080).default(120),
  slaResolutionMinutes: z.coerce.number().int().min(15).max(43200).default(1440),
});

router.post('/categories', requireRole(...ADMIN_ROLES), async (req, res, next) => {
  try {
    const body = parseBody(categorySchema, req.body);
    const hostelId = resolveHostelScope(req.user!, body.hostelId);
    if (!hostelId) throw new AppError(400, 'Please select a hostel');
    const slug = body.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
    const category = await prisma.maintenanceCategory.create({
      data: {
        hostelId,
        name: body.name.trim(),
        slug,
        description: body.description?.trim() || null,
        defaultPriority: body.defaultPriority,
        slaResponseMinutes: body.slaResponseMinutes,
        slaResolutionMinutes: body.slaResolutionMinutes,
      },
    });
    res.status(201).json({ category });
  } catch (err) {
    next(err);
  }
});

// Create building
router.post('/buildings', requireRole(...ADMIN_ROLES), async (req, res, next) => {
  try {
    const body = parseBody(
      z.object({
        hostelId: z.string().uuid().optional(),
        code: z.string().min(1).max(20),
        name: z.string().min(2).max(100),
        block: z.string().max(40).optional().nullable(),
      }),
      req.body
    );
    const hostelId = resolveHostelScope(req.user!, body.hostelId);
    if (!hostelId) throw new AppError(400, 'Please specify a hostel');

    const building = await prisma.building.create({
      data: {
        hostelId,
        code: body.code.trim().toUpperCase(),
        name: body.name.trim(),
        block: body.block?.trim() || null,
      },
    });
    await writeAudit({
      hostelId,
      actorId: req.user!.id,
      action: 'BUILDING_CREATED',
      entityType: 'Building',
      entityId: building.id,
      metadata: { name: building.name },
      ipAddress: req.ip,
    });
    res.status(201).json({ building });
  } catch (err) {
    next(err);
  }
});

// Create floor
router.post('/floors', requireRole(...ADMIN_ROLES), async (req, res, next) => {
  try {
    const body = parseBody(
      z.object({
        buildingId: z.string().uuid(),
        number: z.coerce.number().int().min(-2).max(100),
        label: z.string().min(1).max(50),
      }),
      req.body
    );
    const building = await prisma.building.findUnique({ where: { id: body.buildingId } });
    if (!building) throw new AppError(404, 'Building not found');
    assertHostelAccess(req.user!, building.hostelId);

    const floor = await prisma.floor.create({
      data: { buildingId: building.id, number: body.number, label: body.label.trim() },
    });
    res.status(201).json({ floor });
  } catch (err) {
    next(err);
  }
});

// Create room (and auto-generate beds)
router.post('/rooms', requireRole(...ADMIN_ROLES), async (req, res, next) => {
  try {
    const body = parseBody(
      z.object({
        floorId: z.string().uuid(),
        number: z.string().min(1).max(20),
        roomType: z.enum(['SINGLE', 'DOUBLE', 'SHARED', 'COMMON']).default('DOUBLE'),
        capacity: z.coerce.number().int().min(1).max(12).default(2),
      }),
      req.body
    );
    const floor = await prisma.floor.findUnique({
      where: { id: body.floorId },
      include: { building: true },
    });
    if (!floor) throw new AppError(404, 'Floor not found');
    assertHostelAccess(req.user!, floor.building.hostelId);

    const room = await prisma.$transaction(async (tx) => {
      const r = await tx.room.create({
        data: {
          hostelId: floor.building.hostelId,
          buildingId: floor.building.id,
          floorId: floor.id,
          number: body.number.trim(),
          roomType: body.roomType,
          capacity: body.capacity,
        },
      });
      if (body.roomType !== 'COMMON') {
        const letters = 'ABCDEFGHIJKL';
        await tx.bed.createMany({
          data: Array.from({ length: body.capacity }).map((_, i) => ({
            roomId: r.id,
            label: `${body.number.trim()}-${letters[i] ?? i + 1}`,
          })),
        });
      }
      return tx.room.findUnique({ where: { id: r.id }, include: { beds: true } });
    });

    await writeAudit({
      hostelId: floor.building.hostelId,
      actorId: req.user!.id,
      action: 'ROOM_CREATED',
      entityType: 'Room',
      entityId: room?.id,
      metadata: { number: body.number },
      ipAddress: req.ip,
    });
    res.status(201).json({ room });
  } catch (err) {
    next(err);
  }
});

// Allocate resident to room/bed
router.post('/allocations', requireRole(...ADMIN_ROLES), async (req, res, next) => {
  try {
    const body = parseBody(
      z.object({
        userId: z.string().uuid(),
        roomId: z.string().uuid(),
        bedId: z.string().uuid().optional().nullable(),
      }),
      req.body
    );

    const [residentUser, room] = await Promise.all([
      prisma.user.findUnique({ where: { id: body.userId }, include: { residentProfile: true } }),
      prisma.room.findUnique({ where: { id: body.roomId }, include: { beds: true } }),
    ]);

    if (!residentUser || !room) throw new AppError(404, 'Resident or room not found');
    assertHostelAccess(req.user!, room.hostelId);
    if (residentUser.hostelId !== room.hostelId) {
      throw new AppError(400, 'Resident and room must belong to the same hostel');
    }

    const allocation = await prisma.$transaction(async (tx) => {
      let profile = residentUser.residentProfile;
      if (!profile) {
        profile = await tx.residentProfile.create({
          data: {
            userId: residentUser.id,
            hostelId: room.hostelId,
            studentId: `STU-${Date.now().toString().slice(-6)}`,
          },
        });
      }

      // Release prior active allocation
      const prior = await tx.roomAllocation.findMany({
        where: { residentProfileId: profile.id, isActive: true },
      });
      for (const p of prior) {
        await tx.roomAllocation.update({
          where: { id: p.id },
          data: { isActive: false, releasedAt: new Date() },
        });
        if (p.bedId) {
          await tx.bed.update({ where: { id: p.bedId }, data: { isOccupied: false } });
        }
      }

      if (body.bedId) {
        const bed = await tx.bed.findUnique({ where: { id: body.bedId } });
        if (!bed || bed.roomId !== room.id) throw new AppError(400, 'Bed does not belong to room');
        await tx.bed.update({ where: { id: bed.id }, data: { isOccupied: true } });
      }

      return tx.roomAllocation.create({
        data: {
          hostelId: room.hostelId,
          residentProfileId: profile.id,
          roomId: room.id,
          bedId: body.bedId ?? null,
          isActive: true,
        },
        include: { room: { include: { building: true } }, bed: true },
      });
    });

    await writeAudit({
      hostelId: room.hostelId,
      actorId: req.user!.id,
      action: 'ROOM_ALLOCATED',
      entityType: 'RoomAllocation',
      entityId: allocation.id,
      metadata: { userId: body.userId, roomNumber: room.number },
      ipAddress: req.ip,
    });

    res.status(201).json({ allocation });
  } catch (err) {
    next(err);
  }
});

// Rooms list for dropdowns (scoped properly)
router.get('/rooms/list', async (req, res, next) => {
  try {
    const scopeHostelId = resolveHostelScope(req.user!, req.query.hostelId as string | undefined);
    if (req.user!.role === 'RESIDENT' && !NON_RESIDENT_ROLES.includes(req.user!.role)) {
      const profile = await prisma.residentProfile.findUnique({
        where: { userId: req.user!.id },
        include: {
          allocations: {
            where: { isActive: true },
            include: { room: { include: { building: true, floor: true } } },
          },
        },
      });
      const ownRooms = profile?.allocations.map((a) => a.room) ?? [];
      const commonRooms = scopeHostelId
        ? await prisma.room.findMany({
            where: { hostelId: scopeHostelId, roomType: 'COMMON' },
            include: { building: true, floor: true },
          })
        : [];
      const map = new Map<string, (typeof ownRooms)[number]>();
      for (const r of [...ownRooms, ...commonRooms]) map.set(r.id, r);
      return res.json({ items: Array.from(map.values()) });
    }

    const rooms = await prisma.room.findMany({
      where: scopeHostelId ? { hostelId: scopeHostelId } : undefined,
      include: { building: true, floor: true, beds: true },
      orderBy: [{ buildingId: 'asc' }, { number: 'asc' }],
    });
    res.json({ items: rooms });
  } catch (err) {
    next(err);
  }
});

export default router;
