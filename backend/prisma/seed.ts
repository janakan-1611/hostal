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

  console.log('Seeding HostelCare database (clearly labelled DEMO data)...');

  // 1. Two hostels to demonstrate & test strict multi-tenant isolation
  const hostelA = await prisma.hostel.upsert({
    where: { code: 'NORTH' },
    update: {},
    create: {
      code: 'NORTH',
      name: 'North Ridge Residence [DEMO]',
      address: '14 University Ave, North Campus',
      timezone: 'Asia/Kolkata',
      officeHours: 'Mon-Sat 08:00 - 20:00',
      emergencyContact: '+91-90000-11223 (24/7 Duty Warden)',
      reopenWindowDays: 7,
    },
  });

  const hostelB = await prisma.hostel.upsert({
    where: { code: 'SOUTH' },
    update: {},
    create: {
      code: 'SOUTH',
      name: 'South Courtyard Hall [DEMO]',
      address: '88 Lakeview Rd, South Campus',
      timezone: 'Asia/Kolkata',
      officeHours: 'Mon-Sat 08:30 - 19:30',
      emergencyContact: '+91-90000-44556 (24/7 Duty Warden)',
      reopenWindowDays: 7,
    },
  });

  // 2. Categories for both hostels
  for (const h of [hostelA, hostelB]) {
    for (const c of DEFAULT_CATEGORIES) {
      await prisma.maintenanceCategory.upsert({
        where: { hostelId_slug: { hostelId: h.id, slug: c.slug } },
        update: {},
        create: { ...c, hostelId: h.id },
      });
    }
  }

  const catMapA = Object.fromEntries(
    (await prisma.maintenanceCategory.findMany({ where: { hostelId: hostelA.id } })).map((c) => [c.slug, c])
  );
  const catMapB = Object.fromEntries(
    (await prisma.maintenanceCategory.findMany({ where: { hostelId: hostelB.id } })).map((c) => [c.slug, c])
  );

  // 3. Buildings, floors, rooms, beds for Hostel A
  const bldgA1 = await prisma.building.upsert({
    where: { hostelId_code: { hostelId: hostelA.id, code: 'BLK-A' } },
    update: {},
    create: { hostelId: hostelA.id, code: 'BLK-A', name: 'Block A (Cedar Wing)', block: 'A' },
  });
  const bldgA2 = await prisma.building.upsert({
    where: { hostelId_code: { hostelId: hostelA.id, code: 'BLK-B' } },
    update: {},
    create: { hostelId: hostelA.id, code: 'BLK-B', name: 'Block B (Maple Wing)', block: 'B' },
  });

  const floorA1F1 = await prisma.floor.upsert({
    where: { buildingId_number: { buildingId: bldgA1.id, number: 1 } },
    update: {},
    create: { buildingId: bldgA1.id, number: 1, label: 'Floor 1' },
  });
  const floorA1F2 = await prisma.floor.upsert({
    where: { buildingId_number: { buildingId: bldgA1.id, number: 2 } },
    update: {},
    create: { buildingId: bldgA1.id, number: 2, label: 'Floor 2' },
  });
  const floorA2F1 = await prisma.floor.upsert({
    where: { buildingId_number: { buildingId: bldgA2.id, number: 1 } },
    update: {},
    create: { buildingId: bldgA2.id, number: 1, label: 'Floor 1' },
  });

  async function ensureRoom(hostelId: string, buildingId: string, floorId: string, number: string, roomType = 'DOUBLE', capacity = 2) {
    const room = await prisma.room.upsert({
      where: { buildingId_number: { buildingId, number } },
      update: {},
      create: { hostelId, buildingId, floorId, number, roomType, capacity },
    });
    if (roomType !== 'COMMON') {
      const letters = 'ABCD';
      for (let i = 0; i < capacity; i++) {
        await prisma.bed.upsert({
          where: { roomId_label: { roomId: room.id, label: `${number}-${letters[i]}` } },
          update: {},
          create: { roomId: room.id, label: `${number}-${letters[i]}` },
        });
      }
    }
    return prisma.room.findUniqueOrThrow({ where: { id: room.id }, include: { beds: true } });
  }

  const room101 = await ensureRoom(hostelA.id, bldgA1.id, floorA1F1.id, 'A-101', 'DOUBLE', 2);
  const room102 = await ensureRoom(hostelA.id, bldgA1.id, floorA1F1.id, 'A-102', 'DOUBLE', 2);
  const room201 = await ensureRoom(hostelA.id, bldgA1.id, floorA1F2.id, 'A-201', 'SINGLE', 1);
  const commonHallA = await ensureRoom(hostelA.id, bldgA2.id, floorA2F1.id, 'B-COMMON', 'COMMON', 1);

  // Hostel B building/floor/room
  const bldgB1 = await prisma.building.upsert({
    where: { hostelId_code: { hostelId: hostelB.id, code: 'SOU-1' } },
    update: {},
    create: { hostelId: hostelB.id, code: 'SOU-1', name: 'East Pavilion', block: 'E' },
  });
  const floorB1 = await prisma.floor.upsert({
    where: { buildingId_number: { buildingId: bldgB1.id, number: 1 } },
    update: {},
    create: { buildingId: bldgB1.id, number: 1, label: 'Floor 1' },
  });
  const roomB101 = await ensureRoom(hostelB.id, bldgB1.id, floorB1.id, 'E-101', 'DOUBLE', 2);

  // 4. Users across all roles (DEMO accounts)
  async function ensureUser(data: {
    email: string;
    fullName: string;
    phone: string;
    role: string;
    hostelId: string | null;
  }) {
    const u = await prisma.user.upsert({
      where: { email: data.email },
      update: {},
      create: {
        ...data,
        passwordHash,
        isActive: true,
        mustChangePassword: false,
      },
    });
    await prisma.notificationPreference.upsert({
      where: { userId: u.id },
      update: {},
      create: { userId: u.id },
    });
    return u;
  }

  const superAdmin = await ensureUser({
    email: process.env.SEED_ADMIN_EMAIL || 'superadmin@hostelcare.local',
    fullName: 'Maya Patel (Super Admin)',
    phone: '+91-98000-00001',
    role: 'SUPER_ADMIN',
    hostelId: null,
  });

  const adminA = await ensureUser({
    email: 'warden.north@hostelcare.local',
    fullName: 'Rajesh Sharma (Warden)',
    phone: '+91-98000-00002',
    role: 'HOSTEL_ADMIN',
    hostelId: hostelA.id,
  });

  const supervisorA = await ensureUser({
    email: 'supervisor.north@hostelcare.local',
    fullName: 'Anita Verma (Supervisor)',
    phone: '+91-98000-00003',
    role: 'SUPERVISOR',
    hostelId: hostelA.id,
  });

  const tech1 = await ensureUser({
    email: 'tech.plumbing@hostelcare.local',
    fullName: 'Arjun Kumar (Plumbing Tech)',
    phone: '+91-98000-00004',
    role: 'TECHNICIAN',
    hostelId: hostelA.id,
  });

  const tech2 = await ensureUser({
    email: 'tech.electrical@hostelcare.local',
    fullName: 'Karthik Nair (Electrical Tech)',
    phone: '+91-98000-00005',
    role: 'TECHNICIAN',
    hostelId: hostelA.id,
  });

  const resident1 = await ensureUser({
    email: 'resident.asha@hostelcare.local',
    fullName: 'Asha Reddy',
    phone: '+91-98000-00006',
    role: 'RESIDENT',
    hostelId: hostelA.id,
  });

  const resident2 = await ensureUser({
    email: 'resident.dev@hostelcare.local',
    fullName: 'Dev Malhotra',
    phone: '+91-98000-00007',
    role: 'RESIDENT',
    hostelId: hostelA.id,
  });

  await ensureUser({
    email: 'security.north@hostelcare.local',
    fullName: 'Suresh Guard (Reception)',
    phone: '+91-98000-00008',
    role: 'SECURITY',
    hostelId: hostelA.id,
  });

  // Hostel B Admin & Resident (for tenant isolation verification)
  const adminB = await ensureUser({
    email: 'warden.south@hostelcare.local',
    fullName: 'Priya Menon (South Warden)',
    phone: '+91-98000-00010',
    role: 'HOSTEL_ADMIN',
    hostelId: hostelB.id,
  });

  const residentB = await ensureUser({
    email: 'resident.south@hostelcare.local',
    fullName: 'Vikram Singh (South Resident)',
    phone: '+91-98000-00011',
    role: 'RESIDENT',
    hostelId: hostelB.id,
  });

  // Staff profiles
  await prisma.staffProfile.upsert({
    where: { userId: supervisorA.id },
    update: {},
    create: { userId: supervisorA.id, hostelId: hostelA.id, staffCode: 'SUP-01', specialty: 'Operations', shiftStart: '08:00', shiftEnd: '17:00' },
  });
  await prisma.staffProfile.upsert({
    where: { userId: tech1.id },
    update: {},
    create: { userId: tech1.id, hostelId: hostelA.id, staffCode: 'TEC-01', specialty: 'Plumbing & HVAC', shiftStart: '08:00', shiftEnd: '16:30' },
  });
  await prisma.staffProfile.upsert({
    where: { userId: tech2.id },
    update: {},
    create: { userId: tech2.id, hostelId: hostelA.id, staffCode: 'TEC-02', specialty: 'Electrical & Wi-Fi', shiftStart: '10:00', shiftEnd: '19:00' },
  });

  // Resident profiles & room allocations
  const resProf1 = await prisma.residentProfile.upsert({
    where: { userId: resident1.id },
    update: {},
    create: { userId: resident1.id, hostelId: hostelA.id, studentId: 'NR-2026-101' },
  });
  const resProf2 = await prisma.residentProfile.upsert({
    where: { userId: resident2.id },
    update: {},
    create: { userId: resident2.id, hostelId: hostelA.id, studentId: 'NR-2026-102' },
  });
  const resProfB = await prisma.residentProfile.upsert({
    where: { userId: residentB.id },
    update: {},
    create: { userId: residentB.id, hostelId: hostelB.id, studentId: 'SC-2026-201' },
  });

  if ((await prisma.roomAllocation.count({ where: { residentProfileId: resProf1.id, isActive: true } })) === 0) {
    await prisma.roomAllocation.create({
      data: { hostelId: hostelA.id, residentProfileId: resProf1.id, roomId: room101.id, bedId: room101.beds[0]?.id ?? null },
    });
    if (room101.beds[0]) await prisma.bed.update({ where: { id: room101.beds[0].id }, data: { isOccupied: true } });
  }
  if ((await prisma.roomAllocation.count({ where: { residentProfileId: resProf2.id, isActive: true } })) === 0) {
    await prisma.roomAllocation.create({
      data: { hostelId: hostelA.id, residentProfileId: resProf2.id, roomId: room102.id, bedId: room102.beds[0]?.id ?? null },
    });
    if (room102.beds[0]) await prisma.bed.update({ where: { id: room102.beds[0].id }, data: { isOccupied: true } });
  }
  if ((await prisma.roomAllocation.count({ where: { residentProfileId: resProfB.id, isActive: true } })) === 0) {
    await prisma.roomAllocation.create({
      data: { hostelId: hostelB.id, residentProfileId: resProfB.id, roomId: roomB101.id, bedId: roomB101.beds[0]?.id ?? null },
    });
    if (roomB101.beds[0]) await prisma.bed.update({ where: { id: roomB101.beds[0].id }, data: { isOccupied: true } });
  }

  // 5. Assets
  const assetGeyser = await prisma.asset.upsert({
    where: { hostelId_assetCode: { hostelId: hostelA.id, assetCode: 'AST-GY-101' } },
    update: {},
    create: {
      hostelId: hostelA.id,
      buildingId: bldgA1.id,
      roomId: room101.id,
      assetCode: 'AST-GY-101',
      name: 'AO Smith Water Heater 25L',
      category: 'Appliances',
      serialNumber: 'SN-AOS-883421',
      manufacturer: 'AO Smith',
      purchaseDate: new Date('2025-01-15'),
      warrantyExpiry: new Date('2028-01-15'),
      condition: 'FAIR',
    },
  });

  await prisma.asset.upsert({
    where: { hostelId_assetCode: { hostelId: hostelA.id, assetCode: 'AST-AP-B1' } },
    update: {},
    create: {
      hostelId: hostelA.id,
      buildingId: bldgA2.id,
      roomId: commonHallA.id,
      assetCode: 'AST-AP-B1',
      name: 'Ubiquiti UniFi 6 Pro AP',
      category: 'Wi-Fi / Network',
      serialNumber: 'UBQ-U6P-90221',
      manufacturer: 'Ubiquiti',
      purchaseDate: new Date('2025-06-01'),
      warrantyExpiry: new Date('2027-06-01'),
      condition: 'GOOD',
    },
  });

  // 6. Suppliers & Inventory
  const existingSupplier = await prisma.supplier.findFirst({ where: { hostelId: hostelA.id, name: 'Metro Hardware Supplies [DEMO]' } });
  const supplier =
    existingSupplier ??
    (await prisma.supplier.create({
      data: {
        hostelId: hostelA.id,
        name: 'Metro Hardware Supplies [DEMO]',
        contactName: 'Ramesh Gupta',
        phone: '+91-99111-22334',
        email: 'orders@metrohardware.example',
        address: 'Industrial Estate Phase 2',
      },
    }));

  const invItems = [
    { sku: 'ELC-LED-18', name: '18W LED Tube Light', category: 'Electrical', unit: 'pcs', quantityOnHand: 24, minStockLevel: 8, unitCost: 220 },
    { sku: 'PLB-TAP-01', name: 'Stainless Mixer Cartridge', category: 'Plumbing', unit: 'pcs', quantityOnHand: 4, minStockLevel: 6, unitCost: 480 },
    { sku: 'ELC-MCB-16', name: '16A Single-Pole MCB', category: 'Electrical', unit: 'pcs', quantityOnHand: 3, minStockLevel: 5, unitCost: 310 },
    { sku: 'CRP-LCK-02', name: 'Mortise Door Lock Set', category: 'Carpentry', unit: 'sets', quantityOnHand: 11, minStockLevel: 4, unitCost: 650 },
  ];

  for (const item of invItems) {
    const up = await prisma.inventoryItem.upsert({
      where: { hostelId_sku: { hostelId: hostelA.id, sku: item.sku } },
      update: {},
      create: { ...item, hostelId: hostelA.id, supplierId: supplier.id },
    });
    if ((await prisma.stockMovement.count({ where: { itemId: up.id } })) === 0) {
      await prisma.stockMovement.create({
        data: {
          hostelId: hostelA.id,
          itemId: up.id,
          performedById: adminA.id,
          type: 'STOCK_IN',
          quantity: item.quantityOnHand,
          note: 'Initial demo opening stock',
        },
      });
    }
  }

  // 7. Sample Tickets across statuses & priorities
  const existingTickets = await prisma.maintenanceTicket.count();
  if (existingTickets === 0) {
    const t1 = await prisma.maintenanceTicket.create({
      data: {
        ticketNumber: 'HC-NORTH-260001',
        hostelId: hostelA.id,
        buildingId: bldgA1.id,
        roomId: room101.id,
        assetId: assetGeyser.id,
        categoryId: catMapA['plumbing'].id,
        createdById: resident1.id,
        assignedToId: tech1.id,
        title: 'Hot water pipe leaking under sink',
        description: 'Steady drip coming from the hot-water inlet valve below the washbasin. Placing a bucket for now.',
        priority: 'EMERGENCY',
        status: 'IN_PROGRESS',
        preferredAccessTime: 'Anytime today before 6 PM',
        slaDueAt: new Date(Date.now() + 90 * 60 * 1000),
        firstRespondedAt: new Date(Date.now() - 25 * 60 * 1000),
        isEscalated: true,
        escalatedAt: new Date(Date.now() - 40 * 60 * 1000),
      },
    });
    await prisma.ticketStatusHistory.createMany({
      data: [
        { ticketId: t1.id, changedById: resident1.id, fromStatus: null, toStatus: 'SUBMITTED', reason: 'Reported emergency leak' },
        { ticketId: t1.id, changedById: supervisorA.id, fromStatus: 'SUBMITTED', toStatus: 'ASSIGNED', reason: 'Escalated & assigned to plumbing' },
        { ticketId: t1.id, changedById: tech1.id, fromStatus: 'ASSIGNED', toStatus: 'IN_PROGRESS', reason: 'Shut off valve, inspecting cartridge' },
      ],
    });
    await prisma.ticketComment.createMany({
      data: [
        { ticketId: t1.id, authorId: tech1.id, body: 'On my way with replacement mixer cartridge and PTFE tape.', isInternal: false },
        { ticketId: t1.id, authorId: tech1.id, body: 'INTERNAL NOTE: Main riser valve stiff; notify supervisor before isolating floor.', isInternal: true },
      ],
    });

    const t2 = await prisma.maintenanceTicket.create({
      data: {
        ticketNumber: 'HC-NORTH-260002',
        hostelId: hostelA.id,
        buildingId: bldgA1.id,
        roomId: room102.id,
        categoryId: catMapA['electrical'].id,
        createdById: resident2.id,
        assignedToId: tech2.id,
        title: 'Ceiling light flickering continuously',
        description: 'Main LED tube light in room A-102 flickers and trips the switch intermittently.',
        priority: 'HIGH',
        status: 'ASSIGNED',
        preferredAccessTime: 'Weekdays 4 PM - 7 PM',
        slaDueAt: new Date(Date.now() - 2 * 60 * 60 * 1000), // Overdue sample
      },
    });
    await prisma.ticketStatusHistory.create({
      data: { ticketId: t2.id, changedById: resident2.id, fromStatus: null, toStatus: 'SUBMITTED', reason: 'Submitted by resident' },
    });

    const t3 = await prisma.maintenanceTicket.create({
      data: {
        ticketNumber: 'HC-NORTH-260003',
        hostelId: hostelA.id,
        buildingId: bldgA2.id,
        roomId: commonHallA.id,
        categoryId: catMapA['wifi-network'].id,
        createdById: resident1.id,
        title: 'Intermittent Wi-Fi dropouts in study hall',
        description: 'Connections drop every 15 minutes near the east corner tables of Block B common hall.',
        priority: 'NORMAL',
        status: 'SUBMITTED',
        preferredAccessTime: 'Anytime',
        slaDueAt: new Date(Date.now() + 20 * 60 * 60 * 1000),
      },
    });
    await prisma.ticketStatusHistory.create({
      data: { ticketId: t3.id, changedById: resident1.id, fromStatus: null, toStatus: 'SUBMITTED', reason: 'Submitted by resident' },
    });

    const t4 = await prisma.maintenanceTicket.create({
      data: {
        ticketNumber: 'HC-NORTH-260004',
        hostelId: hostelA.id,
        buildingId: bldgA1.id,
        roomId: room101.id,
        categoryId: catMapA['carpentry'].id,
        createdById: resident1.id,
        assignedToId: tech1.id,
        title: 'Wardrobe hinge loose on left door',
        description: 'Top hinge screw came loose so the left wardrobe door hangs unevenly.',
        priority: 'LOW',
        status: 'RESOLVED',
        labourMinutes: 25,
        resolutionNotes: 'Replaced loose screws with longer brass wood screws and aligned hinge.',
        slaDueAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        firstRespondedAt: new Date(Date.now() - 10 * 60 * 60 * 1000),
        resolvedAt: new Date(Date.now() - 3 * 60 * 60 * 1000),
      },
    });
    await prisma.ticketStatusHistory.createMany({
      data: [
        { ticketId: t4.id, changedById: resident1.id, fromStatus: null, toStatus: 'SUBMITTED', reason: 'Submitted' },
        { ticketId: t4.id, changedById: tech1.id, fromStatus: 'SUBMITTED', toStatus: 'RESOLVED', reason: 'Hinge tightened and aligned' },
      ],
    });

    const t5 = await prisma.maintenanceTicket.create({
      data: {
        ticketNumber: 'HC-NORTH-260005',
        hostelId: hostelA.id,
        buildingId: bldgA1.id,
        roomId: room201.id,
        categoryId: catMapA['cleaning'].id,
        createdById: resident2.id,
        assignedToId: tech1.id,
        title: 'Balcony drain blocked after rain',
        description: 'Leaves blocked the floor trap on the balcony causing minor water pooling.',
        priority: 'NORMAL',
        status: 'CLOSED',
        labourMinutes: 20,
        resolutionNotes: 'Cleared trap debris and flushed drain line.',
        resolvedAt: new Date(Date.now() - 48 * 60 * 60 * 1000),
        closedAt: new Date(Date.now() - 36 * 60 * 60 * 1000),
      },
    });
    await prisma.feedback.create({
      data: {
        ticketId: t5.id,
        residentId: resident2.id,
        hostelId: hostelA.id,
        rating: 5,
        comment: 'Very quick cleanup and polite technician!',
      },
    });

    // Hostel B Ticket (for strict tenant isolation testing)
    await prisma.maintenanceTicket.create({
      data: {
        ticketNumber: 'HC-SOUTH-260001',
        hostelId: hostelB.id,
        buildingId: bldgB1.id,
        roomId: roomB101.id,
        categoryId: catMapB['electrical'].id,
        createdById: residentB.id,
        title: 'Power socket spark in Room E-101 [Hostel B]',
        description: 'Hostel B confidential ticket used to verify cross-hostel isolation.',
        priority: 'HIGH',
        status: 'SUBMITTED',
        slaDueAt: new Date(Date.now() + 6 * 60 * 60 * 1000),
      },
    });

    // Sample notifications
    await prisma.notification.createMany({
      data: [
        {
          userId: adminA.id,
          hostelId: hostelA.id,
          ticketId: t1.id,
          type: 'EMERGENCY_TICKET',
          title: 'EMERGENCY: Hot water pipe leaking under sink',
          body: 'Asha Reddy reported an emergency leak in Room A-101.',
        },
        {
          userId: tech1.id,
          hostelId: hostelA.id,
          ticketId: t1.id,
          type: 'TICKET_ASSIGNED',
          title: 'Job Assigned: HC-NORTH-260001',
          body: 'Hot water pipe leaking under sink (Room A-101)',
        },
        {
          userId: resident1.id,
          hostelId: hostelA.id,
          ticketId: t4.id,
          type: 'TICKET_STATUS',
          title: 'HC-NORTH-260004 is now RESOLVED',
          body: 'Please confirm the fix and rate the service.',
        },
      ],
    });
  }

  // 8. Preventive Maintenance Plan & Task
  if ((await prisma.preventiveMaintenancePlan.count()) === 0) {
    const plan = await prisma.preventiveMaintenancePlan.create({
      data: {
        hostelId: hostelA.id,
        buildingId: bldgA1.id,
        categoryId: catMapA['safety'].id,
        assignedToId: tech2.id,
        title: 'Monthly Fire Extinguisher & Emergency Exit Check',
        description: 'Inspect pressure gauges, tamper seals, signage lighting, and unobstructed exits.',
        frequency: 'MONTHLY',
        checklistJson: JSON.stringify([
          'Verify pressure gauge in green zone on all floors',
          'Check tamper seals and expiry tags',
          'Test emergency exit sign battery backup',
          'Confirm stairwell doors clear of obstructions',
        ]),
        nextDueDate: new Date(Date.now() + 3 * 24 * 60 * 60 * 1000),
      },
    });
    await prisma.preventiveTask.create({
      data: {
        planId: plan.id,
        hostelId: hostelA.id,
        assignedToId: tech2.id,
        title: plan.title,
        dueDate: plan.nextDueDate,
        status: 'PENDING',
        checklistStateJson: JSON.stringify([
          { label: 'Verify pressure gauge in green zone on all floors', done: false },
          { label: 'Check tamper seals and expiry tags', done: false },
          { label: 'Test emergency exit sign battery backup', done: false },
          { label: 'Confirm stairwell doors clear of obstructions', done: false },
        ]),
      },
    });
  }

  // 9. Announcements
  if ((await prisma.announcement.count()) === 0) {
    await prisma.announcement.createMany({
      data: [
        {
          hostelId: hostelA.id,
          authorId: adminA.id,
          title: 'Planned Water Tank Cleaning — Block A',
          body: 'Overhead tanks in Block A will be cleaned this Sunday from 09:00 to 13:00. Please store essential water in advance.',
          targetScope: 'BUILDING',
          targetBuildingId: bldgA1.id,
          severity: 'WARNING',
          startsAt: new Date(Date.now() - 3600 * 1000),
          expiresAt: new Date(Date.now() + 7 * 24 * 3600 * 1000),
        },
        {
          hostelId: hostelA.id,
          authorId: supervisorA.id,
          title: 'New Wi-Fi Access Points Upgraded',
          body: 'High-speed Wi-Fi 6 access points are now active across the Block B common study hall. Report dropouts via HostelCare.',
          targetScope: 'ALL',
          severity: 'INFO',
          startsAt: new Date(Date.now() - 86400 * 1000),
          expiresAt: new Date(Date.now() + 14 * 24 * 3600 * 1000),
        },
      ],
    });
  }

  // 10. Audit Log Entry
  if ((await prisma.auditLog.count()) === 0) {
    await prisma.auditLog.create({
      data: {
        hostelId: hostelA.id,
        actorId: superAdmin.id,
        action: 'SYSTEM_DEMO_SEEDED',
        entityType: 'Hostel',
        entityId: hostelA.id,
        metadataJson: JSON.stringify({ note: 'Initial demo dataset created (clearly labelled DEMO).' }),
      },
    });
  }

  console.log('Seed complete! Demo accounts created (password:', demoPassword, ')');
  console.log('  Super Admin : superadmin@hostelcare.local');
  console.log('  Hostel A Admin: warden.north@hostelcare.local');
  console.log('  Supervisor  : supervisor.north@hostelcare.local');
  console.log('  Tech (Plumb): tech.plumbing@hostelcare.local');
  console.log('  Tech (Elec) : tech.electrical@hostelcare.local');
  console.log('  Resident A1 : resident.asha@hostelcare.local');
  console.log('  Resident A2 : resident.dev@hostelcare.local');
  console.log('  Security    : security.north@hostelcare.local');
  console.log('  Hostel B Admin: warden.south@hostelcare.local');
  console.log('  Admin B ID  :', adminB.id);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
