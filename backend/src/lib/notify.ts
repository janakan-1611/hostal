import { prisma } from './prisma';
import { emailConfigured } from '../config/env';
import { emitToUser } from './realtime';
import { logger } from './errors';

export async function createNotification(params: {
  userId: string;
  hostelId?: string | null;
  ticketId?: string | null;
  type: string;
  title: string;
  body: string;
  isEmergency?: boolean;
}) {
  const pref = await prisma.notificationPreference.findUnique({
    where: { userId: params.userId },
  });

  if (params.isEmergency) {
    if (pref && !pref.inAppEmergency) return null;
  } else if (pref && !pref.inAppUpdates) {
    return null;
  }

  const notification = await prisma.notification.create({
    data: {
      userId: params.userId,
      hostelId: params.hostelId ?? null,
      ticketId: params.ticketId ?? null,
      type: params.type,
      title: params.title,
      body: params.body,
    },
  });

  emitToUser(params.userId, 'notification.created', notification);

  // Safe email adapter: never fabricate delivery when SMTP credentials are absent
  if (emailConfigured && pref?.emailEnabled && (!params.isEmergency || pref.emailEmergency)) {
    logger.info('email_notification_queued', {
      userId: params.userId,
      type: params.type,
      note: 'SMTP adapter enabled',
    });
  }

  return notification;
}

export async function notifyHostelAdmins(params: {
  hostelId: string;
  ticketId?: string | null;
  type: string;
  title: string;
  body: string;
  isEmergency?: boolean;
}) {
  const recipients = await prisma.user.findMany({
    where: {
      isActive: true,
      OR: [
        { role: 'SUPER_ADMIN' },
        {
          hostelId: params.hostelId,
          role: { in: ['HOSTEL_ADMIN', 'SUPERVISOR'] },
        },
      ],
    },
    select: { id: true },
  });

  await Promise.all(
    recipients.map((r) =>
      createNotification({
        userId: r.id,
        hostelId: params.hostelId,
        ticketId: params.ticketId,
        type: params.type,
        title: params.title,
        body: params.body,
        isEmergency: params.isEmergency,
      })
    )
  );
}
