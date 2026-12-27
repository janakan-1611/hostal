import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';

const app = createApp();
const PASSWORD = process.env.DEMO_SEED_PASSWORD || 'ChangeMe123!';

async function loginAs(email: string): Promise<{ token: string; userId: string }> {
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ email, password: PASSWORD });
  expect(res.status).toBe(200);
  expect(res.body.accessToken).toBeTruthy();
  return { token: res.body.accessToken as string, userId: res.body.user.id as string };
}

describe('HostelCare 3-Login System: Warden, Student & Main Gate', () => {
  let wardenToken = '';
  let studentToken = '';
  let studentId = '';
  let gateToken = '';
  let categoryId = '';
  let outpassId = '';
  let complaintId = '';

  beforeAll(async () => {
    const w = await loginAs('warden@hostelcare.local');
    const s = await loginAs('student@hostelcare.local');
    const g = await loginAs('gate@hostelcare.local');
    wardenToken = w.token;
    studentToken = s.token;
    studentId = s.userId;
    gateToken = g.token;

    const cats = await request(app)
      .get('/api/v1/hostels/categories')
      .set('Authorization', `Bearer ${studentToken}`);
    categoryId = cats.body.items[0].id;
  });

  it('health endpoint returns ok', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  it('rejects unauthenticated requests and wrong passwords', async () => {
    const noAuth = await request(app).get('/api/v1/outpasses');
    expect(noAuth.status).toBe(401);

    const badLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'student@hostelcare.local', password: 'WrongPassword!' });
    expect(badLogin.status).toBe(401);
  });

  it('Full Outpass flow: Student applies -> Warden approves -> Main Gate logs EXIT & ENTRY -> Notifications sent', async () => {
    const outTime = new Date(Date.now() + 3600000).toISOString();
    const retTime = new Date(Date.now() + 7200000).toISOString();

    const createRes = await request(app)
      .post('/api/v1/outpasses')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        destination: 'Railway Station',
        reason: 'Travelling home for semester break',
        parentPhone: '+91-98111-00000',
        outTimePlanned: outTime,
        returnPlanned: retTime,
      });
    expect(createRes.status).toBe(201);
    expect(createRes.body.outpass.status).toBe('PENDING');
    outpassId = createRes.body.outpass.id;

    // Student cannot approve their own outpass
    const selfApprove = await request(app)
      .post(`/api/v1/outpasses/${outpassId}/decision`)
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ decision: 'APPROVED' });
    expect(selfApprove.status).toBe(403);

    // Main Gate cannot mark exit before Warden approves
    const earlyExit = await request(app)
      .post(`/api/v1/outpasses/${outpassId}/gate-log`)
      .set('Authorization', `Bearer ${gateToken}`)
      .send({ action: 'EXIT' });
    expect(earlyExit.status).toBe(400);

    // Warden approves
    const approveRes = await request(app)
      .post(`/api/v1/outpasses/${outpassId}/decision`)
      .set('Authorization', `Bearer ${wardenToken}`)
      .send({ decision: 'APPROVED', wardenNote: 'Safe travels!' });
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.outpass.status).toBe('APPROVED');

    // Main Gate logs EXIT
    const exitRes = await request(app)
      .post(`/api/v1/outpasses/${outpassId}/gate-log`)
      .set('Authorization', `Bearer ${gateToken}`)
      .send({ action: 'EXIT' });
    expect(exitRes.status).toBe(200);
    expect(exitRes.body.outpass.status).toBe('EXITED');
    expect(exitRes.body.outpass.actualExitAt).toBeTruthy();

    // Main Gate logs return ENTRY
    const entryRes = await request(app)
      .post(`/api/v1/outpasses/${outpassId}/gate-log`)
      .set('Authorization', `Bearer ${gateToken}`)
      .send({ action: 'ENTRY' });
    expect(entryRes.status).toBe(200);
    expect(entryRes.body.outpass.status).toBe('RETURNED');
    expect(entryRes.body.outpass.actualEntryAt).toBeTruthy();

    // Warden must have received Gate Exit & Entry notifications
    const notifRes = await request(app)
      .get('/api/v1/dashboard/notifications')
      .set('Authorization', `Bearer ${wardenToken}`);
    const titles = notifRes.body.items.map((n: { title: string }) => n.title).join(' | ');
    expect(titles).toContain('Gate EXIT');
    expect(titles).toContain('Gate ENTRY');
  });

  it('Student Attendance: face-only verification rejects mismatch and accepts matching face', async () => {
    const enrolled = Array.from({ length: 128 }, (_, i) => (i % 2 === 0 ? 0.1 : -0.05));
    const opposite = Array.from({ length: 128 }, (_, i) => (i % 2 === 0 ? -0.1 : 0.05));

    await request(app)
      .delete(`/api/v1/attendance/face/${studentId}`)
      .set('Authorization', `Bearer ${studentToken}`);

    const enroll = await request(app)
      .post('/api/v1/attendance/enroll')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ descriptor: enrolled, consentAccepted: true });
    expect(enroll.status).toBe(201);

    // Wrong face MUST be rejected
    const mismatch = await request(app)
      .post('/api/v1/attendance/verify')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ action: 'CHECK_IN', descriptor: opposite, livenessPassed: true });
    expect(mismatch.status).toBe(401);

    // Student cannot manually override attendance
    const manualAttempt = await request(app)
      .post('/api/v1/attendance/manual')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({ userId: studentId, date: new Date().toISOString().slice(0, 10), status: 'PRESENT', notes: 'bypass' });
    expect(manualAttempt.status).toBe(403);

    // Matching face succeeds (or already checked in today)
    const status = await request(app)
      .get('/api/v1/attendance/me/status')
      .set('Authorization', `Bearer ${studentToken}`);
    if (!status.body.todayRecord?.checkInAt) {
      const ok = await request(app)
        .post('/api/v1/attendance/verify')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ action: 'CHECK_IN', descriptor: enrolled, livenessPassed: true });
      expect(ok.status).toBe(200);
      expect(ok.body.verified).toBe(true);
    }
  });

  it('Student Complaints: student submits -> warden resolves -> student cannot see internal notes', async () => {
    const create = await request(app)
      .post('/api/v1/tickets')
      .set('Authorization', `Bearer ${studentToken}`)
      .send({
        title: 'Corridor bulb not working outside Room A-101',
        description: 'Corridor is dark at night near Block A stairs.',
        categoryId,
        priority: 'HIGH',
      });
    expect(create.status).toBe(201);
    complaintId = create.body.ticket.id;

    await request(app)
      .post(`/api/v1/tickets/${complaintId}/comments`)
      .set('Authorization', `Bearer ${wardenToken}`)
      .send({ body: 'WARDEN_PRIVATE_NOTE', isInternal: true });

    const studentView = await request(app)
      .get(`/api/v1/tickets/${complaintId}`)
      .set('Authorization', `Bearer ${studentToken}`);
    expect(studentView.status).toBe(200);
    expect(studentView.body.ticket.comments.map((c: { body: string }) => c.body)).not.toContain('WARDEN_PRIVATE_NOTE');

    const start = await request(app)
      .post(`/api/v1/tickets/${complaintId}/status`)
      .set('Authorization', `Bearer ${wardenToken}`)
      .send({ status: 'IN_PROGRESS', reason: 'Checking corridor lighting' });
    expect(start.status).toBe(200);

    const resolve = await request(app)
      .post(`/api/v1/tickets/${complaintId}/status`)
      .set('Authorization', `Bearer ${wardenToken}`)
      .send({ status: 'RESOLVED', resolutionNotes: 'Replaced corridor LED bulb.' });
    expect(resolve.status).toBe(200);
  });
});
