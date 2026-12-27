import { Router } from 'express';
import { prisma } from '../lib/prisma';
import { ADMIN_ROLES, TRIAGE_ROLES } from '../lib/constants';
import { csvEscape } from '../lib/security';
import { writeAudit } from '../lib/audit';
import { getPagination } from '../lib/validate';
import { requireAuth, requireRole, resolveHostelScope } from '../middleware/auth';

const router = Router();
router.use(requireAuth);

function buildTicketReportWhere(scopeHostelId: string | null, query: Record<string, unknown>) {
  const where: Record<string, unknown> = {};
  if (scopeHostelId) where.hostelId = scopeHostelId;
  if (query.buildingId) where.buildingId = String(query.buildingId);
  if (query.categoryId) where.categoryId = String(query.categoryId);
  if (query.status) where.status = String(query.status);
  if (query.priority) where.priority = String(query.priority);
  if (query.assignedToId) where.assignedToId = String(query.assignedToId);
  if (query.from || query.to) {
    const createdAt: Record<string, Date> = {};
    if (query.from) createdAt.gte = new Date(String(query.from));
    if (query.to) {
      const end = new Date(String(query.to));
      end.setHours(23, 59, 59, 999);
      createdAt.lte = end;
    }
    where.createdAt = createdAt;
  }
  return where;
}

router.get('/summary', requireRole(...TRIAGE_ROLES), async (req, res, next) => {
  try {
    const scopeHostelId = resolveHostelScope(req.user!, req.query.hostelId as string | undefined);
    const where = buildTicketReportWhere(scopeHostelId, req.query as Record<string, unknown>);

    const tickets = await prisma.maintenanceTicket.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        hostel: { select: { name: true, code: true } },
        building: { select: { name: true } },
        room: { select: { number: true } },
        category: { select: { name: true } },
        assignedTo: { select: { fullName: true } },
        createdBy: { select: { fullName: true } },
        feedback: { select: { rating: true } },
      },
    });

    const now = new Date();
    const resolved = tickets.filter((t) => t.resolvedAt);
    const overdue = tickets.filter(
      (t) =>
        t.slaDueAt &&
        t.slaDueAt < now &&
        !['RESOLVED', 'CLOSED', 'REJECTED', 'DRAFT'].includes(t.status)
    );
    const avgResolutionHours = resolved.length
      ? Number(
          (
            resolved.reduce((acc, t) => acc + (t.resolvedAt!.getTime() - t.createdAt.getTime()) / 3600000, 0) /
            resolved.length
          ).toFixed(1)
        )
      : 0;
    const overdueRate = tickets.length ? Number(((overdue.length / tickets.length) * 100).toFixed(1)) : 0;
    const ratings = tickets.map((t) => t.feedback?.rating).filter((r): r is number => typeof r === 'number');
    const avgRating = ratings.length
      ? Number((ratings.reduce((a, b) => a + b, 0) / ratings.length).toFixed(1))
      : null;

    res.json({
      stats: {
        total: tickets.length,
        resolved: resolved.length,
        overdue: overdue.length,
        overdueRate,
        avgResolutionHours,
        avgRating,
      },
      rows: tickets.map((t) => ({
        id: t.id,
        ticketNumber: t.ticketNumber,
        hostel: t.hostel.name,
        building: t.building?.name ?? '-',
        room: t.room?.number ?? '-',
        title: t.title,
        category: t.category.name,
        priority: t.priority,
        status: t.status,
        createdBy: t.createdBy.fullName,
        assignedTo: t.assignedTo?.fullName ?? 'Unassigned',
        labourMinutes: t.labourMinutes,
        rating: t.feedback?.rating ?? null,
        createdAt: t.createdAt,
        resolvedAt: t.resolvedAt,
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.get('/export.csv', requireRole(...TRIAGE_ROLES), async (req, res, next) => {
  try {
    const scopeHostelId = resolveHostelScope(req.user!, req.query.hostelId as string | undefined);
    const where = buildTicketReportWhere(scopeHostelId, req.query as Record<string, unknown>);

    const tickets = await prisma.maintenanceTicket.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        hostel: { select: { name: true } },
        building: { select: { name: true } },
        room: { select: { number: true } },
        category: { select: { name: true } },
        assignedTo: { select: { fullName: true } },
        createdBy: { select: { fullName: true } },
        feedback: { select: { rating: true } },
      },
    });

    await writeAudit({
      hostelId: scopeHostelId,
      actorId: req.user!.id,
      action: 'REPORT_CSV_EXPORTED',
      entityType: 'Report',
      metadata: { rowCount: tickets.length },
      ipAddress: req.ip,
    });

    const header = [
      'Ticket Number',
      'Hostel',
      'Building',
      'Room',
      'Title',
      'Category',
      'Priority',
      'Status',
      'Reported By',
      'Assigned To',
      'Labour Minutes',
      'Rating',
      'Created At',
      'Resolved At',
    ];

    const lines = [
      header.map(csvEscape).join(','),
      ...tickets.map((t) =>
        [
          t.ticketNumber,
          t.hostel.name,
          t.building?.name ?? '',
          t.room?.number ?? '',
          t.title,
          t.category.name,
          t.priority,
          t.status,
          t.createdBy.fullName,
          t.assignedTo?.fullName ?? '',
          t.labourMinutes,
          t.feedback?.rating ?? '',
          t.createdAt.toISOString(),
          t.resolvedAt?.toISOString() ?? '',
        ]
          .map(csvEscape)
          .join(',')
      ),
    ];

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', 'attachment; filename="hostelcare-tickets-report.csv"');
    res.send(lines.join('\n'));
  } catch (err) {
    next(err);
  }
});

// Audit log (Admin only, scoped to hostel)
router.get('/audit-logs', requireRole(...ADMIN_ROLES), async (req, res, next) => {
  try {
    const scopeHostelId = resolveHostelScope(req.user!, req.query.hostelId as string | undefined);
    const { page, limit, skip } = getPagination(req.query as Record<string, unknown>);
    const search = (req.query.search as string | undefined)?.trim();

    const where: Record<string, unknown> = {};
    if (scopeHostelId) where.hostelId = scopeHostelId;
    if (search) {
      where.OR = [
        { action: { contains: search } },
        { entityType: { contains: search } },
        { metadataJson: { contains: search } },
      ];
    }

    const [items, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          actor: { select: { id: true, fullName: true, email: true, role: true } },
          hostel: { select: { id: true, name: true, code: true } },
        },
      }),
      prisma.auditLog.count({ where }),
    ]);

    res.json({
      items,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (err) {
    next(err);
  }
});

export default router;
