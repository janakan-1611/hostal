import dotenv from 'dotenv';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';
import { DEFAULT_CATEGORIES } from '../src/lib/constants';

dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const prisma = new PrismaClient();

async function main() {
  const demoPassword = process.env.DEMO_SEED_PASSWORD || 'ChangeMe123!';
  const passwordHash = await bcrypt.hash(demoPassword, 10);

  console.log('Seeding HostelCare (3 logins: Warden, Student, Main Gate)...');

  // Primary Hostel
  const hostel = await prisma.hostel.upsert({
    where: { code: 'MAIN' },
    update: {},
    create: {
      code: 'MAIN',
      name: 'HostelCare Residence',
      address: 'University Campus, Main Block',
      timezone: 'Asia/Kolkata',
      officeHours: 'Mon-Sun 06:00 - 22:00',
      emergencyContact: '+91-90000-11223 (Duty Warden)',
      reopenWindowDays: 7,
    },
  });

  // Categories for student complaints
  for (const c of DEFAULT_CATEGORIES) {
    await prisma.maintenanceCategory.upsert({
      where: { hostelId_slug: { hostelId: hostel.id, slug: c.slug } },
      update: {},
      create: { ...c, hostelId: hostel.id },
    });
  }
  const catMap = Object.fromEntries(
    (await prisma.maintenanceCategory.findMany({ where: { hostelId: hostel.id } })).map((c) => [c.slug, c])
  );

  // Building, Floor & Room
  const bldg = await prisma.building.upsert({
    where: { hostelId_code: { hostelId: hostel.id, code: 'BLK-A' } },
    update: {},
    create: { hostelId: hostel.id, code: 'BLK-A', name: 'Block A', block: 'A' },
  });
  const floor1 = await prisma.floor.upsert({
    where: { buildingId_number: { buildingId: bldg.id, number: 1 } },
    update: {},
    create: { buildingId: bldg.id, number: 1, label: 'Floor 1' },
  });
  const room101 = await prisma.room.upsert({
    where: { buildingId_number: { buildingId: bldg.id, number: 'A-101' } },
    update: {},
    create: { hostelId: hostel.id, buildingId: bldg.id, floorId: floor1.id, number: 'A-101', roomType: 'DOUBLE', capacity: 2 },
  });
  const bedA = await prisma.bed.upsert({
    where: { roomId_label: { roomId: room101.id, label: 'A-101-A' } },
    update: {},
    create: { roomId: room101.id, label: 'A-101-A', isOccupied: true },
  });

  // Deactivate any legacy demo accounts so ONLY the 3 logins are active
  const allowedEmails = [
    'warden@hostelcare.local',
    'student@hostelcare.local',
    'gate@hostelcare.local',
  ];
  await prisma.user.updateMany({
    where: { email: { notIn: allowedEmails } },
    data: { isActive: false },
  });

  async function ensureAccount(data: { email: string; fullName: string; phone: string; role: string }) {
    const user = await prisma.user.upsert({
      where: { email: data.email },
      update: { fullName: data.fullName, phone: data.phone, role: data.role, hostelId: hostel.id, isActive: true, passwordHash },
      create: {
        ...data,
        hostelId: hostel.id,
        passwordHash,
        isActive: true,
        mustChangePassword: false,
      },
    });
    await prisma.notificationPreference.upsert({
      where: { userId: user.id },
      update: {},
      create: { userId: user.id },
    });
    return user;
  }

  const warden = await ensureAccount({
    email: 'warden@hostelcare.local',
    fullName: 'Rajesh Sharma (Warden)',
    phone: '+91-98000-00001',
    role: 'HOSTEL_ADMIN',
  });

  const student = await ensureAccount({
    email: 'student@hostelcare.local',
    fullName: 'Asha Reddy (Student)',
    phone: '+91-98000-00002',
    role: 'RESIDENT',
  });

  const gate = await ensureAccount({
    email: 'gate@hostelcare.local',
    fullName: 'Suresh Kumar (Main Gate)',
    phone: '+91-98000-00003',
    role: 'SECURITY',
  });

  // Student profile + room allocation
  const resProf = await prisma.residentProfile.upsert({
    where: { userId: student.id },
    update: { hostelId: hostel.id },
    create: { userId: student.id, hostelId: hostel.id, studentId: 'STU-2026-101' },
  });
  if ((await prisma.roomAllocation.count({ where: { residentProfileId: resProf.id, isActive: true } })) === 0) {
    await prisma.roomAllocation.create({
      data: { hostelId: hostel.id, residentProfileId: resProf.id, roomId: room101.id, bedId: bedA.id },
    });
  }

  // Sample Outpasses
  if ((await prisma.outpass.count({ where: { hostelId: hostel.id } })) === 0) {
    const now = Date.now();
    await prisma.outpass.createMany({
      data: [
        {
          passCode: 'OP-DEMO-1001',
          hostelId: hostel.id,
          studentId: student.id,
          destination: 'City Library & Stationery Market',
          reason: 'Picking up semester reference books',
          parentPhone: '+91-98111-22334',
          outTimePlanned: new Date(now + 2 * 3600000),
          returnPlanned: new Date(now + 6 * 3600000),
          status: 'PENDING',
        },
        {
          passCode: 'OP-DEMO-1002',
          hostelId: hostel.id,
          studentId: student.id,
          destination: 'Home (Weekend Visit)',
          reason: 'Approved family visit over the weekend',
          parentPhone: '+91-98111-22334',
          outTimePlanned: new Date(now + 3600000),
          returnPlanned: new Date(now + 48 * 3600000),
          status: 'APPROVED',
          decidedById: warden.id,
          decidedAt: new Date(now - 1800000),
          wardenNote: 'Return before 8:00 PM Sunday.',
        },
      ],
    });
  }

  // Sample Student Complaint
  if ((await prisma.maintenanceTicket.count({ where: { hostelId: hostel.id } })) === 0) {
    const t = await prisma.maintenanceTicket.create({
      data: {
        ticketNumber: 'CMP-MAIN-1001',
        hostelId: hostel.id,
        buildingId: bldg.id,
        roomId: room101.id,
        categoryId: catMap['plumbing'].id,
        createdById: student.id,
        title: 'Washbasin tap dripping in Room A-101',
        description: 'Tap continuously drips even when turned fully off.',
        priority: 'HIGH',
        status: 'SUBMITTED',
        slaDueAt: new Date(Date.now() + 8 * 3600000),
      },
    });
    await prisma.ticketStatusHistory.create({
      data: { ticketId: t.id, changedById: student.id, fromStatus: null, toStatus: 'SUBMITTED', reason: 'Submitted by student' },
    });
  }

  // Clear old notifications for clean first view
  if ((await prisma.notification.count({ where: { userId: warden.id } })) === 0) {
    await prisma.notification.create({
      data: {
        userId: warden.id,
        hostelId: hostel.id,
        type: 'OUTPASS_REQUESTED',
        title: 'Pending Outpass: OP-DEMO-1001',
        body: 'Asha Reddy requested an outpass to City Library & Stationery Market.',
      },
    });
  }

  console.log('Seed complete! Active logins (password:', demoPassword, '):');
  console.log('  1. Warden    :', warden.email);
  console.log('  2. Student   :', student.email);
  console.log('  3. Main Gate :', gate.email);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
