import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { apiFetch, setAccessToken, SOCKET_URL, SYNC_MODE } from '../lib/api';
import { subscribeFirebaseRealtime } from '../lib/firebaseSync';
import type { Hostel, NotificationItem, User } from '../types';

export interface Toast {
  id: string;
  title: string;
  message?: string;
  tone: 'info' | 'success' | 'warning' | 'error';
}

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  emailConfigured: boolean;
  activeHostelId: string;
  setActiveHostelId: (id: string) => void;
  hostels: Hostel[];
  refreshHostels: () => Promise<void>;
  notifications: NotificationItem[];
  unreadCount: number;
  refreshNotifications: () => Promise<void>;
  online: boolean;
  dark: boolean;
  toggleDark: () => void;
  socket: Socket | null;
  liveRevision: number;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshMe: () => Promise<void>;
  toast: (title: string, message?: string, tone?: Toast['tone']) => void;
  toasts: Toast[];
  dismissToast: (id: string) => void;
  installPrompt: (() => Promise<void>) | null;
}

const AuthContext = createContext<AuthContextValue | null>(null);

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [emailConfigured, setEmailConfigured] = useState(false);
  const [hostels, setHostels] = useState<Hostel[]>([]);
  const [activeHostelId, setActiveHostelId] = useState('');
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [online, setOnline] = useState(navigator.onLine);
  const [dark, setDark] = useState(() => localStorage.getItem('hc_theme') === 'dark');
  const [socket, setSocket] = useState<Socket | null>(null);
  const [liveRevision, setLiveRevision] = useState(0);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [deferredInstall, setDeferredInstall] = useState<BeforeInstallPromptEvent | null>(null);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const toast = useCallback(
    (title: string, message?: string, tone: Toast['tone'] = 'info') => {
      const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, title, message, tone }]);
      window.setTimeout(() => dismissToast(id), 4500);
    },
    [dismissToast]
  );

  useEffect(() => {
    document.documentElement.classList.toggle('dark', dark);
    localStorage.setItem('hc_theme', dark ? 'dark' : 'light');
  }, [dark]);

  useEffect(() => {
    const onOnline = () => {
      setOnline(true);
      setLiveRevision((r) => r + 1);
    };
    const onOffline = () => setOnline(false);
    const onInstall = (e: Event) => {
      e.preventDefault();
      setDeferredInstall(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    window.addEventListener('beforeinstallprompt', onInstall);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      window.removeEventListener('beforeinstallprompt', onInstall);
    };
  }, []);

  const refreshHostels = useCallback(async () => {
    try {
      const data = await apiFetch<{ items: Hostel[] }>('/hostels');
      setHostels(data.items);
    } catch {
      // ignore if unauthenticated
    }
  }, []);

  const refreshNotifications = useCallback(async () => {
    try {
      const data = await apiFetch<{ items: NotificationItem[]; unreadCount: number }>('/dashboard/notifications');
      setNotifications(data.items);
      setUnreadCount(data.unreadCount);
    } catch {
      // ignore
    }
  }, []);

  const refreshMe = useCallback(async () => {
    const data = await apiFetch<{ user: User; emailConfigured: boolean }>('/auth/me');
    setUser(data.user);
    setEmailConfigured(data.emailConfigured);
    setActiveHostelId((prev) => prev || data.user.hostelId || '');
  }, []);

  // Attempt session restore using HttpOnly refresh cookie
  useEffect(() => {
    (async () => {
      try {
        const res = await apiFetch<{ accessToken: string; user: User }>('/auth/refresh', { method: 'POST' }, false);
        setAccessToken(res.accessToken);
        setUser(res.user);
        setActiveHostelId(res.user.hostelId || '');
      } catch {
        setAccessToken(null);
        setUser(null);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  // Load hostels & notifications when logged in
  useEffect(() => {
    if (!user) {
      setHostels([]);
      setNotifications([]);
      setUnreadCount(0);
      return;
    }
    void refreshHostels();
    void refreshNotifications();
  }, [user, refreshHostels, refreshNotifications]);

  // Real-time cross-device updates (Firebase Firestore onSnapshot OR authenticated Socket.IO)
  useEffect(() => {
    if (!user || SYNC_MODE === 'local') {
      setSocket(null);
      return;
    }

    if (SYNC_MODE === 'firebase') {
      setSocket(null);
      return subscribeFirebaseRealtime(
        user,
        () => {
          setLiveRevision((r) => r + 1);
          void refreshNotifications();
        },
        (notif) => {
          toast(
            notif.title,
            notif.body,
            notif.type.startsWith('GATE') ? 'success' : notif.type === 'OUTPASS_REJECTED' ? 'warning' : 'info'
          );
        }
      );
    }
    let s: Socket | null = null;
    import('../lib/api').then(({ getAccessToken }) => {
      const token = getAccessToken();
      if (!token) return;
      s = io(SOCKET_URL, {
        auth: { token },
        transports: ['websocket', 'polling'],
      });
      const bump = () => setLiveRevision((r) => r + 1);
      s.on('ticket.created', (payload: { ticketNumber?: string; priority?: string; title?: string }) => {
        bump();
        if (payload?.priority === 'EMERGENCY') {
          toast(`EMERGENCY: ${payload.ticketNumber ?? ''}`, payload.title, 'error');
        } else {
          toast('New complaint received', payload?.title, 'info');
        }
      });
      s.on('ticket.updated', bump);
      s.on('ticket.assigned', bump);
      s.on('ticket.comment.created', bump);
      s.on('outpass.updated', bump);
      s.on('attendance.updated', bump);
      s.on('announcement.created', (payload: { title?: string }) => {
        bump();
        toast('New announcement', payload?.title, 'warning');
      });
      s.on('notification.created', (notif: NotificationItem) => {
        setNotifications((prev) => [notif, ...prev.slice(0, 49)]);
        setUnreadCount((c) => c + 1);
        toast(notif.title, notif.body, notif.type === 'EMERGENCY_TICKET' ? 'error' : 'info');
      });
      setSocket(s);
    });
    return () => {
      s?.disconnect();
    };
  }, [user, toast]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await apiFetch<{ accessToken: string; user: User }>(
      '/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      },
      false
    );
    setAccessToken(res.accessToken);
    setUser(res.user);
    setActiveHostelId(res.user.hostelId || '');
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiFetch('/auth/logout', { method: 'POST' }, false);
    } catch {
      // ignore
    }
    setAccessToken(null);
    setUser(null);
    setActiveHostelId('');
    socket?.disconnect();
  }, [socket]);

  const installPrompt = deferredInstall
    ? async () => {
        await deferredInstall.prompt();
        setDeferredInstall(null);
      }
    : null;

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        emailConfigured,
        activeHostelId,
        setActiveHostelId,
        hostels,
        refreshHostels,
        notifications,
        unreadCount,
        refreshNotifications,
        online,
        dark,
        toggleDark: () => setDark((d) => !d),
        socket,
        liveRevision,
        login,
        logout,
        refreshMe,
        toast,
        toasts,
        dismissToast,
        installPrompt,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
