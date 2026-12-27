import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ArrowDownCircle, ArrowUpCircle, Boxes, Plus } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { LoadingState, Modal } from '../components/ui';

interface InventoryItem {
  id: string;
  sku: string;
  name: string;
  category: string;
  unit: string;
  quantityOnHand: number;
  minStockLevel: number;
  unitCost: number;
  supplier?: { id: string; name: string } | null;
}

export default function InventoryPage() {
  const { user, activeHostelId, hostels, toast } = useAuth();
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [lowStockCount, setLowStockCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [lowOnly, setLowOnly] = useState(false);

  const [itemOpen, setItemOpen] = useState(false);
  const [hostelId, setHostelId] = useState('');
  const [sku, setSku] = useState('');
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Electrical');
  const [unit, setUnit] = useState('pcs');
  const [qty, setQty] = useState('10');
  const [minStock, setMinStock] = useState('5');
  const [cost, setCost] = useState('100');

  const [moveItem, setMoveItem] = useState<InventoryItem | null>(null);
  const [moveType, setMoveType] = useState<'STOCK_IN' | 'STOCK_OUT'>('STOCK_IN');
  const [moveQty, setMoveQty] = useState('5');
  const [moveNote, setMoveNote] = useState('');

  const canManage = Boolean(user && ['SUPER_ADMIN', 'HOSTEL_ADMIN', 'SUPERVISOR'].includes(user.role));

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (activeHostelId) qs.set('hostelId', activeHostelId);
      if (lowOnly) qs.set('lowStock', 'true');
      const res = await apiFetch<{ items: InventoryItem[]; lowStockCount: number }>(`/inventory/items?${qs.toString()}`);
      setItems(res.items);
      setLowStockCount(res.lowStockCount);
    } finally {
      setLoading(false);
    }
  }, [activeHostelId, lowOnly]);

  useEffect(() => {
    void load();
  }, [load]);

  async function handleCreateItem(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/inventory/items', {
        method: 'POST',
        body: JSON.stringify({
          ...(user?.role === 'SUPER_ADMIN' && hostelId ? { hostelId } : {}),
          sku,
          name,
          category,
          unit,
          quantityOnHand: Number(qty),
          minStockLevel: Number(minStock),
          unitCost: Number(cost),
        }),
      });
      toast('Inventory item added', undefined, 'success');
      setItemOpen(false);
      setSku('');
      setName('');
      await load();
    } catch (err) {
      toast('Failed to add item', err instanceof Error ? err.message : undefined, 'error');
    }
  }

  async function handleMove(e: React.FormEvent) {
    e.preventDefault();
    if (!moveItem) return;
    try {
      await apiFetch(`/inventory/items/${moveItem.id}/movements`, {
        method: 'POST',
        body: JSON.stringify({ type: moveType, quantity: Number(moveQty), note: moveNote || undefined }),
      });
      toast('Stock updated', undefined, 'success');
      setMoveItem(null);
      setMoveNote('');
      await load();
    } catch (err) {
      toast('Stock update failed', err instanceof Error ? err.message : undefined, 'error');
    }
  }

  if (loading && items.length === 0) return <LoadingState />;

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Inventory & Spare Parts</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Track spare parts stock, minimum thresholds, and atomic work-order usage.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <label className="btn-secondary cursor-pointer text-xs">
            <input type="checkbox" checked={lowOnly} onChange={(e) => setLowOnly(e.target.checked)} className="h-4 w-4 accent-amber-600" />
            Low Stock Only ({lowStockCount})
          </label>
          {canManage && (
            <button
              onClick={() => {
                setHostelId(activeHostelId || user?.hostelId || hostels[0]?.id || '');
                setItemOpen(true);
              }}
              className="btn-primary text-xs"
            >
              <Plus className="h-4 w-4" /> Add Spare Part
            </button>
          )}
        </div>
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[680px] text-left text-sm">
          <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/50">
            <tr>
              <th className="px-4 py-3">SKU</th>
              <th className="px-4 py-3">Item</th>
              <th className="px-4 py-3">Category</th>
              <th className="px-4 py-3">Supplier</th>
              <th className="px-4 py-3 text-right">In Stock</th>
              <th className="px-4 py-3 text-right">Unit Cost</th>
              {canManage && <th className="px-4 py-3 text-right">Stock Action</th>}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
            {items.map((item) => {
              const isLow = item.quantityOnHand <= item.minStockLevel;
              return (
                <tr key={item.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-3 font-mono text-xs font-semibold text-teal-700 dark:text-teal-400">{item.sku}</td>
                  <td className="px-4 py-3 font-medium">
                    <div className="flex items-center gap-2">
                      <Boxes className="h-4 w-4 text-slate-400" />
                      {item.name}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-500">{item.category}</td>
                  <td className="px-4 py-3 text-xs text-slate-500">{item.supplier?.name ?? '—'}</td>
                  <td className="px-4 py-3 text-right">
                    <span
                      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                        isLow ? 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300' : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                      }`}
                    >
                      {isLow && <AlertTriangle className="h-3 w-3" />}
                      {item.quantityOnHand} {item.unit}
                    </span>
                    <p className="mt-0.5 text-[10px] text-slate-400">min: {item.minStockLevel}</p>
                  </td>
                  <td className="px-4 py-3 text-right text-xs">₹{item.unitCost.toFixed(0)}</td>
                  {canManage && (
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex gap-1.5">
                        <button
                          onClick={() => {
                            setMoveItem(item);
                            setMoveType('STOCK_IN');
                          }}
                          className="rounded-lg border border-slate-200 p-1.5 text-emerald-600 hover:bg-emerald-50 dark:border-slate-700"
                          title="Stock In"
                        >
                          <ArrowUpCircle className="h-4 w-4" />
                        </button>
                        <button
                          onClick={() => {
                            setMoveItem(item);
                            setMoveType('STOCK_OUT');
                          }}
                          className="rounded-lg border border-slate-200 p-1.5 text-amber-600 hover:bg-amber-50 dark:border-slate-700"
                          title="Stock Out"
                        >
                          <ArrowDownCircle className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <Modal open={itemOpen} title="Add Spare Part" onClose={() => setItemOpen(false)} maxWidth="max-w-md">
        <form onSubmit={handleCreateItem} className="space-y-3">
          {user?.role === 'SUPER_ADMIN' && (
            <select className="input" required value={hostelId} onChange={(e) => setHostelId(e.target.value)}>
              {hostels.map((h) => (
                <option key={h.id} value={h.id}>{h.name}</option>
              ))}
            </select>
          )}
          <input className="input" required placeholder="SKU (e.g., PLB-VLV-10)" value={sku} onChange={(e) => setSku(e.target.value)} />
          <input className="input" required placeholder="Item Name" value={name} onChange={(e) => setName(e.target.value)} />
          <div className="grid grid-cols-2 gap-3">
            <input className="input" required placeholder="Category" value={category} onChange={(e) => setCategory(e.target.value)} />
            <input className="input" required placeholder="Unit (pcs/sets)" value={unit} onChange={(e) => setUnit(e.target.value)} />
          </div>
          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="label">Qty</label>
              <input className="input" type="number" min={0} value={qty} onChange={(e) => setQty(e.target.value)} />
            </div>
            <div>
              <label className="label">Min Alert</label>
              <input className="input" type="number" min={0} value={minStock} onChange={(e) => setMinStock(e.target.value)} />
            </div>
            <div>
              <label className="label">Cost (₹)</label>
              <input className="input" type="number" min={0} value={cost} onChange={(e) => setCost(e.target.value)} />
            </div>
          </div>
          <button type="submit" className="btn-primary w-full">Save Item</button>
        </form>
      </Modal>

      <Modal
        open={Boolean(moveItem)}
        title={`${moveType === 'STOCK_IN' ? 'Stock In' : 'Stock Out'} — ${moveItem?.name ?? ''}`}
        onClose={() => setMoveItem(null)}
        maxWidth="max-w-sm"
      >
        <form onSubmit={handleMove} className="space-y-3">
          <input className="input" type="number" min={1} required value={moveQty} onChange={(e) => setMoveQty(e.target.value)} placeholder="Quantity" />
          <input className="input" placeholder="Reference / Note (optional)" value={moveNote} onChange={(e) => setMoveNote(e.target.value)} />
          <button type="submit" className="btn-primary w-full">Record Movement</button>
        </form>
      </Modal>
    </div>
  );
}
