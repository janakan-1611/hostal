import React, { useCallback, useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Clock,
  Paperclip,
  Plus,
  Search,
  Ticket as TicketIcon,
} from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatDateTime, humanize, isOverdue, priorityBadgeClass, statusBadgeClass } from '../lib/format';
import type { Category, Priority, Ticket, TicketStatus } from '../types';
import { EmptyState, LoadingState, Modal } from '../components/ui';

const STATUSES: TicketStatus[] = [
  'DRAFT',
  'SUBMITTED',
  'UNDER_REVIEW',
  'ASSIGNED',
  'IN_PROGRESS',
  'WAITING_FOR_PARTS',
  'WAITING_FOR_RESIDENT',
  'RESOLVED',
  'CLOSED',
  'REOPENED',
  'REJECTED',
];

const PRIORITIES: Priority[] = ['EMERGENCY', 'HIGH', 'NORMAL', 'LOW'];

interface RoomOption {
  id: string;
  number: string;
  building: { name: string };
}

interface AssetOption {
  id: string;
  name: string;
  assetCode: string;
}

export default function TicketsPage() {
  const { user, activeHostelId, hostels, liveRevision, toast } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [overdueOnly, setOverdueOnly] = useState(false);

  const [createOpen, setCreateOpen] = useState(searchParams.get('new') === '1');
  const [categories, setCategories] = useState<Category[]>([]);
  const [rooms, setRooms] = useState<RoomOption[]>([]);
  const [assets, setAssets] = useState<AssetOption[]>([]);

  const [formHostelId, setFormHostelId] = useState(activeHostelId || user?.hostelId || '');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [roomId, setRoomId] = useState('');
  const [assetId, setAssetId] = useState('');
  const [priority, setPriority] = useState<Priority>('NORMAL');
  const [preferredAccessTime, setPreferredAccessTime] = useState('');
  const [files, setFiles] = useState<File[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // Bulk assign state
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [techs, setTechs] = useState<{ id: string; fullName: string }[]>([]);
  const [bulkTechId, setBulkTechId] = useState('');

  const isTriage = Boolean(user && ['SUPER_ADMIN', 'HOSTEL_ADMIN', 'SUPERVISOR'].includes(user.role));

  useEffect(() => {
    if (searchParams.get('new') === '1') {
      setCreateOpen(true);
      setSearchParams({}, { replace: true });
    }
  }, [searchParams, setSearchParams]);

  const loadTickets = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(page), limit: '15' });
      if (activeHostelId) qs.set('hostelId', activeHostelId);
      if (search.trim()) qs.set('search', search.trim());
      if (statusFilter) qs.set('status', statusFilter);
      if (priorityFilter) qs.set('priority', priorityFilter);
      if (overdueOnly) qs.set('overdue', 'true');
      const res = await apiFetch<{
        items: Ticket[];
        pagination: { page: number; totalPages: number; total: number };
      }>(`/tickets?${qs.toString()}`);
      setTickets(res.items);
      setTotalPages(Math.max(1, res.pagination.totalPages));
      setTotal(res.pagination.total);
    } catch {
      // handled softly
    } finally {
      setLoading(false);
    }
  }, [page, activeHostelId, search, statusFilter, priorityFilter, overdueOnly]);

  useEffect(() => {
    void loadTickets();
  }, [loadTickets, liveRevision]);

  // Load metadata for ticket creation modal
  useEffect(() => {
    if (!createOpen) return;
    const hId = formHostelId || activeHostelId || user?.hostelId || hostels[0]?.id || '';
    if (!hId && user?.role === 'SUPER_ADMIN') return;
    if (hId && hId !== formHostelId) setFormHostelId(hId);
    const qs = hId ? `?hostelId=${encodeURIComponent(hId)}` : '';
    Promise.all([
      apiFetch<{ items: Category[] }>(`/hostels/categories${qs}`),
      apiFetch<{ items: RoomOption[] }>(`/hostels/rooms/list${qs}`),
      apiFetch<{ items: AssetOption[] }>(`/assets${qs}`),
    ])
      .then(([catRes, roomRes, assetRes]) => {
        setCategories(catRes.items);
        if (catRes.items.length > 0 && !categoryId) setCategoryId(catRes.items[0].id);
        setRooms(roomRes.items);
        const allocRoomId = user?.residentProfile?.allocations?.[0]?.room.id;
        if (allocRoomId && !roomId) setRoomId(allocRoomId);
        setAssets(assetRes.items);
      })
      .catch(() => {});
  }, [createOpen, formHostelId, activeHostelId, user, hostels, categoryId, roomId]);

  useEffect(() => {
    if (!isTriage) return;
    const qs = activeHostelId ? `?hostelId=${encodeURIComponent(activeHostelId)}` : '';
    apiFetch<{ items: { id: string; fullName: string }[] }>(`/users/technicians${qs}`)
      .then((res) => setTechs(res.items))
      .catch(() => {});
  }, [isTriage, activeHostelId]);

  async function handleCreate(e: React.FormEvent, isDraft = false) {
    e.preventDefault();
    setSubmitting(true);
    try {
      const created = await apiFetch<{ ticket: Ticket }>('/tickets', {
        method: 'POST',
        body: JSON.stringify({
          ...(user?.role === 'SUPER_ADMIN' && formHostelId ? { hostelId: formHostelId } : {}),
          title,
          description,
          categoryId,
          roomId: roomId || null,
          assetId: assetId || null,
          priority,
          preferredAccessTime: preferredAccessTime || null,
          isDraft,
        }),
      });

      if (files.length > 0) {
        const fd = new FormData();
        fd.append('kind', 'ISSUE');
        files.slice(0, 5).forEach((f) => fd.append('files', f));
        await apiFetch(`/tickets/${created.ticket.id}/attachments`, { method: 'POST', body: fd });
      }

      toast(
        isDraft ? 'Draft saved' : `Ticket ${created.ticket.ticketNumber} submitted`,
        priority === 'EMERGENCY' && !isDraft ? 'Emergency alert sent to warden/supervisors.' : undefined,
        'success'
      );
      setCreateOpen(false);
      setTitle('');
      setDescription('');
      setPreferredAccessTime('');
      setFiles([]);
      setPriority('NORMAL');
      await loadTickets();
    } catch (err) {
      toast('Could not create ticket', err instanceof Error ? err.message : undefined, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleBulkAssign() {
    if (!selectedIds.length || !bulkTechId) return;
    try {
      const res = await apiFetch<{ assignedCount: number }>('/tickets/bulk-assign', {
        method: 'POST',
        body: JSON.stringify({ ticketIds: selectedIds, technicianId: bulkTechId }),
      });
      toast(`Assigned ${res.assignedCount} tickets`, undefined, 'success');
      setSelectedIds([]);
      await loadTickets();
    } catch (err) {
      toast('Bulk assign failed', err instanceof Error ? err.message : undefined, 'error');
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">
            {user?.role === 'TECHNICIAN' ? 'My Jobs' : user?.role === 'RESIDENT' ? 'My Requests' : 'Maintenance Tickets'}
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            {total} {total === 1 ? 'ticket' : 'tickets'} matching your current scope
          </p>
        </div>
        {user?.role !== 'SECURITY' && (
          <button onClick={() => setCreateOpen(true)} className="btn-primary">
            <Plus className="h-4 w-4" />
            New Maintenance Ticket
          </button>
        )}
      </div>

      {/* Filters */}
      <div className="card grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="relative lg:col-span-2">
          <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-slate-400" />
          <input
            className="input pl-9"
            placeholder="Search ticket #, title, description..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
        </div>
        <select
          className="input"
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All Statuses</option>
          {STATUSES.map((s) => (
            <option key={s} value={s}>
              {humanize(s)}
            </option>
          ))}
        </select>
        <select
          className="input"
          value={priorityFilter}
          onChange={(e) => {
            setPriorityFilter(e.target.value);
            setPage(1);
          }}
        >
          <option value="">All Priorities</option>
          {PRIORITIES.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
        <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs font-medium text-slate-700 dark:border-slate-700 dark:text-slate-300">
          <input
            type="checkbox"
            checked={overdueOnly}
            onChange={(e) => {
              setOverdueOnly(e.target.checked);
              setPage(1);
            }}
            className="h-4 w-4 rounded accent-teal-600"
          />
          Overdue SLA only
        </label>
      </div>

      {/* Bulk Action Bar */}
      {isTriage && selectedIds.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-teal-200 bg-teal-50 px-4 py-3 dark:border-teal-800 dark:bg-teal-950/50">
          <span className="text-xs font-semibold text-teal-900 dark:text-teal-200">
            {selectedIds.length} selected
          </span>
          <select
            className="input max-w-xs py-1.5 text-xs"
            value={bulkTechId}
            onChange={(e) => setBulkTechId(e.target.value)}
          >
            <option value="">Select technician...</option>
            {techs.map((t) => (
              <option key={t.id} value={t.id}>
                {t.fullName}
              </option>
            ))}
          </select>
          <button onClick={() => void handleBulkAssign()} disabled={!bulkTechId} className="btn-primary py-1.5 text-xs">
            Bulk Assign
          </button>
          <button onClick={() => setSelectedIds([])} className="text-xs font-medium text-slate-600 hover:underline dark:text-slate-300">
            Clear
          </button>
        </div>
      )}

      {/* List */}
      {loading && tickets.length === 0 ? (
        <LoadingState />
      ) : tickets.length === 0 ? (
        <EmptyState
          title="No tickets found"
          description="Try adjusting your filters or submit a new maintenance request."
          icon={<TicketIcon className="h-6 w-6" />}
          action={
            user?.role !== 'SECURITY' ? (
              <button onClick={() => setCreateOpen(true)} className="btn-primary">
                <Plus className="h-4 w-4" />
                Create Ticket
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="card overflow-hidden">
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {tickets.map((t) => {
              const overdue = isOverdue(t.slaDueAt, t.status);
              const checked = selectedIds.includes(t.id);
              return (
                <div
                  key={t.id}
                  className="flex items-start gap-3 px-4 py-4 transition hover:bg-slate-50 sm:px-5 dark:hover:bg-slate-800/50"
                >
                  {isTriage && (
                    <input
                      type="checkbox"
                      aria-label={`Select ticket ${t.ticketNumber}`}
                      checked={checked}
                      onChange={(e) =>
                        setSelectedIds((prev) =>
                          e.target.checked ? [...prev, t.id] : prev.filter((id) => id !== t.id)
                        )
                      }
                      className="mt-1 h-4 w-4 rounded accent-teal-600"
                    />
                  )}
                  <Link to={`/tickets/${t.id}`} className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-teal-700 dark:text-teal-400">
                          {t.ticketNumber}
                        </span>
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${priorityBadgeClass(t.priority)}`}>
                          {t.priority === 'EMERGENCY' && <AlertTriangle className="mr-1 inline h-3 w-3" />}
                          {t.priority}
                        </span>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${statusBadgeClass(t.status)}`}>
                          {humanize(t.status)}
                        </span>
                        {overdue && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2 py-0.5 text-[10px] font-bold text-white">
                            <Clock className="h-3 w-3" />
                            OVERDUE
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">{t.title}</p>
                      <p className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                        <span>{t.category.name}</span>
                        {t.room && <span>Room {t.room.number}</span>}
                        {t.assignedTo && <span>Tech: {t.assignedTo.fullName}</span>}
                        {(t._count?.attachments ?? 0) > 0 && (
                          <span className="inline-flex items-center gap-1">
                            <Paperclip className="h-3 w-3" />
                            {t._count?.attachments}
                          </span>
                        )}
                      </p>
                    </div>
                    <div className="shrink-0 text-xs text-slate-500 sm:text-right dark:text-slate-400">
                      <p className="font-medium text-slate-700 dark:text-slate-300">{t.createdBy.fullName}</p>
                      <p className="mt-0.5">{formatDateTime(t.createdAt, t.hostel?.timezone)}</p>
                    </div>
                  </Link>
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between border-t border-slate-200 px-5 py-3 text-xs dark:border-slate-800">
            <span className="text-slate-500">
              Page {page} of {totalPages}
            </span>
            <div className="flex gap-2">
              <button
                className="btn-secondary px-3 py-1.5 text-xs"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft className="h-4 w-4" /> Prev
              </button>
              <button
                className="btn-secondary px-3 py-1.5 text-xs"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              >
                Next <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create Ticket Modal */}
      <Modal open={createOpen} title="Submit Maintenance Request" onClose={() => setCreateOpen(false)}>
        <form onSubmit={(e) => void handleCreate(e, false)} className="space-y-4">
          {user?.role === 'SUPER_ADMIN' && (
            <div>
              <label className="label">Hostel</label>
              <select
                className="input"
                required
                value={formHostelId}
                onChange={(e) => {
                  setFormHostelId(e.target.value);
                  setCategoryId('');
                  setRoomId('');
                }}
              >
                <option value="">Select hostel...</option>
                {hostels.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div>
            <label className="label">Short Title</label>
            <input
              className="input"
              required
              minLength={4}
              placeholder="e.g., Washbasin tap leaking in Room A-101"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label">Category</label>
              <select className="input" required value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Priority</label>
              <select className="input" value={priority} onChange={(e) => setPriority(e.target.value as Priority)}>
                <option value="LOW">Low (72h target)</option>
                <option value="NORMAL">Normal (24h target)</option>
                <option value="HIGH">High (8h target)</option>
                <option value="EMERGENCY">Emergency (Immediate Alert)</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label">Room / Location</label>
              <select className="input" value={roomId} onChange={(e) => setRoomId(e.target.value)}>
                <option value="">Select room (optional)</option>
                {rooms.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.building.name} — {r.number}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label">Related Asset (optional)</label>
              <select className="input" value={assetId} onChange={(e) => setAssetId(e.target.value)}>
                <option value="">None</option>
                {assets.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.assetCode} — {a.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="label">Detailed Description</label>
            <textarea
              className="input min-h-24"
              required
              minLength={8}
              placeholder="Describe what happened, where it is located, and any safety concern..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label className="label">Preferred Access Time</label>
              <input
                className="input"
                placeholder="e.g., Weekdays after 5 PM"
                value={preferredAccessTime}
                onChange={(e) => setPreferredAccessTime(e.target.value)}
              />
            </div>
            <div>
              <label className="label">Photos (JPEG/PNG/WebP, max 5)</label>
              <input
                type="file"
                multiple
                accept="image/jpeg,image/png,image/webp,image/gif"
                className="input py-2 text-xs"
                onChange={(e) => setFiles(Array.from(e.target.files ?? []).slice(0, 5))}
              />
            </div>
          </div>

          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={() => setCreateOpen(false)}>
              Cancel
            </button>
            <button
              type="button"
              disabled={submitting || !title || !description || !categoryId}
              className="btn-secondary"
              onClick={(e) => void handleCreate(e, true)}
            >
              Save Draft
            </button>
            <button type="submit" disabled={submitting} className="btn-primary">
              {submitting ? 'Submitting...' : 'Submit Ticket'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
