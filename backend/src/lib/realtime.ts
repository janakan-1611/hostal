import type { Server as HttpServer } from 'node:http';
import { Server as SocketServer } from 'socket.io';
import { allowedOrigins } from '../config/env';
import { verifyAccessToken } from './security';
import { prisma } from './prisma';
import { logger } from './errors';

let io: SocketServer | null = null;

export function initSocket(server: HttpServer): SocketServer {
  io = new SocketServer(server, {
    cors: {
      origin: allowedOrigins,
      credentials: true,
    },
  });

  io.use(async (socket, next) => {
    try {
      const token =
        (socket.handshake.auth?.token as string | undefined) ||
        socket.handshake.headers.authorization?.replace(/^Bearer\s+/i, '');
      if (!token) {
        return next(new Error('Unauthorized'));
      }
      const payload = verifyAccessToken(token);
      const user = await prisma.user.findUnique({
        where: { id: payload.sub },
        select: { id: true, role: true, hostelId: true, isActive: true, fullName: true },
      });
      if (!user || !user.isActive) {
        return next(new Error('Unauthorized'));
      }
      socket.data.user = user;
      return next();
    } catch {
      return next(new Error('Unauthorized'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.data.user as {
      id: string;
      role: string;
      hostelId: string | null;
    };

    // Join only authorized personal, role, and hostel-scoped rooms
    socket.join(`user:${user.id}`);

    if (user.role === 'SUPER_ADMIN') {
      socket.join('role:SUPER_ADMIN');
    } else if (user.hostelId) {
      socket.join(`hostel:${user.hostelId}`);
      if (['HOSTEL_ADMIN', 'SUPERVISOR'].includes(user.role)) {
        socket.join(`hostel:${user.hostelId}:staff_admin`);
      }
      if (user.role === 'TECHNICIAN') {
        socket.join(`hostel:${user.hostelId}:tech`);
      }
    }

    // Never allow arbitrary room joining from client
    socket.on('disconnect', () => {
      logger.info('socket_disconnected', { userId: user.id });
    });
  });

  return io;
}

export function getIO(): SocketServer | null {
  return io;
}

export function emitToUser(userId: string, event: string, payload: unknown) {
  io?.to(`user:${userId}`).emit(event, payload);
}

export function emitToHostelAdmins(hostelId: string, event: string, payload: unknown) {
  io?.to(`hostel:${hostelId}:staff_admin`).to('role:SUPER_ADMIN').emit(event, payload);
}

export function emitToHostel(hostelId: string, event: string, payload: unknown) {
  io?.to(`hostel:${hostelId}`).to('role:SUPER_ADMIN').emit(event, payload);
}

export function emitTicketUpdate(
  ticket: { id: string; hostelId: string; createdById: string; assignedToId: string | null },
  event: string,
  payload: unknown
) {
  if (!io) return;
  io.to(`hostel:${ticket.hostelId}:staff_admin`)
    .to('role:SUPER_ADMIN')
    .to(`user:${ticket.createdById}`)
    .emit(event, payload);
  if (ticket.assignedToId) {
    io.to(`user:${ticket.assignedToId}`).emit(event, payload);
  }
}
