import React, { useCallback, useEffect, useState } from 'react';
import { Search, ShieldCheck } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatDateTime } from '../lib/format';
import { LoadingState } from '../components/ui';

interface AuditRow {
  id: string;
  action: string;
  entityType: string;
  entityId?: string | null;
  metadataJson?: string | null;
  ipAddress?: string | null;
  createdAt: string;
  actor?: { fullName: string; email: string; role: string } | null;
  hostel?: { code: string; name: string } | null;
}

export default function AuditLogPage() {
  const { activeHostelId, user } = useAuth();
  const [items, setItems] = useState<AuditRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ limit: '50' });
      if (activeHostelId) qs.set('hostelId', activeHostelId);
      if (search.trim()) qs.set('search', search.trim());
      const res = await apiFetch<{ items: AuditRow[] }>(`/reports/audit-logs?${qs.toString()}`);
      setItems(res.items);
    } finally {
      setLoading(false);
    }
  }, [activeHostelId, search]);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading && items.length === 0) return <LoadingState />;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
          <ShieldCheck className="h-6 w-6 text-teal-600" />
          Security Audit Log
        </h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">
          Immutable log of logins, role changes, ticket transitions, inventory usage and CSV exports.
        </p>
      </div>

      <div className="card p-4">
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-slate-400" />
          <input className="input pl-9" placeholder="Filter by action or entity..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-xs">
          <thead className="border-b border-slate-200 bg-slate-50 uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/50">
            <tr>
              <th className="px-4 py-3">Timestamp</th>
              <th className="px-4 py-3">Action</th>
              <th className="px-4 py-3">Actor</th>
              <th className="px-4 py-3">Entity</th>
              <th className="px-4 py-3">Details</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {items.map((row) => (
              <tr key={row.id}>
                <td className="whitespace-nowrap px-4 py-3 text-slate-500">{formatDateTime(row.createdAt, user?.hostel?.timezone)}</td>
                <td className="px-4 py-3 font-mono font-bold text-teal-700 dark:text-teal-400">{row.action}</td>
                <td className="px-4 py-3">{row.actor?.fullName ?? 'System'}</td>
                <td className="px-4 py-3 text-slate-500">{row.entityType}</td>
                <td className="max-w-xs truncate px-4 py-3 font-mono text-[11px] text-slate-500">{row.metadataJson || '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
