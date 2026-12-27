export type Role =
  | 'SUPER_ADMIN'
  | 'HOSTEL_ADMIN'
  | 'SUPERVISOR'
  | 'TECHNICIAN'
  | 'RESIDENT'
  | 'SECURITY';

export type Priority = 'EMERGENCY' | 'HIGH' | 'NORMAL' | 'LOW';

export type TicketStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'ASSIGNED'
  | 'IN_PROGRESS'
  | 'WAITING_FOR_PARTS'
  | 'WAITING_FOR_RESIDENT'
  | 'RESOLVED'
  | 'CLOSED'
  | 'REOPENED'
  | 'REJECTED';

export interface Hostel {
  id: string;
  code: string;
  name: string;
  address?: string | null;
  timezone: string;
  officeHours: string;
  emergencyContact?: string | null;
  reopenWindowDays: number;
  _count?: { buildings: number; rooms: number; users: number; tickets: number };
}

export interface User {
  id: string;
  email: string;
  fullName: string;
  phone?: string | null;
  role: Role;
  hostelId: string | null;
  isActive: boolean;
  mustChangePassword: boolean;
  lastLoginAt?: string | null;
  hostel?: Hostel | null;
  residentProfile?: {
    id: string;
    studentId: string;
    status: string;
    allocations: {
      id: string;
      room: {
        id: string;
        number: string;
        roomType: string;
        building: { id: string; name: string; code: string; block?: string | null };
        floor: { id: string; label: string; number: number };
      };
      bed?: { id: string; label: string } | null;
    }[];
  } | null;
  staffProfile?: {
    id: string;
    staffCode: string;
    specialty: string;
    shiftStart: string;
    shiftEnd: string;
    isAvailable: boolean;
    maxActiveJobs: number;
  } | null;
  notificationPref?: {
    inAppEmergency: boolean;
    inAppUpdates: boolean;
    emailEnabled: boolean;
    emailEmergency: boolean;
  } | null;
  _count?: { assignedTickets: number };
}

export interface Category {
  id: string;
  hostelId: string;
  name: string;
  slug: string;
  description?: string | null;
  defaultPriority: Priority;
  slaResponseMinutes: number;
  slaResolutionMinutes: number;
}

export interface Ticket {
  id: string;
  ticketNumber: string;
  hostelId: string;
  title: string;
  description: string;
  priority: Priority;
  status: TicketStatus;
  preferredAccessTime?: string | null;
  slaDueAt?: string | null;
  resolvedAt?: string | null;
  closedAt?: string | null;
  isEscalated: boolean;
  labourMinutes: number;
  resolutionNotes?: string | null;
  createdAt: string;
  updatedAt: string;
  hostel?: { id: string; name: string; code: string; timezone: string; reopenWindowDays?: number };
  building?: { id: string; name: string; code: string } | null;
  room?: { id: string; number: string; floor?: { label: string } } | null;
  asset?: { id: string; name: string; assetCode: string; serialNumber?: string | null } | null;
  category: { id: string; name: string; slug?: string };
  createdBy: { id: string; fullName: string; email?: string; phone?: string };
  assignedTo?: { id: string; fullName: string; staffProfile?: { specialty: string } | null } | null;
  attachments?: {
    id: string;
    kind: string;
    originalName: string;
    mimeType: string;
    sizeBytes: number;
    createdAt: string;
  }[];
  comments?: {
    id: string;
    body: string;
    isInternal: boolean;
    createdAt: string;
    author: { id: string; fullName: string; role: Role };
  }[];
  statusHistory?: {
    id: string;
    fromStatus: string | null;
    toStatus: string;
    reason?: string | null;
    createdAt: string;
    changedBy: { id: string; fullName: string; role: Role };
  }[];
  assignments?: {
    id: string;
    status: string;
    reason?: string | null;
    createdAt: string;
    technician: { id: string; fullName: string };
    assignedBy: { id: string; fullName: string };
  }[];
  partsUsed?: {
    id: string;
    quantity: number;
    unitCost: number;
    createdAt: string;
    item: { id: string; name: string; sku: string; unit: string };
    usedBy: { id: string; fullName: string };
  }[];
  feedback?: { id: string; rating: number; comment?: string | null } | null;
  _count?: { attachments: number; comments: number };
}

export interface NotificationItem {
  id: string;
  type: string;
  title: string;
  body: string;
  ticketId?: string | null;
  isRead: boolean;
  createdAt: string;
}

export const TICKET_TRANSITIONS: Record<TicketStatus, TicketStatus[]> = {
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
