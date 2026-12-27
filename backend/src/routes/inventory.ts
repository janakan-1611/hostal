import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { ADMIN_ROLES, STAFF_ROLES, TRIAGE_ROLES } from '../lib/constants';
import { parseBody } from '../lib/validate';
import { AppError } from '../lib/errors';
import { writeAudit } from '../lib/audit';
import { assertHostelAccess, getParam, requireAuth, requireRole, resolveHostelScope } from '../middleware/auth';

const router = Router();
router.use(requireAuth);

// Suppliers
router.get('/suppliers', requireRole(...STAFF_ROLES), async (req, res, next) => {
  try {
    const scopeHostelId = resolveHostelScope(req.user!, req.query.hostelId as string | undefined);
    const items = await prisma.supplier.findMany({
      where: scopeHostelId ? { hostelId: scopeHostelId } : undefined,
      orderBy: { name: 'asc' },
      include: { _count: { select: { items: true } } },
    });
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

router.post('/suppliers', requireRole(...ADMIN_ROLES, 'SUPERVISOR'), async (req, res, next) => {
  try {
    const body = parseBody(
      z.object({
        hostelId: z.string().uuid().optional(),
        name: z.string().min(2).max(120),
        contactName: z.string().max(100).optional().nullable(),
        phone: z.string().max(30).optional().nullable(),
        email: z.string().email().optional().nullable().or(z.literal('')),
        address: z.string().max(250).optional().nullable(),
      }),
      req.body
    );
    const hostelId = resolveHostelScope(req.user!, body.hostelId);
    if (!hostelId) throw new AppError(400, 'Hostel is required');

    const supplier = await prisma.supplier.create({
      data: {
        hostelId,
        name: body.name.trim(),
        contactName: body.contactName?.trim() || null,
        phone: body.phone?.trim() || null,
        email: body.email?.trim() || null,
        address: body.address?.trim() || null,
      },
    });
    res.status(201).json({ supplier });
  } catch (err) {
    next(err);
  }
});

// Inventory items
router.get('/items', requireRole(...STAFF_ROLES), async (req, res, next) => {
  try {
    const scopeHostelId = resolveHostelScope(req.user!, req.query.hostelId as string | undefined);
    const lowStockOnly = req.query.lowStock === 'true';
    const search = (req.query.search as string | undefined)?.trim();

    const where: Record<string, unknown> = {};
    if (scopeHostelId) where.hostelId = scopeHostelId;
    if (search) {
      where.OR = [
        { name: { contains: search } },
        { sku: { contains: search } },
        { category: { contains: search } },
      ];
    }

    const raw = await prisma.inventoryItem.findMany({
      where,
      orderBy: { name: 'asc' },
      include: {
        supplier: { select: { id: true, name: true } },
        stockMovements: {
          orderBy: { createdAt: 'desc' },
          take: 5,
          include: {
            performedBy: { select: { id: true, fullName: true } },
            ticket: { select: { id: true, ticketNumber: true } },
          },
        },
      },
    });

    const items = lowStockOnly ? raw.filter((i) => i.quantityOnHand <= i.minStockLevel) : raw;
    res.json({ items, lowStockCount: raw.filter((i) => i.quantityOnHand <= i.minStockLevel).length });
  } catch (err) {
    next(err);
  }
});

router.post('/items', requireRole(...TRIAGE_ROLES), async (req, res, next) => {
  try {
    const body = parseBody(
      z.object({
        hostelId: z.string().uuid().optional(),
        supplierId: z.string().uuid().optional().nullable(),
        sku: z.string().min(2).max(40),
        name: z.string().min(2).max(120),
        category: z.string().min(2).max(60),
        unit: z.string().min(1).max(20).default('pcs'),
        quantityOnHand: z.coerce.number().int().min(0).default(0),
        minStockLevel: z.coerce.number().int().min(0).default(5),
        unitCost: z.coerce.number().min(0).default(0),
      }),
      req.body
    );
    const hostelId = resolveHostelScope(req.user!, body.hostelId);
    if (!hostelId) throw new AppError(400, 'Hostel is required');

    const item = await prisma.$transaction(async (tx) => {
      const created = await tx.inventoryItem.create({
        data: {
          hostelId,
          supplierId: body.supplierId || null,
          sku: body.sku.trim().toUpperCase(),
          name: body.name.trim(),
          category: body.category.trim(),
          unit: body.unit.trim(),
          quantityOnHand: body.quantityOnHand,
          minStockLevel: body.minStockLevel,
          unitCost: body.unitCost,
        },
        include: { supplier: true },
      });
      if (body.quantityOnHand > 0) {
        await tx.stockMovement.create({
          data: {
            hostelId,
            itemId: created.id,
            performedById: req.user!.id,
            type: 'STOCK_IN',
            quantity: body.quantityOnHand,
            note: 'Opening stock',
          },
        });
      }
      return created;
    });

    await writeAudit({
      hostelId,
      actorId: req.user!.id,
      action: 'INVENTORY_ITEM_CREATED',
      entityType: 'InventoryItem',
      entityId: item.id,
      metadata: { sku: item.sku, name: item.name, qty: item.quantityOnHand },
      ipAddress: req.ip,
    });

    res.status(201).json({ item });
  } catch (err) {
    next(err);
  }
});

// Stock in / out / adjustment (atomic transaction)
router.post('/items/:id/movements', requireRole(...TRIAGE_ROLES), async (req, res, next) => {
  try {
    const id = getParam(req, 'id');
    const body = parseBody(
      z.object({
        type: z.enum(['STOCK_IN', 'STOCK_OUT', 'ADJUSTMENT']),
        quantity: z.coerce.number().int().positive().max(10000),
        note: z.string().max(300).optional(),
      }),
      req.body
    );

    const existing = await prisma.inventoryItem.findUnique({ where: { id } });
    if (!existing) throw new AppError(404, 'Inventory item not found');
    assertHostelAccess(req.user!, existing.hostelId);

    const delta = body.type === 'STOCK_OUT' ? -body.quantity : body.quantity;
    if (body.type === 'STOCK_OUT' && existing.quantityOnHand < body.quantity) {
      throw new AppError(400, `Cannot remove ${body.quantity} ${existing.unit}. Only ${existing.quantityOnHand} available.`);
    }

    const result = await prisma.$transaction(async (tx) => {
      const updated = await tx.inventoryItem.update({
        where: { id },
        data:
          body.type === 'ADJUSTMENT'
            ? { quantityOnHand: body.quantity }
            : { quantityOnHand: { increment: delta } },
      });

      const movement = await tx.stockMovement.create({
        data: {
          hostelId: existing.hostelId,
          itemId: id,
          performedById: req.user!.id,
          type: body.type,
          quantity: body.type === 'ADJUSTMENT' ? body.quantity - existing.quantityOnHand : delta,
          note: body.note?.trim() || null,
        },
      });
      return { item: updated, movement };
    });

    await writeAudit({
      hostelId: existing.hostelId,
      actorId: req.user!.id,
      action: `INVENTORY_${body.type}`,
      entityType: 'InventoryItem',
      entityId: id,
      metadata: { sku: existing.sku, quantity: body.quantity, after: result.item.quantityOnHand },
      ipAddress: req.ip,
    });

    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

// Stock movement log
router.get('/movements', requireRole(...TRIAGE_ROLES), async (req, res, next) => {
  try {
    const scopeHostelId = resolveHostelScope(req.user!, req.query.hostelId as string | undefined);
    const items = await prisma.stockMovement.findMany({
      where: scopeHostelId ? { hostelId: scopeHostelId } : undefined,
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: {
        item: { select: { id: true, name: true, sku: true, unit: true } },
        performedBy: { select: { id: true, fullName: true } },
        ticket: { select: { id: true, ticketNumber: true } },
      },
    });
    res.json({ items });
  } catch (err) {
    next(err);
  }
});

export default router;
