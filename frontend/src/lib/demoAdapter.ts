import { cosineSimilarity } from './faceVerify';
import type { Role } from '../types';

/**
 * Interactive Static Preview Adapter — ONLY activated when built with VITE_DEMO_MODE=true
 * (e.g., on GitHub Pages where no Node/PostgreSQL backend is running).
 * When running locally (`npm run dev`) or in production with a backend, the real Express + Prisma API is used.
 */

const STORE_KEY = 'hostelcare_gh_pages_preview_v1';

interface DemoState {
  currentUserId: string | null;
  hostels: any[];
  buildings: any[];
  categories: any[];
  users: any[];
  assets: any[];
  inventory: any[];
  pmTasks: any[];
  announcements: any[];
  tickets: any[];
  notifications: any[];
  auditLogs: any[];
  faceProfiles: Record<string, { descriptor: number[]; enrolledAt: string; updatedAt: string }>;
  attendance: any[];
}

function uid(prefix: string) {
  return `${prefix}-${Math.random().toString(36).slice(2, 9)}-${Date.now().toString(36)}`;
}

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

function initialDemoState(): DemoState {
  const hA = { id: 'h-north', code: 'NORTH', name: 'North Ridge Residence [DEMO]', address: '14 University Ave', timezone: 'Asia/Kolkata', officeHours: 'Mon-Sat 08:00 - 20:00', emergencyContact: '+91-90000-11223', reopenWindowDays: 7, _count: { buildings: 2, rooms: 4, users: 8, tickets: 5 } };
  const hB = { id: 'h-south', code: 'SOUTH', name: 'South Courtyard Hall [DEMO]', address: '88 Lakeview Rd', timezone: 'Asia/Kolkata', officeHours: 'Mon-Sat 08:30 - 19:30', emergencyContact: '+91-90000-44556', reopenWindowDays: 7, _count: { buildings: 1, rooms: 1, users: 2, tickets: 1 } };

  const cats = [
    { id: 'c-plumb', hostelId: hA.id, name: 'Plumbing', slug: 'plumbing', defaultPriority: 'HIGH', slaResponseMinutes: 60, slaResolutionMinutes: 360 },
    { id: 'c-elec', hostelId: hA.id, name: 'Electrical', slug: 'electrical', defaultPriority: 'HIGH', slaResponseMinutes: 45, slaResolutionMinutes: 240 },
    { id: 'c-carp', hostelId: hA.id, name: 'Carpentry', slug: 'carpentry', defaultPriority: 'NORMAL', slaResponseMinutes: 180, slaResolutionMinutes: 1440 },
    { id: 'c-wifi', hostelId: hA.id, name: 'Wi-Fi / Network', slug: 'wifi-network', defaultPriority: 'NORMAL', slaResponseMinutes: 120, slaResolutionMinutes: 480 },
    { id: 'c-clean', hostelId: hA.id, name: 'Cleaning', slug: 'cleaning', defaultPriority: 'NORMAL', slaResponseMinutes: 120, slaResolutionMinutes: 720 },
    { id: 'c-safe', hostelId: hA.id, name: 'Safety & Security', slug: 'safety', defaultPriority: 'EMERGENCY', slaResponseMinutes: 15, slaResolutionMinutes: 120 },
  ];

  const users: any[] = [
    { id: 'u-super', email: 'superadmin@hostelcare.local', fullName: 'Maya Patel (Super Admin)', role: 'SUPER_ADMIN', hostelId: null, isActive: true, mustChangePassword: false, hostel: null, notificationPref: { inAppEmergency: true, inAppUpdates: true, emailEnabled: false, emailEmergency: false } },
    { id: 'u-admin-a', email: 'warden.north@hostelcare.local', fullName: 'Rajesh Sharma (Warden)', role: 'HOSTEL_ADMIN', hostelId: hA.id, isActive: true, mustChangePassword: false, hostel: hA, notificationPref: { inAppEmergency: true, inAppUpdates: true, emailEnabled: false, emailEmergency: false } },
    { id: 'u-sup-a', email: 'supervisor.north@hostelcare.local', fullName: 'Anita Verma (Supervisor)', role: 'SUPERVISOR', hostelId: hA.id, isActive: true, mustChangePassword: false, hostel: hA, staffProfile: { id: 'sp-1', staffCode: 'SUP-01', specialty: 'Operations', shiftStart: '08:00', shiftEnd: '17:00', isAvailable: true, maxActiveJobs: 6 } },
    { id: 'u-tech-1', email: 'tech.plumbing@hostelcare.local', fullName: 'Arjun Kumar (Plumbing Tech)', role: 'TECHNICIAN', hostelId: hA.id, isActive: true, mustChangePassword: false, hostel: hA, staffProfile: { id: 'sp-2', staffCode: 'TEC-01', specialty: 'Plumbing & HVAC', shiftStart: '08:00', shiftEnd: '16:30', isAvailable: true, maxActiveJobs: 6 }, _count: { assignedTickets: 2 } },
    { id: 'u-tech-2', email: 'tech.electrical@hostelcare.local', fullName: 'Karthik Nair (Electrical Tech)', role: 'TECHNICIAN', hostelId: hA.id, isActive: true, mustChangePassword: false, hostel: hA, staffProfile: { id: 'sp-3', staffCode: 'TEC-02', specialty: 'Electrical & Wi-Fi', shiftStart: '10:00', shiftEnd: '19:00', isAvailable: true, maxActiveJobs: 6 }, _count: { assignedTickets: 1 } },
    {
      id: 'u-res-1',
      email: 'resident.asha@hostelcare.local',
      fullName: 'Asha Reddy',
      role: 'RESIDENT',
      hostelId: hA.id,
      isActive: true,
      mustChangePassword: false,
      hostel: hA,
      residentProfile: {
        id: 'rp-1',
        studentId: 'NR-2026-101',
        status: 'ACTIVE',
        allocations: [{ id: 'al-1', room: { id: 'r-101', number: 'A-101', roomType: 'DOUBLE', building: { id: 'b-a', name: 'Block A (Cedar Wing)', code: 'BLK-A' }, floor: { id: 'f-1', label: 'Floor 1', number: 1 } }, bed: { id: 'bed-1', label: 'A-101-A' } }],
      },
    },
    { id: 'u-sec', email: 'security.north@hostelcare.local', fullName: 'Suresh Guard (Reception)', role: 'SECURITY', hostelId: hA.id, isActive: true, mustChangePassword: false, hostel: hA },
    { id: 'u-admin-b', email: 'warden.south@hostelcare.local', fullName: 'Priya Menon (South Warden)', role: 'HOSTEL_ADMIN', hostelId: hB.id, isActive: true, mustChangePassword: false, hostel: hB },
  ];

  const buildings = [
    {
      id: 'b-a',
      hostelId: hA.id,
      code: 'BLK-A',
      name: 'Block A (Cedar Wing)',
      hostel: hA,
      floors: [
        {
          id: 'f-1',
          number: 1,
          label: 'Floor 1',
          rooms: [
            {
              id: 'r-101',
              number: 'A-101',
              roomType: 'DOUBLE',
              capacity: 2,
              status: 'ACTIVE',
              building: { name: 'Block A (Cedar Wing)', code: 'BLK-A' },
              beds: [
                { id: 'bed-1', label: 'A-101-A', isOccupied: true, allocations: [{ residentProfile: { studentId: 'NR-2026-101', user: { id: 'u-res-1', fullName: 'Asha Reddy', email: 'resident.asha@hostelcare.local' } } }] },
                { id: 'bed-2', label: 'A-101-B', isOccupied: false, allocations: [] },
              ],
              _count: { tickets: 2, assets: 1 },
            },
            {
              id: 'r-102',
              number: 'A-102',
              roomType: 'DOUBLE',
              capacity: 2,
              status: 'ACTIVE',
              building: { name: 'Block A (Cedar Wing)', code: 'BLK-A' },
              beds: [
                { id: 'bed-3', label: 'A-102-A', isOccupied: true, allocations: [] },
                { id: 'bed-4', label: 'A-102-B', isOccupied: false, allocations: [] },
              ],
              _count: { tickets: 1, assets: 0 },
            },
          ],
        },
      ],
    },
  ];

  const now = Date.now();
  const tickets: any[] = [
    {
      id: 't-1',
      ticketNumber: 'HC-NORTH-260001',
      hostelId: hA.id,
      hostel: hA,
      building: { id: 'b-a', name: 'Block A (Cedar Wing)', code: 'BLK-A' },
      room: { id: 'r-101', number: 'A-101' },
      asset: { id: 'a-1', name: 'AO Smith Water Heater 25L', assetCode: 'AST-GY-101' },
      category: cats[0],
      createdBy: { id: 'u-res-1', fullName: 'Asha Reddy' },
      assignedTo: { id: 'u-tech-1', fullName: 'Arjun Kumar (Plumbing Tech)' },
      title: 'Hot water pipe leaking under sink',
      description: 'Steady drip coming from the hot-water inlet valve below the washbasin.',
      priority: 'EMERGENCY',
      status: 'IN_PROGRESS',
      preferredAccessTime: 'Anytime today before 6 PM',
      slaDueAt: new Date(now + 90 * 60000).toISOString(),
      isEscalated: true,
      labourMinutes: 15,
      createdAt: new Date(now - 3600000).toISOString(),
      updatedAt: new Date(now - 600000).toISOString(),
      attachments: [],
      comments: [
        { id: 'cm-1', body: 'On my way with replacement mixer cartridge.', isInternal: false, createdAt: new Date(now - 1800000).toISOString(), author: { id: 'u-tech-1', fullName: 'Arjun Kumar', role: 'TECHNICIAN' } },
        { id: 'cm-2', body: 'INTERNAL NOTE: Main riser valve stiff; notify supervisor before isolating floor.', isInternal: true, createdAt: new Date(now - 1500000).toISOString(), author: { id: 'u-tech-1', fullName: 'Arjun Kumar', role: 'TECHNICIAN' } },
      ],
      statusHistory: [
        { id: 'sh-1', fromStatus: null, toStatus: 'SUBMITTED', reason: 'Reported emergency leak', createdAt: new Date(now - 3600000).toISOString(), changedBy: { id: 'u-res-1', fullName: 'Asha Reddy', role: 'RESIDENT' } },
        { id: 'sh-2', fromStatus: 'SUBMITTED', toStatus: 'IN_PROGRESS', reason: 'Technician inspecting valve', createdAt: new Date(now - 1800000).toISOString(), changedBy: { id: 'u-tech-1', fullName: 'Arjun Kumar', role: 'TECHNICIAN' } },
      ],
      assignments: [],
      partsUsed: [],
      feedback: null,
      _count: { attachments: 0, comments: 2 },
    },
    {
      id: 't-2',
      ticketNumber: 'HC-NORTH-260002',
      hostelId: hA.id,
      hostel: hA,
      building: { id: 'b-a', name: 'Block A (Cedar Wing)', code: 'BLK-A' },
      room: { id: 'r-102', number: 'A-102' },
      category: cats[1],
      createdBy: { id: 'u-res-1', fullName: 'Asha Reddy' },
      assignedTo: { id: 'u-tech-2', fullName: 'Karthik Nair (Electrical Tech)' },
      title: 'Ceiling light flickering continuously',
      description: 'Main LED tube light flickers and trips the switch intermittently.',
      priority: 'HIGH',
      status: 'ASSIGNED',
      slaDueAt: new Date(now - 7200000).toISOString(),
      isEscalated: false,
      labourMinutes: 0,
      createdAt: new Date(now - 14400000).toISOString(),
      updatedAt: new Date(now - 7200000).toISOString(),
      attachments: [],
      comments: [],
      statusHistory: [{ id: 'sh-3', fromStatus: null, toStatus: 'SUBMITTED', reason: 'Submitted', createdAt: new Date(now - 14400000).toISOString(), changedBy: { id: 'u-res-1', fullName: 'Asha Reddy', role: 'RESIDENT' } }],
      assignments: [],
      partsUsed: [],
      feedback: null,
      _count: { attachments: 0, comments: 0 },
    },
    {
      id: 't-3',
      ticketNumber: 'HC-NORTH-260003',
      hostelId: hA.id,
      hostel: hA,
      building: { id: 'b-a', name: 'Block A (Cedar Wing)', code: 'BLK-A' },
      room: { id: 'r-101', number: 'A-101' },
      category: cats[2],
      createdBy: { id: 'u-res-1', fullName: 'Asha Reddy' },
      assignedTo: { id: 'u-tech-1', fullName: 'Arjun Kumar (Plumbing Tech)' },
      title: 'Wardrobe hinge loose on left door',
      description: 'Top hinge screw came loose so the left wardrobe door hangs unevenly.',
      priority: 'LOW',
      status: 'RESOLVED',
      resolutionNotes: 'Replaced loose screws with longer brass screws.',
      labourMinutes: 25,
      resolvedAt: new Date(now - 3600000 * 3).toISOString(),
      isEscalated: false,
      createdAt: new Date(now - 3600000 * 12).toISOString(),
      updatedAt: new Date(now - 3600000 * 3).toISOString(),
      attachments: [],
      comments: [],
      statusHistory: [{ id: 'sh-4', fromStatus: null, toStatus: 'RESOLVED', reason: 'Fixed hinge', createdAt: new Date(now - 3600000 * 3).toISOString(), changedBy: { id: 'u-tech-1', fullName: 'Arjun Kumar', role: 'TECHNICIAN' } }],
      assignments: [],
      partsUsed: [],
      feedback: null,
      _count: { attachments: 0, comments: 0 },
    },
  ];

  return {
    currentUserId: null,
    hostels: [hA, hB],
    buildings,
    categories: cats,
    users,
    assets: [
      { id: 'a-1', hostelId: hA.id, assetCode: 'AST-GY-101', name: 'AO Smith Water Heater 25L', category: 'Appliances', serialNumber: 'SN-AOS-883421', warrantyExpiry: '2028-01-15', condition: 'FAIR', building: { name: 'Block A (Cedar Wing)' }, room: { number: 'A-101' }, serviceRecords: [], _count: { tickets: 1 } },
      { id: 'a-2', hostelId: hA.id, assetCode: 'AST-AP-B1', name: 'Ubiquiti UniFi 6 Pro AP', category: 'Wi-Fi / Network', serialNumber: 'UBQ-U6P-90221', warrantyExpiry: '2027-06-01', condition: 'GOOD', building: { name: 'Block B' }, room: { number: 'COMMON' }, serviceRecords: [], _count: { tickets: 0 } },
    ],
    inventory: [
      { id: 'inv-1', hostelId: hA.id, sku: 'ELC-LED-18', name: '18W LED Tube Light', category: 'Electrical', unit: 'pcs', quantityOnHand: 24, minStockLevel: 8, unitCost: 220, supplier: { id: 'sup-1', name: 'Metro Hardware [DEMO]' } },
      { id: 'inv-2', hostelId: hA.id, sku: 'PLB-TAP-01', name: 'Stainless Mixer Cartridge', category: 'Plumbing', unit: 'pcs', quantityOnHand: 4, minStockLevel: 6, unitCost: 480, supplier: { id: 'sup-1', name: 'Metro Hardware [DEMO]' } },
      { id: 'inv-3', hostelId: hA.id, sku: 'ELC-MCB-16', name: '16A Single-Pole MCB', category: 'Electrical', unit: 'pcs', quantityOnHand: 3, minStockLevel: 5, unitCost: 310, supplier: { id: 'sup-1', name: 'Metro Hardware [DEMO]' } },
    ],
    pmTasks: [
      {
        id: 'pm-1',
        hostelId: hA.id,
        title: 'Monthly Fire Extinguisher & Exit Check',
        dueDate: new Date(now + 3 * 86400000).toISOString(),
        status: 'PENDING',
        checklistState: [
          { label: 'Verify pressure gauge in green zone', done: false },
          { label: 'Check tamper seals and expiry tags', done: false },
          { label: 'Test emergency exit lighting', done: false },
        ],
        plan: { frequency: 'MONTHLY', building: { name: 'Block A (Cedar Wing)' } },
        assignedTo: { fullName: 'Karthik Nair (Electrical Tech)' },
      },
    ],
    announcements: [
      { id: 'an-1', hostelId: hA.id, title: 'Planned Water Tank Cleaning — Block A', body: 'Overhead tanks will be cleaned this Sunday 09:00–13:00. Please store water in advance.', targetScope: 'BUILDING', severity: 'WARNING', startsAt: new Date(now - 3600000).toISOString(), author: { fullName: 'Rajesh Sharma (Warden)' }, targetBuilding: { name: 'Block A (Cedar Wing)' } },
    ],
    tickets,
    notifications: [
      { id: 'n-1', type: 'EMERGENCY_TICKET', title: 'EMERGENCY: Hot water pipe leaking', body: 'Asha Reddy reported an emergency leak in Room A-101.', ticketId: 't-1', isRead: false, createdAt: new Date(now - 3600000).toISOString() },
    ],
    auditLogs: [
      { id: 'au-1', action: 'SYSTEM_DEMO_INITIALIZED', entityType: 'Hostel', metadataJson: '{"mode":"GitHub Pages Interactive Preview"}', createdAt: new Date(now - 7200000).toISOString(), actor: { fullName: 'System', email: '', role: 'SUPER_ADMIN' } },
    ],
    faceProfiles: {},
    attendance: [
      {
        id: 'att-seed-1',
        hostelId: hA.id,
        userId: 'u-tech-1',
        date: todayStr(),
        checkInAt: new Date(now - 4 * 3600000).toISOString(),
        checkOutAt: null,
        status: 'PRESENT',
        verificationMethod: 'FACE_VERIFIED',
        matchScore: 0.91,
        livenessPassed: true,
        user: { id: 'u-tech-1', fullName: 'Arjun Kumar (Plumbing Tech)', email: 'tech.plumbing@hostelcare.local', role: 'TECHNICIAN' },
      },
    ],
  };
}

function loadState(): DemoState {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return JSON.parse(raw) as DemoState;
  } catch {
    // ignore
  }
  const st = initialDemoState();
  saveState(st);
  return st;
}

function saveState(st: DemoState) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(st));
  } catch {
    // ignore quota issues
  }
}

function audit(st: DemoState, user: any, action: string, entityType: string, meta?: any) {
  st.auditLogs.unshift({
    id: uid('au'),
    action,
    entityType,
    metadataJson: meta ? JSON.stringify(meta) : null,
    createdAt: new Date().toISOString(),
    actor: user ? { fullName: user.fullName, email: user.email, role: user.role } : null,
  });
}

export async function demoRequest<T = any>(pathWithQuery: string, options: RequestInit = {}): Promise<T> {
  const [rawPath, rawQs] = pathWithQuery.split('?');
  const path = rawPath || '/';
  const qs = new URLSearchParams(rawQs || '');
  const method = (options.method || 'GET').toUpperCase();
  const body = options.body && !(options.body instanceof FormData) ? JSON.parse(String(options.body)) : {};

  const st = loadState();
  const me = st.users.find((u) => u.id === st.currentUserId) || null;
  const hostelFilter = qs.get('hostelId') || (me && me.role !== 'SUPER_ADMIN' ? me.hostelId : '');

  // Auth
  if (path === '/auth/login' && method === 'POST') {
    const email = String(body.email || '').trim().toLowerCase();
    const u = st.users.find((x) => x.email.toLowerCase() === email);
    if (!u || body.password !== 'ChangeMe123!') {
      throw new Error('Invalid email or password (demo password is ChangeMe123!)');
    }
    st.currentUserId = u.id;
    audit(st, u, 'AUTH_LOGIN', 'User', { email });
    saveState(st);
    return { accessToken: `demo-token-${u.id}`, user: u } as T;
  }

  if (path === '/auth/refresh' && method === 'POST') {
    if (!me) throw new Error('Not signed in');
    return { accessToken: `demo-token-${me.id}`, user: me } as T;
  }

  if (path === '/auth/logout' && method === 'POST') {
    st.currentUserId = null;
    saveState(st);
    return { message: 'Logged out' } as T;
  }

  if (path === '/auth/me') {
    if (!me) throw new Error('Unauthorized');
    return { user: me, emailConfigured: false } as T;
  }

  if (path === '/auth/forgot-password' && method === 'POST') {
    return { message: 'Preview mode: password resets require a connected backend & SMTP server.' } as T;
  }

  if (path === '/auth/change-password' && method === 'POST') {
    return { message: 'Password updated (preview mode).' } as T;
  }

  // Dashboard
  if (path === '/dashboard/summary') {
    let list = st.tickets;
    if (hostelFilter) list = list.filter((t) => t.hostelId === hostelFilter);
    if (me?.role === 'RESIDENT') list = list.filter((t) => t.createdBy.id === me.id);
    if (me?.role === 'TECHNICIAN') list = list.filter((t) => t.assignedTo?.id === me.id);
    const open = list.filter((t) => !['RESOLVED', 'CLOSED', 'REJECTED', 'DRAFT'].includes(t.status));
    const overdue = open.filter((t) => t.slaDueAt && new Date(t.slaDueAt).getTime() < Date.now());
    const emergencies = open.filter((t) => t.priority === 'EMERGENCY');
    const resolved = list.filter((t) => ['RESOLVED', 'CLOSED'].includes(t.status));
    const statusMap = new Map<string, number>();
    const catMap = new Map<string, number>();
    const workMap = new Map<string, number>();
    for (const t of list) {
      statusMap.set(t.status, (statusMap.get(t.status) || 0) + 1);
      catMap.set(t.category.name, (catMap.get(t.category.name) || 0) + 1);
      if (t.assignedTo && !['RESOLVED', 'CLOSED', 'REJECTED'].includes(t.status)) {
        workMap.set(t.assignedTo.fullName, (workMap.get(t.assignedTo.fullName) || 0) + 1);
      }
    }
    return {
      kpis: {
        totalTickets: list.length,
        openCount: open.length,
        overdueCount: overdue.length,
        emergencyCount: emergencies.length,
        resolvedCount: resolved.length,
        avgResolutionHours: 4.2,
        avgRating: 4.8,
        lowStockCount: st.inventory.filter((i) => i.quantityOnHand <= i.minStockLevel).length,
        pendingPmTasks: st.pmTasks.filter((p) => p.status !== 'COMPLETED').length,
        unreadNotifications: st.notifications.filter((n) => !n.isRead).length,
      },
      emergencyList: emergencies.map((t) => ({ id: t.id, ticketNumber: t.ticketNumber, title: t.title, status: t.status, roomNumber: t.room?.number ?? null, createdAt: t.createdAt })),
      byStatus: Array.from(statusMap.entries()).map(([name, value]) => ({ name, value })),
      byPriority: [],
      byCategory: Array.from(catMap.entries()).map(([name, value]) => ({ name, value })),
      technicianWorkload: Array.from(workMap.entries()).map(([name, count]) => ({ name, count })),
      recentTickets: list.slice(0, 6).map((t) => ({ id: t.id, ticketNumber: t.ticketNumber, title: t.title, status: t.status, priority: t.priority, category: t.category.name, roomNumber: t.room?.number ?? null, createdAt: t.createdAt })),
      emailConfigured: false,
    } as T;
  }

  if (path === '/dashboard/notifications') {
    return { items: st.notifications, unreadCount: st.notifications.filter((n) => !n.isRead).length } as T;
  }
  if (path === '/dashboard/notifications/read-all' && method === 'POST') {
    st.notifications.forEach((n) => (n.isRead = true));
    saveState(st);
    return { ok: true } as T;
  }
  if (path.match(/^\/dashboard\/notifications\/[^/]+\/read$/) && method === 'POST') {
    const id = path.split('/')[3];
    const n = st.notifications.find((x) => x.id === id);
    if (n) n.isRead = true;
    saveState(st);
    return { ok: true } as T;
  }

  // Hostels & structure
  if (path === '/hostels' && method === 'GET') return { items: st.hostels } as T;
  if (path === '/hostels/categories') return { items: st.categories } as T;
  if (path === '/hostels/structure') return { items: st.buildings } as T;
  if (path === '/hostels/rooms/list') {
    const rooms = st.buildings.flatMap((b) => b.floors.flatMap((f: any) => f.rooms.map((r: any) => ({ ...r, building: { name: b.name } }))));
    return { items: rooms } as T;
  }

  // Users
  if (path === '/users/technicians') {
    return { items: st.users.filter((u) => u.role === 'TECHNICIAN').map((u) => ({ ...u, _count: { assignedTickets: st.tickets.filter((t) => t.assignedTo?.id === u.id && !['RESOLVED', 'CLOSED'].includes(t.status)).length } })) } as T;
  }
  if (path === '/users' && method === 'GET') {
    return { items: st.users, pagination: { page: 1, limit: 50, total: st.users.length, totalPages: 1 } } as T;
  }
  if (path === '/users' && method === 'POST') {
    const nu = { id: uid('u'), email: body.email, fullName: body.fullName, phone: body.phone, role: body.role as Role, hostelId: body.hostelId || 'h-north', isActive: true, mustChangePassword: true, hostel: st.hostels[0] };
    st.users.push(nu);
    audit(st, me, 'USER_CREATED', 'User', { email: nu.email, role: nu.role });
    saveState(st);
    return { user: nu } as T;
  }
  if (path.match(/^\/users\/[^/]+$/) && method === 'PATCH') {
    const id = path.split('/')[2];
    const target = st.users.find((u) => u.id === id);
    if (target) Object.assign(target, body);
    saveState(st);
    return { user: target } as T;
  }

  // Tickets
  if (path === '/tickets' && method === 'GET') {
    let list = [...st.tickets];
    if (me?.role === 'RESIDENT') list = list.filter((t) => t.createdBy.id === me.id);
    if (me?.role === 'TECHNICIAN') list = list.filter((t) => t.assignedTo?.id === me.id);
    const search = (qs.get('search') || '').toLowerCase();
    if (search) list = list.filter((t) => t.title.toLowerCase().includes(search) || t.ticketNumber.toLowerCase().includes(search));
    if (qs.get('status')) list = list.filter((t) => t.status === qs.get('status'));
    if (qs.get('priority')) list = list.filter((t) => t.priority === qs.get('priority'));
    return { items: list, pagination: { page: 1, limit: 20, total: list.length, totalPages: 1 } } as T;
  }

  if (path === '/tickets' && method === 'POST') {
    const cat = st.categories.find((c) => c.id === body.categoryId) || st.categories[0];
    const num = `HC-NORTH-26${String(st.tickets.length + 1).padStart(4, '0')}`;
    const t = {
      id: uid('t'),
      ticketNumber: num,
      hostelId: 'h-north',
      hostel: st.hostels[0],
      building: { id: 'b-a', name: 'Block A (Cedar Wing)', code: 'BLK-A' },
      room: body.roomId ? { id: body.roomId, number: 'A-101' } : null,
      category: cat,
      createdBy: { id: me?.id || 'u-res-1', fullName: me?.fullName || 'Demo User' },
      assignedTo: null,
      title: body.title,
      description: body.description,
      priority: body.priority || 'NORMAL',
      status: body.isDraft ? 'DRAFT' : 'SUBMITTED',
      preferredAccessTime: body.preferredAccessTime,
      slaDueAt: new Date(Date.now() + 86400000).toISOString(),
      isEscalated: body.priority === 'EMERGENCY',
      labourMinutes: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      attachments: [],
      comments: [],
      statusHistory: [{ id: uid('sh'), fromStatus: null, toStatus: body.isDraft ? 'DRAFT' : 'SUBMITTED', reason: 'Created', createdAt: new Date().toISOString(), changedBy: { id: me?.id, fullName: me?.fullName, role: me?.role } }],
      assignments: [],
      partsUsed: [],
      feedback: null,
      _count: { attachments: 0, comments: 0 },
    };
    st.tickets.unshift(t);
    audit(st, me, 'TICKET_CREATED', 'MaintenanceTicket', { ticketNumber: num });
    saveState(st);
    return { ticket: t } as T;
  }

  const tMatch = path.match(/^\/tickets\/([^/]+)(?:\/(.+))?$/);
  if (tMatch) {
    const [, tid, sub] = tMatch;
    const t = st.tickets.find((x) => x.id === tid);
    if (!t) throw new Error('Ticket not found');
    if (!sub && method === 'GET') {
      const canSeeInternal = ['SUPER_ADMIN', 'HOSTEL_ADMIN', 'SUPERVISOR', 'TECHNICIAN'].includes(me?.role || '');
      return { ticket: { ...t, comments: canSeeInternal ? t.comments : t.comments.filter((c: any) => !c.isInternal) } } as T;
    }
    if (sub === 'comments' && method === 'POST') {
      const c = { id: uid('cm'), body: body.body, isInternal: Boolean(body.isInternal), createdAt: new Date().toISOString(), author: { id: me.id, fullName: me.fullName, role: me.role } };
      t.comments.push(c);
      saveState(st);
      return { comment: c } as T;
    }
    if (sub === 'assign' && method === 'POST') {
      const tech = st.users.find((u) => u.id === body.technicianId);
      t.assignedTo = tech ? { id: tech.id, fullName: tech.fullName } : null;
      t.status = 'ASSIGNED';
      t.statusHistory.push({ id: uid('sh'), fromStatus: 'SUBMITTED', toStatus: 'ASSIGNED', reason: `Assigned to ${tech?.fullName}`, createdAt: new Date().toISOString(), changedBy: { id: me.id, fullName: me.fullName, role: me.role } });
      saveState(st);
      return { ticket: t } as T;
    }
    if (sub === 'status' && method === 'POST') {
      const prev = t.status;
      t.status = body.status;
      if (body.resolutionNotes) t.resolutionNotes = body.resolutionNotes;
      if (body.labourMinutes) t.labourMinutes = body.labourMinutes;
      t.statusHistory.push({ id: uid('sh'), fromStatus: prev, toStatus: body.status, reason: body.reason, createdAt: new Date().toISOString(), changedBy: { id: me.id, fullName: me.fullName, role: me.role } });
      saveState(st);
      return { ticket: t } as T;
    }
    if (sub === 'parts' && method === 'POST') {
      const inv = st.inventory.find((i) => i.id === body.itemId);
      if (!inv || inv.quantityOnHand < body.quantity) throw new Error('Insufficient stock');
      inv.quantityOnHand -= body.quantity;
      const part = { id: uid('wp'), quantity: body.quantity, unitCost: inv.unitCost, item: inv, usedBy: me };
      t.partsUsed.push(part);
      saveState(st);
      return { part, remainingStock: inv.quantityOnHand } as T;
    }
    if (sub === 'feedback' && method === 'POST') {
      t.feedback = { id: uid('fb'), rating: body.rating, comment: body.comment };
      t.status = 'CLOSED';
      saveState(st);
      return { feedback: t.feedback } as T;
    }
    if (sub === 'attachments' && method === 'POST') {
      return { attachments: [] } as T;
    }
  }

  // Assets, Inventory, Preventive, Announcements, Reports, Audit
  if (path === '/assets' && method === 'GET') return { items: st.assets } as T;
  if (path === '/assets' && method === 'POST') {
    const a = { id: uid('a'), ...body, serviceRecords: [], _count: { tickets: 0 } };
    st.assets.unshift(a);
    saveState(st);
    return { asset: a } as T;
  }

  if (path === '/inventory/items' && method === 'GET') {
    const lowCount = st.inventory.filter((i) => i.quantityOnHand <= i.minStockLevel).length;
    const items = qs.get('lowStock') === 'true' ? st.inventory.filter((i) => i.quantityOnHand <= i.minStockLevel) : st.inventory;
    return { items, lowStockCount: lowCount } as T;
  }
  if (path === '/inventory/items' && method === 'POST') {
    const item = { id: uid('inv'), ...body, supplier: null };
    st.inventory.push(item);
    saveState(st);
    return { item } as T;
  }
  const movMatch = path.match(/^\/inventory\/items\/([^/]+)\/movements$/);
  if (movMatch && method === 'POST') {
    const item = st.inventory.find((i) => i.id === movMatch[1]);
    if (!item) throw new Error('Item not found');
    item.quantityOnHand = body.type === 'STOCK_OUT' ? Math.max(0, item.quantityOnHand - body.quantity) : item.quantityOnHand + body.quantity;
    saveState(st);
    return { item } as T;
  }

  if (path === '/preventive/tasks') return { items: st.pmTasks } as T;
  if (path === '/preventive/plans' && method === 'POST') {
    const task = { id: uid('pm'), title: body.title, dueDate: body.nextDueDate, status: 'PENDING', checklistState: (body.checklist || []).map((l: string) => ({ label: l, done: false })), plan: { frequency: body.frequency }, assignedTo: null };
    st.pmTasks.unshift(task);
    saveState(st);
    return { plan: task } as T;
  }
  const pmDone = path.match(/^\/preventive\/tasks\/([^/]+)\/complete$/);
  if (pmDone && method === 'POST') {
    const task = st.pmTasks.find((x) => x.id === pmDone[1]);
    if (task) {
      task.status = 'COMPLETED';
      task.completedBy = { fullName: me?.fullName || 'Staff' };
      task.checklistState = body.checklistState || task.checklistState;
    }
    saveState(st);
    return { completedTask: task } as T;
  }

  if (path === '/announcements' && method === 'GET') return { items: st.announcements } as T;
  if (path === '/announcements' && method === 'POST') {
    const a = { id: uid('an'), ...body, startsAt: new Date().toISOString(), author: { fullName: me?.fullName || 'Admin' } };
    st.announcements.unshift(a);
    saveState(st);
    return { announcement: a } as T;
  }
  if (path.match(/^\/announcements\/[^/]+$/) && method === 'DELETE') {
    const id = path.split('/')[2];
    st.announcements = st.announcements.filter((a) => a.id !== id);
    saveState(st);
    return { message: 'Removed' } as T;
  }

  if (path === '/reports/summary') {
    return {
      stats: { total: st.tickets.length, resolved: st.tickets.filter((t) => ['RESOLVED', 'CLOSED'].includes(t.status)).length, overdue: 1, overdueRate: 33.3, avgResolutionHours: 4.2, avgRating: 4.8 },
      rows: st.tickets.map((t) => ({ id: t.id, ticketNumber: t.ticketNumber, hostel: t.hostel.name, building: t.building?.name || '-', room: t.room?.number || '-', title: t.title, category: t.category.name, priority: t.priority, status: t.status, createdBy: t.createdBy.fullName, assignedTo: t.assignedTo?.fullName || 'Unassigned', labourMinutes: t.labourMinutes, rating: t.feedback?.rating ?? null, createdAt: t.createdAt })),
    } as T;
  }

  if (path === '/reports/audit-logs') {
    return { items: st.auditLogs, pagination: { page: 1, limit: 50, total: st.auditLogs.length, totalPages: 1 } } as T;
  }

  // Attendance & Face Verification (fully functional with real webcam matching!)
  if (path === '/attendance/me/status') {
    const today = todayStr();
    const prof = me ? st.faceProfiles[me.id] : null;
    const rec = me ? st.attendance.find((a) => a.userId === me.id && a.date === today) || null : null;
    return {
      date: today,
      timezone: 'Asia/Kolkata',
      threshold: 0.78,
      enrolled: Boolean(prof),
      faceProfile: prof ? { id: `fp-${me.id}`, enrolledAt: prof.enrolledAt, updatedAt: prof.updatedAt } : null,
      todayRecord: rec,
    } as T;
  }

  if (path === '/attendance/enroll' && method === 'POST') {
    if (!me) throw new Error('Unauthorized');
    const nowIso = new Date().toISOString();
    st.faceProfiles[me.id] = { descriptor: body.descriptor, enrolledAt: nowIso, updatedAt: nowIso };
    audit(st, me, 'FACE_PROFILE_ENROLLED', 'FaceProfile', { user: me.email });
    saveState(st);
    return { faceProfile: { id: `fp-${me.id}`, enrolledAt: nowIso, updatedAt: nowIso } } as T;
  }

  if (path === '/attendance/verify' && method === 'POST') {
    if (!me) throw new Error('Unauthorized');
    const prof = st.faceProfiles[me.id];
    if (!prof) throw new Error('No face template enrolled yet.');
    const score = cosineSimilarity(prof.descriptor, body.descriptor);
    const matchPercent = Math.round(score * 100);
    if (score < 0.78) {
      audit(st, me, 'ATTENDANCE_FACE_MISMATCH', 'AttendanceRecord', { matchPercent });
      saveState(st);
      throw new Error(`Face verification failed (${matchPercent}% match; need at least 78%).`);
    }
    const today = todayStr();
    const nowIso = new Date().toISOString();
    let rec = st.attendance.find((a) => a.userId === me.id && a.date === today);
    if (body.action === 'CHECK_IN') {
      if (rec?.checkInAt) throw new Error('You have already checked in today.');
      rec = {
        id: uid('att'),
        hostelId: me.hostelId || 'h-north',
        userId: me.id,
        date: today,
        checkInAt: nowIso,
        checkOutAt: null,
        status: 'PRESENT',
        verificationMethod: 'FACE_VERIFIED',
        matchScore: Number(score.toFixed(4)),
        livenessPassed: Boolean(body.livenessPassed),
        user: { id: me.id, fullName: me.fullName, email: me.email, role: me.role },
      };
      st.attendance.unshift(rec);
    } else {
      if (!rec?.checkInAt) throw new Error('Please check in first.');
      rec.checkOutAt = nowIso;
      rec.status = 'CHECKED_OUT';
      rec.matchScore = Number(score.toFixed(4));
    }
    audit(st, me, body.action === 'CHECK_IN' ? 'ATTENDANCE_CHECK_IN' : 'ATTENDANCE_CHECK_OUT', 'AttendanceRecord', { matchPercent });
    saveState(st);
    return { record: rec, matchScore: score, matchPercent, verified: true } as T;
  }

  if (path === '/attendance' && method === 'GET') {
    const isStaffView = ['SUPER_ADMIN', 'HOSTEL_ADMIN', 'SUPERVISOR', 'SECURITY'].includes(me?.role || '');
    let items = isStaffView ? st.attendance : st.attendance.filter((a) => a.userId === me?.id);
    if (qs.get('date')) items = items.filter((a) => a.date === qs.get('date'));
    return {
      items,
      summary: {
        total: items.length,
        present: items.filter((r) => r.status === 'PRESENT').length,
        late: items.filter((r) => r.status === 'LATE').length,
        checkedOut: items.filter((r) => r.status === 'CHECKED_OUT').length,
        faceVerified: items.filter((r) => r.verificationMethod === 'FACE_VERIFIED').length,
        enrolledCount: Object.keys(st.faceProfiles).length,
        totalUsers: st.users.length,
      },
    } as T;
  }

  if (path === '/attendance/manual' && method === 'POST') {
    const target = st.users.find((u) => u.id === body.userId) || st.users[0];
    const rec = {
      id: uid('att'),
      hostelId: target.hostelId,
      userId: target.id,
      date: body.date,
      checkInAt: new Date().toISOString(),
      checkOutAt: body.status === 'CHECKED_OUT' ? new Date().toISOString() : null,
      status: body.status,
      verificationMethod: 'MANUAL_ADMIN',
      matchScore: null,
      livenessPassed: false,
      notes: body.notes,
      user: { id: target.id, fullName: target.fullName, email: target.email, role: target.role },
      verifiedBy: { fullName: me?.fullName || 'Admin' },
    };
    st.attendance.unshift(rec);
    saveState(st);
    return { record: rec } as T;
  }

  if (path.startsWith('/attendance/face/') && method === 'DELETE') {
    const uidDel = path.split('/')[3];
    delete st.faceProfiles[uidDel];
    saveState(st);
    return { message: 'Face template deleted' } as T;
  }

  return {} as T;
}

export function demoExportCsv(path: string): string {
  const st = loadState();
  if (path.startsWith('/attendance')) {
    const rows = st.attendance.map((a) => [a.date, a.user.fullName, a.status, a.verificationMethod, a.matchScore ?? '', a.checkInAt ?? '', a.checkOutAt ?? ''].join(','));
    return ['Date,Name,Status,Method,Match,Check In,Check Out', ...rows].join('\n');
  }
  const rows = st.tickets.map((t) => [t.ticketNumber, t.title, t.priority, t.status, t.assignedTo?.fullName || 'Unassigned'].join(','));
  return ['Ticket #,Title,Priority,Status,Assigned To', ...rows].join('\n');
}
