import React, { useState } from 'react';
import { Bell, Lock, Smartphone } from 'lucide-react';
import { apiFetch } from '../lib/api';
import { useAuth } from '../context/AuthContext';
import { ROLE_LABELS } from '../lib/format';

export default function SettingsPage() {
  const { user, emailConfigured, refreshMe, toast, installPrompt } = useAuth();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [pwSaving, setPwSaving] = useState(false);

  const [inAppEmergency, setInAppEmergency] = useState(user?.notificationPref?.inAppEmergency ?? true);
  const [inAppUpdates, setInAppUpdates] = useState(user?.notificationPref?.inAppUpdates ?? true);
  const [emailEnabled, setEmailEnabled] = useState(user?.notificationPref?.emailEnabled ?? false);

  if (!user) return null;

  async function handlePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwSaving(true);
    try {
      await apiFetch('/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      setCurrentPassword('');
      setNewPassword('');
      toast('Password updated', 'Other device sessions have been revoked.', 'success');
    } catch (err) {
      toast('Could not update password', err instanceof Error ? err.message : undefined, 'error');
    } finally {
      setPwSaving(false);
    }
  }

  async function savePrefs() {
    try {
      await apiFetch('/dashboard/notifications/preferences', {
        method: 'PATCH',
        body: JSON.stringify({ inAppEmergency, inAppUpdates, emailEnabled }),
      });
      await refreshMe();
      toast('Notification preferences saved', undefined, 'success');
    } catch (err) {
      toast('Failed to save', err instanceof Error ? err.message : undefined, 'error');
    }
  }

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Profile & Settings</h1>
        <p className="text-sm text-slate-500 dark:text-slate-400">Account security, notification preferences, and mobile PWA install guide.</p>
      </div>

      {/* Account Summary */}
      <div className="card p-5">
        <h2 className="text-sm font-semibold">Account Information</h2>
        <dl className="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-2">
          <div>
            <dt className="text-xs text-slate-400">Full Name</dt>
            <dd className="font-semibold">{user.fullName}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-400">Email</dt>
            <dd className="font-semibold">{user.email}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-400">Role</dt>
            <dd className="font-semibold">{ROLE_LABELS[user.role]}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-400">Hostel</dt>
            <dd className="font-semibold">{user.hostel?.name ?? 'Global (All Hostels)'}</dd>
          </div>
        </dl>
      </div>

      {/* Password Change */}
      <div className="card p-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Lock className="h-4 w-4 text-teal-600" />
          Change Password
        </h2>
        <form onSubmit={handlePassword} className="mt-4 space-y-3">
          <input
            type="password"
            required
            className="input"
            placeholder="Current Password"
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
          />
          <input
            type="password"
            required
            minLength={8}
            className="input"
            placeholder="New Password (min 8 characters)"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
          />
          <button type="submit" disabled={pwSaving} className="btn-primary text-xs">
            {pwSaving ? 'Updating...' : 'Update Password & Revoke Other Sessions'}
          </button>
        </form>
      </div>

      {/* Notifications */}
      <div className="card p-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Bell className="h-4 w-4 text-teal-600" />
          Notification Preferences
        </h2>
        <div className="mt-4 space-y-3 text-sm">
          <label className="flex items-center gap-3">
            <input type="checkbox" checked={inAppEmergency} onChange={(e) => setInAppEmergency(e.target.checked)} className="h-4 w-4 accent-teal-600" />
            In-app emergency alerts (recommended)
          </label>
          <label className="flex items-center gap-3">
            <input type="checkbox" checked={inAppUpdates} onChange={(e) => setInAppUpdates(e.target.checked)} className="h-4 w-4 accent-teal-600" />
            In-app ticket status & comment updates
          </label>
          <label className="flex items-center gap-3">
            <input type="checkbox" checked={emailEnabled} onChange={(e) => setEmailEnabled(e.target.checked)} className="h-4 w-4 accent-teal-600" />
            <span>
              Email notifications{' '}
              {!emailConfigured && <span className="text-xs text-amber-600">(SMTP not configured on server)</span>}
            </span>
          </label>
          <button onClick={() => void savePrefs()} className="btn-secondary text-xs">
            Save Preferences
          </button>
        </div>
      </div>

      {/* Mobile PWA Install Instructions */}
      <div className="card p-5">
        <h2 className="flex items-center gap-2 text-sm font-semibold">
          <Smartphone className="h-4 w-4 text-teal-600" />
          Install HostelCare on Your Phone (PWA)
        </h2>
        <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          On <strong>Android (Chrome)</strong>: tap the menu icon (⋮) and choose <em>Install app</em> or <em>Add to Home screen</em>.
          <br />
          On <strong>iPhone (Safari)</strong>: tap the Share icon and select <em>Add to Home Screen</em>.
        </p>
        {installPrompt && (
          <button onClick={() => void installPrompt()} className="btn-primary mt-3 text-xs">
            Install Now
          </button>
        )}
      </div>
    </div>
  );
}
