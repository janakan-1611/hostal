import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { STAFF_ROLES, TRIAGE_ROLES } from '../lib/constants';
import { parseBody } from '../lib/validate';
import { AppError } from '../lib/errors';
import { writeAudit } from '../lib/audit';
import { assertHostelAccess, getParam, requireAuth, requireRole, resolveHostelScope } from '../middleware/auth';

const router = Router();
router.use(requireAuth);

function addFrequency(date: Date, frequency: string): Date {
  const next = new Date(date);
  switch (frequency) {
    case 'DAILY':
      next.setDate(next.getDate() + 1);
      break;
    case 'WEEKLY':
      next.setDate(next.getDate() + 7);
      break;
    case 'MONTHLY':
      next.setMonth(next.getMonth() + 1);
      break;
    case 'QUARTERLY':
      next.setMonth(next.getMonth() + 3);
      break;
    case 'YEARLY':
      next.setFullYear(next.getFullYear() + 1);
      break;
    default:
      next.setMonth(next.getMonth() + 1);
  }
  return next;
}

router.get('/plans', requireRole(...STAFF_ROLES), async (req, res, next) => {
  try {
    const scopeHostelId = resolveHostelScope(req.user!, req.query.hostelId as string | undefined);
    const items = await prisma.preventiveMaintenancePlan.findMany({
      where: scopeHostelId ? { hostelId: scopeHostelId } : undefined,
      orderBy: { nextDueDate: 'asc' },
      include: {
        building: { select: { id: true, name: true, code: true } },
        category: { select: { id: true, name: true } },
        assignedTo: { select: { id: true, fullName: true } },
        _count: { select: { tasks: true } },
      },
    });
    res.json({
      items: items.map((p) => ({
        ...p,
        checklist: JSON.parse(p.checklistJson || '[]') as string[],
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/plans', requireRole(...TRIAGE_ROLES), async (req, res, next) => {
  try {
    const body = parseBody(
      z.object({
        hostelId: z.string().uuid().optional(),
        buildingId: z.string().uuid().optional().nullable(),
        categoryId: z.string().uuid().optional().nullable(),
        assignedToId: z.string().uuid().optional().nullable(),
        title: z.string().min(3).max(140),
        description: z.string().max(1000).optional().nullable(),
        frequency: z.enum(['DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY', 'YEARLY']).default('MONTHLY'),
        checklist: z.array(z.string().min(1)).default([]),
        nextDueDate: z.string(),
      }),
      req.body
    );
    const hostelId = resolveHostelScope(req.user!, body.hostelId);
    if (!hostelId) throw new AppError(400, 'Hostel is required');

    const dueDate = new Date(body.nextDueDate);
    const plan = await prisma.$transaction(async (tx) => {
      const p = await tx.preventiveMaintenancePlan.create({
        data: {
          hostelId,
          buildingId: body.buildingId || null,
          categoryId: body.categoryId || null,
          assignedToId: body.assignedToId || null,
          title: body.title.trim(),
          description: body.description?.trim() || null,
          frequency: body.frequency,
          checklistJson: JSON.stringify(body.checklist),
          nextDueDate: dueDate,
        },
      });
      await tx.preventiveTask.create({
        data: {
          planId: p.id,
          hostelId,
          assignedToId: body.assignedToId || null,
          title: body.title.trim(),
          dueDate,
          status: 'PENDING',
          checklistStateJson: JSON.stringify(body.checklist.map((item) => ({ label: item, done: false }))),
        },
      });
      return p;
    });

    await writeAudit({
      hostelId,
      actorId: req.user!.id,
      action: 'PM_PLAN_CREATED',
      entityType: 'PreventiveMaintenancePlan',
      entityId: plan.id,
      metadata: { title: plan.title, frequency: plan.frequency },
      ipAddress: req.ip,
    });

    res.status(201).json({ plan });
  } catch (err) {
    next(err);
  }
});

router.get('/tasks', requireRole(...STAFF_ROLES), async (req, res, next) => {
  try {
    const scopeHostelId = resolveHostelScope(req.user!, req.query.hostelId as string | undefined);
    const where: Record<string, unknown> = {};
    if (scopeHostelId) where.hostelId = scopeHostelId;
    if (req.user!.role === 'TECHNICIAN') where.assignedToId = req.user!.id;

    const tasks = await prisma.preventiveTask.findMany({
      where,
      orderBy: [{ status: 'asc' }, { dueDate: 'asc' }],
      include: {
        plan: { select: { id: true, frequency: true, building: { select: { name: true } } } },
        assignedTo: { select: { id: true, fullName: true } },
        completedBy: { select: { id: true, fullName: true } },
      },
    });

    res.json({
      items: tasks.map((t) => ({
        ...t,
        checklistState: JSON.parse(t.checklistStateJson || '[]') as { label: string; done: boolean }[],
      })),
    });
  } catch (err) {
    next(err);
  }
});

router.post('/tasks/:id/complete', requireRole(...STAFF_ROLES), async (req, res, next) => {
  try {
    const id = getParam(req, 'id');
    const body = parseBody(
      z.object({
        checklistState: z.array(z.object({ label: z.string(), done: z.boolean() })).optional(),
        completionNotes: z.string().max(1000).optional(),
      }),
      req.body
    );

    const task = await prisma.preventiveTask.findUnique({ where: { id }, include: { plan: true } });
    if (!task) throw new AppError(404, 'Preventive task not found');
    assertHostelAccess(req.user!, task.hostelId);

    const result = await prisma.$transaction(async (tx) => {
      const done = await tx.preventiveTask.update({
        where: { id },
        data: {
          status: 'COMPLETED',
          completedAt: new Date(),
          completedById: req.user!.id,
          completionNotes: body.completionNotes?.trim() || null,
          ...(body.checklistState ? { checklistStateJson: JSON.stringify(body.checklistState) } : {}),
        },
      });

      const nextDue = addFrequency(task.dueDate, task.plan.frequency);
      const baseChecklist = JSON.parse(task.plan.checklistJson || '[]') as string[];

      await tx.preventiveMaintenancePlan.update({
        where: { id: task.planId },
        data: { nextDueDate: nextDue },
      });

      const nextTask = await tx.preventiveTask.create({
        data: {
          planId: task.planId,
          hostelId: task.hostelId,
          assignedToId: task.plan.assignedToId,
          title: task.plan.title,
          dueDate: nextDue,
          status: 'PENDING',
          checklistStateJson: JSON.stringify(baseChecklist.map((label) => ({ label, done: false }))),
        },
      });

      return { completedTask: done, nextTask };
    });

    res.json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
