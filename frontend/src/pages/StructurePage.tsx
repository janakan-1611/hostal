import React, { useCallback, useEffect, useState } from 'react';
import { Building2, DoorOpen, Layers, Plus, Users } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { LoadingState, Modal } from '../components/ui';

interface BuildingNode {
  id: string;
  hostelId: string;
  code: string;
  name: string;
  block?: string | null;
  hostel: { id: string; name: string; code: string };
  floors: {
    id: string;
    number: number;
    label: string;
    rooms: {
      id: string;
      number: string;
      roomType: string;
      capacity: number;
      status: string;
      beds: {
        id: string;
        label: string;
        isOccupied: boolean;
        allocations: {
          residentProfile: {
            studentId: string;
            user: { id: string; fullName: string; email: string };
          };
        }[];
      }[];
      _count: { tickets: number; assets: number };
    }[];
  }[];
}

export default function StructurePage() {
  const { user, activeHostelId, hostels, refreshHostels, toast } = useAuth();
  const [buildings, setBuildings] = useState<BuildingNode[]>([]);
  const [loading, setLoading] = useState(true);

  const [hostelOpen, setHostelOpen] = useState(false);
  const [hCode, setHCode] = useState('');
  const [hName, setHName] = useState('');
  const [hAddress, setHAddress] = useState('');
  const [hEmergency, setHEmergency] = useState('');

  const [bldgOpen, setBldgOpen] = useState(false);
  const [bHostelId, setBHostelId] = useState('');
  const [bCode, setBCode] = useState('');
  const [bName, setBName] = useState('');
  const [bBlock, setBBlock] = useState('');

  const [floorOpen, setFloorOpen] = useState(false);
  const [fBldgId, setFBldgId] = useState('');
  const [fNumber, setFNumber] = useState('1');
  const [fLabel, setFLabel] = useState('Floor 1');

  const [roomOpen, setRoomOpen] = useState(false);
  const [rFloorId, setRFloorId] = useState('');
  const [rNumber, setRNumber] = useState('');
  const [rType, setRType] = useState('DOUBLE');
  const [rCapacity, setRCapacity] = useState('2');

  const isAdmin = Boolean(user && ['SUPER_ADMIN', 'HOSTEL_ADMIN'].includes(user.role));

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = activeHostelId ? `?hostelId=${encodeURIComponent(activeHostelId)}` : '';
      const res = await apiFetch<{ items: BuildingNode[] }>(`/hostels/structure${qs}`);
      setBuildings(res.items);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, [activeHostelId]);

  useEffect(() => {
    void load();
  }, [load]);

  async function createHostel(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/hostels', {
        method: 'POST',
        body: JSON.stringify({ code: hCode, name: hName, address: hAddress || null, emergencyContact: hEmergency || null }),
      });
      toast('Hostel created', undefined, 'success');
      setHostelOpen(false);
      setHCode('');
      setHName('');
      await refreshHostels();
      await load();
    } catch (err) {
      toast('Failed to create hostel', err instanceof Error ? err.message : undefined, 'error');
    }
  }

  async function createBuilding(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/hostels/buildings', {
        method: 'POST',
        body: JSON.stringify({
          ...(user?.role === 'SUPER_ADMIN' && bHostelId ? { hostelId: bHostelId } : {}),
          code: bCode,
          name: bName,
          block: bBlock || null,
        }),
      });
      toast('Building added', undefined, 'success');
      setBldgOpen(false);
      setBCode('');
      setBName('');
      await load();
    } catch (err) {
      toast('Failed to add building', err instanceof Error ? err.message : undefined, 'error');
    }
  }

  async function createFloor(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/hostels/floors', {
        method: 'POST',
        body: JSON.stringify({ buildingId: fBldgId, number: Number(fNumber), label: fLabel }),
      });
      toast('Floor added', undefined, 'success');
      setFloorOpen(false);
      await load();
    } catch (err) {
      toast('Failed to add floor', err instanceof Error ? err.message : undefined, 'error');
    }
  }

  async function createRoom(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/hostels/rooms', {
        method: 'POST',
        body: JSON.stringify({ floorId: rFloorId, number: rNumber, roomType: rType, capacity: Number(rCapacity) }),
      });
      toast('Room & beds created', undefined, 'success');
      setRoomOpen(false);
      setRNumber('');
      await load();
    } catch (err) {
      toast('Failed to create room', err instanceof Error ? err.message : undefined, 'error');
    }
  }

  if (loading && buildings.length === 0) return <LoadingState label="Loading hostel structure..." />;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Hostels, Buildings & Rooms</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">Manage blocks, floors, rooms, beds, and current occupancy.</p>
        </div>
        {isAdmin && (
          <div className="flex flex-wrap gap-2">
            {user?.role === 'SUPER_ADMIN' && (
              <button onClick={() => setHostelOpen(true)} className="btn-secondary text-xs">
                <Plus className="h-4 w-4" /> Add Hostel
              </button>
            )}
            <button
              onClick={() => {
                setBHostelId(activeHostelId || user?.hostelId || hostels[0]?.id || '');
                setBldgOpen(true);
              }}
              className="btn-primary text-xs"
            >
              <Plus className="h-4 w-4" /> Add Building
            </button>
          </div>
        )}
      </div>

      {/* Buildings Tree */}
      <div className="space-y-5">
        {buildings.map((b) => (
          <div key={b.id} className="card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 bg-slate-50/70 px-5 py-4 dark:border-slate-800 dark:bg-slate-800/40">
              <div className="flex items-center gap-3">
                <div className="rounded-xl bg-teal-100 p-2 text-teal-800 dark:bg-teal-950 dark:text-teal-300">
                  <Building2 className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-bold text-slate-900 dark:text-white">
                    {b.name} <span className="font-mono text-xs font-medium text-slate-500">({b.code})</span>
                  </h2>
                  <p className="text-xs text-slate-500">{b.hostel.name}</p>
                </div>
              </div>
              {isAdmin && (
                <button
                  onClick={() => {
                    setFBldgId(b.id);
                    setFNumber(String(b.floors.length + 1));
                    setFLabel(`Floor ${b.floors.length + 1}`);
                    setFloorOpen(true);
                  }}
                  className="btn-secondary px-3 py-1.5 text-xs"
                >
                  <Layers className="h-3.5 w-3.5" /> Add Floor
                </button>
              )}
            </div>

            <div className="divide-y divide-slate-100 p-5 dark:divide-slate-800">
              {b.floors.length === 0 ? (
                <p className="text-xs text-slate-400">No floors added yet.</p>
              ) : (
                b.floors.map((fl) => (
                  <div key={fl.id} className="py-4 first:pt-0 last:pb-0">
                    <div className="mb-3 flex items-center justify-between">
                      <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">{fl.label}</h3>
                      {isAdmin && (
                        <button
                          onClick={() => {
                            setRFloorId(fl.id);
                            setRoomOpen(true);
                          }}
                          className="text-xs font-semibold text-teal-700 hover:underline dark:text-teal-400"
                        >
                          + Add Room
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {fl.rooms.map((r) => {
                        const occupied = r.beds.filter((bed) => bed.isOccupied).length;
                        return (
                          <div key={r.id} className="rounded-xl border border-slate-200 p-3.5 dark:border-slate-800">
                            <div className="flex items-center justify-between">
                              <div className="flex items-center gap-2">
                                <DoorOpen className="h-4 w-4 text-teal-600" />
                                <span className="font-bold text-slate-900 dark:text-white">{r.number}</span>
                              </div>
                              <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                                {r.roomType}
                              </span>
                            </div>
                            <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                              <span className="inline-flex items-center gap-1">
                                <Users className="h-3.5 w-3.5" />
                                {r.roomType === 'COMMON' ? 'Common Area' : `${occupied}/${r.beds.length} beds`}
                              </span>
                              <span className={r._count.tickets > 0 ? 'font-semibold text-amber-600' : ''}>
                                {r._count.tickets} open {r._count.tickets === 1 ? 'ticket' : 'tickets'}
                              </span>
                            </div>
                            {r.beds.length > 0 && (
                              <div className="mt-2.5 flex flex-wrap gap-1.5">
                                {r.beds.map((bed) => {
                                  const occupant = bed.allocations[0]?.residentProfile.user.fullName;
                                  return (
                                    <span
                                      key={bed.id}
                                      title={occupant ? `Occupied by ${occupant}` : 'Available bed'}
                                      className={`rounded-lg px-2 py-0.5 text-[10px] font-medium ${
                                        bed.isOccupied
                                          ? 'bg-teal-100 text-teal-800 dark:bg-teal-950 dark:text-teal-300'
                                          : 'bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
                                      }`}
                                    >
                                      {bed.label}
                                      {occupant ? ` (${occupant.split(' ')[0]})` : ''}
                                    </span>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Modals */}
      <Modal open={hostelOpen} title="Add Hostel Property" onClose={() => setHostelOpen(false)} maxWidth="max-w-md">
        <form onSubmit={createHostel} className="space-y-3">
          <input className="input" required placeholder="Short Code (e.g., WEST)" value={hCode} onChange={(e) => setHCode(e.target.value)} />
          <input className="input" required placeholder="Hostel Name" value={hName} onChange={(e) => setHName(e.target.value)} />
          <input className="input" placeholder="Address" value={hAddress} onChange={(e) => setHAddress(e.target.value)} />
          <input className="input" placeholder="24/7 Emergency Contact" value={hEmergency} onChange={(e) => setHEmergency(e.target.value)} />
          <button type="submit" className="btn-primary w-full">Create Hostel</button>
        </form>
      </Modal>

      <Modal open={bldgOpen} title="Add Building / Block" onClose={() => setBldgOpen(false)} maxWidth="max-w-md">
        <form onSubmit={createBuilding} className="space-y-3">
          {user?.role === 'SUPER_ADMIN' && (
            <select className="input" required value={bHostelId} onChange={(e) => setBHostelId(e.target.value)}>
              {hostels.map((h) => (
                <option key={h.id} value={h.id}>{h.name}</option>
              ))}
            </select>
          )}
          <input className="input" required placeholder="Code (e.g., BLK-C)" value={bCode} onChange={(e) => setBCode(e.target.value)} />
          <input className="input" required placeholder="Name (e.g., Block C — Pine Wing)" value={bName} onChange={(e) => setBName(e.target.value)} />
          <input className="input" placeholder="Block Label (optional)" value={bBlock} onChange={(e) => setBBlock(e.target.value)} />
          <button type="submit" className="btn-primary w-full">Add Building</button>
        </form>
      </Modal>

      <Modal open={floorOpen} title="Add Floor" onClose={() => setFloorOpen(false)} maxWidth="max-w-sm">
        <form onSubmit={createFloor} className="space-y-3">
          <input className="input" type="number" required placeholder="Floor number" value={fNumber} onChange={(e) => setFNumber(e.target.value)} />
          <input className="input" required placeholder="Label (e.g., Floor 3)" value={fLabel} onChange={(e) => setFLabel(e.target.value)} />
          <button type="submit" className="btn-primary w-full">Add Floor</button>
        </form>
      </Modal>

      <Modal open={roomOpen} title="Add Room" onClose={() => setRoomOpen(false)} maxWidth="max-w-sm">
        <form onSubmit={createRoom} className="space-y-3">
          <input className="input" required placeholder="Room number (e.g., A-301)" value={rNumber} onChange={(e) => setRNumber(e.target.value)} />
          <select className="input" value={rType} onChange={(e) => setRType(e.target.value)}>
            <option value="SINGLE">Single</option>
            <option value="DOUBLE">Double</option>
            <option value="SHARED">Shared</option>
            <option value="COMMON">Common Area</option>
          </select>
          <input className="input" type="number" min={1} max={12} required placeholder="Capacity" value={rCapacity} onChange={(e) => setRCapacity(e.target.value)} />
          <button type="submit" className="btn-primary w-full">Create Room</button>
        </form>
      </Modal>
    </div>
  );
}
