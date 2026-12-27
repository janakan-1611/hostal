import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Bell,
  DoorOpen,
  MessageSquareWarning,
  ScanFace,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatDateTime } from '../lib/format';
import { LoadingState } from '../components/ui';

export default function DashboardPage() {
  const { user, liveRevision, notifications } = useAuth();
  const [outpassSummary, setOutpassSummary] = useState({ pending: 0, approved: 0, exited: 0, returned: 0 });
  const [ticketCount, setTicketCount] = useState(0);
  const [attStatus, setAttStatus] = useState<{ enrolled: boolean; todayRecord: { status: string; checkInAt: string | null } | null } | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    Promise.all([
      apiFetch<{ summary: typeof outpassSummary }>('/outpasses').catch(() => ({ summary: { pending: 0, approved: 0, exited: 0, returned: 0 } })),
      apiFetch<{ kpis: { openCount: number } }>('/dashboard/summary').catch(() => ({ kpis: { openCount: 0 } })),
      apiFetch<{ enrolled: boolean; todayRecord: { status: string; checkInAt: string | null } | null }>('/attendance/me/status').catch(() => null),
    ])
      .then(([op, dash, att]) => {
        if (!active) return;
        setOutpassSummary(op.summary);
        setTicketCount(dash.kpis.openCount);
        setAttStatus(att);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [liveRevision]);

  if (!user) return null;
  if (loading && !attStatus) return <LoadingState label="Loading your portal..." />;

  const isWarden = user.role === 'HOSTEL_ADMIN' || user.role === 'SUPER_ADMIN';
  const isGate = user.role === 'SECURITY';
  const isStudent = user.role === 'RESIDENT';

  const recentGateAlerts = notifications.filter((n) => n.type.startsWith('GATE') || n.type.startsWith('OUTPASS')).slice(0, 5);

  return (
    <div className="space-y-6">
      {/* Greeting Banner */}
      <div className="rounded-3xl bg-gradient-to-br from-slate-900 via-teal-900 to-teal-800 p-6 text-white shadow-sm sm:p-8">
        <p className="text-xs font-semibold uppercase tracking-widest text-teal-200">
          {isWarden ? 'Warden Dashboard' : isGate ? 'Main Gate Security Desk' : 'Student Portal'}
        </p>
        <h1 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
          Welcome, {user.fullName.split('(')[0].trim()}
        </h1>
        <p className="mt-1.5 max-w-xl text-sm text-teal-100/90">
          {isWarden
            ? 'Review student outpasses, monitor face-verified attendance, track gate exit/entry notifications, and resolve complaints.'
            : isGate
            ? 'Verify approved student outpasses and record exact Exit and Return Entry times — Warden is notified immediately.'
            : 'Apply for outpasses, mark your hostel presence using live face verification, and raise room or hostel complaints.'}
        </p>
        {isStudent && user.residentProfile?.allocations?.[0] && (
          <p className="mt-4 inline-flex items-center gap-2 rounded-full bg-white/15 px-3.5 py-1.5 text-xs font-semibold">
            Room {user.residentProfile.allocations[0].room.number} • {user.residentProfile.allocations[0].room.building.name}
          </p>
        )}
      </div>

      {/* Quick Action Grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <Link to="/outpass" className="card group flex flex-col justify-between p-5 transition hover:border-teal-500 hover:shadow-md">
          <div className="flex items-start justify-between">
            <div className="rounded-2xl bg-teal-50 p-3 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300">
              <DoorOpen className="h-6 w-6" />
            </div>
            <span className="text-2xl font-bold text-slate-900 dark:text-white">
              {isWarden ? outpassSummary.pending : isGate ? outpassSummary.approved : outpassSummary.pending + outpassSummary.approved}
            </span>
          </div>
          <div className="mt-4 flex items-center justify-between">
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                {isWarden ? 'Pending Outpasses' : isGate ? 'Ready at Gate' : 'Outpass Requests'}
              </p>
              <p className="text-xs text-slate-500">
                {outpassSummary.exited} currently outside
              </p>
            </div>
            <ArrowRight className="h-4 w-4 text-slate-400 transition group-hover:translate-x-1 group-hover:text-teal-600" />
          </div>
        </Link>

        <Link to="/attendance" className="card group flex flex-col justify-between p-5 transition hover:border-teal-500 hover:shadow-md">
          <div className="flex items-start justify-between">
            <div className="rounded-2xl bg-sky-50 p-3 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300">
              <ScanFace className="h-6 w-6" />
            </div>
            <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-1 text-[11px] font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
              {attStatus?.todayRecord?.checkInAt ? (
                <><UserCheck className="h-3.5 w-3.5" /> Verified</>
              ) : (
                'Face Only'
              )}
            </span>
          </div>
          <div className="mt-4 flex items-center justify-between">
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                {isStudent ? 'Mark Face Attendance' : 'Student Attendance'}
              </p>
              <p className="text-xs text-slate-500">
                {attStatus?.todayRecord?.checkInAt
                  ? `Status: ${attStatus.todayRecord.status}`
                  : isStudent
                  ? 'Verify face to mark presence'
                  : 'Face-verified check-in logs'}
              </p>
            </div>
            <ArrowRight className="h-4 w-4 text-slate-400 transition group-hover:translate-x-1 group-hover:text-teal-600" />
          </div>
        </Link>

        <Link to="/tickets" className="card group flex flex-col justify-between p-5 transition hover:border-teal-500 hover:shadow-md">
          <div className="flex items-start justify-between">
            <div className="rounded-2xl bg-amber-50 p-3 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">
              <MessageSquareWarning className="h-6 w-6" />
            </div>
            <span className="text-2xl font-bold text-slate-900 dark:text-white">{ticketCount}</span>
          </div>
          <div className="mt-4 flex items-center justify-between">
            <div>
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                {isStudent ? 'Raise a Complaint' : 'Open Complaints'}
              </p>
              <p className="text-xs text-slate-500">Room & hostel premises issues</p>
            </div>
            <ArrowRight className="h-4 w-4 text-slate-400 transition group-hover:translate-x-1 group-hover:text-teal-600" />
          </div>
        </Link>
      </div>

      {/* Live Gate Exit / Entry & Outpass Notifications */}
      <div className="card overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-4 dark:border-slate-800">
          <h2 className="flex items-center gap-2 text-sm font-bold">
            <Bell className="h-4 w-4 text-teal-600" />
            Recent Outpass & Gate Alerts
          </h2>
          <Link to="/outpass" className="text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400">
            Open Outpass →
          </Link>
        </div>
        {recentGateAlerts.length === 0 ? (
          <div className="flex flex-col items-center justify-center px-5 py-10 text-center text-xs text-slate-500">
            <ShieldCheck className="mb-2 h-6 w-6 text-slate-300" />
            No gate alerts yet. Exit and entry timestamps appear here in real time.
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {recentGateAlerts.map((n) => (
              <div key={n.id} className="flex flex-col gap-1 px-5 py-3.5 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">{n.title}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{n.body}</p>
                </div>
                <span className="shrink-0 text-[11px] text-slate-400">{formatDateTime(n.createdAt)}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
