import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { ROLES, ADMIN_ROLES, TRIAGE_ROLES } from '../lib/constants';
import { hashPassword } from '../lib/security';
import { getPagination, parseBody } from '../lib/validate';
import { AppError } from '../lib/errors';
import { writeAudit } from '../lib/audit';
import { assertHostelAccess, getParam, requireAuth, requireRole, resolveHostelScope } from '../middleware/auth';

const router = Router();
router.use(requireAuth);

// List users (admin/supervisor scoped to hostel)
router.get('/', requireRole(...TRIAGE_ROLES), async (req, res, next) => {
  try {
    const scopeHostelId = resolveHostelScope(req.user!, req.query.hostelId as string | undefined);
    const roleFilter = req.query.role as string | undefined;
    const search = (req.query.search as string | undefined)?.trim();
    const activeParam = req.query.isActive as string | undefined;
    const { page, limit, skip } = getPagination(req.query as Record<string, unknown>);

    const where: Record<string, unknown> = {};
    if (scopeHostelId) where.hostelId = scopeHostelId;
    if (roleFilter && ROLES.includes(roleFilter as (typeof ROLES)[number])) {
      where.role = roleFilter;
    }
    if (activeParam === 'true') where.isActive = true;
    if (activeParam === 'false') where.isActive = false;
    if (search) {
      where.OR = [
        { fullName: { contains: search } },
        { email: { contains: search } },
        { phone: { contains: search } },
      ];
    }

    const [items, total] = await Promise.all([
      prisma.user.findMany({
        where,
        skip,
        take: limit,
        orderBy: [{ role: 'asc' }, { fullName: 'asc' }],
        select: {
          id: true,
          email: true,
          fullName: true,
          phone: true,
          role: true,
          hostelId: true,
          isActive: true,
          mustChangePassword: true,
          lastLoginAt: true,
          createdAt: true,
          hostel: { select: { id: true, name: true, code: true } },
          residentProfile: {
            select: {
              id: true,
              studentId: true,
              status: true,
              allocations: {
                where: { isActive: true },
                take: 1,
                select: {
                  room: {
                    select: {
                      id: true,
                      number: true,
                      building: { select: { name: true, code: true } },
                    },
                  },
                  bed: { select: { id: true, label: true } },
                },
              },
            },
          },
          staffProfile: {
            select: {
              id: true,
              staffCode: true,
              specialty: true,
              shiftStart: true,
              shiftEnd: true,
              isAvailable: true,
              maxActiveJobs: true,
            },
          },
          _count: {
            select: {
              assignedTickets: {
                where: {
                  status: { in: ['ASSIGNED', 'IN_PROGRESS', 'WAITING_FOR_PARTS', 'REOPENED'] },
                },
              },
            },
          },
        },
      }),
      prisma.user.count({ where }),
    ]);

    res.json({
      items,
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (err) {
    next(err);
  }
});

// Staff / technician directory with active workload
router.get('/technicians', requireRole(...TRIAGE_ROLES), async (req, res, next) => {
  try {
    const scopeHostelId = resolveHostelScope(req.user!, req.query.hostelId as string | undefined);
    const where: Record<string, unknown> = {
      role: 'TECHNICIAN',
      isActive: true,
    };
    if (scopeHostelId) where.hostelId = scopeHostelId;

    const technicians = await prisma.user.findMany({
      where,
      orderBy: { fullName: 'asc' },
      select: {
        id: true,
        fullName: true,
        email: true,
        phone: true,
        hostelId: true,
        staffProfile: true,
        _count: {
          select: {
            assignedTickets: {
              where: { status: { in: ['ASSIGNED', 'IN_PROGRESS', 'WAITING_FOR_PARTS', 'REOPENED'] } },
            },
          },
        },
      },
    });

    res.json({ items: technicians });
  } catch (err) {
    next(err);
  }
});

const createUserSchema = z.object({
  email: z.string().email(),
  fullName: z.string().min(2).max(120),
  phone: z.string().max(30).optional().nullable(),
  password: z.string().min(8),
  role: z.enum(ROLES),
  hostelId: z.string().uuid().optional().nullable(),
  studentId: z.string().max(40).optional(),
  staffCode: z.string().max(40).optional(),
  specialty: z.string().max(80).optional(),
  shiftStart: z.string().max(10).optional(),
  shiftEnd: z.string().max(10).optional(),
});

router.post('/', requireRole(...ADMIN_ROLES), async (req, res, next) => {
  try {
    const body = parseBody(createUserSchema, req.body);

    // Only Super Admin can create Super Admin or assign cross-hostel users
    if (body.role === 'SUPER_ADMIN' && req.user!.role !== 'SUPER_ADMIN') {
      throw new AppError(403, 'Only Super Admin can create a Super Admin account', 'FORBIDDEN');
    }

    const effectiveHostelId =
      body.role === 'SUPER_ADMIN'
        ? null
        : req.user!.role === 'SUPER_ADMIN'
        ? body.hostelId ?? null
        : req.user!.hostelId;

    if (body.role !== 'SUPER_ADMIN' && !effectiveHostelId) {
      throw new AppError(400, 'Hostel is required for non-Super-Admin accounts', 'HOSTEL_REQUIRED');
    }

    const passwordHash = await hashPassword(body.password);

    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email: body.email.trim().toLowerCase(),
          fullName: body.fullName.trim(),
          phone: body.phone?.trim() || null,
          passwordHash,
          role: body.role,
          hostelId: effectiveHostelId,
          mustChangePassword: true,
        },
        select: {
          id: true,
          email: true,
          fullName: true,
          phone: true,
          role: true,
          hostelId: true,
          isActive: true,
          mustChangePassword: true,
          createdAt: true,
        },
      });

      if (body.role === 'RESIDENT' && effectiveHostelId) {
        await tx.residentProfile.create({
          data: {
            userId: user.id,
            hostelId: effectiveHostelId,
            studentId: body.studentId?.trim() || `STU-${Date.now().toString().slice(-6)}`,
          },
        });
      }

      if (['TECHNICIAN', 'SUPERVISOR'].includes(body.role) && effectiveHostelId) {
        await tx.staffProfile.create({
          data: {
            userId: user.id,
            hostelId: effectiveHostelId,
            staffCode: body.staffCode?.trim() || `STF-${Date.now().toString().slice(-6)}`,
            specialty: body.specialty?.trim() || 'General',
            shiftStart: body.shiftStart || '09:00',
            shiftEnd: body.shiftEnd || '18:00',
          },
        });
      }

      await tx.notificationPreference.create({
        data: { userId: user.id },
      });

      return user;
    });

    await writeAudit({
      hostelId: effectiveHostelId,
      actorId: req.user!.id,
      action: 'USER_CREATED',
      entityType: 'User',
      entityId: created.id,
      metadata: { email: created.email, role: created.role },
      ipAddress: req.ip,
    });

    res.status(201).json({ user: created });
  } catch (err) {
    next(err);
  }
});

const patchUserSchema = z.object({
  fullName: z.string().min(2).max(120).optional(),
  phone: z.string().max(30).optional().nullable(),
  role: z.enum(ROLES).optional(),
  isActive: z.boolean().optional(),
  resetPassword: z.string().min(8).optional(),
  specialty: z.string().max(80).optional(),
  isAvailable: z.boolean().optional(),
  shiftStart: z.string().max(10).optional(),
  shiftEnd: z.string().max(10).optional(),
});

router.patch('/:id', requireRole(...ADMIN_ROLES), async (req, res, next) => {
  try {
    const id = getParam(req, 'id');
    const body = parseBody(patchUserSchema, req.body);

    const target = await prisma.user.findUnique({ where: { id }, include: { staffProfile: true } });
    if (!target) throw new AppError(404, 'User not found');

    if (target.hostelId) {
      assertHostelAccess(req.user!, target.hostelId);
    } else if (req.user!.role !== 'SUPER_ADMIN') {
      throw new AppError(403, 'Cannot modify global Super Admin accounts', 'FORBIDDEN');
    }

    if (body.role === 'SUPER_ADMIN' && req.user!.role !== 'SUPER_ADMIN') {
      throw new AppError(403, 'Only Super Admin can grant Super Admin role', 'FORBIDDEN');
    }

    const updateData: Record<string, unknown> = {};
    if (body.fullName !== undefined) updateData.fullName = body.fullName.trim();
    if (body.phone !== undefined) updateData.phone = body.phone?.trim() || null;
    if (body.role !== undefined) updateData.role = body.role;
    if (body.isActive !== undefined) updateData.isActive = body.isActive;
    if (body.resetPassword) {
      updateData.passwordHash = await hashPassword(body.resetPassword);
      updateData.mustChangePassword = true;
      updateData.failedLoginAttempts = 0;
      updateData.lockedUntil = null;
    }

    const updated = await prisma.$transaction(async (tx) => {
      const u = await tx.user.update({
        where: { id },
        data: updateData,
        select: {
          id: true,
          email: true,
          fullName: true,
          phone: true,
          role: true,
          hostelId: true,
          isActive: true,
          mustChangePassword: true,
        },
      });

      if (body.isActive === false || body.resetPassword) {
        await tx.refreshToken.updateMany({
          where: { userId: id, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }

      if (
        target.staffProfile &&
        (body.specialty !== undefined ||
          body.isAvailable !== undefined ||
          body.shiftStart !== undefined ||
          body.shiftEnd !== undefined)
      ) {
        await tx.staffProfile.update({
          where: { userId: id },
          data: {
            ...(body.specialty !== undefined ? { specialty: body.specialty } : {}),
            ...(body.isAvailable !== undefined ? { isAvailable: body.isAvailable } : {}),
            ...(body.shiftStart !== undefined ? { shiftStart: body.shiftStart } : {}),
            ...(body.shiftEnd !== undefined ? { shiftEnd: body.shiftEnd } : {}),
          },
        });
      }

      return u;
    });

    await writeAudit({
      hostelId: target.hostelId,
      actorId: req.user!.id,
      action: body.role && body.role !== target.role ? 'USER_ROLE_CHANGED' : 'USER_UPDATED',
      entityType: 'User',
      entityId: id,
      metadata: {
        roleBefore: target.role,
        roleAfter: updated.role,
        isActive: updated.isActive,
        passwordReset: Boolean(body.resetPassword),
      },
      ipAddress: req.ip,
    });

    res.json({ user: updated });
  } catch (err) {
    next(err);
  }
});

// Self update technician shift availability
router.patch('/me/availability', requireRole('TECHNICIAN', 'SUPERVISOR'), async (req, res, next) => {
  try {
    const body = parseBody(z.object({ isAvailable: z.boolean() }), req.body);
    const staff = await prisma.staffProfile.update({
      where: { userId: req.user!.id },
      data: { isAvailable: body.isAvailable },
    });
    res.json({ staffProfile: staff });
  } catch (err) {
    next(err);
  }
});

export default router;
