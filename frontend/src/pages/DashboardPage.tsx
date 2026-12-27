import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  CalendarClock,
  CheckCircle2,
  Clock,
  Home,
  Plus,
  Star,
  Ticket as TicketIcon,
  Wrench,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatDateTime, humanize, priorityBadgeClass, statusBadgeClass } from '../lib/format';
import { LoadingState } from '../components/ui';

interface SummaryData {
  kpis: {
    totalTickets: number;
    openCount: number;
    overdueCount: number;
    emergencyCount: number;
    resolvedCount: number;
    avgResolutionHours: number;
    avgRating: number | null;
    lowStockCount: number;
    pendingPmTasks: number;
    unreadNotifications: number;
  };
  emergencyList: {
    id: string;
    ticketNumber: string;
    title: string;
    status: string;
    roomNumber: string | null;
    createdAt: string;
  }[];
  byStatus: { name: string; value: number }[];
  byPriority: { name: string; value: number }[];
  byCategory: { name: string; value: number }[];
  technicianWorkload: { name: string; count: number }[];
  recentTickets: {
    id: string;
    ticketNumber: string;
    title: string;
    status: string;
    priority: string;
    category: string;
    roomNumber: string | null;
    createdAt: string;
  }[];
  emailConfigured: boolean;
}

const CHART_COLORS = ['#0d9488', '#6366f1', '#f59e0b', '#e11d48', '#0ea5e9', '#10b981', '#8b5cf6'];

export default function DashboardPage() {
  const { user, activeHostelId, liveRevision, refreshMe, toast } = useAuth();
  const [data, setData] = useState<SummaryData | null>(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    let active = true;
    setLoading(true);
    const qs = activeHostelId ? `?hostelId=${encodeURIComponent(activeHostelId)}` : '';
    apiFetch<SummaryData>(`/dashboard/summary${qs}`)
      .then((res) => {
        if (active) setData(res);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [activeHostelId, liveRevision]);

  if (!user) return null;
  if (loading && !data) return <LoadingState label="Loading dashboard..." />;
  if (!data) return null;

  const isResident = user.role === 'RESIDENT';
  const isTech = user.role === 'TECHNICIAN';
  const isTriage = ['SUPER_ADMIN', 'HOSTEL_ADMIN', 'SUPERVISOR'].includes(user.role);
  const alloc = user.residentProfile?.allocations?.[0];

  async function toggleShiftAvailability() {
    if (!user?.staffProfile) return;
    const next = !user.staffProfile.isAvailable;
    await apiFetch('/users/me/availability', {
      method: 'PATCH',
      body: JSON.stringify({ isAvailable: next }),
    });
    await refreshMe();
    toast(next ? 'You are now on shift' : 'Marked as off shift', undefined, 'success');
  }

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            Welcome, {user.fullName.split(' ')[0]}
          </h1>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            {isResident
              ? 'Track your maintenance requests and hostel notices in real time.'
              : isTech
              ? 'Your assigned jobs queue, preventive checklists, and live updates.'
              : 'Live operational overview across tickets, SLA compliance, inventory and staff.'}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {isTech && user.staffProfile && (
            <button onClick={() => void toggleShiftAvailability()} className="btn-secondary">
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  user.staffProfile.isAvailable ? 'bg-emerald-500' : 'bg-slate-400'
                }`}
              />
              {user.staffProfile.isAvailable ? 'On Shift (Available)' : 'Off Shift'}
            </button>
          )}
          {user.role !== 'SECURITY' && (
            <button onClick={() => navigate('/tickets?new=1')} className="btn-primary">
              <Plus className="h-4 w-4" />
              {isResident ? 'Report an Issue' : 'Create Ticket'}
            </button>
          )}
        </div>
      </div>

      {/* Emergency Alert Banner */}
      {data.emergencyList.length > 0 && (
        <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 dark:border-rose-900/70 dark:bg-rose-950/40">
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-rose-600 p-2 text-white">
              <AlertTriangle className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold text-rose-900 dark:text-rose-200">
                {data.emergencyList.length} Active Emergency{' '}
                {data.emergencyList.length === 1 ? 'Request' : 'Requests'}
              </p>
              <div className="mt-2 space-y-1.5">
                {data.emergencyList.map((t) => (
                  <Link
                    key={t.id}
                    to={`/tickets/${t.id}`}
                    className="flex items-center justify-between rounded-xl bg-white/80 px-3 py-2 text-xs font-medium text-rose-900 transition hover:bg-white dark:bg-slate-900/70 dark:text-rose-200"
                  >
                    <span className="truncate">
                      <strong>{t.ticketNumber}</strong> — {t.title}
                      {t.roomNumber ? ` (Room ${t.roomNumber})` : ''}
                    </span>
                    <ArrowRight className="ml-2 h-3.5 w-3.5 shrink-0" />
                  </Link>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Resident Room Info Card */}
      {isResident && (
        <div className="card flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300">
              <Home className="h-6 w-6" />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">Your Allocation</p>
              {alloc ? (
                <p className="text-base font-bold text-slate-900 dark:text-white">
                  {alloc.room.building.name} • Room {alloc.room.number}
                  {alloc.bed ? ` • Bed ${alloc.bed.label}` : ''}
                </p>
              ) : (
                <p className="text-sm font-medium text-slate-500">No active room allocated yet</p>
              )}
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Resident ID: {user.residentProfile?.studentId ?? '—'} • Emergency: {user.hostel?.emergencyContact ?? 'Contact Warden'}
              </p>
            </div>
          </div>
          <Link to="/announcements" className="btn-secondary text-xs">
            View Hostel Notices
          </Link>
        </div>
      )}

      {/* KPI Cards */}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 lg:grid-cols-4">
        <KpiCard
          label={isTech ? 'My Open Jobs' : 'Open Requests'}
          value={data.kpis.openCount}
          sub={`${data.kpis.totalTickets} total`}
          icon={<TicketIcon className="h-5 w-5 text-teal-600" />}
          accent="bg-teal-50 dark:bg-teal-950/60"
        />
        <KpiCard
          label="Overdue SLA"
          value={data.kpis.overdueCount}
          sub={data.kpis.overdueCount > 0 ? 'Needs attention' : 'On schedule'}
          icon={<Clock className="h-5 w-5 text-amber-600" />}
          accent="bg-amber-50 dark:bg-amber-950/60"
          danger={data.kpis.overdueCount > 0}
        />
        <KpiCard
          label="Avg Resolution"
          value={`${data.kpis.avgResolutionHours}h`}
          sub={`${data.kpis.resolvedCount} resolved`}
          icon={<CheckCircle2 className="h-5 w-5 text-emerald-600" />}
          accent="bg-emerald-50 dark:bg-emerald-950/60"
        />
        <KpiCard
          label="Satisfaction"
          value={data.kpis.avgRating ? `${data.kpis.avgRating} / 5` : '—'}
          sub="Resident ratings"
          icon={<Star className="h-5 w-5 text-indigo-600" />}
          accent="bg-indigo-50 dark:bg-indigo-950/60"
        />
      </div>

      {/* Extra Operational Strip for Staff/Admin */}
      {isTriage && (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Link to="/inventory" className="card flex items-center justify-between p-4 transition hover:border-teal-500">
            <div className="flex items-center gap-3">
              <div className="rounded-xl bg-amber-50 p-2.5 text-amber-600 dark:bg-amber-950/50">
                <Boxes className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-semibold">Low Stock Alerts</p>
                <p className="text-xs text-slate-500">Spare parts at or below minimum threshold</p>
              </div>
            </div>
            <span className="text-2xl font-bold text-slate-900 dark:text-white">{data.kpis.lowStockCount}</span>
          </Link>
          <Link to="/preventive" className="card flex items-center justify-between p-4 transition hover:border-teal-500">
            <div className="flex items-center gap-3">
              <div className="rounded-xl bg-sky-50 p-2.5 text-sky-600 dark:bg-sky-950/50">
                <CalendarClock className="h-5 w-5" />
              </div>
              <div>
                <p className="text-sm font-semibold">Upcoming Preventive Tasks</p>
                <p className="text-xs text-slate-500">Recurring inspections & safety checks</p>
              </div>
            </div>
            <span className="text-2xl font-bold text-slate-900 dark:text-white">{data.kpis.pendingPmTasks}</span>
          </Link>
        </div>
      )}

      {/* Charts for Admin/Supervisor */}
      {isTriage && data.kpis.totalTickets > 0 && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <div className="card p-5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Requests by Status</h2>
            <div className="mt-3 h-56">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={data.byStatus.map((s) => ({ ...s, name: humanize(s.name) }))}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={48}
                    outerRadius={78}
                    paddingAngle={3}
                  >
                    {data.byStatus.map((_, i) => (
                      <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                    ))}
                  </Pie>
                  <Tooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="card p-5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">By Category</h2>
            <div className="mt-3 h-56">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={data.byCategory}>
                  <XAxis dataKey="name" tick={{ fontSize: 10 }} interval={0} angle={-15} textAnchor="end" height={45} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={28} />
                  <Tooltip />
                  <Bar dataKey="value" fill="#0d9488" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="card p-5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Technician Active Workload</h2>
            {data.technicianWorkload.length === 0 ? (
              <div className="flex h-56 flex-col items-center justify-center text-xs text-slate-400">
                <Wrench className="mb-2 h-6 w-6 opacity-50" />
                No active assigned jobs
              </div>
            ) : (
              <div className="mt-3 h-56">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.technicianWorkload} layout="vertical">
                    <XAxis type="number" allowDecimals={false} tick={{ fontSize: 11 }} />
                    <YAxis type="category" dataKey="name" width={100} tick={{ fontSize: 10 }} />
                    <Tooltip />
                    <Bar dataKey="count" fill="#6366f1" radius={[0, 6, 6, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Recent Activity */}
      <div className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
            {isTech ? 'Recent Assigned Jobs' : 'Recent Maintenance Requests'}
          </h2>
          <Link to="/tickets" className="text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400">
            View all →
          </Link>
        </div>
        {data.recentTickets.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-slate-500">No tickets yet.</p>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.recentTickets.map((t) => (
              <Link
                key={t.id}
                to={`/tickets/${t.id}`}
                className="flex flex-col gap-2 px-5 py-3.5 transition hover:bg-slate-50 sm:flex-row sm:items-center sm:justify-between dark:hover:bg-slate-800/50"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-xs font-semibold text-teal-700 dark:text-teal-400">
                      {t.ticketNumber}
                    </span>
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${priorityBadgeClass(t.priority)}`}>
                      {t.priority}
                    </span>
                    <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass(t.status)}`}>
                      {humanize(t.status)}
                    </span>
                  </div>
                  <p className="mt-1 truncate text-sm font-medium text-slate-900 dark:text-slate-100">{t.title}</p>
                </div>
                <div className="shrink-0 text-xs text-slate-500 sm:text-right dark:text-slate-400">
                  <p>
                    {t.category}
                    {t.roomNumber ? ` • Room ${t.roomNumber}` : ''}
                  </p>
                  <p className="mt-0.5">{formatDateTime(t.createdAt, user.hostel?.timezone)}</p>
                </div>
              </Link>
            ))}
          </div>
        )}
      </div>

      {!data.emailConfigured && isTriage && (
        <p className="text-center text-xs text-slate-400">
          SMTP email integration is currently disabled (set <code>SMTP_HOST</code>, <code>SMTP_USER</code>, and <code>SMTP_PASS</code> in <code>backend/.env</code> to enable email alerts). In-app & live Socket.IO notifications are active.
        </p>
      )}
    </div>
  );
}

function KpiCard({
  label,
  value,
  sub,
  icon,
  accent,
  danger,
}: {
  label: string;
  value: string | number;
  sub: string;
  icon: React.ReactNode;
  accent: string;
  danger?: boolean;
}) {
  return (
    <div className={`card p-4 sm:p-5 ${danger ? 'border-amber-300 dark:border-amber-800' : ''}`}>
      <div className="flex items-start justify-between">
        <p className="text-xs font-semibold text-slate-500 dark:text-slate-400">{label}</p>
        <div className={`rounded-xl p-2 ${accent}`}>{icon}</div>
      </div>
      <p className="mt-2 text-2xl font-bold tracking-tight text-slate-900 sm:text-3xl dark:text-white">{value}</p>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{sub}</p>
    </div>
  );
}
