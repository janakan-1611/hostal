import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Search, Wrench } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatDate } from '../lib/format';
import { EmptyState, LoadingState, Modal } from '../components/ui';

interface AssetItem {
  id: string;
  assetCode: string;
  name: string;
  category: string;
  serialNumber?: string | null;
  manufacturer?: string | null;
  warrantyExpiry?: string | null;
  condition: string;
  building?: { name: string } | null;
  room?: { number: string } | null;
  serviceRecords: { id: string; summary: string; serviceDate: string; cost: number; technician?: { fullName: string } | null }[];
  _count: { tickets: number };
}

export default function AssetsPage() {
  const { user, activeHostelId, hostels, toast } = useAuth();
  const [items, setItems] = useState<AssetItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [open, setOpen] = useState(false);

  const [hostelId, setHostelId] = useState('');
  const [assetCode, setAssetCode] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Appliances');
  const [serialNumber, setSerialNumber] = useState('');
  const [warrantyExpiry, setWarrantyExpiry] = useState('');
  const [condition, setCondition] = useState('GOOD');

  const canManage = Boolean(user && ['SUPER_ADMIN', 'HOSTEL_ADMIN', 'SUPERVISOR'].includes(user.role));

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (activeHostelId) qs.set('hostelId', activeHostelId);
      if (search.trim()) qs.set('search', search.trim());
      const res = await apiFetch<{ items: AssetItem[] }>(`/assets?${qs.toString()}`);
      setItems(res.items);
    } finally {
      setLoading(false);
    }
  }, [activeHostelId, search]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/assets', {
        method: 'POST',
        body: JSON.stringify({
          ...(user?.role === 'SUPER_ADMIN' && hostelId ? { hostelId } : {}),
          assetCode,
          name,
          category,
          serialNumber: serialNumber || null,
          warrantyExpiry: warrantyExpiry || null,
          condition,
        }),
      });
      toast('Asset registered', undefined, 'success');
      setOpen(false);
      setAssetCode('');
      setName('');
      setSerialNumber('');
      await load();
    } catch (err) {
      toast('Could not add asset', err instanceof Error ? err.message : undefined, 'error');
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Asset Register</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">Equipment, serial numbers, warranties, and service history.</p>
        </div>
        {canManage && (
          <button
            onClick={() => {
              setHostelId(activeHostelId || user?.hostelId || hostels[0]?.id || '');
              setOpen(true);
            }}
            className="btn-primary text-xs"
          >
            <Plus className="h-4 w-4" /> Register Asset
          </button>
        )}
      </div>

      <div className="card p-4">
        <div className="relative max-w-md">
          <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-slate-400" />
          <input className="input pl-9" placeholder="Search asset code, name, serial..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
      </div>

      {loading && items.length === 0 ? (
        <LoadingState />
      ) : items.length === 0 ? (
        <EmptyState title="No assets found" description="Register equipment such as geysers, AC units, routers, and extinguishers." icon={<Wrench className="h-6 w-6" />} />
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {items.map((a) => (
            <div key={a.id} className="card p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className="font-mono text-xs font-bold text-teal-700 dark:text-teal-400">{a.assetCode}</span>
                  <h2 className="mt-0.5 text-base font-bold text-slate-900 dark:text-white">{a.name}</h2>
                  <p className="text-xs text-slate-500">
                    {a.category} • {a.building?.name ?? 'General'} {a.room ? `• Room ${a.room.number}` : ''}
                  </p>
                </div>
                <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-[10px] font-bold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                  {a.condition}
                </span>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-2 text-xs text-slate-600 dark:text-slate-300">
                <div>
                  <dt className="text-slate-400">Serial Number</dt>
                  <dd className="font-mono">{a.serialNumber || '—'}</dd>
                </div>
                <div>
                  <dt className="text-slate-400">Warranty Expiry</dt>
                  <dd>{formatDate(a.warrantyExpiry)}</dd>
                </div>
              </dl>
              <div className="mt-3 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                <p className="font-semibold text-slate-500">
                  {a._count.tickets} linked {a._count.tickets === 1 ? 'ticket' : 'tickets'} • {a.serviceRecords.length} service records
                </p>
              </div>
            </div>
          ))}
        </div>
      )}

      <Modal open={open} title="Register New Asset" onClose={() => setOpen(false)} maxWidth="max-w-md">
        <form onSubmit={handleCreate} className="space-y-3">
          {user?.role === 'SUPER_ADMIN' && (
            <select className="input" required value={hostelId} onChange={(e) => setHostelId(e.target.value)}>
              {hostels.map((h) => (
                <option key={h.id} value={h.id}>{h.name}</option>
              ))}
            </select>
          )}
          <input className="input" required placeholder="Asset Code (e.g., AST-AC-201)" value={assetCode} onChange={(e) => setAssetCode(e.target.value)} />
          <input className="input" required placeholder="Asset Name" value={name} onChange={(e) => setName(e.target.value)} />
          <input className="input" required placeholder="Category" value={category} onChange={(e) => setCategory(e.target.value)} />
          <input className="input" placeholder="Serial Number" value={serialNumber} onChange={(e) => setSerialNumber(e.target.value)} />
          <div>
            <label className="label">Warranty Expiry</label>
            <input type="date" className="input" value={warrantyExpiry} onChange={(e) => setWarrantyExpiry(e.target.value)} />
          </div>
          <select className="input" value={condition} onChange={(e) => setCondition(e.target.value)}>
            <option value="GOOD">Good</option>
            <option value="FAIR">Fair</option>
            <option value="POOR">Poor</option>
            <option value="OUT_OF_SERVICE">Out of Service</option>
          </select>
          <button type="submit" className="btn-primary w-full">Save Asset</button>
        </form>
      </Modal>
    </div>
  );
}
