import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import rateLimit from 'express-rate-limit';
import { allowedOrigins, emailConfigured, env } from './config/env';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import authRoutes from './routes/auth';
import usersRoutes from './routes/users';
import hostelsRoutes from './routes/hostels';
import assetsRoutes from './routes/assets';
import ticketsRoutes from './routes/tickets';
import inventoryRoutes from './routes/inventory';
import preventiveRoutes from './routes/preventive';
import announcementsRoutes from './routes/announcements';
import dashboardRoutes from './routes/dashboard';
import reportsRoutes from './routes/reports';
import attendanceRoutes from './routes/attendance';
import outpassesRoutes from './routes/outpasses';

export function createApp() {
  const app = express();

  app.set('trust proxy', 1);

  app.use(
    helmet({
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin) return callback(null, true);
        if (allowedOrigins.includes(origin) || env.NODE_ENV === 'development') {
          return callback(null, true);
        }
        return callback(new Error('Origin not allowed by CORS'));
      },
      credentials: true,
    })
  );

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true }));
  app.use(cookieParser());

  app.use(
    '/api',
    rateLimit({
      windowMs: 60 * 1000,
      max: process.env.NODE_ENV === 'test' ? 5000 : 300,
      standardHeaders: true,
      legacyHeaders: false,
    })
  );

  // Health endpoint
  app.get('/api/v1/health', (_req, res) => {
    res.json({
      status: 'ok',
      service: 'hostelcare-api',
      timestamp: new Date().toISOString(),
      storageDriver: env.STORAGE_DRIVER,
      emailConfigured,
    });
  });

  app.use('/api/v1/auth', authRoutes);
  app.use('/api/v1/users', usersRoutes);
  app.use('/api/v1/hostels', hostelsRoutes);
  app.use('/api/v1/assets', assetsRoutes);
  app.use('/api/v1/tickets', ticketsRoutes);
  app.use('/api/v1/inventory', inventoryRoutes);
  app.use('/api/v1/preventive', preventiveRoutes);
  app.use('/api/v1/announcements', announcementsRoutes);
  app.use('/api/v1/dashboard', dashboardRoutes);
  app.use('/api/v1/reports', reportsRoutes);
  app.use('/api/v1/attendance', attendanceRoutes);
  app.use('/api/v1/outpasses', outpassesRoutes);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
