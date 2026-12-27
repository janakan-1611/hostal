import React, { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Lock,
  MessageSquare,
  Package,
  Send,
  Star,
  Upload,
  UserCheck,
  Wrench,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatDateTime, humanize, isOverdue, priorityBadgeClass, ROLE_LABELS, statusBadgeClass } from '../lib/format';
import { TICKET_TRANSITIONS, type Ticket, type TicketStatus } from '../types';
import { AuthImage, LoadingState } from '../components/ui';

export default function TicketDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user, liveRevision, toast } = useAuth();
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const [commentBody, setCommentBody] = useState('');
  const [isInternal, setIsInternal] = useState(false);

  const [nextStatus, setNextStatus] = useState<TicketStatus | ''>('');
  const [statusReason, setStatusReason] = useState('');
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [labourMinutes, setLabourMinutes] = useState('0');

  const [techs, setTechs] = useState<{ id: string; fullName: string; _count: { assignedTickets: number } }[]>([]);
  const [selectedTechId, setSelectedTechId] = useState('');

  const [inventoryItems, setInventoryItems] = useState<{ id: string; name: string; sku: string; quantityOnHand: number; unit: string }[]>([]);
  const [partItemId, setPartItemId] = useState('');
  const [partQty, setPartQty] = useState('1');

  const [uploadKind, setUploadKind] = useState<'ISSUE' | 'BEFORE' | 'AFTER' | 'EVIDENCE'>('EVIDENCE');
  const [declineReason, setDeclineReason] = useState('');

  const [rating, setRating] = useState(5);
  const [feedbackComment, setFeedbackComment] = useState('');

  const isTriage = Boolean(user && ['SUPER_ADMIN', 'HOSTEL_ADMIN', 'SUPERVISOR'].includes(user.role));
  const isStaff = Boolean(user && ['SUPER_ADMIN', 'HOSTEL_ADMIN', 'SUPERVISOR', 'TECHNICIAN'].includes(user.role));
  const isResident = user?.role === 'RESIDENT';
  const isAssignedTech = user?.role === 'TECHNICIAN' && ticket?.assignedTo?.id === user.id;

  const loadTicket = useCallback(async () => {
    if (!id) return;
    try {
      const res = await apiFetch<{ ticket: Ticket }>(`/tickets/${id}`);
      setTicket(res.ticket);
      setLabourMinutes(String(res.ticket.labourMinutes || 0));
      setResolutionNotes(res.ticket.resolutionNotes || '');
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load ticket');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void loadTicket();
  }, [loadTicket, liveRevision]);

  useEffect(() => {
    if (!ticket) return;
    if (isTriage) {
      apiFetch<{ items: { id: string; fullName: string; _count: { assignedTickets: number } }[] }>(
        `/users/technicians?hostelId=${encodeURIComponent(ticket.hostelId)}`
      )
        .then((res) => setTechs(res.items))
        .catch(() => {});
    }
    if (isStaff) {
      apiFetch<{ items: { id: string; name: string; sku: string; quantityOnHand: number; unit: string }[] }>(
        `/inventory/items?hostelId=${encodeURIComponent(ticket.hostelId)}`
      )
        .then((res) => setInventoryItems(res.items))
        .catch(() => {});
    }
  }, [ticket, isTriage, isStaff]);

  if (loading && !ticket) return <LoadingState label="Loading ticket..." />;
  if (error || !ticket) {
    return (
      <div className="card p-8 text-center">
        <p className="text-sm font-semibold text-rose-600">{error || 'Ticket not found'}</p>
        <Link to="/tickets" className="btn-secondary mt-4 inline-flex">
          <ArrowLeft className="h-4 w-4" /> Back to tickets
        </Link>
      </div>
    );
  }

  const allowedTransitions = (TICKET_TRANSITIONS[ticket.status] ?? []).filter((st) => {
    if (user?.role === 'SECURITY') return false;
    if (isResident) {
      return (
        (ticket.status === 'DRAFT' && st === 'SUBMITTED') ||
        (ticket.status === 'RESOLVED' && (st === 'CLOSED' || st === 'REOPENED')) ||
        (ticket.status === 'CLOSED' && st === 'REOPENED')
      );
    }
    if (user?.role === 'TECHNICIAN') {
      return ['IN_PROGRESS', 'WAITING_FOR_PARTS', 'WAITING_FOR_RESIDENT', 'RESOLVED'].includes(st);
    }
    return true;
  });

  async function handleAssign(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedTechId) return;
    try {
      await apiFetch(`/tickets/${ticket!.id}/assign`, {
        method: 'POST',
        body: JSON.stringify({ technicianId: selectedTechId }),
      });
      toast('Technician assigned', undefined, 'success');
      await loadTicket();
    } catch (err) {
      toast('Assignment failed', err instanceof Error ? err.message : undefined, 'error');
    }
  }

  async function handleAssignmentResponse(action: 'ACCEPT' | 'DECLINE') {
    try {
      await apiFetch(`/tickets/${ticket!.id}/assignment-response`, {
        method: 'POST',
        body: JSON.stringify({ action, reason: declineReason || undefined }),
      });
      toast(action === 'ACCEPT' ? 'Job accepted' : 'Job declined', undefined, 'success');
      setDeclineReason('');
      await loadTicket();
    } catch (err) {
      toast('Action failed', err instanceof Error ? err.message : undefined, 'error');
    }
  }

  async function handleStatusChange(e: React.FormEvent) {
    e.preventDefault();
    if (!nextStatus) return;
    try {
      await apiFetch(`/tickets/${ticket!.id}/status`, {
        method: 'POST',
        body: JSON.stringify({
          status: nextStatus,
          reason: statusReason || undefined,
          resolutionNotes: nextStatus === 'RESOLVED' ? resolutionNotes : undefined,
          labourMinutes: nextStatus === 'RESOLVED' ? Number(labourMinutes) || 0 : undefined,
        }),
      });
      toast(`Status updated to ${humanize(nextStatus)}`, undefined, 'success');
      setNextStatus('');
      setStatusReason('');
      await loadTicket();
    } catch (err) {
      toast('Status update failed', err instanceof Error ? err.message : undefined, 'error');
    }
  }

  async function handleComment(e: React.FormEvent) {
    e.preventDefault();
    if (!commentBody.trim()) return;
    try {
      await apiFetch(`/tickets/${ticket!.id}/comments`, {
        method: 'POST',
        body: JSON.stringify({ body: commentBody, isInternal: isStaff ? isInternal : false }),
      });
      setCommentBody('');
      toast(isInternal ? 'Internal note added' : 'Comment posted', undefined, 'success');
      await loadTicket();
    } catch (err) {
      toast('Could not post comment', err instanceof Error ? err.message : undefined, 'error');
    }
  }

  async function handleUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const selected = Array.from(e.target.files ?? []);
    if (!selected.length) return;
    const fd = new FormData();
    fd.append('kind', uploadKind);
    selected.forEach((f) => fd.append('files', f));
    try {
      await apiFetch(`/tickets/${ticket!.id}/attachments`, { method: 'POST', body: fd });
      toast('Photo uploaded', undefined, 'success');
      e.target.value = '';
      await loadTicket();
    } catch (err) {
      toast('Upload failed', err instanceof Error ? err.message : undefined, 'error');
    }
  }

  async function handleUsePart(e: React.FormEvent) {
    e.preventDefault();
    if (!partItemId) return;
    try {
      const res = await apiFetch<{ remainingStock: number }>(`/tickets/${ticket!.id}/parts`, {
        method: 'POST',
        body: JSON.stringify({ itemId: partItemId, quantity: Number(partQty) || 1 }),
      });
      toast('Part recorded on work order', `Remaining stock: ${res.remainingStock}`, 'success');
      setPartItemId('');
      setPartQty('1');
      await loadTicket();
    } catch (err) {
      toast('Failed to record part', err instanceof Error ? err.message : undefined, 'error');
    }
  }

  async function handleFeedback(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch(`/tickets/${ticket!.id}/feedback`, {
        method: 'POST',
        body: JSON.stringify({ rating, comment: feedbackComment }),
      });
      toast('Thank you for your feedback!', 'Ticket confirmed and closed.', 'success');
      await loadTicket();
    } catch (err) {
      toast('Feedback failed', err instanceof Error ? err.message : undefined, 'error');
    }
  }

  const overdue = isOverdue(ticket.slaDueAt, ticket.status);
  const pendingTechAccept =
    isAssignedTech && ticket.assignments?.some((a) => a.technician.id === user?.id && a.status === 'ASSIGNED');

  return (
    <div className="space-y-5">
      <Link to="/tickets" className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 hover:text-teal-700 dark:text-slate-400">
        <ArrowLeft className="h-4 w-4" /> Back to tickets
      </Link>

      {/* Main Header Card */}
      <div className="card p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-sm font-bold text-teal-700 dark:text-teal-400">{ticket.ticketNumber}</span>
          <span className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${priorityBadgeClass(ticket.priority)}`}>
            {ticket.priority === 'EMERGENCY' && <AlertTriangle className="mr-1 inline h-3.5 w-3.5" />}
            {ticket.priority}
          </span>
          <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${statusBadgeClass(ticket.status)}`}>
            {humanize(ticket.status)}
          </span>
          {overdue && (
            <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2.5 py-0.5 text-xs font-bold text-white">
              <Clock className="h-3.5 w-3.5" /> OVERDUE SLA
            </span>
          )}
        </div>

        <h1 className="mt-3 text-xl font-bold tracking-tight text-slate-900 sm:text-2xl dark:text-white">
          {ticket.title}
        </h1>
        <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-slate-700 dark:text-slate-300">
          {ticket.description}
        </p>

        <dl className="mt-5 grid grid-cols-2 gap-3 border-t border-slate-200 pt-4 text-xs sm:grid-cols-4 dark:border-slate-800">
          <div>
            <dt className="text-slate-400">Category</dt>
            <dd className="mt-0.5 font-semibold">{ticket.category.name}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Location</dt>
            <dd className="mt-0.5 font-semibold">
              {ticket.building?.name ?? '—'} {ticket.room ? `• Room ${ticket.room.number}` : ''}
            </dd>
          </div>
          <div>
            <dt className="text-slate-400">Assigned Technician</dt>
            <dd className="mt-0.5 font-semibold">{ticket.assignedTo?.fullName ?? 'Unassigned'}</dd>
          </div>
          <div>
            <dt className="text-slate-400">SLA Target</dt>
            <dd className="mt-0.5 font-semibold">{formatDateTime(ticket.slaDueAt, ticket.hostel?.timezone)}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Reported By</dt>
            <dd className="mt-0.5 font-semibold">{ticket.createdBy.fullName}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Preferred Access</dt>
            <dd className="mt-0.5 font-semibold">{ticket.preferredAccessTime || 'Flexible'}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Asset</dt>
            <dd className="mt-0.5 font-semibold">{ticket.asset ? `${ticket.asset.assetCode} (${ticket.asset.name})` : '—'}</dd>
          </div>
          <div>
            <dt className="text-slate-400">Labour Logged</dt>
            <dd className="mt-0.5 font-semibold">{ticket.labourMinutes} min</dd>
          </div>
        </dl>

        {ticket.resolutionNotes && (
          <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-3.5 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
            <p className="text-xs font-bold uppercase tracking-wide">Resolution Notes</p>
            <p className="mt-1">{ticket.resolutionNotes}</p>
          </div>
        )}
      </div>

      {/* Technician Accept / Decline Banner */}
      {pendingTechAccept && (
        <div className="card border-indigo-200 bg-indigo-50/70 p-4 dark:border-indigo-900 dark:bg-indigo-950/40">
          <p className="text-sm font-semibold text-indigo-950 dark:text-indigo-200">
            You have been assigned this job. Accept to begin work or decline with a reason.
          </p>
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <button onClick={() => void handleAssignmentResponse('ACCEPT')} className="btn-primary text-xs">
              <CheckCircle2 className="h-4 w-4" /> Accept Assignment
            </button>
            <input
              className="input flex-1 py-2 text-xs"
              placeholder="Reason if declining..."
              value={declineReason}
              onChange={(e) => setDeclineReason(e.target.value)}
            />
            <button onClick={() => void handleAssignmentResponse('DECLINE')} className="btn-danger text-xs">
              Decline
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        {/* Left 2 Columns: Photos, Comments, Parts */}
        <div className="space-y-5 lg:col-span-2">
          {/* Attachments */}
          <div className="card p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Photos & Evidence ({ticket.attachments?.length ?? 0})
              </h2>
              {user?.role !== 'SECURITY' && (
                <div className="flex items-center gap-2">
                  <select
                    className="input w-auto py-1.5 text-xs"
                    value={uploadKind}
                    onChange={(e) => setUploadKind(e.target.value as typeof uploadKind)}
                  >
                    <option value="ISSUE">Issue</option>
                    {isStaff && <option value="BEFORE">Before</option>}
                    {isStaff && <option value="AFTER">After</option>}
                    <option value="EVIDENCE">Evidence</option>
                  </select>
                  <label className="btn-secondary cursor-pointer px-3 py-1.5 text-xs">
                    <Upload className="h-3.5 w-3.5" />
                    Upload
                    <input type="file" multiple accept="image/jpeg,image/png,image/webp,image/gif" className="hidden" onChange={(e) => void handleUpload(e)} />
                  </label>
                </div>
              )}
            </div>
            {(ticket.attachments?.length ?? 0) === 0 ? (
              <p className="mt-4 text-xs text-slate-400">No photos attached yet.</p>
            ) : (
              <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3">
                {ticket.attachments?.map((att) => (
                  <div key={att.id} className="overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
                    <AuthImage
                      srcPath={`/tickets/${ticket.id}/attachments/${att.id}`}
                      alt={att.originalName}
                      className="h-32 w-full object-cover"
                    />
                    <div className="flex items-center justify-between px-2.5 py-1.5 text-[10px]">
                      <span className="font-bold text-teal-700 dark:text-teal-400">{att.kind}</span>
                      <span className="truncate pl-2 text-slate-400">{att.originalName}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Comments & Internal Notes */}
          <div className="card p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
              <MessageSquare className="h-4 w-4 text-teal-600" />
              Comments {isStaff && '& Internal Notes'}
            </h2>
            <div className="mt-4 space-y-3">
              {(ticket.comments?.length ?? 0) === 0 ? (
                <p className="text-xs text-slate-400">No messages yet.</p>
              ) : (
                ticket.comments?.map((c) => (
                  <div
                    key={c.id}
                    className={`rounded-xl border p-3.5 text-sm ${
                      c.isInternal
                        ? 'border-amber-200 bg-amber-50/70 dark:border-amber-900 dark:bg-amber-950/30'
                        : 'border-slate-200 bg-slate-50/70 dark:border-slate-800 dark:bg-slate-800/40'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-slate-900 dark:text-slate-100">
                        {c.author.fullName}{' '}
                        <span className="font-normal text-slate-500">({ROLE_LABELS[c.author.role]})</span>
                        {c.isInternal && (
                          <span className="ml-2 inline-flex items-center gap-1 rounded bg-amber-200 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">
                            <Lock className="h-2.5 w-2.5" /> INTERNAL ONLY
                          </span>
                        )}
                      </span>
                      <span className="text-slate-400">{formatDateTime(c.createdAt, ticket.hostel?.timezone)}</span>
                    </div>
                    <p className="mt-1.5 whitespace-pre-line text-slate-700 dark:text-slate-200">{c.body}</p>
                  </div>
                ))
              )}
            </div>

            {user?.role !== 'SECURITY' && (
              <form onSubmit={handleComment} className="mt-4 space-y-2.5 border-t border-slate-200 pt-4 dark:border-slate-800">
                <textarea
                  className="input min-h-20"
                  placeholder={isInternal ? 'Write an internal staff-only note (hidden from residents)...' : 'Write an update or reply...'}
                  value={commentBody}
                  onChange={(e) => setCommentBody(e.target.value)}
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  {isStaff ? (
                    <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-amber-700 dark:text-amber-400">
                      <input
                        type="checkbox"
                        checked={isInternal}
                        onChange={(e) => setIsInternal(e.target.checked)}
                        className="h-4 w-4 rounded accent-amber-600"
                      />
                      <Lock className="h-3.5 w-3.5" /> Internal note (staff only)
                    </label>
                  ) : (
                    <span className="text-xs text-slate-400">Visible to hostel maintenance team</span>
                  )}
                  <button type="submit" disabled={!commentBody.trim()} className="btn-primary py-2 text-xs">
                    <Send className="h-3.5 w-3.5" />
                    {isInternal ? 'Save Internal Note' : 'Post Comment'}
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Parts Used (Staff) */}
          {isStaff && (
            <div className="card p-5">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                <Package className="h-4 w-4 text-teal-600" />
                Spare Parts Consumed
              </h2>
              {(ticket.partsUsed?.length ?? 0) > 0 && (
                <div className="mt-3 divide-y divide-slate-100 rounded-xl border border-slate-200 dark:divide-slate-800 dark:border-slate-800">
                  {ticket.partsUsed?.map((p) => (
                    <div key={p.id} className="flex items-center justify-between px-3 py-2 text-xs">
                      <span>
                        <strong>{p.item.name}</strong> ({p.item.sku})
                      </span>
                      <span className="text-slate-500">
                        {p.quantity} {p.item.unit} • ₹{(p.quantity * p.unitCost).toFixed(0)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
              <form onSubmit={handleUsePart} className="mt-3 flex flex-col gap-2 sm:flex-row">
                <select className="input flex-1 py-2 text-xs" value={partItemId} onChange={(e) => setPartItemId(e.target.value)}>
                  <option value="">Select spare part...</option>
                  {inventoryItems.map((i) => (
                    <option key={i.id} value={i.id}>
                      {i.name} ({i.quantityOnHand} {i.unit} in stock)
                    </option>
                  ))}
                </select>
                <input
                  type="number"
                  min={1}
                  className="input w-24 py-2 text-xs"
                  value={partQty}
                  onChange={(e) => setPartQty(e.target.value)}
                />
                <button type="submit" disabled={!partItemId} className="btn-secondary py-2 text-xs">
                  Record Part
                </button>
              </form>
            </div>
          )}

          {/* Resident Feedback */}
          {((isResident && ticket.createdBy.id === user?.id) || ticket.feedback) &&
            ['RESOLVED', 'CLOSED'].includes(ticket.status) && (
              <div className="card p-5">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
                  <Star className="h-4 w-4 text-amber-500" />
                  Resident Satisfaction Feedback
                </h2>
                {ticket.feedback ? (
                  <div className="mt-3 rounded-xl bg-amber-50 p-3.5 text-sm dark:bg-amber-950/30">
                    <p className="font-bold text-amber-700 dark:text-amber-300">
                      Rating: {ticket.feedback.rating} / 5 ★
                    </p>
                    {ticket.feedback.comment && <p className="mt-1 text-slate-700 dark:text-slate-200">{ticket.feedback.comment}</p>}
                  </div>
                ) : (
                  <form onSubmit={handleFeedback} className="mt-3 space-y-3">
                    <div className="flex gap-2">
                      {[1, 2, 3, 4, 5].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => setRating(n)}
                          className={`rounded-xl border px-3 py-1.5 text-sm font-bold transition ${
                            rating >= n
                              ? 'border-amber-400 bg-amber-100 text-amber-800'
                              : 'border-slate-200 text-slate-400 dark:border-slate-700'
                          }`}
                        >
                          {n} ★
                        </button>
                      ))}
                    </div>
                    <textarea
                      className="input min-h-16"
                      placeholder="How was the service quality and timeliness?"
                      value={feedbackComment}
                      onChange={(e) => setFeedbackComment(e.target.value)}
                    />
                    <button type="submit" className="btn-primary text-xs">
                      Confirm Resolution & Submit Rating
                    </button>
                  </form>
                )}
              </div>
            )}
        </div>

        {/* Right Column: Actions & Timeline */}
        <div className="space-y-5">
          {isTriage && (
            <div className="card p-5">
              <h2 className="flex items-center gap-2 text-sm font-semibold">
                <UserCheck className="h-4 w-4 text-teal-600" />
                Assign Technician
              </h2>
              <form onSubmit={handleAssign} className="mt-3 space-y-2.5">
                <select className="input text-xs" value={selectedTechId} onChange={(e) => setSelectedTechId(e.target.value)}>
                  <option value="">Choose technician...</option>
                  {techs.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.fullName} ({t._count.assignedTickets} active)
                    </option>
                  ))}
                </select>
                <button type="submit" disabled={!selectedTechId} className="btn-primary w-full py-2 text-xs">
                  Assign / Reassign
                </button>
              </form>
            </div>
          )}

          {allowedTransitions.length > 0 && (
            <div className="card p-5">
              <h2 className="flex items-center gap-2 text-sm font-semibold">
                <Wrench className="h-4 w-4 text-teal-600" />
                Update Status
              </h2>
              <form onSubmit={handleStatusChange} className="mt-3 space-y-2.5">
                <select
                  className="input text-xs"
                  value={nextStatus}
                  onChange={(e) => setNextStatus(e.target.value as TicketStatus)}
                >
                  <option value="">Select next status...</option>
                  {allowedTransitions.map((st) => (
                    <option key={st} value={st}>
                      {humanize(st)}
                    </option>
                  ))}
                </select>
                {nextStatus === 'RESOLVED' && (
                  <>
                    <textarea
                      className="input min-h-16 text-xs"
                      placeholder="Resolution notes / work completed..."
                      value={resolutionNotes}
                      onChange={(e) => setResolutionNotes(e.target.value)}
                    />
                    <input
                      type="number"
                      min={0}
                      className="input text-xs"
                      placeholder="Labour minutes"
                      value={labourMinutes}
                      onChange={(e) => setLabourMinutes(e.target.value)}
                    />
                  </>
                )}
                <input
                  className="input text-xs"
                  placeholder="Reason / note (required for reject, pause, reopen)"
                  value={statusReason}
                  onChange={(e) => setStatusReason(e.target.value)}
                />
                <button type="submit" disabled={!nextStatus} className="btn-primary w-full py-2 text-xs">
                  Apply Status Transition
                </button>
              </form>
            </div>
          )}

          {/* Status Timeline */}
          <div className="card p-5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Status Timeline</h2>
            <ol className="mt-4 space-y-4 border-l-2 border-teal-200 pl-4 dark:border-teal-900">
              {ticket.statusHistory?.map((h) => (
                <li key={h.id} className="relative text-xs">
                  <span className="absolute -left-[21px] top-1 h-2.5 w-2.5 rounded-full bg-teal-600 ring-4 ring-white dark:ring-slate-900" />
                  <p className="font-semibold text-slate-900 dark:text-slate-100">
                    {h.fromStatus ? `${humanize(h.fromStatus)} → ` : ''}
                    {humanize(h.toStatus)}
                  </p>
                  {h.reason && <p className="mt-0.5 text-slate-600 dark:text-slate-300">{h.reason}</p>}
                  <p className="mt-0.5 text-[11px] text-slate-400">
                    {h.changedBy.fullName} • {formatDateTime(h.createdAt, ticket.hostel?.timezone)}
                  </p>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </div>
    </div>
  );
}
