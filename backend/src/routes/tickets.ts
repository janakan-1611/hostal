import fs from 'node:fs';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import {
  ACTIVE_TRANSITIONS,
  PRIORITIES,
  SLA_HOURS_BY_PRIORITY,
  STAFF_ROLES,
  STATUSES_REQUIRING_REASON,
  TICKET_STATUSES,
  TRIAGE_ROLES,
  type Priority,
  type TicketStatus,
} from '../lib/constants';
import { getPagination, parseBody } from '../lib/validate';
import { AppError } from '../lib/errors';
import { writeAudit } from '../lib/audit';
import { createNotification, notifyHostelAdmins } from '../lib/notify';
import { emitTicketUpdate, emitToHostelAdmins } from '../lib/realtime';
import {
  assertHostelAccess,
  getParam,
  requireAuth,
  requireRole,
  resolveHostelScope,
  type AuthUser,
} from '../middleware/auth';
import { safeResolveUploadPath, uploadAttachment, verifyImageMagicBytes } from '../middleware/upload';

const router = Router();
router.use(requireAuth);

async function generateTicketNumber(hostelCode: string): Promise<string> {
  const year = new Date().getFullYear().toString().slice(-2);
  const count = await prisma.maintenanceTicket.count();
  const seq = String(count + 1).padStart(4, '0');
  const suffix = Math.floor(10 + Math.random() * 89);
  return `HC-${hostelCode}-${year}${seq}${suffix}`;
}

function canReadTicket(user: AuthUser, ticket: { hostelId: string; createdById: string; assignedToId: string | null }) {
  if (user.role === 'SUPER_ADMIN') return true;
  if (!user.hostelId || user.hostelId !== ticket.hostelId) return false;
  if (user.role === 'HOSTEL_ADMIN' || user.role === 'SUPERVISOR' || user.role === 'SECURITY') return true;
  if (user.role === 'TECHNICIAN') return ticket.assignedToId === user.id;
  if (user.role === 'RESIDENT') return ticket.createdById === user.id;
  return false;
}

function canSeeInternalNotes(user: AuthUser): boolean {
  return STAFF_ROLES.includes(user.role);
}

// List tickets with strict RBAC + tenant scoping
router.get('/', async (req, res, next) => {
  try {
    const scopeHostelId = resolveHostelScope(req.user!, req.query.hostelId as string | undefined);
    const { page, limit, skip } = getPagination(req.query as Record<string, unknown>);
    const status = req.query.status as string | undefined;
    const priority = req.query.priority as string | undefined;
    const categoryId = req.query.categoryId as string | undefined;
    const buildingId = req.query.buildingId as string | undefined;
    const assignedToId = req.query.assignedToId as string | undefined;
    const overdue = req.query.overdue === 'true';
    const search = (req.query.search as string | undefined)?.trim();

    const where: Record<string, unknown> = {};
    if (scopeHostelId) where.hostelId = scopeHostelId;

    // Enforce row-level privacy on backend
    if (req.user!.role === 'RESIDENT') {
      where.createdById = req.user!.id;
    } else if (req.user!.role === 'TECHNICIAN' && req.query.scope !== 'all') {
      where.assignedToId = req.user!.id;
    }

    if (status && TICKET_STATUSES.includes(status as TicketStatus)) where.status = status;
    if (priority && PRIORITIES.includes(priority as Priority)) where.priority = priority;
    if (categoryId) where.categoryId = categoryId;
    if (buildingId) where.buildingId = buildingId;
    if (assignedToId && TRIAGE_ROLES.includes(req.user!.role)) where.assignedToId = assignedToId;
    if (overdue) {
      where.slaDueAt = { lt: new Date() };
      where.status = { notIn: ['RESOLVED', 'CLOSED', 'REJECTED', 'DRAFT'] };
    }
    if (search) {
      where.OR = [
        { ticketNumber: { contains: search } },
        { title: { contains: search } },
        { description: { contains: search } },
      ];
    }

    const [items, total] = await Promise.all([
      prisma.maintenanceTicket.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ isEscalated: 'desc' }, { createdAt: 'desc' }],
        include: {
          hostel: { select: { id: true, name: true, code: true, timezone: true } },
          building: { select: { id: true, name: true, code: true } },
          room: { select: { id: true, number: true } },
          asset: { select: { id: true, name: true, assetCode: true } },
          category: { select: { id: true, name: true, slug: true } },
          createdBy: {
            select: {
              id: true,
              fullName: true,
              ...(TRIAGE_ROLES.includes(req.user!.role) ? { email: true, phone: true } : {}),
            },
          },
          assignedTo: { select: { id: true, fullName: true } },
          feedback: { select: { id: true, rating: true, comment: true } },
          _count: {
            select: {
              attachments: true,
              comments: canSeeInternalNotes(req.user!) ? true : { where: { isInternal: false } },
            },
          },
        },
      }),
      prisma.maintenanceTicket.count({ where }),
    ]);

    res.json({
      items,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (err) {
    next(err);
  }
});

// Create ticket
const createTicketSchema = z.object({
  hostelId: z.string().uuid().optional(),
  title: z.string().min(4).max(140),
  description: z.string().min(8).max(3000),
  categoryId: z.string().uuid(),
  roomId: z.string().uuid().optional().nullable(),
  buildingId: z.string().uuid().optional().nullable(),
  assetId: z.string().uuid().optional().nullable(),
  priority: z.enum(PRIORITIES).default('NORMAL'),
  preferredAccessTime: z.string().max(120).optional().nullable(),
  isDraft: z.boolean().optional().default(false),
});

router.post('/', async (req, res, next) => {
  try {
    const body = parseBody(createTicketSchema, req.body);
    const hostelId = resolveHostelScope(req.user!, body.hostelId);
    if (!hostelId) throw new AppError(400, 'Hostel is required to create a ticket');

    const [hostel, category] = await Promise.all([
      prisma.hostel.findUnique({ where: { id: hostelId } }),
      prisma.maintenanceCategory.findUnique({ where: { id: body.categoryId } }),
    ]);
    if (!hostel || !category || category.hostelId !== hostelId) {
      throw new AppError(400, 'Invalid hostel or maintenance category');
    }

    let resolvedRoomId = body.roomId ?? null;
    let resolvedBuildingId = body.buildingId ?? null;

    if (resolvedRoomId) {
      const room = await prisma.room.findUnique({ where: { id: resolvedRoomId } });
      if (!room || room.hostelId !== hostelId) {
        throw new AppError(400, 'Selected room does not belong to this hostel');
      }
      resolvedBuildingId = room.buildingId;
    } else if (req.user!.role === 'RESIDENT') {
      const prof = await prisma.residentProfile.findUnique({
        where: { userId: req.user!.id },
        include: { allocations: { where: { isActive: true }, take: 1, include: { room: true } } },
      });
      if (prof?.allocations[0]) {
        resolvedRoomId = prof.allocations[0].roomId;
        resolvedBuildingId = prof.allocations[0].room.buildingId;
      }
    }

    if (body.assetId) {
      const asset = await prisma.asset.findUnique({ where: { id: body.assetId } });
      if (!asset || asset.hostelId !== hostelId) {
        throw new AppError(400, 'Selected asset does not belong to this hostel');
      }
    }

    const status: TicketStatus = body.isDraft ? 'DRAFT' : 'SUBMITTED';
    const isEmergency = body.priority === 'EMERGENCY';
    const slaHours = SLA_HOURS_BY_PRIORITY[body.priority];
    const slaDueAt = new Date(Date.now() + slaHours * 60 * 60 * 1000);
    const ticketNumber = await generateTicketNumber(hostel.code);

    const ticket = await prisma.$transaction(async (tx) => {
      const t = await tx.maintenanceTicket.create({
        data: {
          ticketNumber,
          hostelId,
          buildingId: resolvedBuildingId,
          roomId: resolvedRoomId,
          assetId: body.assetId ?? null,
          categoryId: category.id,
          createdById: req.user!.id,
          title: body.title.trim(),
          description: body.description.trim(),
          priority: body.priority,
          status,
          preferredAccessTime: body.preferredAccessTime?.trim() || null,
          slaDueAt: body.isDraft ? null : slaDueAt,
          isEscalated: isEmergency && !body.isDraft,
          escalatedAt: isEmergency && !body.isDraft ? new Date() : null,
        },
        include: {
          hostel: { select: { id: true, name: true, code: true, timezone: true } },
          building: { select: { id: true, name: true, code: true } },
          room: { select: { id: true, number: true } },
          category: { select: { id: true, name: true } },
          createdBy: { select: { id: true, fullName: true } },
        },
      });

      await tx.ticketStatusHistory.create({
        data: {
          ticketId: t.id,
          changedById: req.user!.id,
          fromStatus: null,
          toStatus: status,
          reason: body.isDraft ? 'Saved as draft' : 'Ticket submitted',
        },
      });

      return t;
    });

    await writeAudit({
      hostelId,
      actorId: req.user!.id,
      action: isEmergency ? 'TICKET_EMERGENCY_CREATED' : 'TICKET_CREATED',
      entityType: 'MaintenanceTicket',
      entityId: ticket.id,
      metadata: { ticketNumber: ticket.ticketNumber, priority: ticket.priority, status: ticket.status },
      ipAddress: req.ip,
    });

    if (!body.isDraft) {
      await notifyHostelAdmins({
        hostelId,
        ticketId: ticket.id,
        type: isEmergency ? 'EMERGENCY_TICKET' : 'TICKET_CREATED',
        title: isEmergency ? `EMERGENCY: ${ticket.title}` : `New Ticket ${ticket.ticketNumber}`,
        body: `${req.user!.fullName} reported: ${ticket.title}${ticket.room ? ` (Room ${ticket.room.number})` : ''}`,
        isEmergency,
      });
      emitToHostelAdmins(hostelId, 'ticket.created', {
        id: ticket.id,
        ticketNumber: ticket.ticketNumber,
        priority: ticket.priority,
        title: ticket.title,
        status: ticket.status,
      });
    }

    res.status(201).json({ ticket });
  } catch (err) {
    next(err);
  }
});

// Ticket detail (with strict IDOR & internal-notes enforcement)
router.get('/:id', async (req, res, next) => {
  try {
    const id = getParam(req, 'id');
    const ticket = await prisma.maintenanceTicket.findUnique({
      where: { id },
      include: {
        hostel: { select: { id: true, name: true, code: true, timezone: true, reopenWindowDays: true } },
        building: { select: { id: true, name: true, code: true, block: true } },
        room: { select: { id: true, number: true, floor: { select: { label: true } } } },
        asset: { select: { id: true, name: true, assetCode: true, serialNumber: true } },
        category: { select: { id: true, name: true, slug: true } },
        createdBy: {
          select: {
            id: true,
            fullName: true,
            ...(TRIAGE_ROLES.includes(req.user!.role) ? { email: true, phone: true } : {}),
          },
        },
        assignedTo: { select: { id: true, fullName: true, staffProfile: { select: { specialty: true } } } },
        attachments: { orderBy: { createdAt: 'asc' } },
        comments: {
          // NEVER return internal staff notes to residents or security
          where: canSeeInternalNotes(req.user!) ? undefined : { isInternal: false },
          orderBy: { createdAt: 'asc' },
          include: { author: { select: { id: true, fullName: true, role: true } } },
        },
        statusHistory: {
          orderBy: { createdAt: 'asc' },
          include: { changedBy: { select: { id: true, fullName: true, role: true } } },
        },
        assignments: {
          orderBy: { createdAt: 'desc' },
          include: {
            technician: { select: { id: true, fullName: true } },
            assignedBy: { select: { id: true, fullName: true } },
          },
        },
        partsUsed: {
          include: {
            item: { select: { id: true, name: true, sku: true, unit: true } },
            usedBy: { select: { id: true, fullName: true } },
          },
        },
        feedback: true,
      },
    });

    if (!ticket) throw new AppError(404, 'Ticket not found');
    if (!canReadTicket(req.user!, ticket)) {
      throw new AppError(403, 'You do not have permission to view this ticket', 'FORBIDDEN');
    }

    res.json({ ticket });
  } catch (err) {
    next(err);
  }
});

// Update permitted fields
const patchTicketSchema = z.object({
  title: z.string().min(4).max(140).optional(),
  description: z.string().min(8).max(3000).optional(),
  priority: z.enum(PRIORITIES).optional(),
  preferredAccessTime: z.string().max(120).optional().nullable(),
  labourMinutes: z.coerce.number().int().min(0).max(10000).optional(),
  resolutionNotes: z.string().max(2000).optional().nullable(),
  isEscalated: z.boolean().optional(),
});

router.patch('/:id', async (req, res, next) => {
  try {
    const id = getParam(req, 'id');
    const body = parseBody(patchTicketSchema, req.body);
    const ticket = await prisma.maintenanceTicket.findUnique({ where: { id } });
    if (!ticket) throw new AppError(404, 'Ticket not found');
    if (!canReadTicket(req.user!, ticket)) throw new AppError(403, 'Forbidden');

    const data: Record<string, unknown> = {};
    if (req.user!.role === 'RESIDENT') {
      if (!['DRAFT', 'SUBMITTED'].includes(ticket.status)) {
        throw new AppError(400, 'Residents can only edit tickets while Draft or Submitted');
      }
      if (body.title !== undefined) data.title = body.title.trim();
      if (body.description !== undefined) data.description = body.description.trim();
      if (body.preferredAccessTime !== undefined) data.preferredAccessTime = body.preferredAccessTime;
    } else if (req.user!.role === 'TECHNICIAN') {
      if (body.labourMinutes !== undefined) data.labourMinutes = body.labourMinutes;
      if (body.resolutionNotes !== undefined) data.resolutionNotes = body.resolutionNotes;
    } else if (TRIAGE_ROLES.includes(req.user!.role)) {
      if (body.title !== undefined) data.title = body.title.trim();
      if (body.description !== undefined) data.description = body.description.trim();
      if (body.priority !== undefined) {
        data.priority = body.priority;
        data.slaDueAt = new Date(
          ticket.createdAt.getTime() + SLA_HOURS_BY_PRIORITY[body.priority] * 60 * 60 * 1000
        );
      }
      if (body.preferredAccessTime !== undefined) data.preferredAccessTime = body.preferredAccessTime;
      if (body.labourMinutes !== undefined) data.labourMinutes = body.labourMinutes;
      if (body.resolutionNotes !== undefined) data.resolutionNotes = body.resolutionNotes;
      if (body.isEscalated !== undefined) {
        data.isEscalated = body.isEscalated;
        if (body.isEscalated) data.escalatedAt = new Date();
      }
    } else {
      throw new AppError(403, 'Insufficient permissions to edit tickets');
    }

    const updated = await prisma.maintenanceTicket.update({ where: { id }, data });
    emitTicketUpdate(updated, 'ticket.updated', { id: updated.id, status: updated.status, priority: updated.priority });
    res.json({ ticket: updated });
  } catch (err) {
    next(err);
  }
});

// Assign technician (admin/supervisor only)
router.post('/:id/assign', requireRole(...TRIAGE_ROLES), async (req, res, next) => {
  try {
    const id = getParam(req, 'id');
    const body = parseBody(
      z.object({
        technicianId: z.string().uuid(),
        reason: z.string().max(400).optional(),
      }),
      req.body
    );

    const [ticket, technician] = await Promise.all([
      prisma.maintenanceTicket.findUnique({ where: { id } }),
      prisma.user.findUnique({ where: { id: body.technicianId } }),
    ]);
    if (!ticket) throw new AppError(404, 'Ticket not found');
    assertHostelAccess(req.user!, ticket.hostelId);

    if (!technician || !technician.isActive || technician.role !== 'TECHNICIAN') {
      throw new AppError(400, 'Selected user is not an active technician');
    }
    if (technician.hostelId !== ticket.hostelId) {
      throw new AppError(400, 'Technician must belong to the same hostel');
    }

    const nextStatus: TicketStatus = ['SUBMITTED', 'UNDER_REVIEW', 'REOPENED'].includes(ticket.status)
      ? 'ASSIGNED'
      : (ticket.status as TicketStatus);

    const updated = await prisma.$transaction(async (tx) => {
      if (ticket.assignedToId && ticket.assignedToId !== technician.id) {
        await tx.ticketAssignment.updateMany({
          where: { ticketId: id, status: { in: ['ASSIGNED', 'ACCEPTED'] } },
          data: { status: 'REASSIGNED' },
        });
      }

      await tx.ticketAssignment.create({
        data: {
          ticketId: id,
          technicianId: technician.id,
          assignedById: req.user!.id,
          status: 'ASSIGNED',
          reason: body.reason?.trim() || null,
        },
      });

      const t = await tx.maintenanceTicket.update({
        where: { id },
        data: {
          assignedToId: technician.id,
          status: nextStatus,
          firstRespondedAt: ticket.firstRespondedAt ?? new Date(),
        },
        include: { assignedTo: { select: { id: true, fullName: true } } },
      });

      if (nextStatus !== ticket.status) {
        await tx.ticketStatusHistory.create({
          data: {
            ticketId: id,
            changedById: req.user!.id,
            fromStatus: ticket.status,
            toStatus: nextStatus,
            reason: body.reason?.trim() || `Assigned to ${technician.fullName}`,
          },
        });
      }

      return t;
    });

    await writeAudit({
      hostelId: ticket.hostelId,
      actorId: req.user!.id,
      action: 'TICKET_ASSIGNED',
      entityType: 'MaintenanceTicket',
      entityId: id,
      metadata: { technicianId: technician.id, technicianName: technician.fullName },
      ipAddress: req.ip,
    });

    await createNotification({
      userId: technician.id,
      hostelId: ticket.hostelId,
      ticketId: id,
      type: 'TICKET_ASSIGNED',
      title: `Job Assigned: ${ticket.ticketNumber}`,
      body: ticket.title,
      isEmergency: ticket.priority === 'EMERGENCY',
    });

    await createNotification({
      userId: ticket.createdById,
      hostelId: ticket.hostelId,
      ticketId: id,
      type: 'TICKET_UPDATED',
      title: `Technician assigned to ${ticket.ticketNumber}`,
      body: `${technician.fullName} has been assigned to your request.`,
    });

    emitTicketUpdate(updated, 'ticket.assigned', {
      id: updated.id,
      assignedToId: technician.id,
      status: updated.status,
    });

    res.json({ ticket: updated });
  } catch (err) {
    next(err);
  }
});

// Technician accept / decline assignment
router.post('/:id/assignment-response', requireRole('TECHNICIAN'), async (req, res, next) => {
  try {
    const id = getParam(req, 'id');
    const body = parseBody(
      z.object({
        action: z.enum(['ACCEPT', 'DECLINE']),
        reason: z.string().max(400).optional(),
      }),
      req.body
    );

    if (body.action === 'DECLINE' && !body.reason?.trim()) {
      throw new AppError(400, 'Please provide a reason when declining an assignment');
    }

    const ticket = await prisma.maintenanceTicket.findUnique({ where: { id } });
    if (!ticket) throw new AppError(404, 'Ticket not found');
    if (ticket.assignedToId !== req.user!.id) {
      throw new AppError(403, 'You are not assigned to this ticket');
    }

    const updated = await prisma.$transaction(async (tx) => {
      await tx.ticketAssignment.updateMany({
        where: { ticketId: id, technicianId: req.user!.id, status: 'ASSIGNED' },
        data: {
          status: body.action === 'ACCEPT' ? 'ACCEPTED' : 'DECLINED',
          reason: body.reason?.trim() || null,
          respondedAt: new Date(),
        },
      });

      if (body.action === 'DECLINE') {
        const t = await tx.maintenanceTicket.update({
          where: { id },
          data: { assignedToId: null, status: 'UNDER_REVIEW' },
        });
        await tx.ticketStatusHistory.create({
          data: {
            ticketId: id,
            changedById: req.user!.id,
            fromStatus: ticket.status,
            toStatus: 'UNDER_REVIEW',
            reason: `Technician declined: ${body.reason!.trim()}`,
          },
        });
        return t;
      }

      return ticket;
    });

    if (body.action === 'DECLINE') {
      await notifyHostelAdmins({
        hostelId: ticket.hostelId,
        ticketId: id,
        type: 'ASSIGNMENT_DECLINED',
        title: `Assignment Declined: ${ticket.ticketNumber}`,
        body: `${req.user!.fullName} declined: ${body.reason}`,
      });
    }

    emitTicketUpdate(updated, 'ticket.updated', { id: updated.id, status: updated.status });
    res.json({ ticket: updated });
  } catch (err) {
    next(err);
  }
});

// Status transition with strict server-side state machine
router.post('/:id/status', async (req, res, next) => {
  try {
    const id = getParam(req, 'id');
    const body = parseBody(
      z.object({
        status: z.enum(TICKET_STATUSES),
        reason: z.string().max(600).optional(),
        resolutionNotes: z.string().max(2000).optional(),
        labourMinutes: z.coerce.number().int().min(0).max(10000).optional(),
      }),
      req.body
    );

    const ticket = await prisma.maintenanceTicket.findUnique({
      where: { id },
      include: { hostel: true },
    });
    if (!ticket) throw new AppError(404, 'Ticket not found');
    if (!canReadTicket(req.user!, ticket)) throw new AppError(403, 'Forbidden');

    const currentStatus = ticket.status as TicketStatus;
    const nextStatus = body.status;

    if (currentStatus === nextStatus) {
      throw new AppError(400, `Ticket is already in ${nextStatus} status`);
    }

    const allowedNext = ACTIVE_TRANSITIONS[currentStatus] ?? [];
    if (!allowedNext.includes(nextStatus)) {
      throw new AppError(400, `Invalid status transition from ${currentStatus} to ${nextStatus}`);
    }

    // Role-specific transition rules
    if (req.user!.role === 'SECURITY') {
      throw new AppError(403, 'Security role cannot change ticket status');
    }
    if (req.user!.role === 'RESIDENT') {
      const residentAllowed =
        (currentStatus === 'DRAFT' && nextStatus === 'SUBMITTED') ||
        (currentStatus === 'RESOLVED' && (nextStatus === 'CLOSED' || nextStatus === 'REOPENED')) ||
        (currentStatus === 'CLOSED' && nextStatus === 'REOPENED');
      if (!residentAllowed) {
        throw new AppError(403, 'Residents can only submit drafts, confirm resolution, or reopen within the reopen window');
      }
      if (nextStatus === 'REOPENED' && ticket.resolvedAt) {
        const deadline = ticket.resolvedAt.getTime() + ticket.hostel.reopenWindowDays * 24 * 60 * 60 * 1000;
        if (Date.now() > deadline) {
          throw new AppError(
            400,
            `Reopen window of ${ticket.hostel.reopenWindowDays} days has expired. Please submit a new ticket.`
          );
        }
      }
    }
    if (req.user!.role === 'TECHNICIAN') {
      const techAllowed = ['IN_PROGRESS', 'WAITING_FOR_PARTS', 'WAITING_FOR_RESIDENT', 'RESOLVED'];
      if (!techAllowed.includes(nextStatus)) {
        throw new AppError(403, 'Technicians can only move assigned jobs to In Progress, Waiting, or Resolved');
      }
    }

    if (STATUSES_REQUIRING_REASON.includes(nextStatus) && !body.reason?.trim()) {
      throw new AppError(400, `A reason is required when moving a ticket to ${nextStatus}`);
    }

    const updateData: Record<string, unknown> = { status: nextStatus };
    if (nextStatus === 'SUBMITTED' && !ticket.slaDueAt) {
      updateData.slaDueAt = new Date(
        Date.now() + SLA_HOURS_BY_PRIORITY[ticket.priority as Priority] * 60 * 60 * 1000
      );
      if (ticket.priority === 'EMERGENCY') {
        updateData.isEscalated = true;
        updateData.escalatedAt = new Date();
      }
    }
    if (nextStatus === 'IN_PROGRESS' && !ticket.firstRespondedAt) {
      updateData.firstRespondedAt = new Date();
    }
    if (nextStatus === 'RESOLVED') {
      updateData.resolvedAt = new Date();
      if (body.resolutionNotes !== undefined) updateData.resolutionNotes = body.resolutionNotes.trim();
      if (body.labourMinutes !== undefined) updateData.labourMinutes = body.labourMinutes;
    }
    if (nextStatus === 'CLOSED') {
      updateData.closedAt = new Date();
    }

    const updated = await prisma.$transaction(async (tx) => {
      const t = await tx.maintenanceTicket.update({ where: { id }, data: updateData });
      await tx.ticketStatusHistory.create({
        data: {
          ticketId: id,
          changedById: req.user!.id,
          fromStatus: currentStatus,
          toStatus: nextStatus,
          reason: body.reason?.trim() || null,
        },
      });
      if (nextStatus === 'RESOLVED' && ticket.assignedToId) {
        await tx.ticketAssignment.updateMany({
          where: { ticketId: id, technicianId: ticket.assignedToId, status: { in: ['ASSIGNED', 'ACCEPTED'] } },
          data: { status: 'COMPLETED', respondedAt: new Date() },
        });
      }
      if (nextStatus === 'RESOLVED' && ticket.assetId) {
        await tx.assetServiceRecord.create({
          data: {
            assetId: ticket.assetId,
            ticketId: ticket.id,
            technicianId: ticket.assignedToId ?? req.user!.id,
            summary: body.resolutionNotes?.trim() || `Ticket ${ticket.ticketNumber} resolved`,
          },
        });
      }
      return t;
    });

    await writeAudit({
      hostelId: ticket.hostelId,
      actorId: req.user!.id,
      action: 'TICKET_STATUS_CHANGED',
      entityType: 'MaintenanceTicket',
      entityId: id,
      metadata: { from: currentStatus, to: nextStatus, reason: body.reason ?? null },
      ipAddress: req.ip,
    });

    if (req.user!.id !== ticket.createdById) {
      await createNotification({
        userId: ticket.createdById,
        hostelId: ticket.hostelId,
        ticketId: id,
        type: 'TICKET_STATUS',
        title: `${ticket.ticketNumber} is now ${nextStatus.replaceAll('_', ' ')}`,
        body: body.reason?.trim() || ticket.title,
      });
    }

    emitTicketUpdate(updated, 'ticket.updated', { id: updated.id, status: updated.status });
    res.json({ ticket: updated });
  } catch (err) {
    next(err);
  }
});

// Comments & Internal Notes
router.post('/:id/comments', async (req, res, next) => {
  try {
    const id = getParam(req, 'id');
    const body = parseBody(
      z.object({
        body: z.string().min(1).max(2000),
        isInternal: z.boolean().optional().default(false),
      }),
      req.body
    );

    const ticket = await prisma.maintenanceTicket.findUnique({ where: { id } });
    if (!ticket) throw new AppError(404, 'Ticket not found');
    if (!canReadTicket(req.user!, ticket)) throw new AppError(403, 'Forbidden');

    if (body.isInternal && !canSeeInternalNotes(req.user!)) {
      throw new AppError(403, 'Residents cannot post internal staff notes');
    }

    const comment = await prisma.ticketComment.create({
      data: {
        ticketId: id,
        authorId: req.user!.id,
        body: body.body.trim(),
        isInternal: body.isInternal,
      },
      include: { author: { select: { id: true, fullName: true, role: true } } },
    });

    if (!body.isInternal) {
      if (req.user!.id !== ticket.createdById) {
        await createNotification({
          userId: ticket.createdById,
          hostelId: ticket.hostelId,
          ticketId: id,
          type: 'TICKET_COMMENT',
          title: `New reply on ${ticket.ticketNumber}`,
          body: `${req.user!.fullName}: ${body.body.slice(0, 100)}`,
        });
      }
      emitTicketUpdate(ticket, 'ticket.comment.created', {
        ticketId: id,
        commentId: comment.id,
        isInternal: false,
      });
    } else {
      emitToHostelAdmins(ticket.hostelId, 'ticket.comment.created', {
        ticketId: id,
        commentId: comment.id,
        isInternal: true,
      });
    }

    res.status(201).json({ comment });
  } catch (err) {
    next(err);
  }
});

// Upload image attachments (validated type, size, magic bytes, random name)
router.post('/:id/attachments', uploadAttachment.array('files', 5), async (req, res, next) => {
  try {
    const id = getParam(req, 'id');
    const kind = ['ISSUE', 'BEFORE', 'AFTER', 'EVIDENCE'].includes(String(req.body?.kind))
      ? String(req.body.kind)
      : 'ISSUE';

    const ticket = await prisma.maintenanceTicket.findUnique({ where: { id } });
    if (!ticket) throw new AppError(404, 'Ticket not found');
    if (!canReadTicket(req.user!, ticket)) throw new AppError(403, 'Forbidden');

    const files = (req.files as Express.Multer.File[]) ?? [];
    if (!files.length) throw new AppError(400, 'Please select at least one image file');

    const saved = [];
    for (const f of files) {
      const valid = verifyImageMagicBytes(f.path, f.mimetype);
      if (!valid) {
        try {
          fs.unlinkSync(f.path);
        } catch {
          // ignore
        }
        throw new AppError(400, `File "${f.originalname}" failed image content verification`, 'INVALID_UPLOAD');
      }
      const record = await prisma.ticketAttachment.create({
        data: {
          ticketId: id,
          uploadedById: req.user!.id,
          kind,
          originalName: f.originalname.slice(0, 150),
          storedName: f.filename,
          mimeType: f.mimetype,
          sizeBytes: f.size,
        },
      });
      saved.push(record);
    }

    emitTicketUpdate(ticket, 'ticket.updated', { id: ticket.id, attachmentAdded: true });
    res.status(201).json({ attachments: saved });
  } catch (err) {
    next(err);
  }
});

// Authorized attachment download (never served directly as public static files)
router.get('/:id/attachments/:attachmentId', async (req, res, next) => {
  try {
    const id = getParam(req, 'id');
    const attachmentId = getParam(req, 'attachmentId');
    const ticket = await prisma.maintenanceTicket.findUnique({ where: { id } });
    if (!ticket) throw new AppError(404, 'Ticket not found');
    if (!canReadTicket(req.user!, ticket)) throw new AppError(403, 'Forbidden');

    const att = await prisma.ticketAttachment.findFirst({ where: { id: attachmentId, ticketId: id } });
    if (!att) throw new AppError(404, 'Attachment not found');

    const filePath = safeResolveUploadPath(att.storedName);
    if (!fs.existsSync(filePath)) throw new AppError(404, 'File not found on storage');

    res.setHeader('Content-Type', att.mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.sendFile(filePath);
  } catch (err) {
    next(err);
  }
});

// Use inventory parts on a work order (atomic transaction)
router.post('/:id/parts', requireRole(...STAFF_ROLES), async (req, res, next) => {
  try {
    const id = getParam(req, 'id');
    const body = parseBody(
      z.object({
        itemId: z.string().uuid(),
        quantity: z.coerce.number().int().positive().max(500),
      }),
      req.body
    );

    const ticket = await prisma.maintenanceTicket.findUnique({ where: { id } });
    if (!ticket) throw new AppError(404, 'Ticket not found');
    if (!canReadTicket(req.user!, ticket)) throw new AppError(403, 'Forbidden');

    const result = await prisma.$transaction(async (tx) => {
      const item = await tx.inventoryItem.findUnique({ where: { id: body.itemId } });
      if (!item || item.hostelId !== ticket.hostelId) {
        throw new AppError(404, 'Inventory item not found in this hostel');
      }
      if (item.quantityOnHand < body.quantity) {
        throw new AppError(
          400,
          `Insufficient stock for ${item.name}. Available: ${item.quantityOnHand} ${item.unit}`
        );
      }

      const updatedItem = await tx.inventoryItem.update({
        where: { id: item.id },
        data: { quantityOnHand: { decrement: body.quantity } },
      });

      const part = await tx.workOrderPart.create({
        data: {
          ticketId: id,
          itemId: item.id,
          usedById: req.user!.id,
          quantity: body.quantity,
          unitCost: item.unitCost,
        },
        include: { item: { select: { id: true, name: true, sku: true, unit: true } } },
      });

      await tx.stockMovement.create({
        data: {
          hostelId: ticket.hostelId,
          itemId: item.id,
          performedById: req.user!.id,
          ticketId: id,
          type: 'WORK_ORDER',
          quantity: -body.quantity,
          note: `Used on ticket ${ticket.ticketNumber}`,
        },
      });

      return { part, updatedItem };
    });

    if (result.updatedItem.quantityOnHand <= result.updatedItem.minStockLevel) {
      await notifyHostelAdmins({
        hostelId: ticket.hostelId,
        type: 'LOW_STOCK',
        title: `Low Stock Alert: ${result.updatedItem.name}`,
        body: `Only ${result.updatedItem.quantityOnHand} ${result.updatedItem.unit} left (min: ${result.updatedItem.minStockLevel}).`,
      });
    }

    await writeAudit({
      hostelId: ticket.hostelId,
      actorId: req.user!.id,
      action: 'INVENTORY_USED_ON_TICKET',
      entityType: 'WorkOrderPart',
      entityId: result.part.id,
      metadata: { ticketNumber: ticket.ticketNumber, itemId: body.itemId, quantity: body.quantity },
      ipAddress: req.ip,
    });

    res.status(201).json({ part: result.part, remainingStock: result.updatedItem.quantityOnHand });
  } catch (err) {
    next(err);
  }
});

// Resident feedback & satisfaction rating
router.post('/:id/feedback', async (req, res, next) => {
  try {
    const id = getParam(req, 'id');
    const body = parseBody(
      z.object({
        rating: z.coerce.number().int().min(1).max(5),
        comment: z.string().max(1000).optional(),
      }),
      req.body
    );

    const ticket = await prisma.maintenanceTicket.findUnique({ where: { id } });
    if (!ticket) throw new AppError(404, 'Ticket not found');
    if (ticket.createdById !== req.user!.id && req.user!.role !== 'SUPER_ADMIN') {
      throw new AppError(403, 'Only the resident who raised this ticket can submit feedback');
    }
    if (!['RESOLVED', 'CLOSED'].includes(ticket.status)) {
      throw new AppError(400, 'Feedback can only be submitted after a ticket is resolved');
    }

    const feedback = await prisma.feedback.upsert({
      where: { ticketId: id },
      create: {
        ticketId: id,
        residentId: req.user!.id,
        hostelId: ticket.hostelId,
        rating: body.rating,
        comment: body.comment?.trim() || null,
      },
      update: {
        rating: body.rating,
        comment: body.comment?.trim() || null,
      },
    });

    // Auto-close if resident confirms & rates a resolved ticket
    if (ticket.status === 'RESOLVED') {
      await prisma.$transaction([
        prisma.maintenanceTicket.update({
          where: { id },
          data: { status: 'CLOSED', closedAt: new Date() },
        }),
        prisma.ticketStatusHistory.create({
          data: {
            ticketId: id,
            changedById: req.user!.id,
            fromStatus: 'RESOLVED',
            toStatus: 'CLOSED',
            reason: `Resident rated service ${body.rating}/5 and confirmed closure`,
          },
        }),
      ]);
    }

    res.status(201).json({ feedback });
  } catch (err) {
    next(err);
  }
});

// Bulk assign tickets
router.post('/bulk-assign', requireRole(...TRIAGE_ROLES), async (req, res, next) => {
  try {
    const body = parseBody(
      z.object({
        ticketIds: z.array(z.string().uuid()).min(1).max(50),
        technicianId: z.string().uuid(),
        reason: z.string().max(300).optional(),
      }),
      req.body
    );

    const technician = await prisma.user.findUnique({ where: { id: body.technicianId } });
    if (!technician || technician.role !== 'TECHNICIAN' || !technician.isActive) {
      throw new AppError(400, 'Invalid active technician');
    }

    const tickets = await prisma.maintenanceTicket.findMany({
      where: { id: { in: body.ticketIds } },
    });

    for (const t of tickets) {
      assertHostelAccess(req.user!, t.hostelId);
      if (t.hostelId !== technician.hostelId) {
        throw new AppError(400, 'All tickets must belong to the technician’s hostel');
      }
    }

    await prisma.$transaction(async (tx) => {
      for (const t of tickets) {
        const nextStatus = ['SUBMITTED', 'UNDER_REVIEW', 'REOPENED'].includes(t.status) ? 'ASSIGNED' : t.status;
        await tx.maintenanceTicket.update({
          where: { id: t.id },
          data: { assignedToId: technician.id, status: nextStatus },
        });
        await tx.ticketAssignment.create({
          data: {
            ticketId: t.id,
            technicianId: technician.id,
            assignedById: req.user!.id,
            status: 'ASSIGNED',
            reason: body.reason || 'Bulk assignment',
          },
        });
        if (nextStatus !== t.status) {
          await tx.ticketStatusHistory.create({
            data: {
              ticketId: t.id,
              changedById: req.user!.id,
              fromStatus: t.status,
              toStatus: nextStatus,
              reason: `Bulk assigned to ${technician.fullName}`,
            },
          });
        }
      }
    });

    res.json({ assignedCount: tickets.length });
  } catch (err) {
    next(err);
  }
});

export default router;
