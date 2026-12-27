import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { ADMIN_ROLES, TRIAGE_ROLES } from '../lib/constants';
import { parseBody } from '../lib/validate';
import { AppError } from '../lib/errors';
import { writeAudit } from '../lib/audit';
import { assertHostelAccess, getParam, requireAuth, requireRole, resolveHostelScope } from '../middleware/auth';

const router = Router();
router.use(requireAuth);

router.get('/', async (req, res, next) => {
  try {
    const scopeHostelId = resolveHostelScope(req.user!, req.query.hostelId as string | undefined);
    const search = (req.query.search as string | undefined)?.trim();

    const where: Record<string, unknown> = {};
    if (scopeHostelId) where.hostelId = scopeHostelId;
    if (search) {
      where.OR = [
        { name: { contains: search } },
        { assetCode: { contains: search } },
        { serialNumber: { contains: search } },
        { category: { contains: search } },
      ];
    }

    const items = await prisma.asset.findMany({
      where,
      orderBy: { name: 'asc' },
      include: {
        building: { select: { id: true, name: true, code: true } },
        room: { select: { id: true, number: true } },
        serviceRecords: {
          orderBy: { serviceDate: 'desc' },
          take: 5,
          include: { technician: { select: { id: true, fullName: true } } },
        },
        _count: { select: { tickets: true } },
      },
    });
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

const assetSchema = z.object({
  hostelId: z.string().uuid().optional(),
  buildingId: z.string().uuid().optional().nullable(),
  roomId: z.string().uuid().optional().nullable(),
  assetCode: z.string().min(2).max(40),
  name: z.string().min(2).max(120),
  category: z.string().min(2).max(60),
  serialNumber: z.string().max(80).optional().nullable(),
  manufacturer: z.string().max(80).optional().nullable(),
  purchaseDate: z.string().optional().nullable(),
  warrantyExpiry: z.string().optional().nullable(),
  condition: z.enum(['GOOD', 'FAIR', 'POOR', 'OUT_OF_SERVICE']).default('GOOD'),
  notes: z.string().max(500).optional().nullable(),
});

router.post('/', requireRole(...TRIAGE_ROLES), async (req, res, next) => {
  try {
    const body = parseBody(assetSchema, req.body);
    const hostelId = resolveHostelScope(req.user!, body.hostelId);
    if (!hostelId) throw new AppError(400, 'Please specify a hostel');

    const asset = await prisma.asset.create({
      data: {
        hostelId,
        buildingId: body.buildingId || null,
        roomId: body.roomId || null,
        assetCode: body.assetCode.trim().toUpperCase(),
        name: body.name.trim(),
        category: body.category.trim(),
        serialNumber: body.serialNumber?.trim() || null,
        manufacturer: body.manufacturer?.trim() || null,
        purchaseDate: body.purchaseDate ? new Date(body.purchaseDate) : null,
        warrantyExpiry: body.warrantyExpiry ? new Date(body.warrantyExpiry) : null,
        condition: body.condition,
        notes: body.notes?.trim() || null,
      },
      include: { building: true, room: true },
    });

    await writeAudit({
      hostelId,
      actorId: req.user!.id,
      action: 'ASSET_CREATED',
      entityType: 'Asset',
      entityId: asset.id,
      metadata: { assetCode: asset.assetCode, name: asset.name },
      ipAddress: req.ip,
    });
    res.status(201).json({ asset });
  } catch (err) {
    next(err);
  }
});

router.patch('/:id', requireRole(...TRIAGE_ROLES), async (req, res, next) => {
  try {
    const id = getParam(req, 'id');
    const existing = await prisma.asset.findUnique({ where: { id } });
    if (!existing) throw new AppError(404, 'Asset not found');
    assertHostelAccess(req.user!, existing.hostelId);

    const body = parseBody(assetSchema.partial(), req.body);
    const asset = await prisma.asset.update({
      where: { id },
      data: {
        ...(body.buildingId !== undefined ? { buildingId: body.buildingId } : {}),
        ...(body.roomId !== undefined ? { roomId: body.roomId } : {}),
        ...(body.name !== undefined ? { name: body.name.trim() } : {}),
        ...(body.category !== undefined ? { category: body.category.trim() } : {}),
        ...(body.serialNumber !== undefined ? { serialNumber: body.serialNumber?.trim() || null } : {}),
        ...(body.manufacturer !== undefined ? { manufacturer: body.manufacturer?.trim() || null } : {}),
        ...(body.purchaseDate !== undefined
          ? { purchaseDate: body.purchaseDate ? new Date(body.purchaseDate) : null }
          : {}),
        ...(body.warrantyExpiry !== undefined
          ? { warrantyExpiry: body.warrantyExpiry ? new Date(body.warrantyExpiry) : null }
          : {}),
        ...(body.condition !== undefined ? { condition: body.condition } : {}),
        ...(body.notes !== undefined ? { notes: body.notes?.trim() || null } : {}),
      },
      include: { building: true, room: true },
    });
    res.json({ asset });
  } catch (err) {
    next(err);
  }
});

router.post('/:id/service-records', requireRole(...ADMIN_ROLES, 'SUPERVISOR', 'TECHNICIAN'), async (req, res, next) => {
  try {
    const id = getParam(req, 'id');
    const existing = await prisma.asset.findUnique({ where: { id } });
    if (!existing) throw new AppError(404, 'Asset not found');
    assertHostelAccess(req.user!, existing.hostelId);

    const body = parseBody(
      z.object({
        summary: z.string().min(3).max(500),
        cost: z.coerce.number().min(0).default(0),
        ticketId: z.string().uuid().optional().nullable(),
      }),
      req.body
    );

    const record = await prisma.assetServiceRecord.create({
      data: {
        assetId: id,
        ticketId: body.ticketId || null,
        technicianId: req.user!.id,
        summary: body.summary.trim(),
        cost: body.cost,
      },
      include: { technician: { select: { id: true, fullName: true } } },
    });
    res.status(201).json({ record });
  } catch (err) {
    next(err);
  }
});

router.delete('/:id', requireRole(...ADMIN_ROLES), async (req, res, next) => {
  try {
    const id = getParam(req, 'id');
    const existing = await prisma.asset.findUnique({ where: { id } });
    if (!existing) throw new AppError(404, 'Asset not found');
    assertHostelAccess(req.user!, existing.hostelId);

    await prisma.asset.delete({ where: { id } });
    await writeAudit({
      hostelId: existing.hostelId,
      actorId: req.user!.id,
      action: 'ASSET_DELETED',
      entityType: 'Asset',
      entityId: id,
      ipAddress: req.ip,
    });
    res.json({ message: 'Asset deleted' });
  } catch (err) {
    next(err);
  }
});

export default router;
