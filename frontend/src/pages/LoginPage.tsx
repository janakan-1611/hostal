import React, { useState } from 'react';
import { Eye, EyeOff, Lock, Mail, ShieldCheck, Wrench } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiFetch, ApiError } from '../lib/api';
import { Modal } from '../components/ui';

const DEMO_ACCOUNTS = [
  { label: 'Super Admin', email: 'superadmin@hostelcare.local', desc: 'All hostels & global config' },
  { label: 'Warden (North)', email: 'warden.north@hostelcare.local', desc: 'Hostel A full admin' },
  { label: 'Supervisor', email: 'supervisor.north@hostelcare.local', desc: 'Triage & assign techs' },
  { label: 'Technician', email: 'tech.plumbing@hostelcare.local', desc: 'My Jobs & work notes' },
  { label: 'Resident', email: 'resident.asha@hostelcare.local', desc: 'Room A-101 tickets' },
  { label: 'Security Desk', email: 'security.north@hostelcare.local', desc: 'Read-only issue lookup' },
];

export default function LoginPage() {
  const { login, toast } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotMsg, setForgotMsg] = useState('');

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await login(email.trim(), password);
      toast('Signed in', 'Welcome back to HostelCare', 'success');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in. Please check your connection.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleForgot(e: React.FormEvent) {
    e.preventDefault();
    setForgotMsg('');
    try {
      const res = await apiFetch<{ message: string }>('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: forgotEmail.trim() }),
      });
      setForgotMsg(res.message);
    } catch (err) {
      setForgotMsg(err instanceof Error ? err.message : 'Failed to request reset.');
    }
  }

  function fillDemo(demoEmail: string) {
    setEmail(demoEmail);
    setPassword('ChangeMe123!');
    setError('');
  }

  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      {/* Left Brand Panel */}
      <div className="relative flex flex-col justify-between bg-gradient-to-br from-slate-900 via-teal-950 to-slate-900 px-8 py-10 text-white lg:w-[46%] lg:px-14 lg:py-14">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-teal-500/20 ring-1 ring-teal-400/40">
            <Wrench className="h-6 w-6 text-teal-300" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight">HostelCare</h1>
            <p className="text-xs text-teal-200/80">Maintenance Operations Platform</p>
          </div>
        </div>

        <div className="my-10 max-w-md lg:my-0">
          <h2 className="text-3xl leading-tight font-bold tracking-tight sm:text-4xl">
            Every repair request, tracked from room to resolution.
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-slate-300">
            One shared workspace for residents, wardens, supervisors, and technicians — accessible on phones, tablets, and desktops with live Socket.IO updates and strict hostel-level access control.
          </p>
          <div className="mt-8 grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5">
              <p className="font-semibold text-teal-300">Tenant-Isolated</p>
              <p className="mt-1 text-slate-300">Backend RBAC & hostel scoping on every API call.</p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5">
              <p className="font-semibold text-teal-300">Real-Time & PWA</p>
              <p className="mt-1 text-slate-300">Installable on phones with instant status alerts.</p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-400">
          <ShieldCheck className="h-4 w-4 text-teal-400" />
          Admin-invited accounts only • No unrestricted public sign-up
        </div>
      </div>

      {/* Right Sign-in Panel */}
      <div className="flex flex-1 items-center justify-center bg-slate-50 px-5 py-10 sm:px-10 dark:bg-slate-950">
        <div className="w-full max-w-md">
          <div className="card p-6 sm:p-8">
            <h2 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white">Sign in</h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Use your invited hostel email and password.
            </p>

            {error && (
              <div className="mt-4 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-6 space-y-4">
              <div>
                <label className="label" htmlFor="login-email">
                  Email Address
                </label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute top-3 left-3.5 h-4 w-4 text-slate-400" />
                  <input
                    id="login-email"
                    type="email"
                    required
                    autoComplete="email"
                    className="input pl-10"
                    placeholder="you@hostelcare.local"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="label mb-0" htmlFor="login-password">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => setForgotOpen(true)}
                    className="text-xs font-medium text-teal-700 hover:underline dark:text-teal-400"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <Lock className="pointer-events-none absolute top-3 left-3.5 h-4 w-4 text-slate-400" />
                  <input
                    id="login-password"
                    type={showPw ? 'text' : 'password'}
                    required
                    autoComplete="current-password"
                    className="input pr-10 pl-10"
                    placeholder="Enter your password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <button
                    type="button"
                    aria-label="Toggle password visibility"
                    onClick={() => setShowPw((s) => !s)}
                    className="absolute top-2.5 right-3 text-slate-400 hover:text-slate-600"
                  >
                    {showPw ? <EyeOff className="h-4.5 w-4.5" /> : <Eye className="h-4.5 w-4.5" />}
                  </button>
                </div>
              </div>

              <button type="submit" disabled={submitting} className="btn-primary w-full py-3">
                {submitting ? 'Signing in...' : 'Sign in to HostelCare'}
              </button>
            </form>
          </div>

          {/* Demo Accounts Quick-Fill */}
          <div className="mt-5 rounded-2xl border border-dashed border-slate-300 bg-white/70 p-4 dark:border-slate-700 dark:bg-slate-900/60">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Demo Seed Accounts — Password: <code className="rounded bg-slate-200 px-1 py-0.5 text-slate-800 dark:bg-slate-800 dark:text-slate-200">ChangeMe123!</code>
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {DEMO_ACCOUNTS.map((acc) => (
                <button
                  key={acc.email}
                  type="button"
                  onClick={() => fillDemo(acc.email)}
                  className="rounded-xl border border-slate-200 bg-white px-2.5 py-2 text-left transition hover:border-teal-500 hover:bg-teal-50/40 dark:border-slate-700 dark:bg-slate-800 dark:hover:border-teal-500"
                >
                  <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">{acc.label}</p>
                  <p className="truncate text-[10px] text-slate-500 dark:text-slate-400">{acc.desc}</p>
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      <Modal open={forgotOpen} title="Reset Password" onClose={() => setForgotOpen(false)} maxWidth="max-w-md">
        <form onSubmit={handleForgot} className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Enter your registered email address to request a password reset.
          </p>
          <input
            type="email"
            required
            className="input"
            placeholder="you@hostelcare.local"
            value={forgotEmail}
            onChange={(e) => setForgotEmail(e.target.value)}
          />
          {forgotMsg && (
            <p className="rounded-xl bg-teal-50 p-3 text-xs text-teal-800 dark:bg-teal-950/50 dark:text-teal-300">
              {forgotMsg}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setForgotOpen(false)}>
              Close
            </button>
            <button type="submit" className="btn-primary">
              Request Reset
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
