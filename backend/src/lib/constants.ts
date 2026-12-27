export const ROLES = [
  'SUPER_ADMIN',
  'HOSTEL_ADMIN',
  'SUPERVISOR',
  'TECHNICIAN',
  'RESIDENT',
  'SECURITY',
] as const;

export type Role = (typeof ROLES)[number];

export const ADMIN_ROLES: Role[] = ['SUPER_ADMIN', 'HOSTEL_ADMIN'];
export const TRIAGE_ROLES: Role[] = ['SUPER_ADMIN', 'HOSTEL_ADMIN', 'SUPERVISOR'];
export const STAFF_ROLES: Role[] = ['SUPER_ADMIN', 'HOSTEL_ADMIN', 'SUPERVISOR', 'TECHNICIAN'];
export const NON_RESIDENT_ROLES: Role[] = [
  'SUPER_ADMIN',
  'HOSTEL_ADMIN',
  'SUPERVISOR',
  'TECHNICIAN',
  'SECURITY',
];

export const PRIORITIES = ['EMERGENCY', 'HIGH', 'NORMAL', 'LOW'] as const;
export type Priority = (typeof PRIORITIES)[number];

export const TICKET_STATUSES = [
  'DRAFT',
  'SUBMITTED',
  'UNDER_REVIEW',
  'ASSIGNED',
  'IN_PROGRESS',
  'WAITING_FOR_PARTS',
  'WAITING_FOR_RESIDENT',
  'RESOLVED',
  'CLOSED',
  'REOPENED',
  'REJECTED',
] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const OPEN_STATUSES: TicketStatus[] = [
  'SUBMITTED',
  'UNDER_REVIEW',
  'ASSIGNED',
  'IN_PROGRESS',
  'WAITING_FOR_PARTS',
  'WAITING_FOR_RESIDENT',
  'REOPENED',
];

export const ACTIVE_TRANSITIONS: Record<TicketStatus, TicketStatus[]> = {
  DRAFT: ['SUBMITTED', 'REJECTED'],
  SUBMITTED: ['UNDER_REVIEW', 'ASSIGNED', 'IN_PROGRESS', 'REJECTED', 'WAITING_FOR_RESIDENT'],
  UNDER_REVIEW: ['ASSIGNED', 'IN_PROGRESS', 'WAITING_FOR_RESIDENT', 'REJECTED'],
  ASSIGNED: ['IN_PROGRESS', 'WAITING_FOR_PARTS', 'WAITING_FOR_RESIDENT', 'UNDER_REVIEW', 'REJECTED'],
  IN_PROGRESS: ['WAITING_FOR_PARTS', 'WAITING_FOR_RESIDENT', 'RESOLVED', 'ASSIGNED'],
  WAITING_FOR_PARTS: ['IN_PROGRESS', 'RESOLVED', 'ASSIGNED'],
  WAITING_FOR_RESIDENT: ['IN_PROGRESS', 'UNDER_REVIEW', 'RESOLVED', 'CLOSED', 'REJECTED'],
  RESOLVED: ['CLOSED', 'REOPENED', 'IN_PROGRESS'],
  CLOSED: ['REOPENED'],
  REOPENED: ['UNDER_REVIEW', 'ASSIGNED', 'IN_PROGRESS', 'REJECTED'],
  REJECTED: ['UNDER_REVIEW', 'REOPENED'],
};

export const STATUSES_REQUIRING_REASON: TicketStatus[] = [
  'REJECTED',
  'WAITING_FOR_PARTS',
  'WAITING_FOR_RESIDENT',
  'REOPENED',
];

export const SLA_HOURS_BY_PRIORITY: Record<Priority, number> = {
  EMERGENCY: 2,
  HIGH: 8,
  NORMAL: 24,
  LOW: 72,
};

export const DEFAULT_CATEGORIES = [
  { name: 'Plumbing', slug: 'plumbing', defaultPriority: 'HIGH', slaResponseMinutes: 60, slaResolutionMinutes: 360 },
  { name: 'Electrical', slug: 'electrical', defaultPriority: 'HIGH', slaResponseMinutes: 45, slaResolutionMinutes: 240 },
  { name: 'Carpentry', slug: 'carpentry', defaultPriority: 'NORMAL', slaResponseMinutes: 180, slaResolutionMinutes: 1440 },
  { name: 'Cleaning', slug: 'cleaning', defaultPriority: 'NORMAL', slaResponseMinutes: 120, slaResolutionMinutes: 720 },
  { name: 'Wi-Fi / Network', slug: 'wifi-network', defaultPriority: 'NORMAL', slaResponseMinutes: 120, slaResolutionMinutes: 480 },
  { name: 'Furniture', slug: 'furniture', defaultPriority: 'LOW', slaResponseMinutes: 240, slaResolutionMinutes: 2880 },
  { name: 'Appliances', slug: 'appliances', defaultPriority: 'NORMAL', slaResponseMinutes: 180, slaResolutionMinutes: 1440 },
  { name: 'Pest Control', slug: 'pest-control', defaultPriority: 'NORMAL', slaResponseMinutes: 240, slaResolutionMinutes: 1440 },
  { name: 'Safety & Security', slug: 'safety', defaultPriority: 'EMERGENCY', slaResponseMinutes: 15, slaResolutionMinutes: 120 },
];
