import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { OPEN_STATUSES } from '../lib/constants';
import { parseBody } from '../lib/validate';
import { getParam, requireAuth, resolveHostelScope } from '../middleware/auth';
import { emailConfigured } from '../config/env';

const router = Router();
router.use(requireAuth);

router.get('/summary', async (req, res, next) => {
  try {
    const scopeHostelId = resolveHostelScope(req.user!, req.query.hostelId as string | undefined);
    const baseWhere: Record<string, unknown> = {};
    if (scopeHostelId) baseWhere.hostelId = scopeHostelId;
    if (req.user!.role === 'RESIDENT') baseWhere.createdById = req.user!.id;
    if (req.user!.role === 'TECHNICIAN') baseWhere.assignedToId = req.user!.id;

    const now = new Date();
    const tickets = await prisma.maintenanceTicket.findMany({
      where: baseWhere,
      include: {
        category: { select: { name: true } },
        assignedTo: { select: { id: true, fullName: true } },
        room: { select: { number: true } },
        feedback: { select: { rating: true } },
      },
      orderBy: { createdAt: 'desc' },
    });

    const openTickets = tickets.filter((t) => OPEN_STATUSES.includes(t.status as (typeof OPEN_STATUSES)[number]));
    const overdueTickets = openTickets.filter((t) => t.slaDueAt && t.slaDueAt < now);
    const emergencyTickets = openTickets.filter((t) => t.priority === 'EMERGENCY');
    const resolvedTickets = tickets.filter((t) => ['RESOLVED', 'CLOSED'].includes(t.status) && t.resolvedAt);

    const avgResolutionHours = resolvedTickets.length
      ? Number(
          (
            resolvedTickets.reduce(
              (acc, t) => acc + ((t.resolvedAt!.getTime() - t.createdAt.getTime()) / (1000 * 60 * 60)),
              0
            ) / resolvedTickets.length
          ).toFixed(1)
        )
      : 0;

    const byStatusMap = new Map<string, number>();
    const byPriorityMap = new Map<string, number>();
    const byCategoryMap = new Map<string, number>();
    const workloadMap = new Map<string, { name: string; count: number }>();

    for (const t of tickets) {
      byStatusMap.set(t.status, (byStatusMap.get(t.status) ?? 0) + 1);
      byPriorityMap.set(t.priority, (byPriorityMap.get(t.priority) ?? 0) + 1);
      byCategoryMap.set(t.category.name, (byCategoryMap.get(t.category.name) ?? 0) + 1);
      if (t.assignedTo && OPEN_STATUSES.includes(t.status as (typeof OPEN_STATUSES)[number])) {
        const cur = workloadMap.get(t.assignedTo.id) ?? { name: t.assignedTo.fullName, count: 0 };
        cur.count += 1;
        workloadMap.set(t.assignedTo.id, cur);
      }
    }

    const ratings = tickets.map((t) => t.feedback?.rating).filter((r): r is number => typeof r === 'number');
    const avgRating = ratings.length
      ? Number((ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1))
      : null;

    const [lowStockItems, pendingPmTasks, unreadNotifications] = await Promise.all([
      ['SUPER_ADMIN', 'HOSTEL_ADMIN', 'SUPERVISOR'].includes(req.user!.role)
        ? prisma.inventoryItem
            .findMany({ where: scopeHostelId ? { hostelId: scopeHostelId } : undefined })
            .then((items) => items.filter((i) => i.quantityOnHand <= i.minStockLevel).length)
        : Promise.resolve(0),
      ['SUPER_ADMIN', 'HOSTEL_ADMIN', 'SUPERVISOR', 'TECHNICIAN'].includes(req.user!.role)
        ? prisma.preventiveTask.count({
            where: {
              ...(scopeHostelId ? { hostelId: scopeHostelId } : {}),
              ...(req.user!.role === 'TECHNICIAN' ? { assignedToId: req.user!.id } : {}),
              status: { in: ['PENDING', 'IN_PROGRESS', 'OVERDUE'] },
            },
          })
        : Promise.resolve(0),
      prisma.notification.count({ where: { userId: req.user!.id, isRead: false } }),
    ]);

    res.json({
      kpis: {
        totalTickets: tickets.length,
        openCount: openTickets.length,
        overdueCount: overdueTickets.length,
        emergencyCount: emergencyTickets.length,
        resolvedCount: resolvedTickets.length,
        avgResolutionHours,
        avgRating,
        lowStockCount: lowStockItems,
        pendingPmTasks,
        unreadNotifications,
      },
      emergencyList: emergencyTickets.slice(0, 5).map((t) => ({
        id: t.id,
        ticketNumber: t.ticketNumber,
        title: t.title,
        status: t.status,
        roomNumber: t.room?.number ?? null,
        createdAt: t.createdAt,
      })),
      byStatus: Array.from(byStatusMap.entries()).map(([name, value]) => ({ name, value })),
      byPriority: Array.from(byPriorityMap.entries()).map(([name, value]) => ({ name, value })),
      byCategory: Array.from(byCategoryMap.entries()).map(([name, value]) => ({ name, value })),
      technicianWorkload: Array.from(workloadMap.values()),
      recentTickets: tickets.slice(0, 6).map((t) => ({
        id: t.id,
        ticketNumber: t.ticketNumber,
        title: t.title,
        status: t.status,
        priority: t.priority,
        category: t.category.name,
        roomNumber: t.room?.number ?? null,
        createdAt: t.createdAt,
      })),
      emailConfigured,
    });
  } catch (err) {
    next(err);
  }
});

// Notifications endpoints
router.get('/notifications', async (req, res, next) => {
  try {
    const items = await prisma.notification.findMany({
      where: { userId: req.user!.id },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
    const unreadCount = items.filter((n) => !n.isRead).length;
    res.json({ items, unreadCount });
  } catch (err) {
    next(err);
  }
});

router.post('/notifications/:id/read', async (req, res, next) => {
  try {
    const id = getParam(req, 'id');
    await prisma.notification.updateMany({
      where: { id, userId: req.user!.id },
      data: { isRead: true, readAt: new Date() },
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.post('/notifications/read-all', async (req, res, next) => {
  try {
    await prisma.notification.updateMany({
      where: { userId: req.user!.id, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.patch('/notifications/preferences', async (req, res, next) => {
  try {
    const body = parseBody(
      z.object({
        inAppEmergency: z.boolean().optional(),
        inAppUpdates: z.boolean().optional(),
        emailEnabled: z.boolean().optional(),
        emailEmergency: z.boolean().optional(),
      }),
      req.body
    );
    const pref = await prisma.notificationPreference.upsert({
      where: { userId: req.user!.id },
      create: { userId: req.user!.id, ...body },
      update: body,
    });
    res.json({ preference: pref, emailConfigured });
  } catch (err) {
    next(err);
  }
});

export default router;
