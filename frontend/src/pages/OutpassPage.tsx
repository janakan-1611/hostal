import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  DoorOpen,
  LogIn,
  LogOut,
  Plus,
  Search,
  XCircle,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatDateTime } from '../lib/format';
import { EmptyState, LoadingState, Modal } from '../components/ui';

interface OutpassItem {
  id: string;
  passCode: string;
  destination: string;
  reason: string;
  parentPhone?: string | null;
  outTimePlanned: string;
  returnPlanned: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'EXITED' | 'RETURNED';
  wardenNote?: string | null;
  decidedAt?: string | null;
  actualExitAt?: string | null;
  actualEntryAt?: string | null;
  createdAt: string;
  student: {
    id: string;
    fullName: string;
    email: string;
    phone?: string | null;
    residentProfile?: {
      studentId: string;
      allocations: { room: { number: string; building: { name: string } } }[];
    } | null;
  };
  decidedBy?: { fullName: string } | null;
  exitMarkedBy?: { fullName: string } | null;
  entryMarkedBy?: { fullName: string } | null;
}

interface OutpassResponse {
  items: OutpassItem[];
  summary: {
    total: number;
    pending: number;
    approved: number;
    exited: number;
    returned: number;
    rejected: number;
  };
}

function statusPill(status: string) {
  switch (status) {
    case 'APPROVED':
      return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300';
    case 'EXITED':
      return 'bg-sky-100 text-sky-800 dark:bg-sky-950/60 dark:text-sky-300';
    case 'RETURNED':
      return 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300';
    case 'REJECTED':
      return 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300';
    default:
      return 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300';
  }
}

export default function OutpassPage() {
  const { user, liveRevision, toast, refreshNotifications } = useAuth();
  const [data, setData] = useState<OutpassResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  // Student apply modal
  const [applyOpen, setApplyOpen] = useState(false);
  const [destination, setDestination] = useState('');
  const [reason, setReason] = useState('');
  const [parentPhone, setParentPhone] = useState('');
  const [outTimePlanned, setOutTimePlanned] = useState(() => {
    const d = new Date(Date.now() + 3600000);
    return d.toISOString().slice(0, 16);
  });
  const [returnPlanned, setReturnPlanned] = useState(() => {
    const d = new Date(Date.now() + 5 * 3600000);
    return d.toISOString().slice(0, 16);
  });
  const [submitting, setSubmitting] = useState(false);

  // Warden reject modal
  const [rejectTarget, setRejectTarget] = useState<OutpassItem | null>(null);
  const [wardenNote, setWardenNote] = useState('');

  const isStudent = user?.role === 'RESIDENT';
  const isWarden = user?.role === 'HOSTEL_ADMIN' || user?.role === 'SUPER_ADMIN';
  const isGate = user?.role === 'SECURITY';

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (statusFilter) qs.set('status', statusFilter);
      if (search.trim()) qs.set('search', search.trim());
      const res = await apiFetch<OutpassResponse>(`/outpasses?${qs.toString()}`);
      setData(res);
    } finally {
      setLoading(false);
    }
  }, [statusFilter, search]);

  useEffect(() => {
    void load();
  }, [load, liveRevision]);

  async function handleApply(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await apiFetch<{ outpass: OutpassItem }>('/outpasses', {
        method: 'POST',
        body: JSON.stringify({
          destination,
          reason,
          parentPhone: parentPhone || null,
          outTimePlanned,
          returnPlanned,
        }),
      });
      toast(`Outpass ${res.outpass.passCode} requested`, 'Sent to Warden for approval.', 'success');
      setApplyOpen(false);
      setDestination('');
      setReason('');
      setParentPhone('');
      await load();
      await refreshNotifications();
    } catch (err) {
      toast('Could not submit request', err instanceof Error ? err.message : undefined, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDecision(item: OutpassItem, decision: 'APPROVED' | 'REJECTED', note?: string) {
    try {
      await apiFetch(`/outpasses/${item.id}/decision`, {
        method: 'POST',
        body: JSON.stringify({ decision, wardenNote: note || undefined }),
      });
      toast(
        decision === 'APPROVED' ? `Approved ${item.passCode}` : `Rejected ${item.passCode}`,
        decision === 'APPROVED' ? 'Visible at Main Gate for exit check.' : 'Student has been notified.',
        decision === 'APPROVED' ? 'success' : 'warning'
      );
      setRejectTarget(null);
      setWardenNote('');
      await load();
      await refreshNotifications();
    } catch (err) {
      toast('Decision failed', err instanceof Error ? err.message : undefined, 'error');
    }
  }

  async function handleGateAction(item: OutpassItem, action: 'EXIT' | 'ENTRY') {
    try {
      const res = await apiFetch<{ notificationSent: string }>(`/outpasses/${item.id}/gate-log`, {
        method: 'POST',
        body: JSON.stringify({ action }),
      });
      toast(
        action === 'EXIT' ? 'Exit Time Recorded' : 'Return Entry Time Recorded',
        res.notificationSent || 'Warden & student notified immediately.',
        'success'
      );
      await load();
      await refreshNotifications();
    } catch (err) {
      toast('Gate update failed', err instanceof Error ? err.message : undefined, 'error');
    }
  }

  if (loading && !data) return <LoadingState label="Loading outpasses..." />;

  const summary = data?.summary ?? { total: 0, pending: 0, approved: 0, exited: 0, returned: 0, rejected: 0 };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <DoorOpen className="h-6 w-6 text-teal-600" />
            {isGate
              ? 'Main Gate — Exit & Entry Verification'
              : isWarden
              ? 'Outpass Approvals & Gate Log'
              : 'My Outpass Requests'}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {isGate
              ? 'Verify approved student passes and log exact Exit & Return Entry times (instant alert sent to Warden).'
              : isWarden
              ? 'Approve or reject student leave requests and track real-time Main Gate exit/entry logs.'
              : 'Request leave passes, track Warden approval, and show your pass code at the Main Gate.'}
          </p>
        </div>
        {isStudent && (
          <button onClick={() => setApplyOpen(true)} className="btn-primary">
            <Plus className="h-4 w-4" /> Request Outpass
          </button>
        )}
      </div>

      {/* Summary KPIs */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {!isGate && (
          <div className="card p-4">
            <p className="text-xs text-slate-500">Pending Approval</p>
            <p className="mt-1 text-2xl font-bold text-amber-600">{summary.pending}</p>
          </div>
        )}
        <div className="card p-4">
          <p className="text-xs text-slate-500">Approved (Ready to Exit)</p>
          <p className="mt-1 text-2xl font-bold text-emerald-600">{summary.approved}</p>
        </div>
        <div className="card p-4">
          <p className="text-xs text-slate-500">Currently Outside</p>
          <p className="mt-1 text-2xl font-bold text-sky-600">{summary.exited}</p>
        </div>
        <div className="card p-4">
          <p className="text-xs text-slate-500">Returned Safely</p>
          <p className="mt-1 text-2xl font-bold text-slate-800 dark:text-slate-100">{summary.returned}</p>
        </div>
      </div>

      {/* Search & Status Filters */}
      <div className="card grid grid-cols-1 gap-3 p-4 sm:grid-cols-3">
        <div className="relative sm:col-span-2">
          <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-slate-400" />
          <input
            className="input pl-9"
            placeholder={isGate ? 'Scan or search pass code (e.g., OP-DEMO-1002) or student name...' : 'Search pass code, destination, student...'}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <select className="input" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">All Statuses</option>
          {!isGate && <option value="PENDING">Pending Approval</option>}
          <option value="APPROVED">Approved (Ready for Exit)</option>
          <option value="EXITED">Currently Outside</option>
          <option value="RETURNED">Returned</option>
          {!isGate && <option value="REJECTED">Rejected</option>}
        </select>
      </div>

      {/* Outpass Cards */}
      {!data?.items.length ? (
        <EmptyState
          title="No outpasses found"
          description={
            isStudent
              ? 'Tap "Request Outpass" to submit a new leave request to the Warden.'
              : 'No matching outpass records at the moment.'
          }
          icon={<DoorOpen className="h-6 w-6" />}
          action={
            isStudent ? (
              <button onClick={() => setApplyOpen(true)} className="btn-primary">
                <Plus className="h-4 w-4" /> Request Outpass
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {data.items.map((item) => {
            const roomNum = item.student.residentProfile?.allocations?.[0]?.room.number;
            return (
              <div key={item.id} className="card flex flex-col justify-between p-5">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="rounded-lg bg-teal-50 px-2.5 py-1 font-mono text-xs font-bold text-teal-800 dark:bg-teal-950/60 dark:text-teal-300">
                      {item.passCode}
                    </span>
                    <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-bold ${statusPill(item.status)}`}>
                      {item.status}
                    </span>
                  </div>

                  <h2 className="mt-3 text-base font-bold text-slate-900 dark:text-white">{item.destination}</h2>
                  <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">{item.reason}</p>

                  <div className="mt-3 rounded-xl bg-slate-50 p-3 text-xs dark:bg-slate-800/50">
                    <p className="font-semibold text-slate-900 dark:text-white">
                      {item.student.fullName}
                      {roomNum ? ` • Room ${roomNum}` : ''}
                    </p>
                    {item.parentPhone && (
                      <p className="mt-0.5 text-slate-500">Parent Phone: {item.parentPhone}</p>
                    )}
                    <div className="mt-2 grid grid-cols-2 gap-2 text-[11px]">
                      <div>
                        <span className="text-slate-400">Planned Out</span>
                        <p className="font-medium">{formatDateTime(item.outTimePlanned)}</p>
                      </div>
                      <div>
                        <span className="text-slate-400">Expected Return</span>
                        <p className="font-medium">{formatDateTime(item.returnPlanned)}</p>
                      </div>
                    </div>
                  </div>

                  {/* Actual Gate Timestamps */}
                  {(item.actualExitAt || item.actualEntryAt) && (
                    <div className="mt-3 flex flex-wrap gap-2 text-[11px]">
                      {item.actualExitAt && (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-sky-50 px-2.5 py-1 font-semibold text-sky-800 dark:bg-sky-950/50 dark:text-sky-300">
                          <LogOut className="h-3.5 w-3.5" /> Exited: {formatDateTime(item.actualExitAt)}
                        </span>
                      )}
                      {item.actualEntryAt && (
                        <span className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300">
                          <LogIn className="h-3.5 w-3.5" /> Returned: {formatDateTime(item.actualEntryAt)}
                        </span>
                      )}
                    </div>
                  )}

                  {item.wardenNote && (
                    <p className="mt-2.5 text-xs text-slate-500 italic">
                      Warden note: "{item.wardenNote}"
                    </p>
                  )}
                </div>

                {/* Action Buttons */}
                <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                  {isWarden && item.status === 'PENDING' && (
                    <>
                      <button
                        onClick={() => void handleDecision(item, 'APPROVED')}
                        className="btn-primary flex-1 py-2 text-xs"
                      >
                        <CheckCircle2 className="h-4 w-4" /> Approve
                      </button>
                      <button
                        onClick={() => setRejectTarget(item)}
                        className="btn-danger flex-1 py-2 text-xs"
                      >
                        <XCircle className="h-4 w-4" /> Reject
                      </button>
                    </>
                  )}

                  {(isGate || isWarden) && item.status === 'APPROVED' && (
                    <button
                      onClick={() => void handleGateAction(item, 'EXIT')}
                      className="btn-primary w-full py-2.5 text-xs"
                    >
                      <LogOut className="h-4 w-4" /> Mark Exit Time & Notify Warden
                    </button>
                  )}

                  {(isGate || isWarden) && item.status === 'EXITED' && (
                    <button
                      onClick={() => void handleGateAction(item, 'ENTRY')}
                      className="btn-primary w-full bg-emerald-700 py-2.5 text-xs hover:bg-emerald-800"
                    >
                      <LogIn className="h-4 w-4" /> Mark Return Entry & Notify Warden
                    </button>
                  )}

                  {isStudent && item.status === 'PENDING' && (
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-600">
                      <Clock className="h-4 w-4" /> Waiting for Warden approval
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Request Outpass Modal */}
      <Modal open={applyOpen} title="Request Hostel Outpass" onClose={() => setApplyOpen(false)} maxWidth="max-w-md">
        <form onSubmit={handleApply} className="space-y-3.5">
          <div>
            <label className="label">Destination</label>
            <input
              className="input"
              required
              placeholder="e.g., Home / Hospital / City Library"
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
            />
          </div>
          <div>
            <label className="label">Reason for Leaving</label>
            <textarea
              className="input min-h-20"
              required
              minLength={4}
              placeholder="Briefly explain the purpose of your trip..."
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
          </div>
          <div>
            <label className="label">Parent / Guardian Phone (optional)</label>
            <input
              className="input"
              placeholder="+91-98XXX-XXXXX"
              value={parentPhone}
              onChange={(e) => setParentPhone(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label">Leaving Date & Time</label>
              <input
                type="datetime-local"
                className="input text-xs"
                required
                value={outTimePlanned}
                onChange={(e) => setOutTimePlanned(e.target.value)}
              />
            </div>
            <div>
              <label className="label">Expected Return</label>
              <input
                type="datetime-local"
                className="input text-xs"
                required
                value={returnPlanned}
                onChange={(e) => setReturnPlanned(e.target.value)}
              />
            </div>
          </div>
          <button type="submit" disabled={submitting} className="btn-primary w-full py-2.5">
            {submitting ? 'Submitting...' : 'Send Request to Warden'}
          </button>
        </form>
      </Modal>

      {/* Reject Reason Modal */}
      <Modal
        open={Boolean(rejectTarget)}
        title={`Reject Outpass ${rejectTarget?.passCode ?? ''}`}
        onClose={() => setRejectTarget(null)}
        maxWidth="max-w-md"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (rejectTarget) void handleDecision(rejectTarget, 'REJECTED', wardenNote);
          }}
          className="space-y-3"
        >
          <textarea
            className="input min-h-24"
            required
            placeholder="Reason for rejecting this outpass..."
            value={wardenNote}
            onChange={(e) => setWardenNote(e.target.value)}
          />
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setRejectTarget(null)}>Cancel</button>
            <button type="submit" className="btn-danger">Confirm Reject</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
