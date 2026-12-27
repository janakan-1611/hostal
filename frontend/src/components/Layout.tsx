import React, { useState } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Bell,
  Boxes,
  Building2,
  CalendarClock,
  Download,
  LayoutDashboard,
  LogOut,
  Megaphone,
  Menu,
  Moon,
  Plus,
  ScanFace,
  Settings,
  ShieldCheck,
  Sun,
  Ticket as TicketIcon,
  Users,
  WifiOff,
  Wrench,
  X,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { apiFetch, DEMO_MODE } from '../lib/api';
import { formatDateTime, ROLE_LABELS } from '../lib/format';
import { ToastStack } from './ui';

interface NavItem {
  to: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  roles?: string[];
}

const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard },
  { to: '/tickets', label: 'Tickets', icon: TicketIcon },
  { to: '/attendance', label: 'Attendance', icon: ScanFace },
  { to: '/structure', label: 'Rooms & Hostels', icon: Building2, roles: ['SUPER_ADMIN', 'HOSTEL_ADMIN', 'SUPERVISOR', 'SECURITY'] },
  { to: '/assets', label: 'Assets', icon: Wrench, roles: ['SUPER_ADMIN', 'HOSTEL_ADMIN', 'SUPERVISOR', 'TECHNICIAN'] },
  { to: '/inventory', label: 'Inventory', icon: Boxes, roles: ['SUPER_ADMIN', 'HOSTEL_ADMIN', 'SUPERVISOR', 'TECHNICIAN'] },
  { to: '/preventive', label: 'Preventive', icon: CalendarClock, roles: ['SUPER_ADMIN', 'HOSTEL_ADMIN', 'SUPERVISOR', 'TECHNICIAN'] },
  { to: '/announcements', label: 'Notices', icon: Megaphone },
  { to: '/users', label: 'People & Staff', icon: Users, roles: ['SUPER_ADMIN', 'HOSTEL_ADMIN', 'SUPERVISOR'] },
  { to: '/reports', label: 'Reports', icon: BarChart3, roles: ['SUPER_ADMIN', 'HOSTEL_ADMIN', 'SUPERVISOR'] },
  { to: '/audit', label: 'Audit Log', icon: ShieldCheck, roles: ['SUPER_ADMIN', 'HOSTEL_ADMIN'] },
  { to: '/settings', label: 'Profile & Settings', icon: Settings },
];

export default function Layout() {
  const {
    user,
    logout,
    hostels,
    activeHostelId,
    setActiveHostelId,
    notifications,
    unreadCount,
    refreshNotifications,
    online,
    dark,
    toggleDark,
    installPrompt,
  } = useAuth();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const navigate = useNavigate();

  if (!user) return null;

  const visibleNav = NAV_ITEMS.filter((item) => !item.roles || item.roles.includes(user.role));
  const mobileBottomNav = visibleNav.slice(0, 4);

  async function markAllRead() {
    await apiFetch('/dashboard/notifications/read-all', { method: 'POST' });
    await refreshNotifications();
  }

  async function openNotification(id: string, ticketId?: string | null) {
    await apiFetch(`/dashboard/notifications/${id}/read`, { method: 'POST' });
    await refreshNotifications();
    setNotifOpen(false);
    if (ticketId) navigate(`/tickets/${ticketId}`);
  }

  const sidebarContent = (
    <div className="flex h-full flex-col">
      <div className="flex items-center gap-3 px-5 py-5">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-teal-700 text-white shadow-sm">
          <Wrench className="h-5 w-5" />
        </div>
        <div className="min-w-0">
          <p className="truncate text-base font-bold tracking-tight text-slate-900 dark:text-white">HostelCare</p>
          <p className="truncate text-[11px] font-medium text-teal-700 dark:text-teal-400">
            {ROLE_LABELS[user.role]}
          </p>
        </div>
      </div>

      {user.role === 'SUPER_ADMIN' && hostels.length > 0 && (
        <div className="px-4 pb-3">
          <label className="mb-1 block text-[10px] font-semibold uppercase tracking-wider text-slate-400">
            Hostel Scope
          </label>
          <select
            className="input py-2 text-xs"
            value={activeHostelId}
            onChange={(e) => setActiveHostelId(e.target.value)}
          >
            <option value="">All Hostels (Global)</option>
            {hostels.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
          </select>
        </div>
      )}

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-2">
        {visibleNav.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              onClick={() => setDrawerOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
                  isActive
                    ? 'bg-teal-50 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
                }`
              }
            >
              <Icon className="h-4.5 w-4.5 shrink-0" />
              <span className="truncate">{item.label}</span>
            </NavLink>
          );
        })}
      </nav>

      <div className="border-t border-slate-200 p-3 dark:border-slate-800">
        {installPrompt && (
          <button
            onClick={() => void installPrompt()}
            className="mb-2 flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 dark:bg-teal-600 dark:hover:bg-teal-500"
          >
            <Download className="h-4 w-4" />
            Install Mobile App
          </button>
        )}
        <div className="flex items-center gap-2.5 rounded-xl bg-slate-50 px-3 py-2.5 dark:bg-slate-800/60">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-teal-700 text-xs font-bold text-white">
            {user.fullName.charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">{user.fullName}</p>
            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              {user.hostel?.code ?? 'GLOBAL'}
            </p>
          </div>
          <button
            onClick={() => void logout()}
            title="Sign out"
            aria-label="Sign out"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-200 hover:text-rose-600 dark:hover:bg-slate-700"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      {/* Desktop Sidebar */}
      <aside className="no-print fixed inset-y-0 left-0 z-30 hidden w-64 border-r border-slate-200 bg-white lg:block dark:border-slate-800 dark:bg-slate-900">
        {sidebarContent}
      </aside>

      {/* Mobile Drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true">
          <div className="fixed inset-0 bg-slate-950/60 backdrop-blur-xs" onClick={() => setDrawerOpen(false)} />
          <aside className="fixed inset-y-0 left-0 w-72 bg-white shadow-2xl dark:bg-slate-900">
            <button
              onClick={() => setDrawerOpen(false)}
              aria-label="Close navigation menu"
              className="absolute top-4 right-4 rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
            >
              <X className="h-5 w-5" />
            </button>
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main Content */}
      <div className="flex min-h-screen flex-col lg:pl-64">
        {!online && (
          <div className="flex items-center justify-center gap-2 bg-amber-500 px-4 py-2 text-xs font-semibold text-white">
            <WifiOff className="h-4 w-4" />
            You are offline. Showing cached shell only — live ticket changes require an active connection.
          </div>
        )}

        {DEMO_MODE && (
          <div className="no-print flex items-center justify-center gap-2 bg-teal-800 px-4 py-1.5 text-center text-[11px] font-medium text-teal-50">
            Interactive Preview Mode (GitHub Pages) — Data is stored in your browser for demo testing. Connect a hosted backend for multi-device sync.
          </div>
        )}

        <header className="no-print sticky top-0 z-20 flex h-16 items-center justify-between border-b border-slate-200 bg-white/90 px-4 backdrop-blur-md sm:px-6 dark:border-slate-800 dark:bg-slate-900/90">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-xl p-2 text-slate-600 hover:bg-slate-100 lg:hidden dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                {user.hostel?.name ?? 'All Hostels — Global Console'}
              </p>
              <p className="hidden text-xs text-slate-500 sm:block dark:text-slate-400">
                Timezone: {user.hostel?.timezone ?? 'Asia/Kolkata'} • Demo environment clearly labelled
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {user.role !== 'SECURITY' && (
              <button
                onClick={() => navigate('/tickets?new=1')}
                className="btn-primary hidden px-3.5 py-2 text-xs sm:inline-flex"
              >
                <Plus className="h-4 w-4" />
                New Ticket
              </button>
            )}

            <button
              onClick={toggleDark}
              aria-label="Toggle theme"
              className="rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {dark ? <Sun className="h-4.5 w-4.5" /> : <Moon className="h-4.5 w-4.5" />}
            </button>

            <div className="relative">
              <button
                onClick={() => setNotifOpen((o) => !o)}
                aria-label="Notifications"
                className="relative rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                <Bell className="h-4.5 w-4.5" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setNotifOpen(false)} />
                  <div className="absolute right-0 z-40 mt-2 w-80 max-w-[92vw] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
                    <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
                      <span className="text-sm font-semibold">Notifications</span>
                      {unreadCount > 0 && (
                        <button onClick={() => void markAllRead()} className="text-xs font-medium text-teal-700 hover:underline dark:text-teal-400">
                          Mark all read
                        </button>
                      )}
                    </div>
                    <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto dark:divide-slate-800">
                      {notifications.length === 0 ? (
                        <p className="px-4 py-8 text-center text-xs text-slate-500">No notifications yet.</p>
                      ) : (
                        notifications.map((n) => (
                          <button
                            key={n.id}
                            onClick={() => void openNotification(n.id, n.ticketId)}
                            className={`block w-full px-4 py-3 text-left transition hover:bg-slate-50 dark:hover:bg-slate-800 ${
                              !n.isRead ? 'bg-teal-50/50 dark:bg-teal-950/20' : ''
                            }`}
                          >
                            <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">{n.title}</p>
                            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{n.body}</p>
                            <p className="mt-1 text-[10px] text-slate-400">{formatDateTime(n.createdAt, user.hostel?.timezone)}</p>
                          </button>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-5 pb-24 sm:px-6 lg:pb-10">
          <Outlet />
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav className="no-print fixed inset-x-0 bottom-0 z-30 flex items-center justify-around border-t border-slate-200 bg-white/95 px-2 py-1.5 backdrop-blur-md lg:hidden dark:border-slate-800 dark:bg-slate-900/95">
        {mobileBottomNav.map((item) => {
          const Icon = item.icon;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.to === '/'}
              className={({ isActive }) =>
                `flex flex-col items-center gap-0.5 rounded-xl px-3 py-1.5 text-[10px] font-semibold ${
                  isActive ? 'text-teal-700 dark:text-teal-400' : 'text-slate-500 dark:text-slate-400'
                }`
              }
            >
              <Icon className="h-5 w-5" />
              <span>{item.label.split(' ')[0]}</span>
            </NavLink>
          );
        })}
        <button
          onClick={() => setDrawerOpen(true)}
          className="flex flex-col items-center gap-0.5 rounded-xl px-3 py-1.5 text-[10px] font-semibold text-slate-500 dark:text-slate-400"
        >
          <Menu className="h-5 w-5" />
          <span>More</span>
        </button>
      </nav>

      <ToastStack />
    </div>
  );
}
