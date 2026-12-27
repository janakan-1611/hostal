import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Clock,
  Download,
  LogIn,
  LogOut,
  ScanFace,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  Users,
  XCircle,
} from 'lucide-react';
import { apiFetch, downloadCsv } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { formatDateTime, ROLE_LABELS } from '../lib/format';
import { averageDescriptors, computeMotionScore, extractFaceDescriptor } from '../lib/faceVerify';
import { ConfirmDialog, LoadingState, Modal } from '../components/ui';

interface MyStatusResponse {
  date: string;
  timezone: string;
  threshold: number;
  enrolled: boolean;
  faceProfile: { id: string; enrolledAt: string; updatedAt: string } | null;
  todayRecord: {
    id: string;
    date: string;
    checkInAt: string | null;
    checkOutAt: string | null;
    status: string;
    verificationMethod: string;
    matchScore: number | null;
    livenessPassed: boolean;
  } | null;
}

interface AttendanceRow {
  id: string;
  date: string;
  checkInAt: string | null;
  checkOutAt: string | null;
  status: string;
  verificationMethod: string;
  matchScore: number | null;
  livenessPassed: boolean;
  notes?: string | null;
  user: {
    id: string;
    fullName: string;
    email: string;
    role: string;
    faceProfile?: { isActive: boolean } | null;
  };
  verifiedBy?: { fullName: string } | null;
}

interface AttendanceListResponse {
  items: AttendanceRow[];
  summary: {
    total: number;
    present: number;
    late: number;
    checkedOut: number;
    faceVerified: number;
    enrolledCount: number;
    totalUsers: number;
  };
}

type CameraMode = 'ENROLL' | 'CHECK_IN' | 'CHECK_OUT' | null;

export default function AttendancePage() {
  const { user, activeHostelId, liveRevision, toast } = useAuth();
  const [status, setStatus] = useState<MyStatusResponse | null>(null);
  const [list, setList] = useState<AttendanceListResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [dateFilter, setDateFilter] = useState('');
  const [search, setSearch] = useState('');

  // Camera & verification state
  const [cameraMode, setCameraMode] = useState<CameraMode>(null);
  const [cameraError, setCameraError] = useState('');
  const [streamReady, setStreamReady] = useState(false);
  const [consent, setConsent] = useState(true);
  const [step, setStep] = useState<1 | 2>(1);
  const [firstCapture, setFirstCapture] = useState<{ descriptor: number[]; snapshot: string } | null>(null);
  const [processing, setProcessing] = useState(false);
  const [verifyFeedback, setVerifyFeedback] = useState<{ ok: boolean; message: string; percent?: number } | null>(null);
  const [deleteConfirm, setDeleteConfirm] = useState(false);

  // Manual override modal (Admin/Supervisor)
  const [manualOpen, setManualOpen] = useState(false);
  const [manualUsers, setManualUsers] = useState<{ id: string; fullName: string; email: string }[]>([]);
  const [manualUserId, setManualUserId] = useState('');
  const [manualDate, setManualDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [manualStatus, setManualStatus] = useState('PRESENT');
  const [manualNotes, setManualNotes] = useState('');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const isTriage = Boolean(user && ['SUPER_ADMIN', 'HOSTEL_ADMIN', 'SUPERVISOR'].includes(user.role));
  const isStaffView = Boolean(user && ['SUPER_ADMIN', 'HOSTEL_ADMIN', 'SUPERVISOR', 'SECURITY'].includes(user.role));

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setStreamReady(false);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (activeHostelId) qs.set('hostelId', activeHostelId);
      if (dateFilter) qs.set('date', dateFilter);
      if (search.trim()) qs.set('search', search.trim());
      const [meRes, listRes] = await Promise.all([
        apiFetch<MyStatusResponse>('/attendance/me/status'),
        apiFetch<AttendanceListResponse>(`/attendance?${qs.toString()}`),
      ]);
      setStatus(meRes);
      setList(listRes);
    } catch {
      // handled softly
    } finally {
      setLoading(false);
    }
  }, [activeHostelId, dateFilter, search]);

  useEffect(() => {
    void loadData();
  }, [loadData, liveRevision]);

  useEffect(() => {
    if (!cameraMode) {
      stopCamera();
      return;
    }
    setCameraError('');
    setStep(1);
    setFirstCapture(null);
    setVerifyFeedback(null);

    let cancelled = false;
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Webcam API not available in this browser context. You can upload a clear selfie photo below instead.');
      return;
    }

    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } }, audio: false })
      .then((stream) => {
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          void videoRef.current.play();
        }
        setStreamReady(true);
      })
      .catch(() => {
        if (!cancelled) {
          setCameraError('Camera permission denied or no camera found. Use the photo upload fallback below.');
        }
      });

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [cameraMode, stopCamera]);

  async function processSource(source: HTMLVideoElement | HTMLImageElement) {
    setProcessing(true);
    setVerifyFeedback(null);
    try {
      const result = await extractFaceDescriptor(source);
      if (!result.qualityOk) {
        setVerifyFeedback({ ok: false, message: result.qualityMessage });
        return;
      }

      if (cameraMode === 'ENROLL') {
        if (step === 1) {
          setFirstCapture({ descriptor: result.descriptor, snapshot: result.snapshotDataUrl });
          setStep(2);
          setVerifyFeedback({ ok: true, message: 'Frame 1 captured! Slightly nod or tilt and capture Frame 2.' });
          return;
        }
        const averaged = firstCapture
          ? averageDescriptors([firstCapture.descriptor, result.descriptor])
          : result.descriptor;

        await apiFetch('/attendance/enroll', {
          method: 'POST',
          body: JSON.stringify({
            descriptor: averaged,
            snapshotDataUrl: firstCapture?.snapshot || result.snapshotDataUrl,
            consentAccepted: consent,
          }),
        });
        toast('Face template enrolled', 'You can now verify attendance using your camera.', 'success');
        setCameraMode(null);
        await loadData();
      } else if (cameraMode === 'CHECK_IN' || cameraMode === 'CHECK_OUT') {
        if (step === 1) {
          setFirstCapture({ descriptor: result.descriptor, snapshot: result.snapshotDataUrl });
          setStep(2);
          setVerifyFeedback({ ok: true, message: 'Step 1 done. Blink or turn slightly and capture Step 2 for liveness.' });
          return;
        }

        const motionScore = firstCapture ? computeMotionScore(firstCapture.descriptor, result.descriptor) : 0;
        const livenessPassed = motionScore > 0.005;
        const averaged = firstCapture
          ? averageDescriptors([firstCapture.descriptor, result.descriptor])
          : result.descriptor;

        const res = await apiFetch<{ matchPercent: number; record: { status: string } }>('/attendance/verify', {
          method: 'POST',
          body: JSON.stringify({
            action: cameraMode,
            descriptor: averaged,
            livenessPassed,
            motionScore,
            snapshotDataUrl: result.snapshotDataUrl,
          }),
        });

        setVerifyFeedback({
          ok: true,
          message: `${cameraMode === 'CHECK_IN' ? 'Checked in' : 'Checked out'} successfully (${res.matchPercent}% match)!`,
          percent: res.matchPercent,
        });
        toast(
          cameraMode === 'CHECK_IN' ? 'Attendance Marked — Present' : 'Checked Out',
          `Face verified with ${res.matchPercent}% confidence.`,
          'success'
        );
        await loadData();
        window.setTimeout(() => setCameraMode(null), 900);
      }
    } catch (err) {
      setVerifyFeedback({
        ok: false,
        message: err instanceof Error ? err.message : 'Face verification failed.',
      });
    } finally {
      setProcessing(false);
    }
  }

  async function handleFallbackFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = async () => {
      try {
        await processSource(img);
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.src = url;
    e.target.value = '';
  }

  async function handleDeleteFace() {
    if (!user) return;
    try {
      await apiFetch(`/attendance/face/${user.id}`, { method: 'DELETE' });
      toast('Face data deleted', 'Your enrolled template has been removed.', 'success');
      setDeleteConfirm(false);
      await loadData();
    } catch (err) {
      toast('Failed to delete', err instanceof Error ? err.message : undefined, 'error');
    }
  }

  async function openManualModal() {
    setManualOpen(true);
    try {
      const qs = activeHostelId ? `?hostelId=${encodeURIComponent(activeHostelId)}&limit=50` : '?limit=50';
      const res = await apiFetch<{ items: { id: string; fullName: string; email: string }[] }>(`/users${qs}`);
      setManualUsers(res.items);
      if (res.items[0] && !manualUserId) setManualUserId(res.items[0].id);
    } catch {
      // ignore
    }
  }

  async function submitManual(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/attendance/manual', {
        method: 'POST',
        body: JSON.stringify({
          userId: manualUserId,
          date: manualDate,
          status: manualStatus,
          notes: manualNotes,
        }),
      });
      toast('Attendance updated manually', 'Logged in audit trail.', 'success');
      setManualOpen(false);
      setManualNotes('');
      await loadData();
    } catch (err) {
      toast('Manual entry failed', err instanceof Error ? err.message : undefined, 'error');
    }
  }

  async function handleExport() {
    try {
      const qs = new URLSearchParams();
      if (activeHostelId) qs.set('hostelId', activeHostelId);
      if (dateFilter) qs.set('date', dateFilter);
      await downloadCsv(`/attendance/export.csv?${qs.toString()}`, 'hostelcare-attendance.csv');
      toast('Attendance CSV exported', undefined, 'success');
    } catch (err) {
      toast('Export failed', err instanceof Error ? err.message : undefined, 'error');
    }
  }

  if (loading && !status) return <LoadingState label="Loading attendance..." />;

  const rec = status?.todayRecord;

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight">
            <ScanFace className="h-6 w-6 text-teal-600" />
            Attendance & Face Verification
          </h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">
            Biometric check-in/check-out with on-device face descriptor matching and 2-step liveness prompt.
          </p>
        </div>
        {isTriage && (
          <div className="flex flex-wrap gap-2">
            <button onClick={() => void openManualModal()} className="btn-secondary text-xs">
              Manual Override
            </button>
            <button onClick={() => void handleExport()} className="btn-primary text-xs">
              <Download className="h-4 w-4" /> Export CSV
            </button>
          </div>
        )}
      </div>

      {/* Personal Face Verification Card */}
      <div className="card grid grid-cols-1 gap-5 p-5 sm:p-6 lg:grid-cols-3 lg:items-center">
        <div className="lg:col-span-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
              Today: {status?.date}
            </span>
            {status?.enrolled ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                <ShieldCheck className="h-3.5 w-3.5" /> Face Enrolled
              </span>
            ) : (
              <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-800 dark:bg-amber-950 dark:text-amber-300">
                Face Not Enrolled
              </span>
            )}
          </div>

          <h2 className="mt-3 text-lg font-bold text-slate-900 dark:text-white">
            {rec?.checkOutAt
              ? 'Checked out for today'
              : rec?.checkInAt
              ? `Checked in — ${rec.status}`
              : 'Not checked in yet today'}
          </h2>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {rec?.checkInAt ? `Check-in: ${formatDateTime(rec.checkInAt, status?.timezone)}` : 'Verify your face using your phone or laptop camera.'}
            {rec?.checkOutAt ? ` • Check-out: ${formatDateTime(rec.checkOutAt, status?.timezone)}` : ''}
            {rec?.matchScore ? ` • Match: ${Math.round(rec.matchScore * 100)}%` : ''}
          </p>
        </div>

        <div className="flex flex-col gap-2.5">
          {!status?.enrolled ? (
            <button onClick={() => setCameraMode('ENROLL')} className="btn-primary w-full">
              <Camera className="h-4 w-4" /> Enroll My Face
            </button>
          ) : (
            <>
              {!rec?.checkInAt && (
                <button onClick={() => setCameraMode('CHECK_IN')} className="btn-primary w-full">
                  <LogIn className="h-4 w-4" /> Face Verify & Check In
                </button>
              )}
              {rec?.checkInAt && !rec?.checkOutAt && (
                <button onClick={() => setCameraMode('CHECK_OUT')} className="btn-primary w-full">
                  <LogOut className="h-4 w-4" /> Face Verify & Check Out
                </button>
              )}
              <div className="flex gap-2">
                <button onClick={() => setCameraMode('ENROLL')} className="btn-secondary flex-1 py-2 text-xs">
                  Re-enroll
                </button>
                <button
                  onClick={() => setDeleteConfirm(true)}
                  className="rounded-xl border border-rose-200 px-3 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50 dark:border-rose-900 dark:hover:bg-rose-950/40"
                  title="Delete my face template"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Admin / Staff KPI Summary */}
      {isStaffView && list && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="card p-4">
            <p className="text-xs text-slate-500">Present</p>
            <p className="mt-1 flex items-center gap-2 text-2xl font-bold text-emerald-600">
              <UserCheck className="h-5 w-5" /> {list.summary.present}
            </p>
          </div>
          <div className="card p-4">
            <p className="text-xs text-slate-500">Late Arrivals</p>
            <p className="mt-1 flex items-center gap-2 text-2xl font-bold text-amber-600">
              <Clock className="h-5 w-5" /> {list.summary.late}
            </p>
          </div>
          <div className="card p-4">
            <p className="text-xs text-slate-500">Checked Out</p>
            <p className="mt-1 text-2xl font-bold text-slate-800 dark:text-slate-100">{list.summary.checkedOut}</p>
          </div>
          <div className="card p-4">
            <p className="text-xs text-slate-500">Faces Enrolled</p>
            <p className="mt-1 flex items-center gap-2 text-2xl font-bold text-teal-600">
              <Users className="h-5 w-5" /> {list.summary.enrolledCount} / {list.summary.totalUsers}
            </p>
          </div>
        </div>
      )}

      {/* Attendance History Table */}
      <div className="card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-200 px-5 py-4 sm:flex-row sm:items-center sm:justify-between dark:border-slate-800">
          <h2 className="text-sm font-semibold">{isStaffView ? 'Hostel Attendance Log' : 'My Attendance History'}</h2>
          <div className="flex flex-wrap gap-2">
            {isStaffView && (
              <input
                className="input w-48 py-1.5 text-xs"
                placeholder="Search person..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            )}
            <input
              type="date"
              className="input w-40 py-1.5 text-xs"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[700px] text-left text-xs">
            <thead className="border-b border-slate-200 bg-slate-50 uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/50">
              <tr>
                <th className="px-4 py-3">Date</th>
                <th className="px-4 py-3">Person</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Method & Match</th>
                <th className="px-4 py-3">Check In</th>
                <th className="px-4 py-3">Check Out</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {!list?.items.length ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                    No attendance records found for this filter.
                  </td>
                </tr>
              ) : (
                list.items.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3 font-mono font-semibold">{r.date}</td>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-slate-900 dark:text-white">{r.user.fullName}</p>
                      <p className="text-[11px] text-slate-400">{ROLE_LABELS[r.user.role as keyof typeof ROLE_LABELS] ?? r.user.role}</p>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${
                          r.status === 'PRESENT'
                            ? 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300'
                            : r.status === 'LATE'
                            ? 'bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300'
                            : r.status === 'CHECKED_OUT'
                            ? 'bg-sky-100 text-sky-800 dark:bg-sky-950 dark:text-sky-300'
                            : 'bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300'
                        }`}
                      >
                        {r.status}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      {r.verificationMethod === 'FACE_VERIFIED' ? (
                        <span className="inline-flex items-center gap-1 font-medium text-teal-700 dark:text-teal-400">
                          <ScanFace className="h-3.5 w-3.5" />
                          Face {r.matchScore ? `${Math.round(r.matchScore * 100)}%` : ''}
                          {r.livenessPassed ? ' • Live' : ''}
                        </span>
                      ) : (
                        <span className="text-slate-500">Manual ({r.verifiedBy?.fullName ?? 'Admin'})</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-500">{r.checkInAt ? formatDateTime(r.checkInAt, status?.timezone) : '—'}</td>
                    <td className="px-4 py-3 text-slate-500">{r.checkOutAt ? formatDateTime(r.checkOutAt, status?.timezone) : '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Live Camera Modal */}
      <Modal
        open={Boolean(cameraMode)}
        title={
          cameraMode === 'ENROLL'
            ? 'Enroll Your Face'
            : cameraMode === 'CHECK_IN'
            ? 'Face Verification — Check In'
            : 'Face Verification — Check Out'
        }
        onClose={() => setCameraMode(null)}
        maxWidth="max-w-lg"
      >
        <div className="space-y-4">
          <div className="relative overflow-hidden rounded-2xl bg-slate-950">
            <video ref={videoRef} playsInline muted className="aspect-[4/3] w-full -scale-x-100 object-cover" />
            {/* Face framing guide oval */}
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
              <div className="h-52 w-40 rounded-[50%] border-2 border-dashed border-teal-400/90 shadow-[0_0_0_9999px_rgba(2,6,23,0.42)]" />
            </div>
            <div className="absolute top-3 left-3 rounded-full bg-slate-950/75 px-3 py-1 text-[11px] font-semibold text-teal-300">
              Step {step} of 2 {step === 1 ? '• Look straight ahead' : '• Turn/blink slightly'}
            </div>
          </div>

          {cameraError && (
            <p className="rounded-xl bg-amber-50 p-3 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
              {cameraError}
            </p>
          )}

          {verifyFeedback && (
            <div
              className={`flex items-center gap-2 rounded-xl p-3 text-xs font-medium ${
                verifyFeedback.ok
                  ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300'
                  : 'bg-rose-50 text-rose-800 dark:bg-rose-950/40 dark:text-rose-300'
              }`}
            >
              {verifyFeedback.ok ? <CheckCircle2 className="h-4 w-4 shrink-0" /> : <XCircle className="h-4 w-4 shrink-0" />}
              <span>{verifyFeedback.message}</span>
            </div>
          )}

          {cameraMode === 'ENROLL' && (
            <label className="flex cursor-pointer items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded accent-teal-600"
              />
              <span>
                I consent to storing my encrypted/numeric face descriptor template solely for HostelCare attendance verification. I can delete it at any time.
              </span>
            </label>
          )}

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!streamReady || processing || (cameraMode === 'ENROLL' && !consent)}
              onClick={() => videoRef.current && void processSource(videoRef.current)}
              className="btn-primary flex-1"
            >
              <Camera className="h-4 w-4" />
              {processing ? 'Analyzing...' : `Capture Frame ${step}`}
            </button>
            <label className="btn-secondary cursor-pointer text-xs">
              <Upload className="h-4 w-4" />
              Upload Photo
              <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={(e) => void handleFallbackFile(e)} />
            </label>
          </div>

          <p className="text-[11px] leading-relaxed text-slate-400">
            Privacy note: Face descriptor extraction runs locally on your device. Only the numeric descriptor vector is matched on the server — no third-party biometric cloud API is used.
          </p>
        </div>
      </Modal>

      {/* Manual Override Modal */}
      <Modal open={manualOpen} title="Manual Attendance Override" onClose={() => setManualOpen(false)} maxWidth="max-w-md">
        <form onSubmit={submitManual} className="space-y-3">
          <select className="input" required value={manualUserId} onChange={(e) => setManualUserId(e.target.value)}>
            {manualUsers.map((u) => (
              <option key={u.id} value={u.id}>
                {u.fullName} ({u.email})
              </option>
            ))}
          </select>
          <div className="grid grid-cols-2 gap-3">
            <input type="date" className="input" required value={manualDate} onChange={(e) => setManualDate(e.target.value)} />
            <select className="input" value={manualStatus} onChange={(e) => setManualStatus(e.target.value)}>
              <option value="PRESENT">Present</option>
              <option value="LATE">Late</option>
              <option value="CHECKED_OUT">Checked Out</option>
              <option value="ABSENT">Absent</option>
            </select>
          </div>
          <textarea
            className="input min-h-20"
            required
            minLength={3}
            placeholder="Mandatory reason for manual override (audit logged)..."
            value={manualNotes}
            onChange={(e) => setManualNotes(e.target.value)}
          />
          <button type="submit" className="btn-primary w-full">Save Manual Record</button>
        </form>
      </Modal>

      <ConfirmDialog
        open={deleteConfirm}
        title="Delete Enrolled Face Data?"
        message="This permanently removes your stored face descriptor template. You can re-enroll at any time."
        confirmLabel="Delete Face Data"
        onConfirm={() => void handleDeleteFace()}
        onCancel={() => setDeleteConfirm(false)}
      />
    </div>
  );
}
