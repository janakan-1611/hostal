import React, { useCallback, useEffect, useState } from 'react';
import { CalendarClock, CheckCircle2, Plus } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatDate } from '../lib/format';
import { LoadingState, Modal } from '../components/ui';

interface PmTask {
  id: string;
  title: string;
  dueDate: string;
  status: string;
  completionNotes?: string | null;
  checklistState: { label: string; done: boolean }[];
  plan: { frequency: string; building?: { name: string } | null };
  assignedTo?: { fullName: string } | null;
  completedBy?: { fullName: string } | null;
}

export default function PreventivePage() {
  const { user, activeHostelId, hostels, toast } = useAuth();
  const [tasks, setTasks] = useState<PmTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);

  const [hostelId, setHostelId] = useState('');
  const [title, setTitle] = useState('');
  const [frequency, setFrequency] = useState('MONTHLY');
  const [nextDueDate, setNextDueDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [checklistText, setChecklistText] = useState('Inspect condition\nVerify safety labels\nLog meter reading');

  const canCreate = Boolean(user && ['SUPER_ADMIN', 'HOSTEL_ADMIN', 'SUPERVISOR'].includes(user.role));

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = activeHostelId ? `?hostelId=${encodeURIComponent(activeHostelId)}` : '';
      const res = await apiFetch<{ items: PmTask[] }>(`/preventive/tasks${qs}`);
      setTasks(res.items);
    } finally {
      setLoading(false);
    }
  }, [activeHostelId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreatePlan(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/preventive/plans', {
        method: 'POST',
        body: JSON.stringify({
          ...(user?.role === 'SUPER_ADMIN' && hostelId ? { hostelId } : {}),
          title,
          frequency,
          nextDueDate,
          checklist: checklistText
            .split('\n')
            .map((l) => l.trim())
            .filter(Boolean),
        }),
      });
      toast('Preventive maintenance schedule created', undefined, 'success');
      setOpen(false);
      setTitle('');
      await load();
    } catch (err) {
      toast('Failed to create schedule', err instanceof Error ? err.message : undefined, 'error');
    }
  }

  async function completeTask(task: PmTask) {
    try {
      await apiFetch(`/preventive/tasks/${task.id}/complete`, {
        method: 'POST',
        body: JSON.stringify({
          checklistState: task.checklistState.map((c) => ({ ...c, done: true })),
          completionNotes: 'Completed and verified via HostelCare.',
        }),
      });
      toast('Task completed & next recurrence scheduled', undefined, 'success');
      await load();
    } catch (err) {
      toast('Action failed', err instanceof Error ? err.message : undefined, 'error');
    }
  }

  if (loading && tasks.length === 0) return <LoadingState />;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Preventive Maintenance</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Recurring safety & facility schedules — completing a task automatically generates the next occurrence.
          </p>
        </div>
        {canCreate && (
          <button
            onClick={() => {
              setHostelId(activeHostelId || user?.hostelId || hostels[0]?.id || '');
              setOpen(true);
            }}
            className="btn-primary text-xs"
          >
            <Plus className="h-4 w-4" /> New Schedule
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        {tasks.map((t) => (
          <div key={t.id} className="card p-5">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-3">
                <div className="rounded-xl bg-sky-50 p-2 text-sky-600 dark:bg-sky-950/60">
                  <CalendarClock className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">{t.title}</h2>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {t.plan.frequency} • Due {formatDate(t.dueDate)}
                    {t.assignedTo ? ` • ${t.assignedTo.fullName}` : ''}
                  </p>
                </div>
              </div>
              <span
                className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                  t.status === 'COMPLETED'
                    ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                    : 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                }`}
              >
                {t.status}
              </span>
            </div>

            {t.checklistState.length > 0 && (
              <ul className="mt-3 space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                {t.checklistState.map((c, idx) => (
                  <li key={idx} className="flex items-center gap-2">
                    <span className={`h-2 w-2 rounded-full ${c.done ? 'bg-emerald-500' : 'bg-slate-300'}`} />
                    <span className={c.done ? 'line-through opacity-70' : ''}>{c.label}</span>
                  </li>
                ))}
              </ul>
            )}

            {t.status !== 'COMPLETED' ? (
              <button onClick={() => void completeTask(t)} className="btn-primary mt-4 w-full py-2 text-xs">
                <CheckCircle2 className="h-4 w-4" /> Mark Checklist Completed
              </button>
            ) : (
              <p className="mt-3 text-xs text-emerald-700 dark:text-emerald-400">
                Completed by {t.completedBy?.fullName ?? 'staff'}
              </p>
            )}
          </div>
        ))}
      </div>

      <Modal open={open} title="Create Recurring Schedule" onClose={() => setOpen(false)} maxWidth="max-w-md">
        <form onSubmit={handleCreatePlan} className="space-y-3">
          {user?.role === 'SUPER_ADMIN' && (
            <select className="input" required value={hostelId} onChange={(e) => setHostelId(e.target.value)}>
              {hostels.map((h) => (
                <option key={h.id} value={h.id}>{h.name}</option>
              ))}
            </select>
          )}
          <input className="input" required placeholder="Task Title" value={title} onChange={(e) => setTitle(e.target.value)} />
          <div className="grid grid-cols-2 gap-3">
            <select className="input" value={frequency} onChange={(e) => setFrequency(e.target.value)}>
              <option value="DAILY">Daily</option>
              <option value="WEEKLY">Weekly</option>
              <option value="MONTHLY">Monthly</option>
              <option value="QUARTERLY">Quarterly</option>
              <option value="YEARLY">Yearly</option>
            </select>
            <input type="date" className="input" required value={nextDueDate} onChange={(e) => setNextDueDate(e.target.value)} />
          </div>
          <div>
            <label className="label">Checklist Items (one per line)</label>
            <textarea className="input min-h-24 text-xs" value={checklistText} onChange={(e) => setChecklistText(e.target.value)} />
          </div>
          <button type="submit" className="btn-primary w-full">Create Schedule</button>
        </form>
      </Modal>
    </div>
  );
}
