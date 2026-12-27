import React, { useState } from 'react';
import { Eye, EyeOff, Lock, Mail, ShieldCheck, DoorOpen, GraduationCap, UserCheck, Smartphone, Building2 } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiFetch, ApiError } from '../lib/api';
import { Modal } from '../components/ui';

const THREE_LOGINS = [
  {
    label: 'Warden',
    email: 'warden@hostelcare.local',
    desc: 'Approve outpasses, track attendance & resolve complaints',
    icon: UserCheck,
    accent: 'border-teal-200 bg-teal-50/70 hover:border-teal-500 text-teal-800 dark:border-teal-900 dark:bg-teal-950/40 dark:text-teal-300',
  },
  {
    label: 'Student',
    email: 'student@hostelcare.local',
    desc: 'Outpass requests, face attendance & room complaints',
    icon: GraduationCap,
    accent: 'border-sky-200 bg-sky-50/70 hover:border-sky-500 text-sky-800 dark:border-sky-900 dark:bg-sky-950/40 dark:text-sky-300',
  },
  {
    label: 'Main Gate / Security',
    email: 'gate@hostelcare.local',
    desc: 'Verify approved passes & log exit / entry times',
    icon: DoorOpen,
    accent: 'border-amber-200 bg-amber-50/70 hover:border-amber-500 text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300',
  },
];

export default function LoginPage() {
  const { login, toast, installPrompt } = useAuth();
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
      toast('Signed in', 'Welcome to HostelCare', 'success');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Invalid email or password.');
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

  function selectLogin(demoEmail: string) {
    setEmail(demoEmail);
    setPassword('ChangeMe123!');
    setError('');
  }

  return (
    <div className="flex min-h-screen flex-col lg:flex-row">
      {/* Left Hero Panel */}
      <div className="flex flex-col justify-between bg-gradient-to-br from-slate-900 via-teal-950 to-slate-900 px-8 py-10 text-white lg:w-[45%] lg:px-14 lg:py-14">
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-teal-500/20 ring-1 ring-teal-400/40">
            <Building2 className="h-6 w-6 text-teal-300" />
          </div>
          <div>
            <h1 className="text-xl font-bold tracking-tight">HostelCare</h1>
            <p className="text-xs text-teal-200/80">Outpass • Attendance • Gate • Complaints</p>
          </div>
        </div>

        <div className="my-10 max-w-md lg:my-0">
          <h2 className="text-3xl leading-tight font-bold tracking-tight sm:text-4xl">
            Simple, safe hostel management on every phone.
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-slate-300">
            One neat portal with three dedicated logins — Warden, Student, and Main Gate Security — for outpass approvals, face-verified attendance, live exit/entry notifications, and room complaints.
          </p>
          <div className="mt-7 grid grid-cols-2 gap-3 text-xs">
            <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5">
              <p className="font-semibold text-teal-300">Face Attendance</p>
              <p className="mt-1 text-slate-300">Students verify presence only via live face scan.</p>
            </div>
            <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5">
              <p className="font-semibold text-teal-300">Live Gate Alerts</p>
              <p className="mt-1 text-slate-300">Instant exit & return time alerts to Warden.</p>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-slate-400">
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 text-teal-400" />
            Installable on Android & iPhone
          </span>
          {installPrompt && (
            <button
              type="button"
              onClick={() => void installPrompt()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-teal-600 px-3 py-1.5 font-semibold text-white hover:bg-teal-500"
            >
              <Smartphone className="h-3.5 w-3.5" /> Install App
            </button>
          )}
        </div>
      </div>

      {/* Right Sign-in Panel */}
      <div className="flex flex-1 items-center justify-center bg-slate-50 px-5 py-10 sm:px-10 dark:bg-slate-950">
        <div className="w-full max-w-md space-y-5">
          {/* 3 Logins Selector */}
          <div className="card p-5 sm:p-6">
            <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Choose Login Role (3 Logins Only)
            </p>
            <div className="mt-3 space-y-2.5">
              {THREE_LOGINS.map((item) => {
                const Icon = item.icon;
                const selected = email.toLowerCase() === item.email;
                return (
                  <button
                    key={item.email}
                    type="button"
                    onClick={() => selectLogin(item.email)}
                    className={`flex w-full items-center gap-3.5 rounded-2xl border p-3.5 text-left transition ${item.accent} ${
                      selected ? 'ring-2 ring-teal-600' : ''
                    }`}
                  >
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/80 shadow-xs dark:bg-slate-900/70">
                      <Icon className="h-5 w-5" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold">{item.label}</p>
                      <p className="truncate text-xs opacity-80">{item.desc}</p>
                    </div>
                  </button>
                );
              })}
            </div>
            <p className="mt-3 text-center text-[11px] text-slate-500 dark:text-slate-400">
              Demo password for all 3 logins:{' '}
              <code className="rounded bg-slate-200 px-1.5 py-0.5 font-semibold text-slate-800 dark:bg-slate-800 dark:text-slate-200">
                ChangeMe123!
              </code>
            </p>
          </div>

          {/* Credentials Form */}
          <div className="card p-6">
            <h2 className="text-xl font-bold tracking-tight text-slate-900 dark:text-white">Sign in</h2>

            {error && (
              <div className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-sm text-rose-700 dark:border-rose-900 dark:bg-rose-950/50 dark:text-rose-300">
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-4 space-y-4">
              <div>
                <label className="label" htmlFor="login-email">Email</label>
                <div className="relative">
                  <Mail className="pointer-events-none absolute top-3 left-3.5 h-4 w-4 text-slate-400" />
                  <input
                    id="login-email"
                    type="email"
                    required
                    autoComplete="email"
                    className="input pl-10"
                    placeholder="warden@hostelcare.local"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </div>
              </div>

              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label className="label mb-0" htmlFor="login-password">Password</label>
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
                    placeholder="Enter password"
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
                {submitting ? 'Signing in...' : 'Sign in'}
              </button>
            </form>
          </div>
        </div>
      </div>

      <Modal open={forgotOpen} title="Reset Password" onClose={() => setForgotOpen(false)} maxWidth="max-w-md">
        <form onSubmit={handleForgot} className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            Enter your account email to request a password reset from the Warden.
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
            <button type="button" className="btn-secondary" onClick={() => setForgotOpen(false)}>Close</button>
            <button type="submit" className="btn-primary">Request Reset</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
