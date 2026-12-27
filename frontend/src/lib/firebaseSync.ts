import { initializeApp, getApps, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  updatePassword,
  sendPasswordResetEmail,
  type Auth,
} from 'firebase/auth';
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  addDoc,
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  onSnapshot,
  type Firestore,
  type Unsubscribe,
} from 'firebase/firestore';
import { cosineSimilarity } from './faceVerify';
import type { Role, User } from '../types';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || '',
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || '',
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || '',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || '',
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || '',
  appId: import.meta.env.VITE_FIREBASE_APP_ID || '',
};

export const FIREBASE_ENABLED = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);

let appInstance: FirebaseApp | null = null;
let authInstance: Auth | null = null;
let dbInstance: Firestore | null = null;

function ensureFirebase() {
  if (!appInstance) {
    appInstance = getApps().length ? getApps()[0] : initializeApp(firebaseConfig);
    authInstance = getAuth(appInstance);
    dbInstance = getFirestore(appInstance);
  }
  return { app: appInstance, auth: authInstance!, db: dbInstance! };
}

const HOSTEL_INFO = {
  id: 'main',
  code: 'MAIN',
  name: 'HostelCare Residence',
  address: 'University Campus, Main Block',
  timezone: 'Asia/Kolkata',
  officeHours: 'Mon-Sun 06:00 - 22:00',
  emergencyContact: '+91-90000-11223 (Duty Warden)',
  reopenWindowDays: 7,
};

const CATEGORIES = [
  { id: 'plumbing', hostelId: 'main', name: 'Plumbing & Water', slug: 'plumbing', defaultPriority: 'HIGH', slaResponseMinutes: 60, slaResolutionMinutes: 360 },
  { id: 'electrical', hostelId: 'main', name: 'Electrical', slug: 'electrical', defaultPriority: 'HIGH', slaResponseMinutes: 45, slaResolutionMinutes: 240 },
  { id: 'cleaning', hostelId: 'main', name: 'Cleanliness', slug: 'cleaning', defaultPriority: 'NORMAL', slaResponseMinutes: 120, slaResolutionMinutes: 720 },
  { id: 'furniture', hostelId: 'main', name: 'Room Furniture', slug: 'furniture', defaultPriority: 'NORMAL', slaResponseMinutes: 180, slaResolutionMinutes: 1440 },
  { id: 'wifi-network', hostelId: 'main', name: 'Wi-Fi / Internet', slug: 'wifi-network', defaultPriority: 'NORMAL', slaResponseMinutes: 120, slaResolutionMinutes: 480 },
  { id: 'safety', hostelId: 'main', name: 'Hostel Premises / Other', slug: 'safety', defaultPriority: 'NORMAL', slaResponseMinutes: 120, slaResolutionMinutes: 720 },
];

const ROLE_BY_EMAIL: Record<string, { role: Role; fullName: string; phone: string; roomNumber: string | null }> = {
  'warden@hostelcare.local': { role: 'HOSTEL_ADMIN', fullName: 'Rajesh Sharma (Warden)', phone: '+91-98000-00001', roomNumber: null },
  'student@hostelcare.local': { role: 'RESIDENT', fullName: 'Asha Reddy (Student)', phone: '+91-98000-00002', roomNumber: 'A-101' },
  'gate@hostelcare.local': { role: 'SECURITY', fullName: 'Suresh Kumar (Main Gate)', phone: '+91-98000-00003', roomNumber: null },
};

function todayStr() {
  return new Date().toISOString().slice(0, 10);
}

function isLateNow(): boolean {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const h = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
  const m = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
  return h > 9 || (h === 9 && m > 30);
}

function toClientUser(uid: string, data: Record<string, any>): User {
  const roomNum = data.roomNumber as string | null;
  return {
    id: uid,
    email: data.email,
    fullName: data.fullName,
    phone: data.phone ?? null,
    role: data.role as Role,
    hostelId: data.hostelId || 'main',
    isActive: true,
    mustChangePassword: false,
    hostel: HOSTEL_INFO,
    residentProfile:
      data.role === 'RESIDENT'
        ? {
            id: `rp-${uid}`,
            studentId: data.studentId || 'STU-2026-101',
            status: 'ACTIVE',
            allocations: roomNum
              ? [
                  {
                    id: `al-${uid}`,
                    room: {
                      id: `r-${roomNum}`,
                      number: roomNum,
                      roomType: 'DOUBLE',
                      building: { id: 'b-a', name: 'Block A', code: 'BLK-A' },
                      floor: { id: 'f-1', label: 'Floor 1', number: 1 },
                    },
                    bed: { id: 'bed-a', label: `${roomNum}-A` },
                  },
                ]
              : [],
          }
        : null,
    notificationPref: { inAppEmergency: true, inAppUpdates: true, emailEnabled: false, emailEmergency: false },
  };
}

async function getCurrentUserProfile(): Promise<User | null> {
  const { auth, db } = ensureFirebase();
  const fbUser = auth.currentUser;
  if (!fbUser) return null;
  const ref = doc(db, 'users', fbUser.uid);
  const snap = await getDoc(ref);
  if (snap.exists()) return toClientUser(fbUser.uid, snap.data());
  const email = (fbUser.email || '').toLowerCase();
  const preset = ROLE_BY_EMAIL[email] ?? { role: 'RESIDENT' as Role, fullName: fbUser.email || 'Student', phone: '', roomNumber: 'A-101' };
  const profileData = {
    email,
    fullName: preset.fullName,
    phone: preset.phone,
    role: preset.role,
    hostelId: 'main',
    roomNumber: preset.roomNumber,
    createdAt: new Date().toISOString(),
  };
  await setDoc(ref, profileData);
  return toClientUser(fbUser.uid, profileData);
}

export function waitForFirebaseAuth(): Promise<User | null> {
  const { auth } = ensureFirebase();
  return new Promise((resolve) => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      unsub();
      if (!fbUser) return resolve(null);
      try {
        resolve(await getCurrentUserProfile());
      } catch {
        resolve(null);
      }
    });
  });
}

/**
 * Subscribe to real-time Firestore changes across ALL connected devices.
 */
export function subscribeFirebaseRealtime(
  user: User,
  onChange: () => void,
  onNotification?: (notif: { title: string; body: string; type: string }) => void
): () => void {
  const { db } = ensureFirebase();
  const unsubs: Unsubscribe[] = [];
  let initialNotifSnapshot = true;

  // Outpasses listener
  const outpassQ =
    user.role === 'RESIDENT'
      ? query(collection(db, 'outpasses'), where('studentId', '==', user.id))
      : user.role === 'SECURITY'
      ? query(collection(db, 'outpasses'), where('status', 'in', ['APPROVED', 'EXITED', 'RETURNED']))
      : query(collection(db, 'outpasses'));
  unsubs.push(onSnapshot(outpassQ, () => onChange(), () => {}));

  // Tickets (complaints) listener
  const ticketsQ =
    user.role === 'RESIDENT'
      ? query(collection(db, 'tickets'), where('createdById', '==', user.id))
      : query(collection(db, 'tickets'));
  unsubs.push(onSnapshot(ticketsQ, () => onChange(), () => {}));

  // Attendance listener
  const attQ =
    user.role === 'RESIDENT'
      ? query(collection(db, 'attendance'), where('userId', '==', user.id))
      : query(collection(db, 'attendance'));
  unsubs.push(onSnapshot(attQ, () => onChange(), () => {}));

  // Live Notifications listener (shows instant toast on new Gate Exit/Entry or Outpass events!)
  const notifQ = query(collection(db, 'notifications'), orderBy('createdAt', 'desc'));
  unsubs.push(
    onSnapshot(
      notifQ,
      (snap) => {
        if (!initialNotifSnapshot && onNotification) {
          for (const ch of snap.docChanges()) {
            if (ch.type === 'added') {
              const d = ch.doc.data();
              if (d.userId === user.id || d.targetRole === user.role) {
                onNotification({ title: d.title, body: d.body, type: d.type });
              }
            }
          }
        }
        initialNotifSnapshot = false;
        onChange();
      },
      () => {}
    )
  );

  return () => unsubs.forEach((u) => u());
}

async function createNotif(data: { userId?: string | null; targetRole?: Role | null; type: string; title: string; body: string; ticketId?: string | null }) {
  const { db } = ensureFirebase();
  await addDoc(collection(db, 'notifications'), {
    userId: data.userId ?? null,
    targetRole: data.targetRole ?? null,
    type: data.type,
    title: data.title,
    body: data.body,
    ticketId: data.ticketId ?? null,
    isRead: false,
    createdAt: new Date().toISOString(),
  });
}

export async function firebaseRequest<T = any>(pathWithQuery: string, options: RequestInit = {}): Promise<T> {
  const { auth, db } = ensureFirebase();
  const [rawPath, rawQs] = pathWithQuery.split('?');
  const path = rawPath || '/';
  const qs = new URLSearchParams(rawQs || '');
  const method = (options.method || 'GET').toUpperCase();
  const body = options.body && !(options.body instanceof FormData) ? JSON.parse(String(options.body)) : {};

  // ---- AUTH ----
  if (path === '/auth/login' && method === 'POST') {
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    let cred;
    try {
      cred = await signInWithEmailAndPassword(auth, email, password);
    } catch (err: any) {
      // Auto-provision the 3 official HostelCare accounts on first login if not yet created in Firebase Auth
      if (
        (err?.code === 'auth/user-not-found' || err?.code === 'auth/invalid-credential') &&
        ROLE_BY_EMAIL[email] &&
        password === 'ChangeMe123!'
      ) {
        try {
          cred = await createUserWithEmailAndPassword(auth, email, password);
        } catch {
          throw new Error('Invalid email or password.');
        }
      } else {
        throw new Error(err?.message || 'Invalid email or password.');
      }
    }
    const profile = await getCurrentUserProfile();
    if (!profile) throw new Error('Failed to load user profile');
    return { accessToken: await cred.user.getIdToken(), user: profile } as T;
  }

  if (path === '/auth/refresh' && method === 'POST') {
    const user = await waitForFirebaseAuth();
    if (!user) throw new Error('Not signed in');
    const token = await auth.currentUser?.getIdToken();
    return { accessToken: token || '', user } as T;
  }

  if (path === '/auth/logout' && method === 'POST') {
    await signOut(auth);
    return { message: 'Logged out' } as T;
  }

  if (path === '/auth/me') {
    const user = await getCurrentUserProfile();
    if (!user) throw new Error('Unauthorized');
    return { user, emailConfigured: true } as T;
  }

  if (path === '/auth/forgot-password' && method === 'POST') {
    await sendPasswordResetEmail(auth, String(body.email || '').trim());
    return { message: 'Password reset email sent.' } as T;
  }

  if (path === '/auth/change-password' && method === 'POST') {
    if (!auth.currentUser) throw new Error('Unauthorized');
    await updatePassword(auth.currentUser, String(body.newPassword));
    return { message: 'Password updated successfully.' } as T;
  }

  const me = await getCurrentUserProfile();
  if (!me) throw new Error('Authentication required');

  // ---- STATIC METADATA ----
  if (path === '/hostels') return { items: [HOSTEL_INFO] } as T;
  if (path === '/hostels/categories') return { items: CATEGORIES } as T;
  if (path === '/hostels/rooms/list') {
    return { items: [{ id: 'r-A-101', number: 'A-101', building: { name: 'Block A' } }, { id: 'r-A-102', number: 'A-102', building: { name: 'Block A' } }] } as T;
  }
  if (path === '/users') {
    const snap = await getDocs(collection(db, 'users'));
    const items = snap.docs.map((d) => toClientUser(d.id, d.data()));
    return { items, pagination: { page: 1, limit: 50, total: items.length, totalPages: 1 } } as T;
  }
  if (path === '/users/technicians') return { items: [] } as T;

  // ---- NOTIFICATIONS ----
  if (path === '/dashboard/notifications') {
    const snap = await getDocs(query(collection(db, 'notifications'), orderBy('createdAt', 'desc')));
    const items = snap.docs
      .map((d) => ({ id: d.id, ...(d.data() as any) }))
      .filter((n) => n.userId === me.id || n.targetRole === me.role)
      .slice(0, 50);
    return { items, unreadCount: items.filter((n) => !n.isRead).length } as T;
  }
  if (path === '/dashboard/notifications/read-all' && method === 'POST') {
    const snap = await getDocs(collection(db, 'notifications'));
    await Promise.all(
      snap.docs
        .filter((d) => {
          const data = d.data();
          return !data.isRead && (data.userId === me.id || data.targetRole === me.role);
        })
        .map((d) => updateDoc(d.ref, { isRead: true }))
    );
    return { ok: true } as T;
  }
  if (path.match(/^\/dashboard\/notifications\/[^/]+\/read$/) && method === 'POST') {
    const id = path.split('/')[3];
    await updateDoc(doc(db, 'notifications', id), { isRead: true });
    return { ok: true } as T;
  }

  // ---- DASHBOARD SUMMARY ----
  if (path === '/dashboard/summary') {
    const q = me.role === 'RESIDENT' ? query(collection(db, 'tickets'), where('createdById', '==', me.id)) : query(collection(db, 'tickets'));
    const snap = await getDocs(q);
    const list = snap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
    const open = list.filter((t) => !['RESOLVED', 'CLOSED', 'REJECTED'].includes(t.status));
    return {
      kpis: { totalTickets: list.length, openCount: open.length, overdueCount: 0, emergencyCount: 0, resolvedCount: list.length - open.length, avgResolutionHours: 0, avgRating: null, lowStockCount: 0, pendingPmTasks: 0, unreadNotifications: 0 },
      emergencyList: [],
      byStatus: [],
      byPriority: [],
      byCategory: [],
      technicianWorkload: [],
      recentTickets: list.slice(0, 5),
      emailConfigured: true,
    } as T;
  }

  // ---- OUTPASSES ----
  if (path === '/outpasses' && method === 'GET') {
    const q =
      me.role === 'RESIDENT'
        ? query(collection(db, 'outpasses'), where('studentId', '==', me.id))
        : me.role === 'SECURITY'
        ? query(collection(db, 'outpasses'), where('status', 'in', ['APPROVED', 'EXITED', 'RETURNED']))
        : query(collection(db, 'outpasses'));
    const snap = await getDocs(q);
    let items = snap.docs
      .map((d) => {
        const x = d.data() as any;
        return {
          id: d.id,
          ...x,
          student: {
            id: x.studentId,
            fullName: x.studentName || 'Student',
            email: x.studentEmail || '',
            residentProfile: x.roomNumber ? { studentId: 'STU', allocations: [{ room: { number: x.roomNumber, building: { name: 'Block A' } } }] } : null,
          },
          decidedBy: x.decidedByName ? { fullName: x.decidedByName } : null,
          exitMarkedBy: x.exitMarkedByName ? { fullName: x.exitMarkedByName } : null,
          entryMarkedBy: x.entryMarkedByName ? { fullName: x.entryMarkedByName } : null,
        };
      })
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

    if (qs.get('status')) items = items.filter((o) => o.status === qs.get('status'));
    const s = (qs.get('search') || '').toLowerCase();
    if (s) items = items.filter((o) => o.passCode?.toLowerCase().includes(s) || o.destination?.toLowerCase().includes(s) || o.student.fullName?.toLowerCase().includes(s));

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
    if (me.role !== 'RESIDENT') throw new Error('Only students can request outpasses');
    const passCode = `OP-${Math.random().toString(36).slice(2, 5).toUpperCase()}-${Math.floor(1000 + Math.random() * 8999)}`;
    const nowIso = new Date().toISOString();
    const docData = {
      passCode,
      hostelId: 'main',
      studentId: me.id,
      studentName: me.fullName,
      studentEmail: me.email,
      roomNumber: me.residentProfile?.allocations?.[0]?.room.number || 'A-101',
      destination: body.destination,
      reason: body.reason,
      parentPhone: body.parentPhone || null,
      outTimePlanned: body.outTimePlanned,
      returnPlanned: body.returnPlanned,
      status: 'PENDING',
      wardenNote: null,
      decidedById: null,
      decidedByName: null,
      decidedAt: null,
      actualExitAt: null,
      exitMarkedById: null,
      exitMarkedByName: null,
      actualEntryAt: null,
      entryMarkedById: null,
      entryMarkedByName: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const ref = await addDoc(collection(db, 'outpasses'), docData);
    await createNotif({
      targetRole: 'HOSTEL_ADMIN',
      type: 'OUTPASS_REQUESTED',
      title: `New Outpass Request: ${passCode}`,
      body: `${me.fullName} requested leave to ${body.destination}.`,
    });
    return { outpass: { id: ref.id, ...docData } } as T;
  }

  const opDec = path.match(/^\/outpasses\/([^/]+)\/decision$/);
  if (opDec && method === 'POST') {
    const ref = doc(db, 'outpasses', opDec[1]);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('Outpass not found');
    const existing = snap.data() as any;
    const nowIso = new Date().toISOString();
    await updateDoc(ref, {
      status: body.decision,
      wardenNote: body.wardenNote || null,
      decidedById: me.id,
      decidedByName: me.fullName,
      decidedAt: nowIso,
      updatedAt: nowIso,
    });
    await createNotif({
      userId: existing.studentId,
      type: body.decision === 'APPROVED' ? 'OUTPASS_APPROVED' : 'OUTPASS_REJECTED',
      title: `Outpass ${existing.passCode} ${body.decision === 'APPROVED' ? 'Approved' : 'Rejected'}`,
      body:
        body.decision === 'APPROVED'
          ? `Approved for ${existing.destination}. Show ${existing.passCode} at the Main Gate.`
          : `Rejected: ${body.wardenNote || ''}`,
    });
    return { outpass: { id: ref.id, ...existing, status: body.decision } } as T;
  }

  const opGate = path.match(/^\/outpasses\/([^/]+)\/gate-log$/);
  if (opGate && method === 'POST') {
    const ref = doc(db, 'outpasses', opGate[1]);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('Outpass not found');
    const existing = snap.data() as any;
    const nowIso = new Date().toISOString();
    const timeLabel = new Date(nowIso).toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit' });
    if (body.action === 'EXIT') {
      await updateDoc(ref, {
        status: 'EXITED',
        actualExitAt: nowIso,
        exitMarkedById: me.id,
        exitMarkedByName: me.fullName,
        updatedAt: nowIso,
      });
    } else {
      await updateDoc(ref, {
        status: 'RETURNED',
        actualEntryAt: nowIso,
        entryMarkedById: me.id,
        entryMarkedByName: me.fullName,
        updatedAt: nowIso,
      });
    }
    const title =
      body.action === 'EXIT'
        ? `Gate EXIT: ${existing.studentName} left at ${timeLabel}`
        : `Gate ENTRY: ${existing.studentName} returned at ${timeLabel}`;
    await createNotif({
      targetRole: 'HOSTEL_ADMIN',
      type: body.action === 'EXIT' ? 'GATE_EXIT' : 'GATE_ENTRY',
      title,
      body: `Pass ${existing.passCode} • ${existing.destination}`,
    });
    await createNotif({
      userId: existing.studentId,
      type: body.action === 'EXIT' ? 'GATE_EXIT' : 'GATE_ENTRY',
      title: body.action === 'EXIT' ? `Exit recorded at ${timeLabel}` : `Return entry recorded at ${timeLabel}`,
      body: `Outpass ${existing.passCode} verified at Main Gate.`,
    });
    return { outpass: { id: ref.id, ...existing }, notificationSent: title } as T;
  }

  // ---- ATTENDANCE & FACE VERIFICATION ----
  if (path === '/attendance/me/status') {
    const today = todayStr();
    const fpSnap = await getDoc(doc(db, 'faceProfiles', me.id));
    const attSnap = await getDoc(doc(db, 'attendance', `${me.id}_${today}`));
    return {
      date: today,
      timezone: 'Asia/Kolkata',
      threshold: 0.78,
      enrolled: fpSnap.exists(),
      faceProfile: fpSnap.exists() ? { id: fpSnap.id, ...(fpSnap.data() as any) } : null,
      todayRecord: attSnap.exists() ? { id: attSnap.id, ...(attSnap.data() as any) } : null,
    } as T;
  }

  if (path === '/attendance/enroll' && method === 'POST') {
    const nowIso = new Date().toISOString();
    await setDoc(doc(db, 'faceProfiles', me.id), {
      userId: me.id,
      hostelId: 'main',
      descriptor: body.descriptor,
      enrolledAt: nowIso,
      updatedAt: nowIso,
    });
    return { faceProfile: { id: me.id, enrolledAt: nowIso, updatedAt: nowIso } } as T;
  }

  if (path === '/attendance/verify' && method === 'POST') {
    const fpSnap = await getDoc(doc(db, 'faceProfiles', me.id));
    if (!fpSnap.exists()) throw new Error('No face template enrolled yet. Please enroll your face first.');
    const stored = (fpSnap.data() as any).descriptor as number[];
    const score = cosineSimilarity(stored, body.descriptor);
    const matchPercent = Math.round(score * 100);
    if (score < 0.78) {
      throw new Error(`Face verification failed (${matchPercent}% match; need at least 78%).`);
    }
    const today = todayStr();
    const attRef = doc(db, 'attendance', `${me.id}_${today}`);
    const existing = await getDoc(attRef);
    const nowIso = new Date().toISOString();
    let record: any;
    if (body.action === 'CHECK_IN') {
      if (existing.exists() && (existing.data() as any).checkInAt) {
        throw new Error('You have already marked presence today.');
      }
      record = {
        userId: me.id,
        userName: me.fullName,
        userEmail: me.email,
        userRole: me.role,
        hostelId: 'main',
        date: today,
        checkInAt: nowIso,
        checkOutAt: null,
        status: isLateNow() ? 'LATE' : 'PRESENT',
        verificationMethod: 'FACE_VERIFIED',
        matchScore: Number(score.toFixed(4)),
        livenessPassed: Boolean(body.livenessPassed),
        notes: null,
        verifiedByName: null,
        createdAt: nowIso,
        updatedAt: nowIso,
      };
      await setDoc(attRef, record);
    } else {
      if (!existing.exists()) throw new Error('Please check in first.');
      const cur = existing.data() as any;
      await updateDoc(attRef, {
        checkOutAt: nowIso,
        status: 'CHECKED_OUT',
        matchScore: Number(score.toFixed(4)),
        updatedAt: nowIso,
      });
      record = { ...cur, checkOutAt: nowIso, status: 'CHECKED_OUT', matchScore: Number(score.toFixed(4)) };
    }
    await createNotif({
      targetRole: 'HOSTEL_ADMIN',
      type: 'ATTENDANCE',
      title: `${me.fullName} verified presence (${matchPercent}%)`,
      body: `Face-verified ${body.action} on ${today}.`,
    });
    return { record: { id: attRef.id, ...record }, matchScore: score, matchPercent, verified: true } as T;
  }

  if (path === '/attendance' && method === 'GET') {
    const q =
      me.role === 'RESIDENT'
        ? query(collection(db, 'attendance'), where('userId', '==', me.id))
        : query(collection(db, 'attendance'));
    const snap = await getDocs(q);
    let items = snap.docs
      .map((d) => {
        const r = d.data() as any;
        return {
          id: d.id,
          ...r,
          user: { id: r.userId, fullName: r.userName, email: r.userEmail, role: r.userRole },
          verifiedBy: r.verifiedByName ? { fullName: r.verifiedByName } : null,
        };
      })
      .sort((a, b) => String(b.date).localeCompare(String(a.date)));
    if (qs.get('date')) items = items.filter((r) => r.date === qs.get('date'));
    const fpCount = me.role === 'RESIDENT' ? 0 : (await getDocs(collection(db, 'faceProfiles'))).size;
    return {
      items,
      summary: {
        total: items.length,
        present: items.filter((r) => r.status === 'PRESENT').length,
        late: items.filter((r) => r.status === 'LATE').length,
        checkedOut: items.filter((r) => r.status === 'CHECKED_OUT').length,
        faceVerified: items.filter((r) => r.verificationMethod === 'FACE_VERIFIED').length,
        enrolledCount: fpCount,
        totalUsers: 3,
      },
    } as T;
  }

  if (path === '/attendance/manual' && method === 'POST') {
    if (me.role !== 'HOSTEL_ADMIN') throw new Error('Only Warden can manually override attendance.');
    const targetSnap = await getDoc(doc(db, 'users', body.userId));
    const target = targetSnap.exists() ? (targetSnap.data() as any) : { fullName: 'Student', email: '', role: 'RESIDENT' };
    const nowIso = new Date().toISOString();
    const attRef = doc(db, 'attendance', `${body.userId}_${body.date}`);
    const rec = {
      userId: body.userId,
      userName: target.fullName,
      userEmail: target.email,
      userRole: target.role,
      hostelId: 'main',
      date: body.date,
      checkInAt: body.status !== 'ABSENT' ? nowIso : null,
      checkOutAt: body.status === 'CHECKED_OUT' ? nowIso : null,
      status: body.status,
      verificationMethod: 'MANUAL_ADMIN',
      matchScore: null,
      livenessPassed: false,
      notes: body.notes,
      verifiedByName: me.fullName,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    await setDoc(attRef, rec);
    return { record: { id: attRef.id, ...rec } } as T;
  }

  if (path.startsWith('/attendance/face/') && method === 'DELETE') {
    await deleteDoc(doc(db, 'faceProfiles', path.split('/')[3]));
    return { message: 'Face template deleted' } as T;
  }

  // ---- COMPLAINTS (TICKETS) ----
  if (path === '/tickets' && method === 'GET') {
    const q =
      me.role === 'RESIDENT'
        ? query(collection(db, 'tickets'), where('createdById', '==', me.id))
        : query(collection(db, 'tickets'));
    const snap = await getDocs(q);
    let items = snap.docs
      .map((d) => {
        const t = d.data() as any;
        return {
          id: d.id,
          ...t,
          hostel: HOSTEL_INFO,
          category: { id: t.categoryId || 'other', name: t.category || 'General' },
          room: t.roomNumber ? { id: `r-${t.roomNumber}`, number: t.roomNumber } : null,
          createdBy: { id: t.createdById, fullName: t.createdByName || 'Student' },
          _count: { attachments: 0, comments: (t.comments || []).length },
        };
      })
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    if (qs.get('status')) items = items.filter((t) => t.status === qs.get('status'));
    if (qs.get('priority')) items = items.filter((t) => t.priority === qs.get('priority'));
    return { items, pagination: { page: 1, limit: 20, total: items.length, totalPages: 1 } } as T;
  }

  if (path === '/tickets' && method === 'POST') {
    const cat = CATEGORIES.find((c) => c.id === body.categoryId) || CATEGORIES[0];
    const num = `CMP-${Math.floor(1000 + Math.random() * 8999)}`;
    const nowIso = new Date().toISOString();
    const docData = {
      ticketNumber: num,
      hostelId: 'main',
      createdById: me.id,
      createdByName: me.fullName,
      roomNumber: me.residentProfile?.allocations?.[0]?.room.number || 'A-101',
      categoryId: cat.id,
      category: cat.name,
      title: body.title,
      description: body.description,
      priority: body.priority || 'NORMAL',
      status: 'SUBMITTED',
      preferredAccessTime: body.preferredAccessTime || null,
      slaDueAt: new Date(Date.now() + 86400000).toISOString(),
      isEscalated: body.priority === 'EMERGENCY',
      labourMinutes: 0,
      resolutionNotes: null,
      comments: [],
      statusHistory: [{ id: `sh-${Date.now()}`, fromStatus: null, toStatus: 'SUBMITTED', reason: 'Submitted to Warden', createdAt: nowIso, changedBy: { id: me.id, fullName: me.fullName, role: me.role } }],
      attachments: [],
      assignments: [],
      partsUsed: [],
      feedback: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const ref = await addDoc(collection(db, 'tickets'), docData);
    await createNotif({
      targetRole: 'HOSTEL_ADMIN',
      type: 'TICKET_CREATED',
      title: `New Complaint: ${num}`,
      body: `${me.fullName}: ${body.title}`,
      ticketId: ref.id,
    });
    return { ticket: { id: ref.id, ...docData } } as T;
  }

  const tMatch = path.match(/^\/tickets\/([^/]+)(?:\/(.+))?$/);
  if (tMatch) {
    const [, tid, sub] = tMatch;
    const ref = doc(db, 'tickets', tid);
    const snap = await getDoc(ref);
    if (!snap.exists()) throw new Error('Complaint not found');
    const t = snap.data() as any;

    if (!sub && method === 'GET') {
      const canSeeInternal = me.role === 'HOSTEL_ADMIN' || me.role === 'SUPER_ADMIN';
      return {
        ticket: {
          id: tid,
          ...t,
          hostel: HOSTEL_INFO,
          category: { id: t.categoryId || 'other', name: t.category || 'General' },
          room: t.roomNumber ? { id: `r-${t.roomNumber}`, number: t.roomNumber } : null,
          createdBy: { id: t.createdById, fullName: t.createdByName || 'Student' },
          comments: canSeeInternal ? t.comments || [] : (t.comments || []).filter((c: any) => !c.isInternal),
        },
      } as T;
    }

    if (sub === 'comments' && method === 'POST') {
      const comment = { id: `cm-${Date.now()}`, body: body.body, isInternal: Boolean(body.isInternal), createdAt: new Date().toISOString(), author: { id: me.id, fullName: me.fullName, role: me.role } };
      await updateDoc(ref, { comments: [...(t.comments || []), comment], updatedAt: new Date().toISOString() });
      return { comment } as T;
    }

    if (sub === 'status' && method === 'POST') {
      const nowIso = new Date().toISOString();
      const entry = { id: `sh-${Date.now()}`, fromStatus: t.status, toStatus: body.status, reason: body.reason || null, createdAt: nowIso, changedBy: { id: me.id, fullName: me.fullName, role: me.role } };
      await updateDoc(ref, {
        status: body.status,
        ...(body.resolutionNotes !== undefined ? { resolutionNotes: body.resolutionNotes } : {}),
        statusHistory: [...(t.statusHistory || []), entry],
        updatedAt: nowIso,
      });
      await createNotif({
        userId: t.createdById,
        type: 'TICKET_STATUS',
        title: `Complaint ${t.ticketNumber}: ${body.status}`,
        body: t.title,
        ticketId: tid,
      });
      return { ticket: { id: tid, ...t, status: body.status } } as T;
    }

    if (sub === 'feedback' && method === 'POST') {
      const fb = { id: `fb-${Date.now()}`, rating: body.rating, comment: body.comment || null };
      await updateDoc(ref, { feedback: fb, status: 'CLOSED', updatedAt: new Date().toISOString() });
      return { feedback: fb } as T;
    }
  }

  return {} as T;
}

export async function firebaseExportCsv(path: string): Promise<string> {
  const { db } = ensureFirebase();
  if (path.startsWith('/attendance')) {
    const snap = await getDocs(collection(db, 'attendance'));
    const rows = snap.docs.map((d) => {
      const a = d.data() as any;
      return [a.date, a.userName, a.status, a.verificationMethod, a.matchScore ?? '', a.checkInAt ?? '', a.checkOutAt ?? ''].join(',');
    });
    return ['Date,Name,Status,Method,Match,Check In,Check Out', ...rows].join('\n');
  }
  const snap = await getDocs(collection(db, 'tickets'));
  const rows = snap.docs.map((d) => {
    const t = d.data() as any;
    return [t.ticketNumber, t.title, t.priority, t.status].join(',');
  });
  return ['Complaint #,Title,Priority,Status', ...rows].join('\n');
}
