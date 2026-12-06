import React, { useMemo, useState } from 'react';
import {
  Bell,
  CalendarClock,
  CheckCircle2,
  Fingerprint,
  Languages,
  LogOut,
  Plus,
  Truck,
  X,
} from 'lucide-react';
import { t } from '../i18n/translations';
import type {
  AppNotification,
  AuthUser,
  DriverPublic,
  ExpenseCategory,
  FleetDashboardPayload,
  Language,
  MaintenanceSchedule,
  TripEntry,
  Vehicle,
  VehicleExpense,
} from '../shared/types';
import {
  calculateFinancialSummary,
  currentMonthPrefix,
  currentYearPrefix,
  formatDisplayDate,
  formatINR,
  formatShortTime,
  isWebAuthnSupported,
  registerBiometricPasskey,
  todayIsoDate,
} from '../utils/formatters';
import { InsightsCharts } from './InsightsCharts';
import { LiveFleetMap } from './LiveFleetMap';
import { PWAInstallButton } from './PWAInstallButton';

interface OwnerDashboardProps {
  lang: Language;
  onToggleLang: () => void;
  token: string;
  user: AuthUser;
  data: FleetDashboardPayload;
  wsConnected: boolean;
  pushEnabled: boolean;
  onRequestBrowserPush: () => Promise<void>;
  onSignOut: () => void;
  onRefresh: () => Promise<void>;
  onUserBiometricEnabled: () => void;
}

type OwnerNavTab = 'overview' | 'map' | 'insights' | 'fleet';
type PeriodFilter = 'today' | 'month' | 'annual';

export const OwnerDashboard: React.FC<OwnerDashboardProps> = ({
  lang,
  onToggleLang,
  token,
  user,
  data,
  wsConnected,
  pushEnabled,
  onRequestBrowserPush,
  onSignOut,
  onRefresh,
  onUserBiometricEnabled,
}) => {
  const [activeTab, setActiveTab] = useState<OwnerNavTab>('overview');
  const [period, setPeriod] = useState<PeriodFilter>('month');
  const [vehicleFilter, setVehicleFilter] = useState<string>('all');
  const [selectedMapVehicleId, setSelectedMapVehicleId] = useState<string | undefined>(
    data.vehicles[0]?.id
  );

  // Drawers & Modals
  const [showNotifDrawer, setShowNotifDrawer] = useState(false);
  const [showEntryModal, setShowEntryModal] = useState(false);
  const [entryModalType, setEntryModalType] = useState<'trip' | 'expense'>('trip');
  const [showAddVehicleModal, setShowAddVehicleModal] = useState(false);
  const [scheduleModalVehicleId, setScheduleModalVehicleId] = useState<string | null>(null);
  const [completeScheduleTarget, setCompleteScheduleTarget] = useState<MaintenanceSchedule | null>(
    null
  );
  const [completeActualAmount, setCompleteActualAmount] = useState('');

  // Form states: Trip / Fuel
  const [formVehicleId, setFormVehicleId] = useState(data.vehicles[0]?.id || '');
  const [formDate, setFormDate] = useState(todayIsoDate());
  const [formGross, setFormGross] = useState('');
  const [formFuel, setFormFuel] = useState('');
  const [formTripNotes, setFormTripNotes] = useState('');

  // Form states: Expense
  const [expCategory, setExpCategory] = useState<ExpenseCategory>('service');
  const [expAmount, setExpAmount] = useState('');
  const [expNotes, setExpNotes] = useState('');

  // Form states: Add Vehicle + Optional New Driver
  const [vehName, setVehName] = useState('');
  const [vehReg, setVehReg] = useState('');
  const [vehModel, setVehModel] = useState('');
  const [vehOdometer, setVehOdometer] = useState('');
  const [driverMode, setDriverMode] = useState<'existing' | 'new'>('new');
  const [existingDriverId, setExistingDriverId] = useState('');
  const [newDrvName, setNewDrvName] = useState('');
  const [newDrvCode, setNewDrvCode] = useState('DRV-103');
  const [newDrvPhone, setNewDrvPhone] = useState('');
  const [newDrvPin, setNewDrvPin] = useState('');

  // Form states: Maintenance Schedule
  const [schTitle, setSchTitle] = useState('');
  const [schCategory, setSchCategory] = useState<ExpenseCategory>('service');
  const [schDueDate, setSchDueDate] = useState(todayIsoDate());
  const [schOdo, setSchOdo] = useState('');
  const [schEstCost, setSchEstCost] = useState('');
  const [schNotes, setSchNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  const vehicleLookup = useMemo(() => {
    const map = new Map<string, Vehicle>();
    for (const v of data.vehicles) map.set(v.id, v);
    return map;
  }, [data.vehicles]);

  const driverLookup = useMemo(() => {
    const map = new Map<string, DriverPublic>();
    for (const d of data.drivers) map.set(d.id, d);
    return map;
  }, [data.drivers]);

  const today = todayIsoDate();
  const monthPrefix = currentMonthPrefix();
  const yearPrefix = currentYearPrefix();

  const filteredEntries = useMemo(() => {
    return data.entries.filter((e) => {
      if (vehicleFilter !== 'all' && e.vehicleId !== vehicleFilter) return false;
      if (period === 'today') return e.date === today;
      if (period === 'month') return e.date.startsWith(monthPrefix);
      return e.date.startsWith(yearPrefix);
    });
  }, [data.entries, vehicleFilter, period, today, monthPrefix, yearPrefix]);

  const filteredExpenses = useMemo(() => {
    return data.expenses.filter((ex) => {
      if (vehicleFilter !== 'all' && ex.vehicleId !== vehicleFilter) return false;
      if (period === 'today') return ex.date === today;
      if (period === 'month') return ex.date.startsWith(monthPrefix);
      return ex.date.startsWith(yearPrefix);
    });
  }, [data.expenses, vehicleFilter, period, today, monthPrefix, yearPrefix]);

  const annualEntries = useMemo(() => {
    return data.entries.filter((e) => {
      if (vehicleFilter !== 'all' && e.vehicleId !== vehicleFilter) return false;
      return e.date.startsWith(yearPrefix);
    });
  }, [data.entries, vehicleFilter, yearPrefix]);

  const annualExpenses = useMemo(() => {
    return data.expenses.filter((ex) => {
      if (vehicleFilter !== 'all' && ex.vehicleId !== vehicleFilter) return false;
      return ex.date.startsWith(yearPrefix);
    });
  }, [data.expenses, vehicleFilter, yearPrefix]);

  const periodSummary = useMemo(
    () => calculateFinancialSummary(filteredEntries, filteredExpenses),
    [filteredEntries, filteredExpenses]
  );

  const annualSummary = useMemo(
    () => calculateFinancialSummary(annualEntries, annualExpenses),
    [annualEntries, annualExpenses]
  );

  const unreadCount = useMemo(
    () => data.notifications.filter((n) => !n.readByOwner).length,
    [data.notifications]
  );

  const previewNet = (Number(formGross) || 0) - (Number(formFuel) || 0);
  const previewHalf = Math.round(previewNet * 0.5 * 100) / 100;

  const handleOpenNotifDrawer = async () => {
    setShowNotifDrawer(true);
    if (unreadCount > 0) {
      await fetch('/api/notifications/read-all', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
      });
      await onRefresh();
    }
  };

  const handleSubmitEntryOrExpense = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      if (entryModalType === 'trip') {
        const res = await fetch('/api/entries', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            vehicleId: formVehicleId,
            date: formDate,
            grossEarning: Number(formGross),
            fuelCost: Number(formFuel || 0),
            tripSummary: formTripNotes.trim(),
          }),
        });
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || 'Failed to save daily entry');
        setFormGross('');
        setFormFuel('');
        setFormTripNotes('');
      } else {
        const res = await fetch('/api/expenses', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            vehicleId: formVehicleId,
            category: expCategory,
            amount: Number(expAmount),
            date: formDate,
            notes: expNotes.trim(),
          }),
        });
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || 'Failed to save expense');
        setExpAmount('');
        setExpNotes('');
      }
      setShowEntryModal(false);
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Save failed',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddVehicle = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/vehicles', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          name: vehName.trim(),
          registrationNumber: vehReg.trim(),
          model: vehModel.trim(),
          odometerKm: Number(vehOdometer || 0),
          driverMode,
          existingDriverId: driverMode === 'existing' ? existingDriverId : undefined,
          newDriverName: driverMode === 'new' ? newDrvName.trim() : undefined,
          newDriverCode: driverMode === 'new' ? newDrvCode.trim() : undefined,
          newDriverPhone: driverMode === 'new' ? newDrvPhone.trim() : undefined,
          newDriverPin: driverMode === 'new' ? newDrvPin.trim() : undefined,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Could not add vehicle');

      setVehName('');
      setVehReg('');
      setVehModel('');
      setVehOdometer('');
      setNewDrvName('');
      setNewDrvPhone('');
      setNewDrvPin('');
      setShowAddVehicleModal(false);
      setFeedback({
        type: 'ok',
        msg: lang === 'hi' ? 'नई गाड़ी फ्लीट में जोड़ दी गई।' : 'New vehicle added to your fleet.',
      });
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Could not add vehicle',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!scheduleModalVehicleId) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/schedules', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          vehicleId: scheduleModalVehicleId,
          title: schTitle.trim(),
          category: schCategory,
          dueDate: schDueDate,
          dueOdometerKm: schOdo ? Number(schOdo) : null,
          estimatedCost: Number(schEstCost || 0),
          notes: schNotes.trim(),
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Could not add schedule');
      setScheduleModalVehicleId(null);
      setSchTitle('');
      setSchOdo('');
      setSchEstCost('');
      setSchNotes('');
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Failed to create schedule',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleCompleteSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!completeScheduleTarget) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/schedules/${completeScheduleTarget.id}/complete`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          actualAmount: Number(completeActualAmount || 0),
          date: todayIsoDate(),
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Could not complete schedule');
      setCompleteScheduleTarget(null);
      setCompleteActualAmount('');
      await onRefresh();
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Failed to update schedule',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleEnableBiometrics = async () => {
    try {
      await registerBiometricPasskey(token);
      onUserBiometricEnabled();
      setFeedback({
        type: 'ok',
        msg:
          lang === 'hi'
            ? 'बायोमेट्रिक लॉगिन इस डिवाइस पर सक्रिय हो गया।'
            : 'Biometric quick unlock registered for this device.',
      });
    } catch (err) {
      setFeedback({
        type: 'err',
        msg: err instanceof Error ? err.message : 'Biometric registration failed',
      });
    }
  };

  const categoryLabel = (cat: ExpenseCategory) => {
    if (cat === 'service') return t(lang, 'catService');
    if (cat === 'maintenance') return t(lang, 'catMaintenance');
    if (cat === 'insurance') return t(lang, 'catInsurance');
    return t(lang, 'catPuc');
  };

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100">
      {/* Strict 3-Zone Top Header */}
      <header className="border-b border-slate-800/80 bg-[#0B0F17]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-8">
          <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
            <Truck className="w-5 h-5 text-amber-500" />
            <span className="font-display text-lg font-bold tracking-tight text-slate-50">
              {t(lang, 'brand')}
            </span>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
            {(
              [
                ['overview', t(lang, 'navOverview')],
                ['map', t(lang, 'navLiveMap')],
                ['insights', t(lang, 'navInsights')],
                ['fleet', t(lang, 'navFleet')],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setActiveTab(key)}
                className={`whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                  activeTab === key
                    ? 'text-amber-400 underline underline-offset-8'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {label}
              </button>
            ))}
          </nav>

          <button
            type="button"
            onClick={() => {
              setFormVehicleId(data.vehicles[0]?.id || '');
              setShowEntryModal(true);
            }}
            className="h-9 px-4 bg-amber-500 hover:bg-amber-400 text-[#0B0F17] text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>{t(lang, 'addEntryCta')}</span>
          </button>
        </div>
      </header>

      {/* Workspace Toolbar */}
      <div className="border-b border-slate-800/60 bg-[#121826]/60">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-slate-300">
            <span className="font-semibold text-slate-100">{user.name}</span>
            <span aria-hidden="true" className="text-slate-600">·</span>
            <span className="text-slate-400">
              {data.vehicles.length} {lang === 'hi' ? 'गाड़ियां' : 'Vehicles'}
            </span>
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

          <div className="flex flex-wrap items-center gap-2">
            {/* Mobile Tabs */}
            <div className="flex md:hidden items-center gap-1 mr-1">
              {(
                [
                  ['overview', t(lang, 'navOverview')],
                  ['map', t(lang, 'navLiveMap')],
                  ['insights', 'Ledger'],
                  ['fleet', 'Fleet'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setActiveTab(key)}
                  className={`px-2 py-1 text-xs rounded cursor-pointer ${
                    activeTab === key ? 'bg-amber-500/20 text-amber-300' : 'text-slate-400'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={handleOpenNotifDrawer}
              className="h-8 px-3 text-xs font-medium bg-[#0B0F17] border border-slate-800 hover:border-slate-700 text-slate-200 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Bell className={`w-3.5 h-3.5 ${unreadCount > 0 ? 'text-amber-400' : 'text-slate-400'}`} />
              <span>{t(lang, 'notifications')}</span>
              {unreadCount > 0 && (
                <span className="font-mono text-amber-400 font-semibold">({unreadCount})</span>
              )}
            </button>

            <button
              type="button"
              onClick={onRequestBrowserPush}
              className={`h-8 px-3 text-xs font-medium border rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer ${
                pushEnabled
                  ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-300'
                  : 'bg-[#0B0F17] border-slate-800 text-slate-300 hover:border-slate-700'
              }`}
            >
              <span>{pushEnabled ? t(lang, 'pushEnabled') : t(lang, 'enablePushAlerts')}</span>
            </button>

            {isWebAuthnSupported() && (
              <button
                type="button"
                onClick={handleEnableBiometrics}
                className="h-8 px-3 text-xs font-medium bg-[#0B0F17] border border-slate-800 hover:border-slate-700 text-slate-200 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Fingerprint
                  className={`w-3.5 h-3.5 ${user.hasBiometric ? 'text-amber-400' : 'text-slate-400'}`}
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
      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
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

        {/* Filter Bar (Overview & Insights) */}
        {(activeTab === 'overview' || activeTab === 'insights') && (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="inline-flex items-center p-1 bg-[#121826] border border-slate-800 rounded-lg">
              {(
                [
                  ['today', t(lang, 'periodToday')],
                  ['month', t(lang, 'periodMonth')],
                  ['annual', t(lang, 'periodAnnual')],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setPeriod(key)}
                  className={`h-8 px-3.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    period === key
                      ? 'bg-amber-500 text-[#0B0F17] font-semibold'
                      : 'text-slate-300 hover:text-white'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-3">
              <select
                value={vehicleFilter}
                onChange={(e) => setVehicleFilter(e.target.value)}
                className="h-10 px-3 bg-[#121826] border border-slate-800 rounded-lg text-xs sm:text-sm text-slate-200 focus:outline-none focus:border-amber-500"
              >
                <option value="all">{t(lang, 'allVehicles')}</option>
                {data.vehicles.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name} ({v.registrationNumber})
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {/* KPI Strip */}
        {(activeTab === 'overview' || activeTab === 'insights') && (
          <section className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
            <div className="bg-[#121826] border border-slate-800/90 rounded-xl p-4">
              <div className="text-xs text-slate-400">{t(lang, 'grossEarning')}</div>
              <div className="mt-1.5 font-mono text-xl font-bold text-slate-50 tabular-nums">
                {formatINR(periodSummary.grossEarning)}
              </div>
            </div>
            <div className="bg-[#121826] border border-slate-800/90 rounded-xl p-4">
              <div className="text-xs text-slate-400">{t(lang, 'fuelCost')}</div>
              <div className="mt-1.5 font-mono text-xl font-bold text-red-400 tabular-nums">
                {formatINR(periodSummary.fuelCost)}
              </div>
            </div>
            <div className="bg-[#121826] border border-slate-800/90 rounded-xl p-4">
              <div className="text-xs text-slate-400">{t(lang, 'driverShare50')}</div>
              <div className="mt-1.5 font-mono text-xl font-bold text-emerald-400 tabular-nums">
                {formatINR(periodSummary.driverShare50)}
              </div>
            </div>
            <div className="bg-[#121826] border border-slate-800/90 rounded-xl p-4">
              <div className="text-xs text-slate-400">{t(lang, 'ownerFinalProfit')}</div>
              <div className="mt-1.5 font-mono text-xl font-bold text-amber-400 tabular-nums">
                {formatINR(periodSummary.ownerFinalProfit)}
              </div>
              <div className="mt-1 text-[11px] font-mono text-slate-500 tabular-nums">
                −{formatINR(periodSummary.serviceAndMaint)} {t(lang, 'serviceAndMaint')}
              </div>
            </div>
            <div className="col-span-2 md:col-span-1 bg-[#121826] border border-slate-800/90 rounded-xl p-4">
              <div className="text-xs text-slate-400">{t(lang, 'finalAnnualEarning')}</div>
              <div className="mt-1.5 font-mono text-xl font-bold text-slate-50 tabular-nums">
                {formatINR(annualSummary.finalAnnualEarning)}
              </div>
              <div className="mt-1 text-[11px] font-mono text-slate-500 tabular-nums">
                −{formatINR(annualSummary.insuranceCost + annualSummary.pucCost)} Ins+PUC
              </div>
            </div>
          </section>
        )}

        {/* Overview Tab */}
        {activeTab === 'overview' && (
          <>
            <InsightsCharts
              lang={lang}
              entries={filteredEntries}
              expenses={filteredExpenses}
              summary={periodSummary}
              annualSummary={annualSummary}
            />
            <LiveFleetMap
              lang={lang}
              vehicles={data.vehicles}
              drivers={data.drivers}
              selectedVehicleId={selectedMapVehicleId}
              onSelectVehicle={setSelectedMapVehicleId}
            />
          </>
        )}

        {/* Dedicated Map Tab */}
        {activeTab === 'map' && (
          <LiveFleetMap
            lang={lang}
            vehicles={data.vehicles}
            drivers={data.drivers}
            selectedVehicleId={selectedMapVehicleId}
            onSelectVehicle={setSelectedMapVehicleId}
          />
        )}

        {/* Dedicated Insights & Ledgers */}
        {(activeTab === 'insights' || activeTab === 'overview') && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            {/* Trips & Fuel Ledger */}
            <section className="lg:col-span-7 bg-[#121826] border border-slate-800/90 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-800/80 flex items-center justify-between">
                <h3 className="font-display text-base font-semibold text-slate-50">
                  {t(lang, 'recentTrips')}
                </h3>
                <span className="text-xs font-mono text-slate-400 tabular-nums">
                  {filteredEntries.length}
                </span>
              </div>
              {filteredEntries.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">{t(lang, 'noTripsYet')}</div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-800/80 text-[11px] font-medium text-slate-400">
                        <th className="py-3 px-4">{t(lang, 'dateLabel')}</th>
                        <th className="py-3 px-4">{t(lang, 'vehicleLabel')}</th>
                        <th className="py-3 px-4 text-right">{t(lang, 'grossEarning')}</th>
                        <th className="py-3 px-4 text-right">{t(lang, 'fuelCost')}</th>
                        <th className="py-3 px-4 text-right">{t(lang, 'driverShare50')}</th>
                        <th className="py-3 px-4 text-right">{t(lang, 'ownerShare50')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800/70 text-xs">
                      {filteredEntries.map((entry: TripEntry) => {
                        const veh = vehicleLookup.get(entry.vehicleId);
                        const drv = driverLookup.get(entry.driverId);
                        return (
                          <tr key={entry.id} className="hover:bg-[#171F30]/60 transition-colors">
                            <td className="py-3 px-4 font-mono text-slate-300 whitespace-nowrap">
                              {formatDisplayDate(entry.date)}
                            </td>
                            <td className="py-3 px-4">
                              <div className="font-medium text-slate-100">
                                {veh?.name || entry.vehicleId}
                              </div>
                              <div className="text-[11px] text-slate-400">
                                {drv?.name || entry.loggedByName} · {entry.tripSummary}
                              </div>
                            </td>
                            <td className="py-3 px-4 text-right font-mono text-slate-200 tabular-nums">
                              {formatINR(entry.grossEarning)}
                            </td>
                            <td className="py-3 px-4 text-right font-mono text-red-400 tabular-nums">
                              {formatINR(entry.fuelCost)}
                            </td>
                            <td className="py-3 px-4 text-right font-mono text-emerald-400 tabular-nums">
                              {formatINR(entry.driverShare)}
                            </td>
                            <td className="py-3 px-4 text-right font-mono font-semibold text-amber-400 tabular-nums">
                              {formatINR(entry.ownerGrossShare)}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Vehicle Expenses Ledger (Service, Maintenance, Insurance, PUC) */}
            <section className="lg:col-span-5 bg-[#121826] border border-slate-800/90 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-800/80 flex items-center justify-between">
                <h3 className="font-display text-base font-semibold text-slate-50">
                  {t(lang, 'recentExpenses')}
                </h3>
                <span className="text-xs font-mono text-slate-400 tabular-nums">
                  {filteredExpenses.length}
                </span>
              </div>
              {filteredExpenses.length === 0 ? (
                <div className="p-8 text-center text-sm text-slate-500">
                  {t(lang, 'noExpensesYet')}
                </div>
              ) : (
                <div className="divide-y divide-slate-800/70 max-h-[440px] overflow-y-auto">
                  {filteredExpenses.map((ex: VehicleExpense) => {
                    const veh = vehicleLookup.get(ex.vehicleId);
                    return (
                      <div key={ex.id} className="px-4 py-3.5 flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-slate-100">
                            {categoryLabel(ex.category)} · {veh?.name || ex.vehicleId}
                          </div>
                          <div className="text-xs text-slate-400 mt-0.5 truncate">{ex.notes}</div>
                          <div className="text-[11px] font-mono text-slate-500 mt-1">
                            {formatDisplayDate(ex.date)} · {ex.loggedByName}
                          </div>
                        </div>
                        <div className="font-mono text-sm font-semibold text-red-400 tabular-nums shrink-0">
                          −{formatINR(ex.amount)}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        )}

        {/* Fleet & Per-Vehicle Maintenance Schedules Tab */}
        {activeTab === 'fleet' && (
          <section className="space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-xl font-semibold text-slate-50">
                  {t(lang, 'navFleet')}
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  {lang === 'hi'
                    ? 'हर गाड़ी का अलग सर्विस, मेंटेनेंस, बीमा और PUC शेड्यूल प्रबंधित करें।'
                    : 'Manage individual vehicles, assigned drivers, and per-vehicle service/PUC schedules.'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddVehicleModal(true)}
                className="h-10 px-4 bg-amber-500 hover:bg-amber-400 text-[#0B0F17] text-xs sm:text-sm font-semibold rounded-lg inline-flex items-center gap-2 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>{t(lang, 'addVehicleTitle')}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {data.vehicles.map((veh) => {
                const drv = veh.assignedDriverId ? driverLookup.get(veh.assignedDriverId) : null;
                const vehEntries = data.entries.filter((e) => e.vehicleId === veh.id);
                const vehExpenses = data.expenses.filter((ex) => ex.vehicleId === veh.id);
                const vehFin = calculateFinancialSummary(vehEntries, vehExpenses);
                const vehSchedules = data.schedules.filter((s) => s.vehicleId === veh.id);

                return (
                  <div
                    key={veh.id}
                    className="bg-[#121826] border border-slate-800/90 rounded-xl p-6 space-y-5"
                  >
                    <div className="flex items-start justify-between gap-4 pb-4 border-b border-slate-800/80">
                      <div>
                        <div className="text-xs font-mono text-amber-400">
                          {veh.registrationNumber}
                        </div>
                        <h3 className="font-display text-lg font-semibold text-slate-50 mt-0.5">
                          {veh.name}
                        </h3>
                        <div className="text-xs text-slate-400 mt-1">
                          {veh.model} · {t(lang, 'odometerLabel')}:{' '}
                          <span className="font-mono text-slate-300">
                            {veh.odometerKm.toLocaleString('en-IN')} km
                          </span>
                        </div>
                      </div>
                      <div className="text-right text-xs">
                        <div className="text-slate-400">{t(lang, 'assignedDriver')}</div>
                        <div className="font-medium text-slate-100 mt-0.5">
                          {drv ? `${drv.name} (${drv.driverCode})` : t(lang, 'unassigned')}
                        </div>
                      </div>
                    </div>

                    {/* Per-Car Profit Summary Row */}
                    <div className="grid grid-cols-3 gap-3 text-xs">
                      <div>
                        <div className="text-slate-400">{t(lang, 'grossEarning')}</div>
                        <div className="font-mono text-sm font-semibold text-slate-100 mt-0.5 tabular-nums">
                          {formatINR(vehFin.grossEarning)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">{t(lang, 'serviceAndMaint')}</div>
                        <div className="font-mono text-sm font-semibold text-red-400 mt-0.5 tabular-nums">
                          {formatINR(vehFin.serviceAndMaint)}
                        </div>
                      </div>
                      <div>
                        <div className="text-slate-400">{t(lang, 'ownerFinalProfit')}</div>
                        <div className="font-mono text-sm font-semibold text-emerald-400 mt-0.5 tabular-nums">
                          {formatINR(vehFin.ownerFinalProfit)}
                        </div>
                      </div>
                    </div>

                    {/* Individual Maintenance Schedules */}
                    <div className="pt-4 border-t border-slate-800/80">
                      <div className="flex items-center justify-between mb-3">
                        <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
                          <CalendarClock className="w-4 h-4 text-amber-400" />
                          <span>
                            {lang === 'hi' ? 'मेंटेनेंस शेड्यूल' : 'Maintenance & Compliance Schedule'}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setScheduleModalVehicleId(veh.id)}
                          className="text-xs font-medium text-amber-400 hover:text-amber-300 cursor-pointer"
                        >
                          + {t(lang, 'addScheduleTitle')}
                        </button>
                      </div>

                      {vehSchedules.length === 0 ? (
                        <p className="text-xs text-slate-500 py-2">{t(lang, 'noSchedulesYet')}</p>
                      ) : (
                        <div className="divide-y divide-slate-800/70">
                          {vehSchedules.map((sch) => {
                            const isOverdue = sch.status === 'upcoming' && sch.dueDate < today;
                            return (
                              <div
                                key={sch.id}
                                className="py-2.5 flex items-center justify-between gap-3 text-xs"
                              >
                                <div className="min-w-0">
                                  <div className="font-medium text-slate-100">
                                    {sch.title} ·{' '}
                                    <span className="text-slate-400">
                                      {categoryLabel(sch.category)}
                                    </span>
                                  </div>
                                  <div className="font-mono text-[11px] text-slate-400 mt-0.5">
                                    {formatDisplayDate(sch.dueDate)}
                                    {sch.dueOdometerKm
                                      ? ` · ${sch.dueOdometerKm.toLocaleString('en-IN')} km`
                                      : ''}
                                    {sch.estimatedCost > 0
                                      ? ` · Est. ${formatINR(sch.estimatedCost)}`
                                      : ''}
                                  </div>
                                </div>

                                {sch.status === 'completed' ? (
                                  <span className="text-emerald-400 font-medium shrink-0">
                                    {t(lang, 'completed')}
                                  </span>
                                ) : (
                                  <div className="flex items-center gap-3 shrink-0">
                                    <span
                                      className={`font-medium ${
                                        isOverdue ? 'text-red-400' : 'text-amber-400'
                                      }`}
                                    >
                                      {isOverdue ? t(lang, 'overdue') : t(lang, 'upcoming')}
                                    </span>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setCompleteScheduleTarget(sch);
                                        setCompleteActualAmount(String(sch.estimatedCost || ''));
                                      }}
                                      className="px-2.5 py-1 bg-[#0B0F17] border border-slate-700 hover:border-emerald-500 text-slate-200 rounded text-[11px] cursor-pointer"
                                    >
                                      {t(lang, 'markComplete')}
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </main>

      {/* Notification Inbox Drawer */}
      {showNotifDrawer && (
        <div className="fixed inset-0 z-50 bg-black/60 flex justify-end">
          <div className="w-full max-w-md bg-[#121826] border-l border-slate-800 h-full flex flex-col">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-amber-400" />
                <h3 className="font-display text-base font-semibold text-slate-50">
                  {t(lang, 'notifications')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowNotifDrawer(false)}
                className="p-1.5 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto divide-y divide-slate-800/80">
              {data.notifications.length === 0 ? (
                <div className="p-8 text-center text-xs text-slate-400">
                  {t(lang, 'noNotifications')}
                </div>
              ) : (
                data.notifications.map((n: AppNotification) => (
                  <div key={n.id} className="p-4 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-amber-400">
                        {lang === 'hi' ? n.titleHi : n.titleEn}
                      </span>
                      <span className="text-[11px] font-mono text-slate-500">
                        {formatShortTime(n.createdAt)}
                      </span>
                    </div>
                    <p className="text-xs text-slate-200 leading-relaxed">
                      {lang === 'hi' ? n.messageHi : n.messageEn}
                    </p>
                    <div className="text-[11px] text-slate-500">{n.vehicleName}</div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Log Daily Earning/Fuel OR Vehicle Expense Modal */}
      {showEntryModal && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-[#121826] border border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-50">
                {entryModalType === 'trip' ? t(lang, 'logDailyTitle') : t(lang, 'logExpenseTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setShowEntryModal(false)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitEntryOrExpense} className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-1 p-1 bg-[#0B0F17] border border-slate-800 rounded-lg">
                <button
                  type="button"
                  onClick={() => setEntryModalType('trip')}
                  className={`h-9 text-xs font-medium rounded cursor-pointer ${
                    entryModalType === 'trip'
                      ? 'bg-[#171F30] text-emerald-400 border border-slate-700'
                      : 'text-slate-400'
                  }`}
                >
                  {t(lang, 'logDailyTitle')}
                </button>
                <button
                  type="button"
                  onClick={() => setEntryModalType('expense')}
                  className={`h-9 text-xs font-medium rounded cursor-pointer ${
                    entryModalType === 'expense'
                      ? 'bg-[#171F30] text-amber-400 border border-slate-700'
                      : 'text-slate-400'
                  }`}
                >
                  {t(lang, 'logExpenseTitle')}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    {t(lang, 'vehicleLabel')}
                  </label>
                  <select
                    required
                    value={formVehicleId}
                    onChange={(e) => setFormVehicleId(e.target.value)}
                    className="w-full h-10 px-3 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-slate-100"
                  >
                    {data.vehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.name} ({v.registrationNumber})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    {t(lang, 'dateLabel')}
                  </label>
                  <input
                    type="date"
                    required
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                    className="w-full h-10 px-3 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono text-slate-100"
                  />
                </div>
              </div>

              {entryModalType === 'trip' ? (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-slate-300 mb-1">
                        {t(lang, 'grossEarningInput')}
                      </label>
                      <input
                        type="number"
                        min="0"
                        required
                        value={formGross}
                        onChange={(e) => setFormGross(e.target.value)}
                        className="w-full h-10 px-3 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-300 mb-1">
                        {t(lang, 'fuelCostInput')}
                      </label>
                      <input
                        type="number"
                        min="0"
                        required
                        value={formFuel}
                        onChange={(e) => setFormFuel(e.target.value)}
                        className="w-full h-10 px-3 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono text-slate-100"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">
                      {t(lang, 'tripNotesLabel')}
                    </label>
                    <input
                      type="text"
                      value={formTripNotes}
                      onChange={(e) => setFormTripNotes(e.target.value)}
                      className="w-full h-10 px-3 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-slate-100"
                    />
                  </div>
                  <div className="bg-[#0B0F17] border border-slate-800 rounded-lg p-3 grid grid-cols-3 gap-2 text-xs">
                    <div>
                      <span className="text-slate-400 block">{t(lang, 'previewNet')}</span>
                      <span className="font-mono font-semibold text-slate-100">
                        {formatINR(previewNet)}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">{t(lang, 'driverShare50')}</span>
                      <span className="font-mono font-semibold text-emerald-400">
                        {formatINR(previewHalf)}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">{t(lang, 'ownerShare50')}</span>
                      <span className="font-mono font-semibold text-amber-400">
                        {formatINR(previewHalf)}
                      </span>
                    </div>
                  </div>
                </>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-slate-300 mb-1">
                        {t(lang, 'expenseCategoryLabel')}
                      </label>
                      <select
                        value={expCategory}
                        onChange={(e) => setExpCategory(e.target.value as ExpenseCategory)}
                        className="w-full h-10 px-3 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-slate-100"
                      >
                        <option value="service">{t(lang, 'catService')}</option>
                        <option value="maintenance">{t(lang, 'catMaintenance')}</option>
                        <option value="insurance">{t(lang, 'catInsurance')}</option>
                        <option value="puc">{t(lang, 'catPuc')}</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-xs text-slate-300 mb-1">
                        {t(lang, 'amountInput')}
                      </label>
                      <input
                        type="number"
                        min="1"
                        required
                        value={expAmount}
                        onChange={(e) => setExpAmount(e.target.value)}
                        className="w-full h-10 px-3 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono text-slate-100"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">
                      {t(lang, 'notesLabel')}
                    </label>
                    <input
                      type="text"
                      value={expNotes}
                      onChange={(e) => setExpNotes(e.target.value)}
                      className="w-full h-10 px-3 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-slate-100"
                    />
                  </div>
                </>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowEntryModal(false)}
                  className="h-10 px-4 bg-[#0B0F17] border border-slate-800 text-slate-300 text-xs font-medium rounded-lg cursor-pointer"
                >
                  {t(lang, 'cancel')}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="h-10 px-4 bg-amber-500 hover:bg-amber-400 text-[#0B0F17] text-xs font-semibold rounded-lg cursor-pointer"
                >
                  {submitting
                    ? '...'
                    : entryModalType === 'trip'
                      ? t(lang, 'saveDailyEntry')
                      : t(lang, 'saveExpense')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add New Vehicle Modal */}
      {showAddVehicleModal && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-lg bg-[#121826] border border-slate-800 rounded-xl overflow-hidden max-h-[90vh] overflow-y-auto">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-50">
                {t(lang, 'addVehicleTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setShowAddVehicleModal(false)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleAddVehicle} className="p-5 space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    {t(lang, 'vehicleName')}
                  </label>
                  <input
                    type="text"
                    required
                    value={vehName}
                    onChange={(e) => setVehName(e.target.value)}
                    placeholder="Ertiga Tour M"
                    className="w-full h-10 px-3 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    {t(lang, 'regNumber')}
                  </label>
                  <input
                    type="text"
                    required
                    value={vehReg}
                    onChange={(e) => setVehReg(e.target.value.toUpperCase())}
                    placeholder="MH-02-TR-9021"
                    className="w-full h-10 px-3 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono text-slate-100"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    {t(lang, 'vehicleModel')}
                  </label>
                  <input
                    type="text"
                    value={vehModel}
                    onChange={(e) => setVehModel(e.target.value)}
                    placeholder="Maruti Ertiga 2025"
                    className="w-full h-10 px-3 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    {t(lang, 'odometerLabel')} (km)
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={vehOdometer}
                    onChange={(e) => setVehOdometer(e.target.value)}
                    placeholder="1200"
                    className="w-full h-10 px-3 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono text-slate-100"
                  />
                </div>
              </div>

              <div className="pt-2 border-t border-slate-800/80">
                <div className="grid grid-cols-2 gap-1 p-1 bg-[#0B0F17] border border-slate-800 rounded-lg mb-3">
                  <button
                    type="button"
                    onClick={() => setDriverMode('new')}
                    className={`h-8 text-xs font-medium rounded cursor-pointer ${
                      driverMode === 'new'
                        ? 'bg-[#171F30] text-amber-400 border border-slate-700'
                        : 'text-slate-400'
                    }`}
                  >
                    {t(lang, 'driverModeNew')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setDriverMode('existing')}
                    className={`h-8 text-xs font-medium rounded cursor-pointer ${
                      driverMode === 'existing'
                        ? 'bg-[#171F30] text-amber-400 border border-slate-700'
                        : 'text-slate-400'
                    }`}
                  >
                    {t(lang, 'driverModeExisting')}
                  </button>
                </div>

                {driverMode === 'new' ? (
                  <div className="grid grid-cols-2 gap-3">
                    <input
                      type="text"
                      required
                      value={newDrvName}
                      onChange={(e) => setNewDrvName(e.target.value)}
                      placeholder={t(lang, 'newDriverName')}
                      className="h-10 px-3 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-slate-100"
                    />
                    <input
                      type="text"
                      required
                      value={newDrvCode}
                      onChange={(e) => setNewDrvCode(e.target.value.toUpperCase())}
                      placeholder={t(lang, 'newDriverId')}
                      className="h-10 px-3 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono text-slate-100"
                    />
                    <input
                      type="text"
                      value={newDrvPhone}
                      onChange={(e) => setNewDrvPhone(e.target.value)}
                      placeholder={t(lang, 'newDriverPhone')}
                      className="h-10 px-3 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-slate-100"
                    />
                    <input
                      type="password"
                      required
                      minLength={4}
                      value={newDrvPin}
                      onChange={(e) => setNewDrvPin(e.target.value)}
                      placeholder={t(lang, 'newDriverPin')}
                      className="h-10 px-3 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono text-slate-100"
                    />
                  </div>
                ) : (
                  <select
                    value={existingDriverId}
                    onChange={(e) => setExistingDriverId(e.target.value)}
                    className="w-full h-10 px-3 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-slate-100"
                  >
                    <option value="">{t(lang, 'unassigned')}</option>
                    {data.drivers.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name} ({d.driverCode})
                      </option>
                    ))}
                  </select>
                )}
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddVehicleModal(false)}
                  className="h-10 px-4 bg-[#0B0F17] border border-slate-800 text-slate-300 text-xs font-medium rounded-lg cursor-pointer"
                >
                  {t(lang, 'cancel')}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="h-10 px-4 bg-amber-500 hover:bg-amber-400 text-[#0B0F17] text-xs font-semibold rounded-lg cursor-pointer"
                >
                  {submitting ? '...' : t(lang, 'saveVehicle')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Maintenance Schedule Modal */}
      {scheduleModalVehicleId && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#121826] border border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-50">
                {t(lang, 'addScheduleTitle')}
              </h3>
              <button
                type="button"
                onClick={() => setScheduleModalVehicleId(null)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateSchedule} className="p-5 space-y-3.5">
              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  {t(lang, 'scheduleTitleLabel')}
                </label>
                <input
                  type="text"
                  required
                  value={schTitle}
                  onChange={(e) => setSchTitle(e.target.value)}
                  placeholder="20,000 km Full Service"
                  className="w-full h-10 px-3 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-slate-100"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    {t(lang, 'expenseCategoryLabel')}
                  </label>
                  <select
                    value={schCategory}
                    onChange={(e) => setSchCategory(e.target.value as ExpenseCategory)}
                    className="w-full h-10 px-3 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-slate-100"
                  >
                    <option value="service">{t(lang, 'catService')}</option>
                    <option value="maintenance">{t(lang, 'catMaintenance')}</option>
                    <option value="insurance">{t(lang, 'catInsurance')}</option>
                    <option value="puc">{t(lang, 'catPuc')}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    {t(lang, 'dueDateLabel')}
                  </label>
                  <input
                    type="date"
                    required
                    value={schDueDate}
                    onChange={(e) => setSchDueDate(e.target.value)}
                    className="w-full h-10 px-3 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono text-slate-100"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    {t(lang, 'dueOdometerLabel')}
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={schOdo}
                    onChange={(e) => setSchOdo(e.target.value)}
                    className="w-full h-10 px-3 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono text-slate-100"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">
                    {t(lang, 'estimatedCostLabel')}
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={schEstCost}
                    onChange={(e) => setSchEstCost(e.target.value)}
                    className="w-full h-10 px-3 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono text-slate-100"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setScheduleModalVehicleId(null)}
                  className="h-10 px-4 bg-[#0B0F17] border border-slate-800 text-slate-300 text-xs font-medium rounded-lg cursor-pointer"
                >
                  {t(lang, 'cancel')}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="h-10 px-4 bg-amber-500 hover:bg-amber-400 text-[#0B0F17] text-xs font-semibold rounded-lg cursor-pointer"
                >
                  {t(lang, 'saveSchedule')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Complete Schedule & Record Cost Modal */}
      {completeScheduleTarget && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-sm bg-[#121826] border border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-50">
                {t(lang, 'markComplete')}
              </h3>
              <button
                type="button"
                onClick={() => setCompleteScheduleTarget(null)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCompleteSchedule} className="p-5 space-y-4">
              <div className="text-xs text-slate-300">{completeScheduleTarget.title}</div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">
                  {t(lang, 'actualCostPrompt')}
                </label>
                <input
                  type="number"
                  min="0"
                  required
                  value={completeActualAmount}
                  onChange={(e) => setCompleteActualAmount(e.target.value)}
                  className="w-full h-10 px-3 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono text-slate-100"
                />
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setCompleteScheduleTarget(null)}
                  className="h-10 px-4 bg-[#0B0F17] border border-slate-800 text-slate-300 text-xs font-medium rounded-lg cursor-pointer"
                >
                  {t(lang, 'cancel')}
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="h-10 px-4 bg-emerald-500 hover:bg-emerald-400 text-[#0B0F17] text-xs font-semibold rounded-lg cursor-pointer"
                >
                  {t(lang, 'submit')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
