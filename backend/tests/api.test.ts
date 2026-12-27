import { describe, it, expect, beforeAll } from 'vitest';
import request from 'supertest';
import { createApp } from '../src/app';

const app = createApp();
const PASSWORD = process.env.DEMO_SEED_PASSWORD || 'ChangeMe123!';

async function loginAs(email: string): Promise<string> {
  const res = await request(app)
    .post('/api/v1/auth/login')
    .send({ email, password: PASSWORD });
  expect(res.status).toBe(200);
  expect(res.body.accessToken).toBeTruthy();
  return res.body.accessToken as string;
}

describe('HostelCare Security, RBAC, Tenant Isolation & Lifecycle Tests', () => {
  let superToken = '';
  let adminAToken = '';
  let adminBToken = '';
  let supervisorAToken = '';
  let tech1Token = '';
  let resident1Token = '';
  let resident2Token = '';

  let resident1TicketId = '';
  let hostelBTicketId = '';
  let hostelACategoryId = '';
  let hostelAInventoryId = '';
  let tech1Id = '';

  beforeAll(async () => {
    superToken = await loginAs('superadmin@hostelcare.local');
    adminAToken = await loginAs('warden.north@hostelcare.local');
    adminBToken = await loginAs('warden.south@hostelcare.local');
    supervisorAToken = await loginAs('supervisor.north@hostelcare.local');
    tech1Token = await loginAs('tech.plumbing@hostelcare.local');
    resident1Token = await loginAs('resident.asha@hostelcare.local');
    resident2Token = await loginAs('resident.dev@hostelcare.local');

    const meTech = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${tech1Token}`);
    tech1Id = meTech.body.user.id;

    const cats = await request(app)
      .get('/api/v1/hostels/categories')
      .set('Authorization', `Bearer ${resident1Token}`);
    hostelACategoryId = cats.body.items[0].id;

    const inv = await request(app)
      .get('/api/v1/inventory/items')
      .set('Authorization', `Bearer ${adminAToken}`);
    hostelAInventoryId = inv.body.items[0].id;

    const bTickets = await request(app)
      .get('/api/v1/tickets')
      .set('Authorization', `Bearer ${adminBToken}`);
    hostelBTicketId = bTickets.body.items[0].id;
  });

  it('health endpoint returns ok', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('ok');
  });

  it('rejects unauthenticated access to protected routes', async () => {
    const res = await request(app).get('/api/v1/tickets');
    expect(res.status).toBe(401);
  });

  it('rejects invalid credentials', async () => {
    const res = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'resident.asha@hostelcare.local', password: 'WrongPassword!' });
    expect(res.status).toBe(401);
  });

  it('resident can create a ticket and track it', async () => {
    const res = await request(app)
      .post('/api/v1/tickets')
      .set('Authorization', `Bearer ${resident1Token}`)
      .send({
        title: 'Test leaking showerhead in Room A-101',
        description: 'Water sprays sideways when turned on during morning hours.',
        categoryId: hostelACategoryId,
        priority: 'HIGH',
      });
    expect(res.status).toBe(201);
    expect(res.body.ticket.ticketNumber).toMatch(/^HC-NORTH-/);
    resident1TicketId = res.body.ticket.id;
  });

  it('IDOR protection: Resident 2 cannot read Resident 1 ticket', async () => {
    const res = await request(app)
      .get(`/api/v1/tickets/${resident1TicketId}`)
      .set('Authorization', `Bearer ${resident2Token}`);
    expect(res.status).toBe(403);
  });

  it('Tenant isolation: Hostel A admin cannot read Hostel B ticket', async () => {
    const res = await request(app)
      .get(`/api/v1/tickets/${hostelBTicketId}`)
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(res.status).toBe(403);
  });

  it('Tenant isolation: Hostel A admin cannot query Hostel B via hostelId param', async () => {
    const hostelsRes = await request(app)
      .get('/api/v1/hostels')
      .set('Authorization', `Bearer ${adminBToken}`);
    const hostelBId = hostelsRes.body.items[0].id;

    const res = await request(app)
      .get(`/api/v1/tickets?hostelId=${hostelBId}`)
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(res.status).toBe(403);
  });

  it('Internal staff notes are NEVER exposed to residents', async () => {
    // Staff posts an internal note
    const noteRes = await request(app)
      .post(`/api/v1/tickets/${resident1TicketId}/comments`)
      .set('Authorization', `Bearer ${supervisorAToken}`)
      .send({ body: 'SECRET_INTERNAL_STAFF_NOTE', isInternal: true });
    expect(noteRes.status).toBe(201);

    // Staff posts a public reply
    await request(app)
      .post(`/api/v1/tickets/${resident1TicketId}/comments`)
      .set('Authorization', `Bearer ${supervisorAToken}`)
      .send({ body: 'Public reply for resident', isInternal: false });

    // Resident fetches ticket — must NOT see internal note
    const residentView = await request(app)
      .get(`/api/v1/tickets/${resident1TicketId}`)
      .set('Authorization', `Bearer ${resident1Token}`);
    expect(residentView.status).toBe(200);
    const bodies = residentView.body.ticket.comments.map((c: { body: string }) => c.body);
    expect(bodies).toContain('Public reply for resident');
    expect(bodies).not.toContain('SECRET_INTERNAL_STAFF_NOTE');

    // Supervisor fetches ticket — MUST see internal note
    const staffView = await request(app)
      .get(`/api/v1/tickets/${resident1TicketId}`)
      .set('Authorization', `Bearer ${supervisorAToken}`);
    const staffBodies = staffView.body.ticket.comments.map((c: { body: string }) => c.body);
    expect(staffBodies).toContain('SECRET_INTERNAL_STAFF_NOTE');
  });

  it('Resident cannot post internal notes or access admin endpoints', async () => {
    const noteRes = await request(app)
      .post(`/api/v1/tickets/${resident1TicketId}/comments`)
      .set('Authorization', `Bearer ${resident1Token}`)
      .send({ body: 'Attempt internal note', isInternal: true });
    expect(noteRes.status).toBe(403);

    const auditRes = await request(app)
      .get('/api/v1/reports/audit-logs')
      .set('Authorization', `Bearer ${resident1Token}`);
    expect(auditRes.status).toBe(403);

    const reportRes = await request(app)
      .get('/api/v1/reports/export.csv')
      .set('Authorization', `Bearer ${resident1Token}`);
    expect(reportRes.status).toBe(403);
  });

  it('Full ticket lifecycle: assign -> in progress -> parts used -> resolve -> resident rate & close', async () => {
    const beforeInv = await request(app)
      .get('/api/v1/inventory/items')
      .set('Authorization', `Bearer ${adminAToken}`);
    const itemBefore = beforeInv.body.items.find((i: { id: string }) => i.id === hostelAInventoryId);

    // Assign
    const assign = await request(app)
      .post(`/api/v1/tickets/${resident1TicketId}/assign`)
      .set('Authorization', `Bearer ${supervisorAToken}`)
      .send({ technicianId: tech1Id, reason: 'Best plumbing match' });
    expect(assign.status).toBe(200);
    expect(assign.body.ticket.status).toBe('ASSIGNED');

    // Invalid jump straight to CLOSED by technician should fail
    const badTransition = await request(app)
      .post(`/api/v1/tickets/${resident1TicketId}/status`)
      .set('Authorization', `Bearer ${tech1Token}`)
      .send({ status: 'CLOSED' });
    expect([400, 403]).toContain(badTransition.status);

    // Start work
    const start = await request(app)
      .post(`/api/v1/tickets/${resident1TicketId}/status`)
      .set('Authorization', `Bearer ${tech1Token}`)
      .send({ status: 'IN_PROGRESS', reason: 'Inspecting showerhead' });
    expect(start.status).toBe(200);

    // Atomic inventory part deduction
    const partRes = await request(app)
      .post(`/api/v1/tickets/${resident1TicketId}/parts`)
      .set('Authorization', `Bearer ${tech1Token}`)
      .send({ itemId: hostelAInventoryId, quantity: 1 });
    expect(partRes.status).toBe(201);
    expect(partRes.body.remainingStock).toBe(itemBefore.quantityOnHand - 1);

    // Resolve
    const resolve = await request(app)
      .post(`/api/v1/tickets/${resident1TicketId}/status`)
      .set('Authorization', `Bearer ${tech1Token}`)
      .send({ status: 'RESOLVED', resolutionNotes: 'Replaced seal and showerhead', labourMinutes: 20 });
    expect(resolve.status).toBe(200);

    // Resident rates & auto-closes
    const fb = await request(app)
      .post(`/api/v1/tickets/${resident1TicketId}/feedback`)
      .set('Authorization', `Bearer ${resident1Token}`)
      .send({ rating: 5, comment: 'Fixed quickly!' });
    expect(fb.status).toBe(201);

    const finalTicket = await request(app)
      .get(`/api/v1/tickets/${resident1TicketId}`)
      .set('Authorization', `Bearer ${resident1Token}`);
    expect(finalTicket.body.ticket.status).toBe('CLOSED');
  });

  it('Upload validation rejects executable / non-image disguised files', async () => {
    const res = await request(app)
      .post(`/api/v1/tickets/${resident1TicketId}/attachments`)
      .set('Authorization', `Bearer ${resident1Token}`)
      .attach('files', Buffer.from('not a real png executable payload'), {
        filename: 'malware.png',
        contentType: 'image/png',
      });
    expect(res.status).toBe(400);
  });

  it('Admin CSV export succeeds and is scoped to hostel', async () => {
    const csvA = await request(app)
      .get('/api/v1/reports/export.csv')
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(csvA.status).toBe(200);
    expect(csvA.text).toContain('HC-NORTH-');
    expect(csvA.text).not.toContain('HC-SOUTH-');
  });

  it('Super Admin can see both Hostel A and Hostel B records', async () => {
    const allRes = await request(app)
      .get('/api/v1/tickets?limit=50')
      .set('Authorization', `Bearer ${superToken}`);
    expect(allRes.status).toBe(200);
    const nums = allRes.body.items.map((t: { ticketNumber: string }) => t.ticketNumber).join(',');
    expect(nums).toContain('HC-NORTH-');
    expect(nums).toContain('HC-SOUTH-');
  });

  it('Attendance face verification: enroll -> reject mismatch -> verify check-in -> verify check-out -> CSV', async () => {
    // Deterministic 128-dim unit descriptor
    const enrolled = Array.from({ length: 128 }, (_, i) => (i % 2 === 0 ? 0.1 : -0.05));
    const opposite = Array.from({ length: 128 }, (_, i) => (i % 2 === 0 ? -0.1 : 0.05));

    // Delete any prior test face/record if re-running tests locally
    await request(app)
      .delete(`/api/v1/attendance/face/${tech1Id}`)
      .set('Authorization', `Bearer ${tech1Token}`);

    const enrollRes = await request(app)
      .post('/api/v1/attendance/enroll')
      .set('Authorization', `Bearer ${tech1Token}`)
      .send({ descriptor: enrolled, consentAccepted: true });
    expect(enrollRes.status).toBe(201);

    // Mismatched face must be rejected with 401
    const mismatchRes = await request(app)
      .post('/api/v1/attendance/verify')
      .set('Authorization', `Bearer ${tech1Token}`)
      .send({ action: 'CHECK_IN', descriptor: opposite, livenessPassed: true });
    expect(mismatchRes.status).toBe(401);

    // Matching face succeeds (check-in or already checked-in if re-run same day)
    const statusBefore = await request(app)
      .get('/api/v1/attendance/me/status')
      .set('Authorization', `Bearer ${tech1Token}`);
    expect(statusBefore.body.enrolled).toBe(true);

    if (!statusBefore.body.todayRecord?.checkInAt) {
      const checkInRes = await request(app)
        .post('/api/v1/attendance/verify')
        .set('Authorization', `Bearer ${tech1Token}`)
        .send({ action: 'CHECK_IN', descriptor: enrolled, livenessPassed: true });
      expect(checkInRes.status).toBe(200);
      expect(checkInRes.body.verified).toBe(true);
      expect(checkInRes.body.matchPercent).toBeGreaterThanOrEqual(78);

      const checkOutRes = await request(app)
        .post('/api/v1/attendance/verify')
        .set('Authorization', `Bearer ${tech1Token}`)
        .send({ action: 'CHECK_OUT', descriptor: enrolled, livenessPassed: true });
      expect(checkOutRes.status).toBe(200);
      expect(checkOutRes.body.record.status).toBe('CHECKED_OUT');
    }

    // Hostel A admin sees attendance CSV; Resident cannot export
    const csvRes = await request(app)
      .get('/api/v1/attendance/export.csv')
      .set('Authorization', `Bearer ${adminAToken}`);
    expect(csvRes.status).toBe(200);
    expect(csvRes.text).toContain('Match %');

    const resDenied = await request(app)
      .get('/api/v1/attendance/export.csv')
      .set('Authorization', `Bearer ${resident1Token}`);
    expect(resDenied.status).toBe(403);
  });
});
