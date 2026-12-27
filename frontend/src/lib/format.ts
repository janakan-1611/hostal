import type { Priority, Role, TicketStatus } from '../types';

export function formatDateTime(value?: string | null, timeZone?: string) {
  if (!value) return '—';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      dateStyle: 'medium',
      timeStyle: 'short',
      ...(timeZone ? { timeZone } : {}),
    }).format(new Date(value));
  } catch {
    return new Date(value).toLocaleString();
  }
}

export function formatDate(value?: string | null, timeZone?: string) {
  if (!value) return '—';
  try {
    return new Intl.DateTimeFormat('en-IN', {
      dateStyle: 'medium',
      ...(timeZone ? { timeZone } : {}),
    }).format(new Date(value));
  } catch {
    return new Date(value).toLocaleDateString();
  }
}

export function humanize(text: string) {
  return text
    .replaceAll('_', ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export const ROLE_LABELS: Record<Role, string> = {
  SUPER_ADMIN: 'Super Admin',
  HOSTEL_ADMIN: 'Warden / Admin',
  SUPERVISOR: 'Supervisor',
  TECHNICIAN: 'Technician',
  RESIDENT: 'Resident',
  SECURITY: 'Security / Desk',
};

export function priorityBadgeClass(priority: Priority | string) {
  switch (priority) {
    case 'EMERGENCY':
      return 'bg-rose-100 text-rose-800 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-900';
    case 'HIGH':
      return 'bg-amber-100 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-900';
    case 'NORMAL':
      return 'bg-sky-100 text-sky-800 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-900';
    default:
      return 'bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700';
  }
}

export function statusBadgeClass(status: TicketStatus | string) {
  switch (status) {
    case 'RESOLVED':
    case 'CLOSED':
      return 'bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300';
    case 'IN_PROGRESS':
      return 'bg-teal-100 text-teal-800 dark:bg-teal-950/60 dark:text-teal-300';
    case 'ASSIGNED':
    case 'UNDER_REVIEW':
      return 'bg-indigo-100 text-indigo-800 dark:bg-indigo-950/60 dark:text-indigo-300';
    case 'WAITING_FOR_PARTS':
    case 'WAITING_FOR_RESIDENT':
      return 'bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300';
    case 'REOPENED':
    case 'REJECTED':
      return 'bg-rose-100 text-rose-800 dark:bg-rose-950/60 dark:text-rose-300';
    default:
      return 'bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300';
  }
}

export function isOverdue(slaDueAt?: string | null, status?: string) {
  if (!slaDueAt) return false;
  if (status && ['RESOLVED', 'CLOSED', 'REJECTED', 'DRAFT'].includes(status)) return false;
  return new Date(slaDueAt).getTime() < Date.now();
}
