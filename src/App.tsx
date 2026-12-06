import { useCallback, useEffect, useRef, useState } from 'react';
import { BellRing, X } from 'lucide-react';
import { DriverDashboard } from './components/DriverDashboard';
import { LoginView } from './components/LoginView';
import { OfflineIndicator } from './components/OfflineIndicator';
import { OwnerDashboard } from './components/OwnerDashboard';
import type {
  AppNotification,
  AuthStatusResponse,
  AuthUser,
  FleetDashboardPayload,
  Language,
  MaintenanceSchedule,
  TripEntry,
  Vehicle,
  VehicleExpense,
  WsServerMessage,
} from './shared/types';

export default function App() {
  const [lang, setLang] = useState<Language>('en');
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  // Bearer token strictly held in React memory (never persisted to localStorage)
  const [token, setToken] = useState<string | null>(null);
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [dashboardData, setDashboardData] = useState<FleetDashboardPayload | null>(null);

  const [wsConnected, setWsConnected] = useState(false);
  const [pushEnabled, setPushEnabled] = useState(
    typeof Notification !== 'undefined' && Notification.permission === 'granted'
  );
  const [toastAlert, setToastAlert] = useState<AppNotification | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);

  const fetchAuthStatus = useCallback(async () => {
    try {
      setStatusError(null);
      const res = await fetch('/api/auth/status');
      const data = (await res.json()) as AuthStatusResponse;
      if (!res.ok) throw new Error('Failed to load auth status');
      setAuthStatus(data);
    } catch {
      setStatusError('Unable to reach server. Please retry.');
    }
  }, []);

  useEffect(() => {
    void fetchAuthStatus();
  }, [fetchAuthStatus]);

  const fetchDashboard = useCallback(async (activeToken: string) => {
    const res = await fetch('/api/fleet/dashboard', {
      headers: { Authorization: `Bearer ${activeToken}` },
    });
    if (res.status === 401) {
      setToken(null);
      setAuthUser(null);
      setDashboardData(null);
      return;
    }
    const payload = (await res.json()) as FleetDashboardPayload;
    if (res.ok) {
      setDashboardData(payload);
      setAuthUser(payload.user);
    }
  }, []);

  useEffect(() => {
    if (token) {
      void fetchDashboard(token);
    }
  }, [token, fetchDashboard]);

  // Real-time WebSocket connection for live GPS & push expense alerts
  useEffect(() => {
    if (!token) {
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
      setWsConnected(false);
      return;
    }

    let cancelled = false;

    const connectSocket = () => {
      if (cancelled) return;
      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const socket = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = socket;

      socket.onopen = () => {
        socket.send(JSON.stringify({ type: 'auth', token }));
      };

      socket.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data) as WsServerMessage;
          if (msg.type === 'auth:ok') {
            setWsConnected(true);
            return;
          }

          if (msg.type === 'vehicle:location') {
            const updatedVeh = msg.payload as Vehicle;
            setDashboardData((prev) => {
              if (!prev) return prev;
              return {
                ...prev,
                vehicles: prev.vehicles.map((v) =>
                  v.id === updatedVeh.id ? updatedVeh : v
                ),
              };
            });
            return;
          }

          if (msg.type === 'vehicle:updated') {
            const veh = msg.payload as Vehicle;
            setDashboardData((prev) => {
              if (!prev) return prev;
              const exists = prev.vehicles.some((v) => v.id === veh.id);
              return {
                ...prev,
                vehicles: exists
                  ? prev.vehicles.map((v) => (v.id === veh.id ? veh : v))
                  : [...prev.vehicles, veh],
              };
            });
            return;
          }

          if (msg.type === 'entry:created') {
            const entry = msg.payload as TripEntry;
            setDashboardData((prev) => {
              if (!prev) return prev;
              if (prev.entries.some((e) => e.id === entry.id)) return prev;
              const safeEntry =
                prev.user.role === 'driver' ? { ...entry, ownerGrossShare: 0 } : entry;
              return { ...prev, entries: [safeEntry, ...prev.entries] };
            });
            return;
          }

          if (msg.type === 'expense:created') {
            const expense = msg.payload as VehicleExpense;
            setDashboardData((prev) => {
              if (!prev) return prev;
              if (prev.expenses.some((ex) => ex.id === expense.id)) return prev;
              return { ...prev, expenses: [expense, ...prev.expenses] };
            });
            return;
          }

          if (msg.type === 'schedule:updated') {
            const sch = msg.payload as MaintenanceSchedule;
            setDashboardData((prev) => {
              if (!prev) return prev;
              const exists = prev.schedules.some((s) => s.id === sch.id);
              return {
                ...prev,
                schedules: exists
                  ? prev.schedules.map((s) => (s.id === sch.id ? sch : s))
                  : [sch, ...prev.schedules],
              };
            });
            return;
          }

          if (msg.type === 'notification:new') {
            const notif = msg.payload as AppNotification;
            setDashboardData((prev) => {
              if (!prev) return prev;
              if (prev.notifications.some((n) => n.id === notif.id)) return prev;
              return { ...prev, notifications: [notif, ...prev.notifications] };
            });
            setToastAlert(notif);

            if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
              try {
                new Notification(notif.titleEn, {
                  body: notif.messageEn,
                });
              } catch {
                // Ignore browser notification errors in restricted iframes
              }
            }
          }
        } catch {
          // Ignore malformed WS payloads
        }
      };

      socket.onclose = () => {
        setWsConnected(false);
        if (!cancelled) {
          reconnectTimerRef.current = window.setTimeout(connectSocket, 2500);
        }
      };
    };

    connectSocket();

    return () => {
      cancelled = true;
      if (reconnectTimerRef.current !== null) {
        clearTimeout(reconnectTimerRef.current);
      }
      if (wsRef.current) {
        wsRef.current.close();
      }
    };
  }, [token]);

  // Auto-dismiss live toast after 7 seconds
  useEffect(() => {
    if (!toastAlert) return;
    const timer = window.setTimeout(() => setToastAlert(null), 7000);
    return () => clearTimeout(timer);
  }, [toastAlert]);

  const handleRequestBrowserPush = async () => {
    if (typeof Notification === 'undefined') return;
    const permission = await Notification.requestPermission();
    setPushEnabled(permission === 'granted');
  };

  const handleSignOut = () => {
    setToken(null);
    setAuthUser(null);
    setDashboardData(null);
    setToastAlert(null);
    void fetchAuthStatus();
  };

  const handleAuthenticated = (newToken: string, user: AuthUser) => {
    setToken(newToken);
    setAuthUser(user);
  };

  const handleUserBiometricEnabled = () => {
    setAuthUser((prev) => (prev ? { ...prev, hasBiometric: true } : prev));
    setDashboardData((prev) =>
      prev ? { ...prev, user: { ...prev.user, hasBiometric: true } } : prev
    );
    void fetchAuthStatus();
  };

  if (statusError) {
    return (
      <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex items-center justify-center p-6">
        <div className="bg-[#121826] border border-slate-800 rounded-xl p-6 max-w-sm w-full text-center space-y-4">
          <p className="text-sm text-red-400">{statusError}</p>
          <button
            type="button"
            onClick={() => void fetchAuthStatus()}
            className="h-10 px-4 bg-amber-500 text-[#0B0F17] text-xs font-semibold rounded-lg cursor-pointer"
          >
            Retry
          </button>
        </div>
      </div>
    );
  }

  if (!authStatus) {
    return (
      <div className="min-h-screen bg-[#0B0F17] text-slate-400 flex items-center justify-center text-sm">
        Loading FleetPulse...
      </div>
    );
  }

  if (!token || !authUser) {
    return (
      <>
        <OfflineIndicator lang={lang} />
        <LoginView
          lang={lang}
          onToggleLang={() => setLang((prev) => (prev === 'en' ? 'hi' : 'en'))}
          authStatus={authStatus}
          onAuthenticated={handleAuthenticated}
          onRefreshStatus={fetchAuthStatus}
        />
      </>
    );
  }

  if (!dashboardData) {
    return (
      <div className="min-h-screen bg-[#0B0F17] text-slate-400 flex items-center justify-center text-sm">
        Loading Dashboard...
      </div>
    );
  }

  return (
    <>
      <OfflineIndicator lang={lang} />
      {/* Real-time Push Toast Banner */}
      {toastAlert && authUser.role === 'owner' && (
        <div className="fixed bottom-4 right-4 z-50 max-w-sm w-full bg-[#171F30] border border-amber-500/60 rounded-xl p-4 shadow-2xl flex items-start gap-3">
          <BellRing className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
          <div className="flex-1 min-w-0">
            <div className="text-xs font-semibold text-amber-300">
              {lang === 'hi' ? toastAlert.titleHi : toastAlert.titleEn}
            </div>
            <p className="text-xs text-slate-200 mt-1">
              {lang === 'hi' ? toastAlert.messageHi : toastAlert.messageEn}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setToastAlert(null)}
            className="text-slate-400 hover:text-white cursor-pointer"
            aria-label="Dismiss notification"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {authUser.role === 'owner' ? (
        <OwnerDashboard
          lang={lang}
          onToggleLang={() => setLang((prev) => (prev === 'en' ? 'hi' : 'en'))}
          token={token}
          user={authUser}
          data={dashboardData}
          wsConnected={wsConnected}
          pushEnabled={pushEnabled}
          onRequestBrowserPush={handleRequestBrowserPush}
          onSignOut={handleSignOut}
          onRefresh={() => fetchDashboard(token)}
          onUserBiometricEnabled={handleUserBiometricEnabled}
        />
      ) : (
        <DriverDashboard
          lang={lang}
          onToggleLang={() => setLang((prev) => (prev === 'en' ? 'hi' : 'en'))}
          token={token}
          user={authUser}
          data={dashboardData}
          wsConnected={wsConnected}
          onSignOut={handleSignOut}
          onRefresh={() => fetchDashboard(token)}
          onUserBiometricEnabled={handleUserBiometricEnabled}
        />
      )}
    </>
  );
}
