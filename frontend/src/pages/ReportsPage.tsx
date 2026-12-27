import React, { useCallback, useEffect, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { apiFetch, downloadCsv } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatDate, humanize, priorityBadgeClass, statusBadgeClass } from '../lib/format';
import { LoadingState } from '../components/ui';

interface ReportResponse {
  stats: {
    total: number;
    resolved: number;
    overdue: number;
    overdueRate: number;
    avgResolutionHours: number;
    avgRating: number | null;
  };
  rows: {
    id: string;
    ticketNumber: string;
    hostel: string;
    building: string;
    room: string;
    title: string;
    category: string;
    priority: string;
    status: string;
    createdBy: string;
    assignedTo: string;
    labourMinutes: number;
    rating: number | null;
    createdAt: string;
  }[];
}

export default function ReportsPage() {
  const { activeHostelId, toast } = useAuth();
  const [data, setData] = useState<ReportResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const buildQuery = useCallback(() => {
    const qs = new URLSearchParams();
    if (activeHostelId) qs.set('hostelId', activeHostelId);
    if (status) qs.set('status', status);
    if (priority) qs.set('priority', priority);
    if (from) qs.set('from', from);
    if (to) qs.set('to', to);
    return qs.toString();
  }, [activeHostelId, status, priority, from, to]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = buildQuery();
      const res = await apiFetch<ReportResponse>(`/reports/summary${qs ? `?${qs}` : ''}`);
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [buildQuery]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleExport() {
    try {
      const qs = buildQuery();
      await downloadCsv(`/reports/export.csv${qs ? `?${qs}` : ''}`, 'hostelcare-tickets-report.csv');
      toast('CSV exported & logged in audit trail', undefined, 'success');
    } catch (err) {
      toast('Export failed', err instanceof Error ? err.message : undefined, 'error');
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Reports & Analytics</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">Role- and hostel-scoped ticket reports with CSV export and print view.</p>
        </div>
        <div className="no-print flex flex-wrap gap-2">
          <button onClick={() => window.print()} className="btn-secondary text-xs">
            <Printer className="h-4 w-4" /> Print View
          </button>
          <button onClick={() => void handleExport()} className="btn-primary text-xs">
            <Download className="h-4 w-4" /> Export CSV
          </button>
        </div>
      </div>

      <div className="no-print card grid grid-cols-1 gap-3 p-4 sm:grid-cols-4">
        <select className="input text-xs" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All Statuses</option>
          {['SUBMITTED', 'UNDER_REVIEW', 'ASSIGNED', 'IN_PROGRESS', 'RESOLVED', 'CLOSED', 'REOPENED', 'REJECTED'].map((s) => (
            <option key={s} value={s}>{humanize(s)}</option>
          ))}
        </select>
        <select className="input text-xs" value={priority} onChange={(e) => setPriority(e.target.value)}>
          <option value="">All Priorities</option>
          {['EMERGENCY', 'HIGH', 'NORMAL', 'LOW'].map((p) => (
            <option key={p} value={p}>{p}</option>
          ))}
        </select>
        <input type="date" className="input text-xs" value={from} onChange={(e) => setFrom(e.target.value)} />
        <input type="date" className="input text-xs" value={to} onChange={(e) => setTo(e.target.value)} />
      </div>

      {loading && !data ? (
        <LoadingState />
      ) : data ? (
        <>
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="card p-4">
              <p className="text-xs text-slate-500">Total Tickets</p>
              <p className="mt-1 text-2xl font-bold">{data.stats.total}</p>
            </div>
            <div className="card p-4">
              <p className="text-xs text-slate-500">Resolved</p>
              <p className="mt-1 text-2xl font-bold text-emerald-600">{data.stats.resolved}</p>
            </div>
            <div className="card p-4">
              <p className="text-xs text-slate-500">Overdue Rate</p>
              <p className="mt-1 text-2xl font-bold text-amber-600">{data.stats.overdueRate}%</p>
            </div>
            <div className="card p-4">
              <p className="text-xs text-slate-500">Avg Resolution / Rating</p>
              <p className="mt-1 text-2xl font-bold">
                {data.stats.avgResolutionHours}h {data.stats.avgRating ? `• ${data.stats.avgRating}★` : ''}
              </p>
            </div>
          </div>

          <div className="card overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="border-b border-slate-200 bg-slate-50 uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/50">
                <tr>
                  <th className="px-4 py-3">Ticket #</th>
                  <th className="px-4 py-3">Title</th>
                  <th className="px-4 py-3">Room</th>
                  <th className="px-4 py-3">Priority</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Assigned</th>
                  <th className="px-4 py-3">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {data.rows.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3 font-mono font-bold text-teal-700 dark:text-teal-400">{r.ticketNumber}</td>
                    <td className="px-4 py-3 font-medium">{r.title}</td>
                    <td className="px-4 py-3 text-slate-500">{r.room}</td>
                    <td className="px-4 py-3">
                      <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${priorityBadgeClass(r.priority)}`}>
                        {r.priority}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass(r.status)}`}>
                        {humanize(r.status)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-500">{r.assignedTo}</td>
                    <td className="px-4 py-3 text-slate-500">{formatDate(r.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </div>
  );
}
