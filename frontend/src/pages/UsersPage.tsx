import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Search, UserCheck, UserX } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { ROLE_LABELS } from '../lib/format';
import type { Role, User } from '../types';
import { ConfirmDialog, LoadingState, Modal } from '../components/ui';

export default function UsersPage() {
  const { user, activeHostelId, hostels, toast } = useAuth();
  const [items, setItems] = useState<User[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [createOpen, setCreateOpen] = useState(false);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [role, setRole] = useState<Role>('RESIDENT');
  const [password, setPassword] = useState('TempPass123!');
  const [hostelId, setHostelId] = useState('');
  const [specialty, setSpecialty] = useState('General');
  const [studentId, setStudentId] = useState('');

  const [toggleTarget, setToggleTarget] = useState<User | null>(null);

  const isAdmin = Boolean(user && ['SUPER_ADMIN', 'HOSTEL_ADMIN'].includes(user.role));

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ limit: '50' });
      if (activeHostelId) qs.set('hostelId', activeHostelId);
      if (search.trim()) qs.set('search', search.trim());
      if (roleFilter) qs.set('role', roleFilter);
      const res = await apiFetch<{ items: User[] }>(`/users?${qs.toString()}`);
      setItems(res.items);
    } finally {
      setLoading(false);
    }
  }, [activeHostelId, search, roleFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/users', {
        method: 'POST',
        body: JSON.stringify({
          fullName,
          email,
          phone: phone || null,
          role,
          password,
          hostelId: role === 'SUPER_ADMIN' ? null : user?.role === 'SUPER_ADMIN' ? hostelId : user?.hostelId,
          specialty: role === 'TECHNICIAN' || role === 'SUPERVISOR' ? specialty : undefined,
          studentId: role === 'RESIDENT' ? studentId || undefined : undefined,
        }),
      });
      toast('Account created', 'User must change their password on first login.', 'success');
      setCreateOpen(false);
      setFullName('');
      setEmail('');
      setPhone('');
      await load();
    } catch (err) {
      toast('Failed to create user', err instanceof Error ? err.message : undefined, 'error');
    }
  }

  async function confirmToggleActive() {
    if (!toggleTarget) return;
    try {
      await apiFetch(`/users/${toggleTarget.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !toggleTarget.isActive }),
      });
      toast(toggleTarget.isActive ? 'Account deactivated & sessions revoked' : 'Account reactivated', undefined, 'success');
      setToggleTarget(null);
      await load();
    } catch (err) {
      toast('Action failed', err instanceof Error ? err.message : undefined, 'error');
    }
  }

  if (loading && items.length === 0) return <LoadingState />;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">People, Residents & Staff</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">Admin-controlled accounts, roles, room allocations and active workload.</p>
        </div>
        {isAdmin && (
          <button
            onClick={() => {
              setHostelId(activeHostelId || user?.hostelId || hostels[0]?.id || '');
              setCreateOpen(true);
            }}
            className="btn-primary text-xs"
          >
            <Plus className="h-4 w-4" /> Invite / Create User
          </button>
        )}
      </div>

      <div className="card grid grid-cols-1 gap-3 p-4 sm:grid-cols-3">
        <div className="relative sm:col-span-2">
          <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-slate-400" />
          <input className="input pl-9" placeholder="Search name, email, phone..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select className="input" value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
          <option value="">All Roles</option>
          {(Object.keys(ROLE_LABELS) as Role[]).map((r) => (
            <option key={r} value={r}>{ROLE_LABELS[r]}</option>
          ))}
        </select>
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/50">
            <tr>
              <th className="px-4 py-3">User</th>
              <th className="px-4 py-3">Role</th>
              <th className="px-4 py-3">Hostel</th>
              <th className="px-4 py-3">Room / Specialty</th>
              <th className="px-4 py-3">Status</th>
              {isAdmin && <th className="px-4 py-3 text-right">Actions</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {items.map((u) => {
              const alloc = u.residentProfile?.allocations?.[0];
              return (
                <tr key={u.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-900 dark:text-white">{u.fullName}</p>
                    <p className="text-xs text-slate-500">{u.email}</p>
                  </td>
                  <td className="px-4 py-3">
                    <span className="rounded-full bg-teal-50 px-2.5 py-0.5 text-[11px] font-semibold text-teal-800 dark:bg-teal-950 dark:text-teal-300">
                      {ROLE_LABELS[u.role]}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-500">{u.hostel?.code ?? 'GLOBAL'}</td>
                  <td className="px-4 py-3 text-xs text-slate-600 dark:text-slate-300">
                    {alloc
                      ? `Room ${alloc.room.number} (${alloc.room.building.code})`
                      : u.staffProfile
                      ? `${u.staffProfile.specialty} • ${u._count?.assignedTickets ?? 0} active jobs`
                      : '—'}
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                        u.isActive ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300' : 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                      }`}
                    >
                      {u.isActive ? 'ACTIVE' : 'DISABLED'}
                    </span>
                  </td>
                  {isAdmin && (
                    <td className="px-4 py-3 text-right">
                      {u.id !== user?.id && (
                        <button
                          onClick={() => setToggleTarget(u)}
                          className={`rounded-lg border px-2.5 py-1 text-xs font-medium ${
                            u.isActive
                              ? 'border-rose-200 text-rose-600 hover:bg-rose-50'
                              : 'border-emerald-200 text-emerald-700 hover:bg-emerald-50'
                          }`}
                        >
                          {u.isActive ? (
                            <span className="inline-flex items-center gap-1"><UserX className="h-3.5 w-3.5" /> Disable</span>
                          ) : (
                            <span className="inline-flex items-center gap-1"><UserCheck className="h-3.5 w-3.5" /> Enable</span>
                          )}
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <Modal open={createOpen} title="Invite / Create Account" onClose={() => setCreateOpen(false)} maxWidth="max-w-md">
        <form onSubmit={handleCreate} className="space-y-3">
          <input className="input" required placeholder="Full Name" value={fullName} onChange={(e) => setFullName(e.target.value)} />
          <input className="input" type="email" required placeholder="Email Address" value={email} onChange={(e) => setEmail(e.target.value)} />
          <input className="input" placeholder="Phone (optional)" value={phone} onChange={(e) => setPhone(e.target.value)} />
          <select className="input" value={role} onChange={(e) => setRole(e.target.value as Role)}>
            <option value="RESIDENT">Resident / Student</option>
            <option value="TECHNICIAN">Technician</option>
            <option value="SUPERVISOR">Maintenance Supervisor</option>
            <option value="HOSTEL_ADMIN">Hostel Admin / Warden</option>
            <option value="SECURITY">Security / Reception</option>
            {user?.role === 'SUPER_ADMIN' && <option value="SUPER_ADMIN">Super Admin</option>}
          </select>
          {user?.role === 'SUPER_ADMIN' && role !== 'SUPER_ADMIN' && (
            <select className="input" required value={hostelId} onChange={(e) => setHostelId(e.target.value)}>
              {hostels.map((h) => (
                <option key={h.id} value={h.id}>{h.name}</option>
              ))}
            </select>
          )}
          {role === 'RESIDENT' && (
            <input className="input" placeholder="Student / Resident ID (optional)" value={studentId} onChange={(e) => setStudentId(e.target.value)} />
          )}
          {(role === 'TECHNICIAN' || role === 'SUPERVISOR') && (
            <input className="input" placeholder="Specialty (e.g., Electrical, Plumbing)" value={specialty} onChange={(e) => setSpecialty(e.target.value)} />
          )}
          <div>
            <label className="label">Temporary Password</label>
            <input className="input" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} />
          </div>
          <button type="submit" className="btn-primary w-full">Create Account</button>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(toggleTarget)}
        title={toggleTarget?.isActive ? 'Deactivate Account?' : 'Reactivate Account?'}
        message={
          toggleTarget?.isActive
            ? `Disabling ${toggleTarget?.fullName} will immediately revoke all their active sessions.`
            : `Restore access for ${toggleTarget?.fullName}?`
        }
        confirmLabel={toggleTarget?.isActive ? 'Disable Account' : 'Reactivate'}
        onConfirm={() => void confirmToggleActive()}
        onCancel={() => setToggleTarget(null)}
      />
    </div>
  );
}
