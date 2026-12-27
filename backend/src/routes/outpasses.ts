import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { parseBody } from '../lib/validate';
import { AppError } from '../lib/errors';
import { writeAudit } from '../lib/audit';
import { createNotification, notifyHostelAdmins } from '../lib/notify';
import { emitToHostelAdmins, emitToUser } from '../lib/realtime';
import { assertHostelAccess, getParam, requireAuth, requireRole, resolveHostelScope } from '../middleware/auth';

const router = Router();
router.use(requireAuth);

function generatePassCode(): string {
  const num = Math.floor(1000 + Math.random() * 8999);
  const tag = Math.random().toString(36).slice(2, 5).toUpperCase();
  return `OP-${tag}-${num}`;
}

// List outpasses (strictly scoped by role)
// - Student (RESIDENT): own outpasses only
// - Warden (HOSTEL_ADMIN / SUPER_ADMIN): all outpasses in hostel
// - Main Gate / Security (SECURITY): APPROVED, EXITED, and RETURNED outpasses for exit/entry verification
router.get('/', async (req, res, next) => {
  try {
    const scopeHostelId = resolveHostelScope(req.user!, req.query.hostelId as string | undefined);
    const statusFilter = (req.query.status as string | undefined)?.trim();
    const search = (req.query.search as string | undefined)?.trim();

    const where: Record<string, unknown> = {};
    if (scopeHostelId) where.hostelId = scopeHostelId;

    if (req.user!.role === 'RESIDENT') {
      where.studentId = req.user!.id;
    } else if (req.user!.role === 'SECURITY') {
      where.status = { in: ['APPROVED', 'EXITED', 'RETURNED'] };
    }

    if (statusFilter) {
      where.status = statusFilter;
    }
    if (search) {
      where.OR = [
        { passCode: { contains: search } },
        { destination: { contains: search } },
        { reason: { contains: search } },
        { student: { fullName: { contains: search } } },
      ];
    }

    const items = await prisma.outpass.findMany({
      where,
      orderBy: [{ createdAt: 'desc' }],
      include: {
        student: {
          select: {
            id: true,
            fullName: true,
            email: true,
            phone: true,
            residentProfile: {
              select: {
                studentId: true,
                allocations: {
                  where: { isActive: true },
                  take: 1,
                  select: { room: { select: { number: true, building: { select: { name: true } } } } },
                },
              },
            },
          },
        },
        decidedBy: { select: { id: true, fullName: true } },
        exitMarkedBy: { select: { id: true, fullName: true } },
        entryMarkedBy: { select: { id: true, fullName: true } },
      },
    });

    const summary = {
      total: items.length,
      pending: items.filter((o) => o.status === 'PENDING').length,
      approved: items.filter((o) => o.status === 'APPROVED').length,
      exited: items.filter((o) => o.status === 'EXITED').length,
      returned: items.filter((o) => o.status === 'RETURNED').length,
      rejected: items.filter((o) => o.status === 'REJECTED').length,
    };

    res.json({ items, summary });
  } catch (err) {
    next(err);
  }
});

// Student applies for a new outpass
const createOutpassSchema = z.object({
  destination: z.string().min(2).max(160),
  reason: z.string().min(4).max(600),
  parentPhone: z.string().max(30).optional().nullable(),
  outTimePlanned: z.string(),
  returnPlanned: z.string(),
});

router.post('/', requireRole('RESIDENT'), async (req, res, next) => {
  try {
    const body = parseBody(createOutpassSchema, req.body);
    const hostelId = req.user!.hostelId;
    if (!hostelId) throw new AppError(400, 'No hostel assigned to this student account');

    const outDate = new Date(body.outTimePlanned);
    const retDate = new Date(body.returnPlanned);
    if (Number.isNaN(outDate.getTime()) || Number.isNaN(retDate.getTime())) {
      throw new AppError(400, 'Invalid leaving or return date/time');
    }
    if (retDate <= outDate) {
      throw new AppError(400, 'Expected return time must be after leaving time');
    }

    const outpass = await prisma.outpass.create({
      data: {
        passCode: generatePassCode(),
        hostelId,
        studentId: req.user!.id,
        destination: body.destination.trim(),
        reason: body.reason.trim(),
        parentPhone: body.parentPhone?.trim() || null,
        outTimePlanned: outDate,
        returnPlanned: retDate,
        status: 'PENDING',
      },
      include: {
        student: { select: { id: true, fullName: true, email: true, phone: true } },
      },
    });

    await writeAudit({
      hostelId,
      actorId: req.user!.id,
      action: 'OUTPASS_REQUESTED',
      entityType: 'Outpass',
      entityId: outpass.id,
      metadata: { passCode: outpass.passCode, destination: outpass.destination },
      ipAddress: req.ip,
    });

    await notifyHostelAdmins({
      hostelId,
      type: 'OUTPASS_REQUESTED',
      title: `New Outpass Request: ${outpass.passCode}`,
      body: `${req.user!.fullName} requested leave to ${outpass.destination}.`,
    });

    emitToHostelAdmins(hostelId, 'outpass.updated', { id: outpass.id, status: outpass.status });
    res.status(201).json({ outpass });
  } catch (err) {
    next(err);
  }
});

// Warden approves or rejects outpass request
router.post('/:id/decision', requireRole('HOSTEL_ADMIN', 'SUPER_ADMIN'), async (req, res, next) => {
  try {
    const id = getParam(req, 'id');
    const body = parseBody(
      z.object({
        decision: z.enum(['APPROVED', 'REJECTED']),
        wardenNote: z.string().max(400).optional(),
      }),
      req.body
    );

    if (body.decision === 'REJECTED' && !body.wardenNote?.trim()) {
      throw new AppError(400, 'Please provide a reason when rejecting an outpass');
    }

    const existing = await prisma.outpass.findUnique({
      where: { id },
      include: { student: { select: { id: true, fullName: true } } },
    });
    if (!existing) throw new AppError(404, 'Outpass not found');
    assertHostelAccess(req.user!, existing.hostelId);

    if (existing.status !== 'PENDING') {
      throw new AppError(400, `Cannot decide on an outpass that is already ${existing.status}`);
    }

    const updated = await prisma.outpass.update({
      where: { id },
      data: {
        status: body.decision,
        wardenNote: body.wardenNote?.trim() || null,
        decidedById: req.user!.id,
        decidedAt: new Date(),
      },
      include: {
        student: { select: { id: true, fullName: true, email: true, phone: true } },
        decidedBy: { select: { id: true, fullName: true } },
      },
    });

    await writeAudit({
      hostelId: existing.hostelId,
      actorId: req.user!.id,
      action: body.decision === 'APPROVED' ? 'OUTPASS_APPROVED' : 'OUTPASS_REJECTED',
      entityType: 'Outpass',
      entityId: id,
      metadata: { passCode: existing.passCode, wardenNote: body.wardenNote ?? null },
      ipAddress: req.ip,
    });

    await createNotification({
      userId: existing.studentId,
      hostelId: existing.hostelId,
      type: body.decision === 'APPROVED' ? 'OUTPASS_APPROVED' : 'OUTPASS_REJECTED',
      title: `Outpass ${existing.passCode} ${body.decision === 'APPROVED' ? 'Approved' : 'Rejected'}`,
      body:
        body.decision === 'APPROVED'
          ? `Approved for ${existing.destination}. Show pass code ${existing.passCode} at the Main Gate.`
          : `Rejected: ${body.wardenNote?.trim()}`,
    });

    emitToUser(existing.studentId, 'outpass.updated', { id: updated.id, status: updated.status });
    emitToHostelAdmins(existing.hostelId, 'outpass.updated', { id: updated.id, status: updated.status });
    res.json({ outpass: updated });
  } catch (err) {
    next(err);
  }
});

// Main Gate / Security marks student EXIT or ENTRY time (fires instant Warden + Student notifications)
router.post('/:id/gate-log', requireRole('SECURITY', 'HOSTEL_ADMIN', 'SUPER_ADMIN'), async (req, res, next) => {
  try {
    const id = getParam(req, 'id');
    const body = parseBody(
      z.object({
        action: z.enum(['EXIT', 'ENTRY']),
      }),
      req.body
    );

    const existing = await prisma.outpass.findUnique({
      where: { id },
      include: { student: { select: { id: true, fullName: true } } },
    });
    if (!existing) throw new AppError(404, 'Outpass not found');
    assertHostelAccess(req.user!, existing.hostelId);

    const now = new Date();
    let updated;
    if (body.action === 'EXIT') {
      if (existing.status !== 'APPROVED') {
        throw new AppError(400, 'Only APPROVED outpasses can be marked for exit at the Main Gate');
      }
      updated = await prisma.outpass.update({
        where: { id },
        data: { status: 'EXITED', actualExitAt: now, exitMarkedById: req.user!.id },
        include: {
          student: { select: { id: true, fullName: true, email: true, phone: true } },
          exitMarkedBy: { select: { id: true, fullName: true } },
          entryMarkedBy: { select: { id: true, fullName: true } },
        },
      });
    } else {
      if (existing.status !== 'EXITED') {
        throw new AppError(400, 'Student must be marked as EXITED before marking return ENTRY');
      }
      updated = await prisma.outpass.update({
        where: { id },
        data: { status: 'RETURNED', actualEntryAt: now, entryMarkedById: req.user!.id },
        include: {
          student: { select: { id: true, fullName: true, email: true, phone: true } },
          exitMarkedBy: { select: { id: true, fullName: true } },
          entryMarkedBy: { select: { id: true, fullName: true } },
        },
      });
    }

    const timeLabel = now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
    const eventTitle =
      body.action === 'EXIT'
        ? `Gate EXIT: ${existing.student.fullName} left at ${timeLabel}`
        : `Gate ENTRY: ${existing.student.fullName} returned at ${timeLabel}`;
    const eventBody = `Pass ${existing.passCode} • Destination: ${existing.destination} • Logged by ${req.user!.fullName}`;

    await writeAudit({
      hostelId: existing.hostelId,
      actorId: req.user!.id,
      action: body.action === 'EXIT' ? 'GATE_EXIT_LOGGED' : 'GATE_ENTRY_LOGGED',
      entityType: 'Outpass',
      entityId: id,
      metadata: { passCode: existing.passCode, time: now.toISOString() },
      ipAddress: req.ip,
    });

    // Notify Warden immediately
    await notifyHostelAdmins({
      hostelId: existing.hostelId,
      type: body.action === 'EXIT' ? 'GATE_EXIT' : 'GATE_ENTRY',
      title: eventTitle,
      body: eventBody,
    });

    // Notify Student as well
    await createNotification({
      userId: existing.studentId,
      hostelId: existing.hostelId,
      type: body.action === 'EXIT' ? 'GATE_EXIT' : 'GATE_ENTRY',
      title: body.action === 'EXIT' ? `Exit recorded at ${timeLabel}` : `Return entry recorded at ${timeLabel}`,
      body: `Outpass ${existing.passCode} verified at Main Gate.`,
    });

    emitToUser(existing.studentId, 'outpass.updated', { id: updated.id, status: updated.status });
    emitToHostelAdmins(existing.hostelId, 'outpass.updated', { id: updated.id, status: updated.status });

    res.json({ outpass: updated, notificationSent: eventTitle });
  } catch (err) {
    next(err);
  }
});

export default router;
