import React, { useCallback, useEffect, useState } from 'react';
import { Megaphone, Plus, Trash2 } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatDateTime } from '../lib/format';
import { EmptyState, LoadingState, Modal } from '../components/ui';

interface AnnouncementItem {
  id: string;
  title: string;
  body: string;
  targetScope: string;
  severity: string;
  startsAt: string;
  expiresAt?: string | null;
  author: { fullName: string };
  targetBuilding?: { name: string } | null;
  targetRoom?: { number: string } | null;
}

export default function AnnouncementsPage() {
  const { user, activeHostelId, hostels, liveRevision, toast } = useAuth();
  const [items, setItems] = useState<AnnouncementItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);

  const [hostelId, setHostelId] = useState('');
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [severity, setSeverity] = useState('INFO');
  const [targetScope, setTargetScope] = useState('ALL');
  const [expiresAt, setExpiresAt] = useState('');

  const canPost = Boolean(user && ['SUPER_ADMIN', 'HOSTEL_ADMIN', 'SUPERVISOR'].includes(user.role));

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = activeHostelId ? `?hostelId=${encodeURIComponent(activeHostelId)}` : '';
      const res = await apiFetch<{ items: AnnouncementItem[] }>(`/announcements${qs}`);
      setItems(res.items);
    } finally {
      setLoading(false);
    }
  }, [activeHostelId]);

  useEffect(() => {
    void load();
  }, [load, liveRevision]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/announcements', {
        method: 'POST',
        body: JSON.stringify({
          ...(user?.role === 'SUPER_ADMIN' && hostelId ? { hostelId } : {}),
          title,
          body,
          severity,
          targetScope,
          expiresAt: expiresAt || null,
        }),
      });
      toast('Announcement published', undefined, 'success');
      setOpen(false);
      setTitle('');
      setBody('');
      await load();
    } catch (err) {
      toast('Failed to publish', err instanceof Error ? err.message : undefined, 'error');
    }
  }

  async function handleDelete(id: string) {
    try {
      await apiFetch(`/announcements/${id}`, { method: 'DELETE' });
      toast('Announcement removed', undefined, 'success');
      await load();
    } catch (err) {
      toast('Failed to delete', err instanceof Error ? err.message : undefined, 'error');
    }
  }

  if (loading && items.length === 0) return <LoadingState />;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Announcements & Maintenance Notices</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">Planned shutdowns, cleaning schedules, and urgent hostel alerts.</p>
        </div>
        {canPost && (
          <button
            onClick={() => {
              setHostelId(activeHostelId || user?.hostelId || hostels[0]?.id || '');
              setOpen(true);
            }}
            className="btn-primary text-xs"
          >
            <Plus className="h-4 w-4" /> Publish Notice
          </button>
        )}
      </div>

      {items.length === 0 ? (
        <EmptyState title="No active notices" description="Planned maintenance notices and announcements will appear here." icon={<Megaphone className="h-6 w-6" />} />
      ) : (
        <div className="space-y-3">
          {items.map((a) => (
            <div
              key={a.id}
              className={`card border-l-4 p-5 ${
                a.severity === 'URGENT'
                  ? 'border-l-rose-600'
                  : a.severity === 'WARNING'
                  ? 'border-l-amber-500'
                  : 'border-l-teal-600'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold uppercase tracking-wider">
                    <span className="text-teal-700 dark:text-teal-400">{a.severity}</span>
                    <span className="text-slate-400">• Target: {a.targetScope}{a.targetBuilding ? ` (${a.targetBuilding.name})` : ''}</span>
                  </div>
                  <h2 className="mt-1 text-base font-bold text-slate-900 dark:text-white">{a.title}</h2>
                  <p className="mt-1.5 whitespace-pre-line text-sm text-slate-600 dark:text-slate-300">{a.body}</p>
                  <p className="mt-3 text-xs text-slate-400">
                    Posted by {a.author.fullName} • {formatDateTime(a.startsAt, user?.hostel?.timezone)}
                  </p>
                </div>
                {['SUPER_ADMIN', 'HOSTEL_ADMIN'].includes(user?.role || '') && (
                  <button onClick={() => void handleDelete(a.id)} className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600">
                    <Trash2 className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={open} title="Publish Hostel Notice" onClose={() => setOpen(false)} maxWidth="max-w-md">
        <form onSubmit={handleCreate} className="space-y-3">
          {user?.role === 'SUPER_ADMIN' && (
            <select className="input" required value={hostelId} onChange={(e) => setHostelId(e.target.value)}>
              {hostels.map((h) => (
                <option key={h.id} value={h.id}>{h.name}</option>
              ))}
            </select>
          )}
          <input className="input" required placeholder="Headline" value={title} onChange={(e) => setTitle(e.target.value)} />
          <textarea className="input min-h-24" required placeholder="Notice details..." value={body} onChange={(e) => setBody(e.target.value)} />
          <div className="grid grid-cols-2 gap-3">
            <select className="input" value={severity} onChange={(e) => setSeverity(e.target.value)}>
              <option value="INFO">Info</option>
              <option value="WARNING">Warning</option>
              <option value="URGENT">Urgent</option>
            </select>
            <select className="input" value={targetScope} onChange={(e) => setTargetScope(e.target.value)}>
              <option value="ALL">All Residents</option>
              <option value="BUILDING">Specific Building</option>
              <option value="FLOOR">Specific Floor</option>
              <option value="ROOM">Specific Room</option>
            </select>
          </div>
          <div>
            <label className="label">Expires At (optional)</label>
            <input type="datetime-local" className="input" value={expiresAt} onChange={(e) => setExpiresAt(e.target.value)} />
          </div>
          <button type="submit" className="btn-primary w-full">Publish Notice</button>
        </form>
      </Modal>
    </div>
  );
}
