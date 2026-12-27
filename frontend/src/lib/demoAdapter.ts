import { cosineSimilarity } from './faceVerify';

/**
 * Interactive Static Preview Adapter — ONLY activated when built with VITE_DEMO_MODE=true
 * (Vercel / GitHub Pages static preview without a hosted backend).
 * Strictly enforces ONLY 3 logins: Warden, Student, and Main Gate / Security.
 */

const STORE_KEY = 'hostelcare_3login_v2';

interface DemoState {
  currentUserId: string | null;
  hostels: any[];
  buildings: any[];
  categories: any[];
  users: any[];
  outpasses: any[];
  tickets: any[];
  notifications: any[];
  auditLogs: any[];
  faceProfiles: Record<string, { descriptor: number[]; enrolledAt: string; updatedAt: string }>;
  attendance: any[];
}

function uid(prefix: string) {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}-${Date.now().toString(36)}`;
}

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

function initialState(): DemoState {
  const hostel = {
    id: 'h-main',
    code: 'MAIN',
    name: 'HostelCare Residence',
    address: 'University Campus, Main Block',
    timezone: 'Asia/Kolkata',
    officeHours: 'Mon-Sun 06:00 - 22:00',
    emergencyContact: '+91-90000-11223 (Duty Warden)',
    reopenWindowDays: 7,
  };

  const cats = [
    { id: 'c-plumb', hostelId: hostel.id, name: 'Plumbing & Water', slug: 'plumbing', defaultPriority: 'HIGH', slaResponseMinutes: 60, slaResolutionMinutes: 360 },
    { id: 'c-elec', hostelId: hostel.id, name: 'Electrical', slug: 'electrical', defaultPriority: 'HIGH', slaResponseMinutes: 45, slaResolutionMinutes: 240 },
    { id: 'c-clean', hostelId: hostel.id, name: 'Cleanliness', slug: 'cleaning', defaultPriority: 'NORMAL', slaResponseMinutes: 120, slaResolutionMinutes: 720 },
    { id: 'c-furn', hostelId: hostel.id, name: 'Room Furniture', slug: 'furniture', defaultPriority: 'NORMAL', slaResponseMinutes: 180, slaResolutionMinutes: 1440 },
    { id: 'c-wifi', hostelId: hostel.id, name: 'Wi-Fi / Internet', slug: 'wifi-network', defaultPriority: 'NORMAL', slaResponseMinutes: 120, slaResolutionMinutes: 480 },
    { id: 'c-other', hostelId: hostel.id, name: 'Hostel Premises / Other', slug: 'safety', defaultPriority: 'NORMAL', slaResponseMinutes: 120, slaResolutionMinutes: 720 },
  ];

  // EXACTLY 3 LOGINS ONLY
  const users: any[] = [
    {
      id: 'u-warden',
      email: 'warden@hostelcare.local',
      fullName: 'Rajesh Sharma (Warden)',
      phone: '+91-98000-00001',
      role: 'HOSTEL_ADMIN',
      hostelId: hostel.id,
      isActive: true,
      mustChangePassword: false,
      hostel,
      notificationPref: { inAppEmergency: true, inAppUpdates: true, emailEnabled: false, emailEmergency: false },
    },
    {
      id: 'u-student',
      email: 'student@hostelcare.local',
      fullName: 'Asha Reddy (Student)',
      phone: '+91-98000-00002',
      role: 'RESIDENT',
      hostelId: hostel.id,
      isActive: true,
      mustChangePassword: false,
      hostel,
      residentProfile: {
        id: 'rp-1',
        studentId: 'STU-2026-101',
        status: 'ACTIVE',
        allocations: [
          {
            id: 'al-1',
            room: {
              id: 'r-101',
              number: 'A-101',
              roomType: 'DOUBLE',
              building: { id: 'b-a', name: 'Block A', code: 'BLK-A' },
              floor: { id: 'f-1', label: 'Floor 1', number: 1 },
            },
            bed: { id: 'bed-1', label: 'A-101-A' },
          },
        ],
      },
      notificationPref: { inAppEmergency: true, inAppUpdates: true, emailEnabled: false, emailEmergency: false },
    },
    {
      id: 'u-gate',
      email: 'gate@hostelcare.local',
      fullName: 'Suresh Kumar (Main Gate)',
      phone: '+91-98000-00003',
      role: 'SECURITY',
      hostelId: hostel.id,
      isActive: true,
      mustChangePassword: false,
      hostel,
      notificationPref: { inAppEmergency: true, inAppUpdates: true, emailEnabled: false, emailEmergency: false },
    },
  ];

  const now = Date.now();
  const studentSummary = {
    id: 'u-student',
    fullName: 'Asha Reddy (Student)',
    email: 'student@hostelcare.local',
    phone: '+91-98000-00002',
    residentProfile: {
      studentId: 'STU-2026-101',
      allocations: [{ room: { number: 'A-101', building: { name: 'Block A' } } }],
    },
  };

  return {
    currentUserId: null,
    hostels: [hostel],
    buildings: [
      {
        id: 'b-a',
        hostelId: hostel.id,
        code: 'BLK-A',
        name: 'Block A',
        hostel,
        floors: [
          {
            id: 'f-1',
            number: 1,
            label: 'Floor 1',
            rooms: [
              { id: 'r-101', number: 'A-101', roomType: 'DOUBLE', capacity: 2, status: 'ACTIVE', building: { name: 'Block A' } },
              { id: 'r-102', number: 'A-102', roomType: 'DOUBLE', capacity: 2, status: 'ACTIVE', building: { name: 'Block A' } },
            ],
          },
        ],
      },
    ],
    categories: cats,
    users,
    outpasses: [
      {
        id: 'op-1',
        passCode: 'OP-DEMO-1001',
        hostelId: hostel.id,
        studentId: 'u-student',
        student: studentSummary,
        destination: 'City Library & Stationery Market',
        reason: 'Picking up semester reference books',
        parentPhone: '+91-98111-22334',
        outTimePlanned: new Date(now + 2 * 3600000).toISOString(),
        returnPlanned: new Date(now + 6 * 3600000).toISOString(),
        status: 'PENDING',
        wardenNote: null,
        actualExitAt: null,
        actualEntryAt: null,
        createdAt: new Date(now - 1800000).toISOString(),
      },
      {
        id: 'op-2',
        passCode: 'OP-DEMO-1002',
        hostelId: hostel.id,
        studentId: 'u-student',
        student: studentSummary,
        destination: 'Home (Weekend Visit)',
        reason: 'Approved family visit over the weekend',
        parentPhone: '+91-98111-22334',
        outTimePlanned: new Date(now + 3600000).toISOString(),
        returnPlanned: new Date(now + 48 * 3600000).toISOString(),
        status: 'APPROVED',
        wardenNote: 'Return before 8:00 PM Sunday.',
        decidedBy: { fullName: 'Rajesh Sharma (Warden)' },
        decidedAt: new Date(now - 3600000).toISOString(),
        actualExitAt: null,
        actualEntryAt: null,
        createdAt: new Date(now - 7200000).toISOString(),
      },
    ],
    tickets: [
      {
        id: 'cmp-1',
        ticketNumber: 'CMP-MAIN-1001',
        hostelId: hostel.id,
        hostel,
        building: { id: 'b-a', name: 'Block A', code: 'BLK-A' },
        room: { id: 'r-101', number: 'A-101' },
        category: cats[0],
        createdBy: { id: 'u-student', fullName: 'Asha Reddy (Student)' },
        assignedTo: null,
        title: 'Washbasin tap dripping in Room A-101',
        description: 'Tap continuously drips even when turned fully off.',
        priority: 'HIGH',
        status: 'SUBMITTED',
        preferredAccessTime: 'Weekdays after 4 PM',
        slaDueAt: new Date(now + 8 * 3600000).toISOString(),
        isEscalated: false,
        labourMinutes: 0,
        createdAt: new Date(now - 3600000).toISOString(),
        updatedAt: new Date(now - 3600000).toISOString(),
        attachments: [],
        comments: [],
        statusHistory: [
          {
            id: 'sh-1',
            fromStatus: null,
            toStatus: 'SUBMITTED',
            reason: 'Reported by student',
            createdAt: new Date(now - 3600000).toISOString(),
            changedBy: { id: 'u-student', fullName: 'Asha Reddy (Student)', role: 'RESIDENT' },
          },
        ],
        assignments: [],
        partsUsed: [],
        feedback: null,
        _count: { attachments: 0, comments: 0 },
      },
    ],
    notifications: [
      {
        id: 'n-1',
        userId: 'u-warden',
        type: 'OUTPASS_REQUESTED',
        title: 'Pending Outpass: OP-DEMO-1001',
        body: 'Asha Reddy requested an outpass to City Library & Stationery Market.',
        isRead: false,
        createdAt: new Date(now - 1800000).toISOString(),
      },
    ],
    auditLogs: [],
    faceProfiles: {},
    attendance: [],
  };
}

function loadState(): DemoState {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (raw) return JSON.parse(raw) as DemoState;
  } catch {
    // ignore
  }
  const st = initialState();
  saveState(st);
  return st;
}

function saveState(st: DemoState) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(st));
  } catch {
    // ignore
  }
}

function pushNotif(st: DemoState, userId: string, type: string, title: string, body: string, ticketId?: string) {
  st.notifications.unshift({
    id: uid('n'),
    userId,
    type,
    title,
    body,
    ticketId: ticketId || null,
    isRead: false,
    createdAt: new Date().toISOString(),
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

  // Auth (strictly 3 logins only!)
  if (path === '/auth/login' && method === 'POST') {
    const email = String(body.email || '').trim().toLowerCase();
    const u = st.users.find((x) => x.email.toLowerCase() === email);
    if (!u || body.password !== 'ChangeMe123!') {
      throw new Error('Use one of the 3 logins (Warden, Student, or Main Gate) with password ChangeMe123!');
    }
    st.currentUserId = u.id;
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
    return { message: 'Please contact the Hostel Warden to reset your password.' } as T;
  }

  if (path === '/auth/change-password' && method === 'POST') {
    return { message: 'Password updated (preview mode).' } as T;
  }

  // Notifications
  if (path === '/dashboard/notifications') {
    const items = st.notifications.filter((n) => !n.userId || n.userId === me?.id);
    return { items, unreadCount: items.filter((n) => !n.isRead).length } as T;
  }
  if (path === '/dashboard/notifications/read-all' && method === 'POST') {
    st.notifications.filter((n) => !n.userId || n.userId === me?.id).forEach((n) => (n.isRead = true));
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

  if (path === '/dashboard/summary') {
    let list = st.tickets;
    if (me?.role === 'RESIDENT') list = list.filter((t) => t.createdBy.id === me.id);
    const open = list.filter((t) => !['RESOLVED', 'CLOSED', 'REJECTED'].includes(t.status));
    return {
      kpis: { totalTickets: list.length, openCount: open.length, overdueCount: 0, emergencyCount: 0, resolvedCount: list.length - open.length, avgResolutionHours: 3.5, avgRating: 4.8, lowStockCount: 0, pendingPmTasks: 0, unreadNotifications: 0 },
      emergencyList: [],
      byStatus: [],
      byPriority: [],
      byCategory: [],
      technicianWorkload: [],
      recentTickets: list.slice(0, 5),
      emailConfigured: false,
    } as T;
  }

  // Outpass & Main Gate
  if (path === '/outpasses' && method === 'GET') {
    let items = [...st.outpasses];
    if (me?.role === 'RESIDENT') items = items.filter((o) => o.studentId === me.id);
    if (me?.role === 'SECURITY') items = items.filter((o) => ['APPROVED', 'EXITED', 'RETURNED'].includes(o.status));
    if (qs.get('status')) items = items.filter((o) => o.status === qs.get('status'));
    const q = (qs.get('search') || '').toLowerCase();
    if (q) items = items.filter((o) => o.passCode.toLowerCase().includes(q) || o.destination.toLowerCase().includes(q) || o.student.fullName.toLowerCase().includes(q));
    return {
      items,
      summary: {
        total: items.length,
        pending: items.filter((o) => o.status === 'PENDING').length,
        approved: items.filter((o) => o.status === 'APPROVED').length,
        exited: items.filter((o) => o.status === 'EXITED').length,
        returned: items.filter((o) => o.status === 'RETURNED').length,
        rejected: items.filter((o) => o.status === 'REJECTED').length,
      },
    } as T;
  }

  if (path === '/outpasses' && method === 'POST') {
    if (!me || me.role !== 'RESIDENT') throw new Error('Only students can request outpasses');
    const code = `OP-${Math.random().toString(36).slice(2, 5).toUpperCase()}-${Math.floor(1000 + Math.random() * 8999)}`;
    const op = {
      id: uid('op'),
      passCode: code,
      hostelId: 'h-main',
      studentId: me.id,
      student: me,
      destination: body.destination,
      reason: body.reason,
      parentPhone: body.parentPhone,
      outTimePlanned: body.outTimePlanned,
      returnPlanned: body.returnPlanned,
      status: 'PENDING',
      wardenNote: null,
      actualExitAt: null,
      actualEntryAt: null,
      createdAt: new Date().toISOString(),
    };
    st.outpasses.unshift(op);
    pushNotif(st, 'u-warden', 'OUTPASS_REQUESTED', `New Outpass Request: ${code}`, `${me.fullName} requested leave to ${op.destination}.`);
    saveState(st);
    return { outpass: op } as T;
  }

  const opDecide = path.match(/^\/outpasses\/([^/]+)\/decision$/);
  if (opDecide && method === 'POST') {
    const op = st.outpasses.find((x) => x.id === opDecide[1]);
    if (!op) throw new Error('Outpass not found');
    op.status = body.decision;
    op.wardenNote = body.wardenNote || null;
    op.decidedBy = { fullName: me?.fullName || 'Warden' };
    op.decidedAt = new Date().toISOString();
    pushNotif(
      st,
      op.studentId,
      body.decision === 'APPROVED' ? 'OUTPASS_APPROVED' : 'OUTPASS_REJECTED',
      `Outpass ${op.passCode} ${body.decision === 'APPROVED' ? 'Approved' : 'Rejected'}`,
      body.decision === 'APPROVED' ? `Approved for ${op.destination}. Show ${op.passCode} at Main Gate.` : `Rejected: ${body.wardenNote || ''}`
    );
    saveState(st);
    return { outpass: op } as T;
  }

  const opGate = path.match(/^\/outpasses\/([^/]+)\/gate-log$/);
  if (opGate && method === 'POST') {
    const op = st.outpasses.find((x) => x.id === opGate[1]);
    if (!op) throw new Error('Outpass not found');
    const nowIso = new Date().toISOString();
    const timeLabel = new Date(nowIso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
    if (body.action === 'EXIT') {
      op.status = 'EXITED';
      op.actualExitAt = nowIso;
      op.exitMarkedBy = { fullName: me?.fullName || 'Main Gate' };
    } else {
      op.status = 'RETURNED';
      op.actualEntryAt = nowIso;
      op.entryMarkedBy = { fullName: me?.fullName || 'Main Gate' };
    }
    const title =
      body.action === 'EXIT'
        ? `Gate EXIT: ${op.student.fullName} left at ${timeLabel}`
        : `Gate ENTRY: ${op.student.fullName} returned at ${timeLabel}`;
    pushNotif(st, 'u-warden', body.action === 'EXIT' ? 'GATE_EXIT' : 'GATE_ENTRY', title, `Pass ${op.passCode} • ${op.destination}`);
    pushNotif(st, op.studentId, body.action === 'EXIT' ? 'GATE_EXIT' : 'GATE_ENTRY', body.action === 'EXIT' ? `Exit recorded at ${timeLabel}` : `Return entry recorded at ${timeLabel}`, `Pass ${op.passCode} verified at Main Gate.`);
    saveState(st);
    return { outpass: op, notificationSent: title } as T;
  }

  // Hostels & categories for complaints
  if (path === '/hostels') return { items: st.hostels } as T;
  if (path === '/hostels/categories') return { items: st.categories } as T;
  if (path === '/hostels/rooms/list') {
    const rooms = st.buildings.flatMap((b) => b.floors.flatMap((f: any) => f.rooms));
    return { items: rooms } as T;
  }
  if (path === '/users') return { items: st.users, pagination: { page: 1, limit: 50, total: st.users.length, totalPages: 1 } } as T;
  if (path === '/users/technicians') return { items: [] } as T;
  if (path === '/assets') return { items: [] } as T;
  if (path === '/inventory/items') return { items: [], lowStockCount: 0 } as T;

  // Complaints (Tickets)
  if (path === '/tickets' && method === 'GET') {
    let list = [...st.tickets];
    if (me?.role === 'RESIDENT') list = list.filter((t) => t.createdBy.id === me.id);
    if (qs.get('status')) list = list.filter((t) => t.status === qs.get('status'));
    if (qs.get('priority')) list = list.filter((t) => t.priority === qs.get('priority'));
    return { items: list, pagination: { page: 1, limit: 20, total: list.length, totalPages: 1 } } as T;
  }
  if (path === '/tickets' && method === 'POST') {
    const cat = st.categories.find((c) => c.id === body.categoryId) || st.categories[0];
    const num = `CMP-MAIN-${1001 + st.tickets.length}`;
    const t = {
      id: uid('cmp'),
      ticketNumber: num,
      hostelId: 'h-main',
      hostel: st.hostels[0],
      building: { id: 'b-a', name: 'Block A', code: 'BLK-A' },
      room: { id: 'r-101', number: 'A-101' },
      category: cat,
      createdBy: { id: me.id, fullName: me.fullName },
      assignedTo: null,
      title: body.title,
      description: body.description,
      priority: body.priority || 'NORMAL',
      status: 'SUBMITTED',
      preferredAccessTime: body.preferredAccessTime,
      slaDueAt: new Date(Date.now() + 86400000).toISOString(),
      isEscalated: body.priority === 'EMERGENCY',
      labourMinutes: 0,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      attachments: [],
      comments: [],
      statusHistory: [{ id: uid('sh'), fromStatus: null, toStatus: 'SUBMITTED', reason: 'Submitted to Warden', createdAt: new Date().toISOString(), changedBy: { id: me.id, fullName: me.fullName, role: me.role } }],
      assignments: [],
      partsUsed: [],
      feedback: null,
      _count: { attachments: 0, comments: 0 },
    };
    st.tickets.unshift(t);
    pushNotif(st, 'u-warden', 'TICKET_CREATED', `New Complaint ${num}`, `${me.fullName}: ${t.title}`, t.id);
    saveState(st);
    return { ticket: t } as T;
  }
  const tMatch = path.match(/^\/tickets\/([^/]+)(?:\/(.+))?$/);
  if (tMatch) {
    const [, tid, sub] = tMatch;
    const t = st.tickets.find((x) => x.id === tid);
    if (!t) throw new Error('Complaint not found');
    if (!sub && method === 'GET') return { ticket: t } as T;
    if (sub === 'comments' && method === 'POST') {
      const c = { id: uid('cm'), body: body.body, isInternal: false, createdAt: new Date().toISOString(), author: { id: me.id, fullName: me.fullName, role: me.role } };
      t.comments.push(c);
      saveState(st);
      return { comment: c } as T;
    }
    if (sub === 'status' && method === 'POST') {
      const prev = t.status;
      t.status = body.status;
      if (body.resolutionNotes) t.resolutionNotes = body.resolutionNotes;
      t.statusHistory.push({ id: uid('sh'), fromStatus: prev, toStatus: body.status, reason: body.reason, createdAt: new Date().toISOString(), changedBy: { id: me.id, fullName: me.fullName, role: me.role } });
      pushNotif(st, t.createdBy.id, 'TICKET_STATUS', `Complaint ${t.ticketNumber}: ${body.status}`, t.title, t.id);
      saveState(st);
      return { ticket: t } as T;
    }
    if (sub === 'feedback' && method === 'POST') {
      t.feedback = { id: uid('fb'), rating: body.rating, comment: body.comment };
      t.status = 'CLOSED';
      saveState(st);
      return { feedback: t.feedback } as T;
    }
    if (sub === 'attachments' && method === 'POST') return { attachments: [] } as T;
  }

  // Face-Verified Attendance ONLY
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
    saveState(st);
    return { faceProfile: { id: `fp-${me.id}`, enrolledAt: nowIso, updatedAt: nowIso } } as T;
  }

  if (path === '/attendance/verify' && method === 'POST') {
    if (!me) throw new Error('Unauthorized');
    const prof = st.faceProfiles[me.id];
    if (!prof) throw new Error('Please enroll your face first.');
    const score = cosineSimilarity(prof.descriptor, body.descriptor);
    const matchPercent = Math.round(score * 100);
    if (score < 0.78) {
      throw new Error(`Face verification failed (${matchPercent}% match; need >= 78%). Please face the camera in good lighting.`);
    }
    const today = todayStr();
    const nowIso = new Date().toISOString();
    let rec = st.attendance.find((a) => a.userId === me.id && a.date === today);
    if (body.action === 'CHECK_IN') {
      if (rec?.checkInAt) throw new Error('You have already marked presence today.');
      rec = {
        id: uid('att'),
        hostelId: 'h-main',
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
    pushNotif(st, 'u-warden', 'ATTENDANCE', `${me.fullName} verified presence (${matchPercent}%)`, `Face-verified ${body.action} on ${today}.`);
    saveState(st);
    return { record: rec, matchScore: score, matchPercent, verified: true } as T;
  }

  if (path === '/attendance' && method === 'GET') {
    const isStaffView = ['SUPER_ADMIN', 'HOSTEL_ADMIN', 'SECURITY'].includes(me?.role || '');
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
    if (me?.role !== 'HOSTEL_ADMIN') throw new Error('Only Warden can manually override attendance.');
    const target = st.users.find((u) => u.id === body.userId) || st.users[1];
    const rec = {
      id: uid('att'),
      hostelId: 'h-main',
      userId: target.id,
      date: body.date,
      checkInAt: new Date().toISOString(),
      status: body.status,
      verificationMethod: 'MANUAL_ADMIN',
      notes: body.notes,
      user: target,
      verifiedBy: { fullName: me.fullName },
    };
    st.attendance.unshift(rec);
    saveState(st);
    return { record: rec } as T;
  }

  if (path.startsWith('/attendance/face/') && method === 'DELETE') {
    delete st.faceProfiles[path.split('/')[3]];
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
  const rows = st.tickets.map((t) => [t.ticketNumber, t.title, t.priority, t.status].join(','));
  return ['Complaint #,Title,Priority,Status', ...rows].join('\n');
}
