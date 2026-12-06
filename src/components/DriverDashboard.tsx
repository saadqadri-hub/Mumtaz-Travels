import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Fingerprint,
  Fuel,
  Languages,
  LogOut,
  Plus,
  Truck,
  Wrench,
} from 'lucide-react';
import { t } from '../i18n/translations';
import type {
  AuthUser,
  FleetDashboardPayload,
  Language,
  TripEntry,
  Vehicle,
} from '../shared/types';
import {
  currentMonthPrefix,
  formatDisplayDate,
  formatINR,
  isWebAuthnSupported,
  registerBiometricPasskey,
  todayIsoDate,
} from '../utils/formatters';
import { LiveFleetMap } from './LiveFleetMap';
import { PWAInstallButton } from './PWAInstallButton';

interface DriverDashboardProps {
  lang: Language;
  onToggleLang: () => void;
  token: string;
  user: AuthUser;
  data: FleetDashboardPayload;
  wsConnected: boolean;
  onSignOut: () => void;
  onRefresh: () => Promise<void>;
  onUserBiometricEnabled: () => void;
}

const ROUTE_CHECKPOINTS = [
  { lat: 19.0825, lng: 72.8812, label: 'BKC Junction, Mumbai', speed: 36, heading: 45 },
  { lat: 19.1045, lng: 72.8634, label: 'Western Express Hwy · Vile Parle', speed: 54, heading: 15 },
  { lat: 19.1197, lng: 72.8464, label: 'Andheri West Link Road', speed: 32, heading: 290 },
  { lat: 19.0596, lng: 72.8295, label: 'Bandra Reclamation', speed: 48, heading: 185 },
];

export const DriverDashboard: React.FC<DriverDashboardProps> = ({
  lang,
  onToggleLang,
  token,
  user,
  data,
  wsConnected,
  onSignOut,
  onRefresh,
  onUserBiometricEnabled,
}) => {
  const [activeTab, setActiveTab] = useState<'overview' | 'gps' | 'ledger'>('overview');
  const [date, setDate] = useState(todayIsoDate());
  const [grossEarning, setGrossEarning] = useState('');
  const [fuelCost, setFuelCost] = useState('');
  const [tripSummary, setTripSummary] = useState('');
  const [submittingTrip, setSubmittingTrip] = useState(false);

  const [expCategory, setExpCategory] = useState<'maintenance' | 'service'>('maintenance');
  const [expAmount, setExpAmount] = useState('');
  const [expNotes, setExpNotes] = useState('');
  const [submittingExp, setSubmittingExp] = useState(false);

  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);
  const [bioLoading, setBioLoading] = useState(false);

  // GPS streaming state
  const [isStreamingGps, setIsStreamingGps] = useState(false);
  const [gpsError, setGpsError] = useState<string | null>(null);
  const watchIdRef = useRef<number | null>(null);
  const checkpointIdxRef = useRef(0);

  const assignedVehicle: Vehicle | null = data.vehicles[0] || null;

  const today = todayIsoDate();
  const monthPrefix = currentMonthPrefix();

  const stats = useMemo(() => {
    let today50 = 0;
    let month50 = 0;
    let total50 = 0;
    let totalFuel = 0;

    for (const e of data.entries) {
      total50 += e.driverShare;
      totalFuel += e.fuelCost;
      if (e.date === today) today50 += e.driverShare;
      if (e.date.startsWith(monthPrefix)) month50 += e.driverShare;
    }
    return {
      today50,
      month50,
      total50,
      totalFuel,
      tripsCount: data.entries.length,
    };
  }, [data.entries, today, monthPrefix]);

  const previewGross = Number(grossEarning) || 0;
  const previewFuel = Number(fuelCost) || 0;
  const previewNet = previewGross - previewFuel;
  const previewDriver50 = Math.round(previewNet * 0.5 * 100) / 100;

  const pushLocationUpdate = async (
    lat: number,
    lng: number,
    speedKmh: number,
    headingDeg: number,
    locationLabel: string,
    status: 'on_duty' | 'idle' = 'on_duty'
  ) => {
    if (!assignedVehicle) return;
    try {
      await fetch(`/api/vehicles/${assignedVehicle.id}/location`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          lat,
          lng,
          speedKmh,
          headingDeg,
          locationLabel,
          status,
        }),
      });
    } catch {
      // Ignore transient network errors during live watch
    }
  };

  useEffect(() => {
    return () => {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
      }
    };
  }, []);

  const handleToggleGpsStream = () => {
    if (!assignedVehicle) return;
    setGpsError(null);

    if (isStreamingGps) {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      setIsStreamingGps(false);
      void pushLocationUpdate(
        assignedVehicle.currentLat,
        assignedVehicle.currentLng,
        0,
        assignedVehicle.headingDeg,
        assignedVehicle.locationLabel,
        'idle'
      );
      return;
    }

    if (!navigator.geolocation) {
      setGpsError(
        lang === 'hi'
          ? 'इस ब्राउज़र में GPS उपलब्ध नहीं है—टेस्ट पिंग बटन का उपयोग करें।'
          : 'Browser geolocation unavailable. Use "Update Route Checkpoint" to send live coordinates.'
      );
      return;
    }

    setIsStreamingGps(true);
    watchIdRef.current = navigator.geolocation.watchPosition(
      (pos) => {
        setGpsError(null);
        const speedKmh =
          pos.coords.speed !== null && Number.isFinite(pos.coords.speed)
            ? Math.round(pos.coords.speed * 3.6)
            : 32;
        const headingDeg =
          pos.coords.heading !== null && Number.isFinite(pos.coords.heading)
            ? Math.round(pos.coords.heading)
            : 45;
        void pushLocationUpdate(
          pos.coords.latitude,
          pos.coords.longitude,
          speedKmh,
          headingDeg,
          lang === 'hi' ? 'लाइव डिवाइस GPS' : 'Live Device GPS',
          'on_duty'
        );
      },
      (err) => {
        setGpsError(
          `${err.message}. ${
            lang === 'hi'
              ? 'आप "रूट लोकेशन अपडेट करें" से मैन्युअल पिंग भेज सकते हैं।'
              : 'You can use "Update Route Checkpoint" to push coordinates.'
          }`
        );
        setIsStreamingGps(false);
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 10000 }
    );
  };

  const handleManualCheckpoint = async () => {
    if (!assignedVehicle) return;
    setGpsError(null);
    const point = ROUTE_CHECKPOINTS[checkpointIdxRef.current % ROUTE_CHECKPOINTS.length];
    checkpointIdxRef.current += 1;
    await pushLocationUpdate(point.lat, point.lng, point.speed, point.heading, point.label, 'on_duty');
    await onRefresh();
  };

  const handleSubmitTrip = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSubmittingTrip(true);
    try {
      const res = await fetch('/api/entries', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          date,
          grossEarning: Number(grossEarning),
          fuelCost: Number(fuelCost || 0),
          tripSummary: tripSummary.trim(),
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Could not save entry');

      setGrossEarning('');
      setFuelCost('');
      setTripSummary('');
      setFeedback({
        type: 'ok',
        msg:
          lang === 'hi'
            ? 'दैनिक कमाई और ईंधन एंट्री सेव हो गई। मालिक को अलर्ट भेजा गया।'
            : 'Daily earning and fuel entry saved. Real-time alert sent to Owner.',
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Failed to save entry',
      });
    } finally {
      setSubmittingTrip(false);
    }
  };

  const handleSubmitExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);
    setSubmittingExp(true);
    try {
      const res = await fetch('/api/expenses', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          category: expCategory,
          amount: Number(expAmount),
          date,
          notes: expNotes.trim(),
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Could not save expense');

      setExpAmount('');
      setExpNotes('');
      setFeedback({
        type: 'ok',
        msg:
          lang === 'hi'
            ? 'गाड़ी का खर्च दर्ज हो गया और मालिक को सूचना भेज दी गई।'
            : 'Expense recorded and real-time push alert sent to Owner.',
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Failed to save expense',
      });
    } finally {
      setSubmittingExp(false);
    }
  };

  const handleEnableBiometrics = async () => {
    setFeedback(null);
    setBioLoading(true);
    try {
      await registerBiometricPasskey(token);
      onUserBiometricEnabled();
      setFeedback({
        type: 'ok',
        msg:
          lang === 'hi'
            ? 'बायोमेट्रिक लॉगिन सफलतापूर्वक चालू हो गया।'
            : 'Biometric quick unlock enabled on this device.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Could not enable biometrics',
      });
    } finally {
      setBioLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100">
      {/* Strict 3-Zone Top Header */}
      <header className="border-b border-slate-800/80 bg-[#0B0F17]">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <Truck className="w-5 h-5 text-emerald-400" />
            <span className="font-display text-lg font-bold tracking-tight text-slate-50">
              {t(lang, 'brand')}
            </span>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                activeTab === 'overview'
                  ? 'text-emerald-400 underline underline-offset-8'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {t(lang, 'navOverview')}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('gps')}
              className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                activeTab === 'gps'
                  ? 'text-emerald-400 underline underline-offset-8'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {t(lang, 'navLiveMap')}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('ledger')}
              className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                activeTab === 'ledger'
                  ? 'text-emerald-400 underline underline-offset-8'
                  : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {t(lang, 'recentTrips')}
            </button>
          </nav>

          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className="h-9 px-4 bg-emerald-500 hover:bg-emerald-400 text-[#0B0F17] text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{t(lang, 'addEntryCta')}</span>
          </button>
        </div>
      </header>

      {/* Workspace Toolbar */}
      <div className="border-b border-slate-800/60 bg-[#121826]/60">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-300">
            <span className="font-semibold text-slate-100">{user.name}</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className="font-mono text-emerald-400">{user.driverCode}</span>
            {assignedVehicle && (
              <>
                <span aria-hidden="true" className="text-slate-600">·</span>
                <span>
                  {assignedVehicle.name} ({assignedVehicle.registrationNumber})
                </span>
              </>
            )}
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className="inline-flex items-center gap-1.5 text-slate-400">
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  wsConnected ? 'bg-emerald-400' : 'bg-amber-400'
                }`}
              />
              {wsConnected ? t(lang, 'liveConnection') : t(lang, 'reconnecting')}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {/* Mobile view tabs */}
            <div className="flex md:hidden items-center gap-1 mr-1">
              {(['overview', 'gps', 'ledger'] as const).map((tabKey) => (
                <button
                  key={tabKey}
                  type="button"
                  onClick={() => setActiveTab(tabKey)}
                  className={`px-2.5 py-1.5 text-xs rounded-md cursor-pointer ${
                    activeTab === tabKey
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'text-slate-400'
                  }`}
                >
                  {tabKey === 'overview'
                    ? t(lang, 'navOverview')
                    : tabKey === 'gps'
                      ? t(lang, 'navLiveMap')
                      : 'Ledger'}
                </button>
              ))}
            </div>

            {isWebAuthnSupported() && (
              <button
                type="button"
                onClick={handleEnableBiometrics}
                disabled={bioLoading}
                className="h-8 px-3 text-xs font-medium bg-[#0B0F17] border border-slate-800 hover:border-slate-700 text-slate-200 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Fingerprint
                  className={`w-3.5 h-3.5 ${
                    user.hasBiometric ? 'text-emerald-400' : 'text-slate-400'
                  }`}
                />
                <span>
                  {user.hasBiometric ? t(lang, 'biometricEnabled') : t(lang, 'enableBiometric')}
                </span>
              </button>
            )}

            <PWAInstallButton lang={lang} />

            <button
              type="button"
              onClick={onToggleLang}
              className="h-8 px-3 text-xs font-medium bg-[#0B0F17] border border-slate-800 hover:border-slate-700 text-slate-200 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Languages className="w-3.5 h-3.5 text-amber-400" />
              <span>{t(lang, 'langToggle')}</span>
            </button>

            <button
              type="button"
              onClick={onSignOut}
              className="h-8 px-3 text-xs font-medium bg-[#0B0F17] border border-slate-800 hover:border-red-900/70 text-slate-300 hover:text-red-300 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>{t(lang, 'signOut')}</span>
            </button>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {feedback && (
          <div
            className={`px-4 py-3 rounded-xl border text-xs sm:text-sm flex items-center justify-between gap-4 ${
              feedback.type === 'ok'
                ? 'bg-emerald-950/30 border-emerald-800/60 text-emerald-300'
                : 'bg-red-950/30 border-red-800/60 text-red-300'
            }`}
          >
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{feedback.msg}</span>
            </div>
            <button
              type="button"
              onClick={() => setFeedback(null)}
              className="text-xs underline opacity-80 hover:opacity-100 cursor-pointer"
            >
              OK
            </button>
          </div>
        )}

        {/* Driver KPI Strip (Driver 50% Earnings Only - Strict RBAC) */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="bg-[#121826] border border-slate-800/90 rounded-xl p-4">
            <div className="text-xs text-slate-400">{t(lang, 'myTodayEarning')}</div>
            <div className="mt-1.5 font-mono text-xl sm:text-2xl font-bold text-emerald-400 tabular-nums">
              {formatINR(stats.today50)}
            </div>
          </div>
          <div className="bg-[#121826] border border-slate-800/90 rounded-xl p-4">
            <div className="text-xs text-slate-400">{t(lang, 'myMonthlyEarning')}</div>
            <div className="mt-1.5 font-mono text-xl sm:text-2xl font-bold text-slate-50 tabular-nums">
              {formatINR(stats.month50)}
            </div>
          </div>
          <div className="bg-[#121826] border border-slate-800/90 rounded-xl p-4">
            <div className="text-xs text-slate-400">{t(lang, 'myTotalEarnings')}</div>
            <div className="mt-1.5 font-mono text-xl sm:text-2xl font-bold text-slate-50 tabular-nums">
              {formatINR(stats.total50)}
            </div>
          </div>
          <div className="bg-[#121826] border border-slate-800/90 rounded-xl p-4">
            <div className="text-xs text-slate-400">
              {t(lang, 'myFuelLogged')} · {stats.tripsCount} {t(lang, 'myTripsCount')}
            </div>
            <div className="mt-1.5 font-mono text-xl sm:text-2xl font-bold text-amber-400 tabular-nums">
              {formatINR(stats.totalFuel)}
            </div>
          </div>
        </section>

        {activeTab === 'overview' && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Left: Daily Earning & Fuel Form */}
            <section className="lg:col-span-7 bg-[#121826] border border-slate-800/90 rounded-xl p-6">
              <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-800/80">
                <div>
                  <h2 className="font-display text-lg font-semibold text-slate-50">
                    {t(lang, 'logDailyTitle')}
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">{t(lang, 'formulaDriverNote')}</p>
                </div>
                <Fuel className="w-5 h-5 text-amber-400 shrink-0" />
              </div>

              <form onSubmit={handleSubmitTrip} className="mt-5 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      {t(lang, 'dateLabel')}
                    </label>
                    <input
                      type="date"
                      required
                      value={date}
                      onChange={(e) => setDate(e.target.value)}
                      className="w-full h-11 px-3 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono text-slate-100 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      {t(lang, 'grossEarningInput')}
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      required
                      value={grossEarning}
                      onChange={(e) => setGrossEarning(e.target.value)}
                      placeholder="4500"
                      className="w-full h-11 px-3 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono text-slate-100 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      {t(lang, 'fuelCostInput')}
                    </label>
                    <input
                      type="number"
                      min="0"
                      step="1"
                      required
                      value={fuelCost}
                      onChange={(e) => setFuelCost(e.target.value)}
                      placeholder="1100"
                      className="w-full h-11 px-3 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono text-slate-100 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    {t(lang, 'tripNotesLabel')}
                  </label>
                  <input
                    type="text"
                    value={tripSummary}
                    onChange={(e) => setTripSummary(e.target.value)}
                    placeholder={
                      lang === 'hi'
                        ? 'जैसे: एयरपोर्ट पिकअप और लोकल ट्रिप'
                        : 'e.g. Airport pickup & Pune round trip'
                    }
                    className="w-full h-11 px-3.5 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-slate-100 focus:outline-none focus:border-emerald-500"
                  />
                </div>

                {/* Live 50% Split Preview */}
                <div className="bg-[#0B0F17] border border-slate-800 rounded-lg p-4 grid grid-cols-2 gap-4">
                  <div>
                    <div className="text-xs text-slate-400">{t(lang, 'previewNet')}</div>
                    <div className="mt-1 font-mono text-base font-semibold text-slate-100 tabular-nums">
                      {formatINR(previewNet)}
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-slate-400">{t(lang, 'previewDriver50')}</div>
                    <div
                      className={`mt-1 font-mono text-base font-bold tabular-nums ${
                        previewDriver50 >= 0 ? 'text-emerald-400' : 'text-red-400'
                      }`}
                    >
                      {formatINR(previewDriver50)}
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={submittingTrip || !assignedVehicle}
                  className="w-full h-11 px-4 bg-emerald-500 hover:bg-emerald-400 text-[#0B0F17] font-semibold text-sm rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {submittingTrip ? '...' : t(lang, 'saveDailyEntry')}
                </button>
              </form>
            </section>

            {/* Right: Quick Road Expense + Assigned Vehicle Service Reminders */}
            <div className="lg:col-span-5 space-y-6">
              <section className="bg-[#121826] border border-slate-800/90 rounded-xl p-6">
                <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-800/80">
                  <h3 className="font-display text-base font-semibold text-slate-50">
                    {t(lang, 'logExpenseTitle')}
                  </h3>
                  <Wrench className="w-4 h-4 text-amber-400" />
                </div>

                <form onSubmit={handleSubmitExpense} className="mt-4 space-y-3.5">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setExpCategory('maintenance')}
                      className={`h-10 px-3 text-xs font-medium rounded-lg border cursor-pointer ${
                        expCategory === 'maintenance'
                          ? 'bg-amber-500/15 border-amber-500/60 text-amber-300'
                          : 'bg-[#0B0F17] border-slate-800 text-slate-400'
                      }`}
                    >
                      {t(lang, 'catMaintenance')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setExpCategory('service')}
                      className={`h-10 px-3 text-xs font-medium rounded-lg border cursor-pointer ${
                        expCategory === 'service'
                          ? 'bg-amber-500/15 border-amber-500/60 text-amber-300'
                          : 'bg-[#0B0F17] border-slate-800 text-slate-400'
                      }`}
                    >
                      {t(lang, 'catService')}
                    </button>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <input
                      type="number"
                      min="1"
                      required
                      value={expAmount}
                      onChange={(e) => setExpAmount(e.target.value)}
                      placeholder={t(lang, 'amountInput')}
                      className="h-10 px-3 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono text-slate-100 focus:outline-none focus:border-amber-500"
                    />
                    <input
                      type="text"
                      value={expNotes}
                      onChange={(e) => setExpNotes(e.target.value)}
                      placeholder={t(lang, 'notesLabel')}
                      className="h-10 px-3 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-slate-100 focus:outline-none focus:border-amber-500"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submittingExp || !assignedVehicle}
                    className="w-full h-10 px-4 bg-[#171F30] hover:bg-slate-800 border border-slate-700 text-slate-100 font-medium text-xs sm:text-sm rounded-lg transition-colors cursor-pointer"
                  >
                    {submittingExp ? '...' : t(lang, 'saveExpense')}
                  </button>
                </form>
              </section>

              <section className="bg-[#121826] border border-slate-800/90 rounded-xl p-5">
                <h3 className="font-display text-sm font-semibold text-slate-50">
                  {t(lang, 'upcomingServiceReminders')}
                </h3>
                <div className="mt-3 divide-y divide-slate-800/80">
                  {data.schedules.filter((s) => s.status === 'upcoming').length === 0 ? (
                    <p className="text-xs text-slate-500 py-3">{t(lang, 'noSchedulesYet')}</p>
                  ) : (
                    data.schedules
                      .filter((s) => s.status === 'upcoming')
                      .map((sch) => {
                        const isOverdue = sch.dueDate < today;
                        return (
                          <div key={sch.id} className="py-2.5 flex items-center justify-between gap-3">
                            <div>
                              <div className="text-xs font-medium text-slate-200">{sch.title}</div>
                              <div className="text-[11px] font-mono text-slate-400">
                                {formatDisplayDate(sch.dueDate)}
                                {sch.dueOdometerKm ? ` · ${sch.dueOdometerKm.toLocaleString('en-IN')} km` : ''}
                              </div>
                            </div>
                            <span
                              className={`text-xs font-medium ${
                                isOverdue ? 'text-red-400' : 'text-amber-400'
                              }`}
                            >
                              {isOverdue ? t(lang, 'overdue') : t(lang, 'upcoming')}
                            </span>
                          </div>
                        );
                      })
                  )}
                </div>
              </section>
            </div>
          </div>
        )}

        {/* Live GPS View (Always accessible on GPS tab or compact below overview) */}
        {(activeTab === 'gps' || activeTab === 'overview') && assignedVehicle && (
          <LiveFleetMap
            lang={lang}
            vehicles={data.vehicles}
            drivers={data.drivers}
            selectedVehicleId={assignedVehicle.id}
            driverControls={{
              isStreamingGps,
              onToggleGpsStream: handleToggleGpsStream,
              onSendManualCheckin: handleManualCheckpoint,
              gpsError,
            }}
          />
        )}

        {/* Driver Personal Trip Ledger */}
        {(activeTab === 'ledger' || activeTab === 'overview') && (
          <section className="bg-[#121826] border border-slate-800/90 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-800/80 flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-50">
                {t(lang, 'recentTrips')}
              </h3>
              <span className="text-xs font-mono text-slate-400 tabular-nums">
                {data.entries.length}
              </span>
            </div>
            {data.entries.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">{t(lang, 'noTripsYet')}</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800/80 text-[11px] font-medium text-slate-400">
                      <th className="py-3 px-4">{t(lang, 'dateLabel')}</th>
                      <th className="py-3 px-4">{t(lang, 'tripNotesLabel')}</th>
                      <th className="py-3 px-4 text-right">{t(lang, 'grossEarning')}</th>
                      <th className="py-3 px-4 text-right">{t(lang, 'fuelCost')}</th>
                      <th className="py-3 px-4 text-right">{t(lang, 'netAfterFuel')}</th>
                      <th className="py-3 px-4 text-right">{t(lang, 'driverShare50')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/70 text-xs sm:text-sm">
                    {data.entries.map((entry: TripEntry) => (
                      <tr key={entry.id} className="hover:bg-[#171F30]/60 transition-colors">
                        <td className="py-3 px-4 font-mono text-slate-300 whitespace-nowrap">
                          {formatDisplayDate(entry.date)}
                        </td>
                        <td className="py-3 px-4 text-slate-200">{entry.tripSummary}</td>
                        <td className="py-3 px-4 text-right font-mono text-slate-200 tabular-nums">
                          {formatINR(entry.grossEarning)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-red-400 tabular-nums">
                          {formatINR(entry.fuelCost)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono text-slate-300 tabular-nums">
                          {formatINR(entry.netAmount)}
                        </td>
                        <td className="py-3 px-4 text-right font-mono font-semibold text-emerald-400 tabular-nums">
                          {formatINR(entry.driverShare)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
};
