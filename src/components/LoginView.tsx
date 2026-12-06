import React, { useState } from 'react';
import { Fingerprint, KeyRound, Languages, ShieldCheck, Truck, UserCheck } from 'lucide-react';
import { t } from '../i18n/translations';
import type { AuthStatusResponse, AuthUser, Language, UserRole } from '../shared/types';
import { authenticateWithBiometric, isWebAuthnSupported } from '../utils/formatters';
import { PWAInstallButton } from './PWAInstallButton';

interface LoginViewProps {
  lang: Language;
  onToggleLang: () => void;
  authStatus: AuthStatusResponse;
  onAuthenticated: (token: string, user: AuthUser) => void;
  onRefreshStatus: () => Promise<void>;
}

export const LoginView: React.FC<LoginViewProps> = ({
  lang,
  onToggleLang,
  authStatus,
  onAuthenticated,
  onRefreshStatus,
}) => {
  const [role, setRole] = useState<UserRole>('owner');
  const [ownerName, setOwnerName] = useState(authStatus.ownerName || 'Fleet Owner');
  const [ownerPin, setOwnerPin] = useState('');
  const [starterDriverPin, setStarterDriverPin] = useState('');
  const [driverCode, setDriverCode] = useState(authStatus.drivers[0]?.driverCode || 'DRV-101');
  const [driverPin, setDriverPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const needsFirstRunSetup = !authStatus.ownerConfigured && !authStatus.hasEnvOwnerPin;
  const webAuthnAvailable = isWebAuthnSupported();

  const selectedDriverMeta = authStatus.drivers.find(
    (d) => d.driverCode.toUpperCase() === driverCode.trim().toUpperCase()
  );

  const handleFirstRunSetup = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/setup-owner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ownerName: ownerName.trim(),
          ownerPin: ownerPin.trim(),
          starterDriverPin: starterDriverPin.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Setup failed');
      }
      await onRefreshStatus();
      onAuthenticated(data.token, data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Setup failed');
    } finally {
      setLoading(false);
    }
  };

  const handleOwnerLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login-owner', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pin: ownerPin.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Login failed');
      }
      onAuthenticated(data.token, data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  const handleDriverLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/login-driver', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          driverCode: driverCode.trim().toUpperCase(),
          pin: driverPin.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Driver login failed');
      }
      onAuthenticated(data.token, data.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Driver login failed');
    } finally {
      setLoading(false);
    }
  };

  const handleBiometricLogin = async () => {
    setError(null);
    setLoading(true);
    try {
      const result = await authenticateWithBiometric(
        role,
        role === 'driver' ? driverCode.trim().toUpperCase() : undefined
      );
      onAuthenticated(result.token, result.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Biometric authentication failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex flex-col justify-between relative overflow-hidden">
      {/* Subtle tactical grid backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.07]"
        style={{
          backgroundImage:
            'linear-gradient(to right, #94a3b8 1px, transparent 1px), linear-gradient(to bottom, #94a3b8 1px, transparent 1px)',
          backgroundSize: '48px 48px',
        }}
      />

      {/* Top minimal bar */}
      <header className="relative z-10 max-w-6xl w-full mx-auto px-6 py-5 flex items-center justify-between gap-8 border-b border-slate-800/80">
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <Truck className="w-5 h-5 text-amber-500" />
          <span className="font-display text-lg font-bold tracking-tight text-slate-50">
            {t(lang, 'brand')}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <PWAInstallButton lang={lang} />
          <button
            type="button"
            onClick={onToggleLang}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-200 bg-[#121826] border border-slate-800 rounded-lg hover:border-slate-700 hover:text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Languages className="w-4 h-4 text-amber-400" />
            <span>{t(lang, 'langToggle')}</span>
          </button>
        </div>
      </header>

      {/* Main split workspace */}
      <main className="relative z-10 flex-1 flex items-center justify-center px-4 py-10">
        <div className="w-full max-w-4xl grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
          {/* Left Command Overview */}
          <section className="lg:col-span-5 flex flex-col justify-between bg-[#121826] border border-slate-800/90 rounded-xl p-7">
            <div>
              <p className="text-xs font-medium text-amber-400 tracking-wide">
                {t(lang, 'subtitle')}
              </p>
              <h1 className="mt-2 font-display text-2xl sm:text-3xl font-bold text-slate-50 leading-tight [text-wrap:balance]">
                {lang === 'hi'
                  ? 'दैनिक कमाई, ईंधन हिसाब और लाइव GPS एक जगह'
                  : 'Daily Fleet Profit, Fuel Splits & Live GPS Tracking'}
              </h1>
              <p className="mt-3 text-sm text-slate-400 leading-relaxed">
                {lang === 'hi'
                  ? 'ड्राइवर 50% हिस्सा, मालिक का शुद्ध मुनाफा, सालाना बीमा-पीयूसी कटौती और हर वाहन का अलग मेंटेनेंस शेड्यूल।'
                  : 'Transparent 50/50 net driver splits, service and maintenance deductions, annual insurance and PUC profit tracking, and live driver GPS telemetry.'}
              </p>
            </div>

            <div className="mt-8 pt-6 border-t border-slate-800/80 space-y-3 text-xs text-slate-300">
              <div className="flex items-center justify-between">
                <span className="text-slate-400">{t(lang, 'driverShare50')}</span>
                <span className="font-mono text-emerald-400">50% × (Earn − Fuel)</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">{t(lang, 'ownerFinalProfit')}</span>
                <span className="font-mono text-amber-400">50% − (Service + Maint.)</span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-slate-400">{t(lang, 'finalAnnualEarning')}</span>
                <span className="font-mono text-slate-200">Annual − (Ins. + PUC)</span>
              </div>
            </div>
          </section>

          {/* Right Auth Form */}
          <section className="lg:col-span-7 bg-[#121826] border border-slate-800/90 rounded-xl p-7">
            {needsFirstRunSetup ? (
              <form onSubmit={handleFirstRunSetup} className="space-y-5">
                <div>
                  <div className="flex items-center gap-2 text-amber-400 text-xs font-medium">
                    <ShieldCheck className="w-4 h-4" />
                    <span>{lang === 'hi' ? 'प्रारंभिक सुरक्षा सेटअप' : 'First-Run Security Setup'}</span>
                  </div>
                  <h2 className="mt-1 font-display text-xl font-semibold text-slate-50">
                    {t(lang, 'firstRunTitle')}
                  </h2>
                  <p className="mt-1.5 text-sm text-slate-400">{t(lang, 'firstRunDesc')}</p>
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-300 mb-1.5">
                    {t(lang, 'ownerNameLabel')}
                  </label>
                  <input
                    type="text"
                    required
                    value={ownerName}
                    onChange={(e) => setOwnerName(e.target.value)}
                    className="w-full h-11 px-3.5 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-slate-100 focus:outline-none focus:border-amber-500"
                    placeholder="Shree Travels"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      {t(lang, 'ownerPinLabel')}
                    </label>
                    <input
                      type="password"
                      required
                      minLength={4}
                      maxLength={12}
                      value={ownerPin}
                      onChange={(e) => setOwnerPin(e.target.value)}
                      className="w-full h-11 px-3.5 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono text-slate-100 focus:outline-none focus:border-amber-500"
                      placeholder="••••"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-300 mb-1.5">
                      {t(lang, 'starterDriverPinLabel')}
                    </label>
                    <input
                      type="password"
                      required
                      minLength={4}
                      maxLength={12}
                      value={starterDriverPin}
                      onChange={(e) => setStarterDriverPin(e.target.value)}
                      className="w-full h-11 px-3.5 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono text-slate-100 focus:outline-none focus:border-amber-500"
                      placeholder="••••"
                    />
                  </div>
                </div>

                {error && (
                  <p className="text-xs text-red-400 bg-red-950/40 border border-red-900/60 rounded-lg px-3 py-2">
                    {error}
                  </p>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full h-11 px-4 bg-amber-500 hover:bg-amber-400 text-[#0B0F17] font-semibold text-sm rounded-lg transition-colors disabled:opacity-50 cursor-pointer"
                >
                  {loading ? '...' : t(lang, 'initializeBtn')}
                </button>
              </form>
            ) : (
              <div>
                {/* Role Switcher */}
                <div className="grid grid-cols-2 gap-1 p-1 bg-[#0B0F17] border border-slate-800 rounded-lg mb-6">
                  <button
                    type="button"
                    onClick={() => {
                      setRole('owner');
                      setError(null);
                    }}
                    className={`h-10 px-3 text-xs sm:text-sm font-medium rounded-md flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${
                      role === 'owner'
                        ? 'bg-[#171F30] text-amber-400 border border-slate-700'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <ShieldCheck className="w-4 h-4 shrink-0" />
                    <span>{t(lang, 'loginOwnerTab')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setRole('driver');
                      setError(null);
                    }}
                    className={`h-10 px-3 text-xs sm:text-sm font-medium rounded-md flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${
                      role === 'driver'
                        ? 'bg-[#171F30] text-emerald-400 border border-slate-700'
                        : 'text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    <UserCheck className="w-4 h-4 shrink-0" />
                    <span>{t(lang, 'loginDriverTab')}</span>
                  </button>
                </div>

                {role === 'owner' ? (
                  <form onSubmit={handleOwnerLogin} className="space-y-5">
                    <div>
                      <h2 className="font-display text-lg font-semibold text-slate-50">
                        {authStatus.ownerName}
                      </h2>
                      <p className="text-xs text-slate-400 mt-0.5">
                        {lang === 'hi'
                          ? 'पूरे फ्लीट, मुनाफे और लाइव मैप के लिए मालिक PIN दर्ज करें।'
                          : 'Enter your Owner PIN to access fleet profit, vehicles, and live map.'}
                      </p>
                    </div>

                    <div>
                      <label className="block text-xs font-medium text-slate-300 mb-1.5">
                        {t(lang, 'enterOwnerPin')}
                      </label>
                      <div className="relative">
                        <KeyRound className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                        <input
                          type="password"
                          required
                          value={ownerPin}
                          onChange={(e) => setOwnerPin(e.target.value)}
                          className="w-full h-11 pl-10 pr-3.5 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono text-slate-100 focus:outline-none focus:border-amber-500"
                          placeholder="••••"
                        />
                      </div>
                    </div>

                    {error && (
                      <p className="text-xs text-red-400 bg-red-950/40 border border-red-900/60 rounded-lg px-3 py-2">
                        {error}
                      </p>
                    )}

                    <div className="flex flex-col sm:flex-row gap-3">
                      <button
                        type="submit"
                        disabled={loading}
                        className="flex-1 h-11 px-4 bg-amber-500 hover:bg-amber-400 text-[#0B0F17] font-semibold text-sm rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        {loading ? '...' : t(lang, 'signInOwner')}
                      </button>

                      {webAuthnAvailable && (
                        <button
                          type="button"
                          onClick={handleBiometricLogin}
                          disabled={loading}
                          className="h-11 px-4 bg-[#171F30] hover:bg-slate-800 text-slate-100 border border-slate-700 font-medium text-sm rounded-lg inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer"
                        >
                          <Fingerprint className="w-4 h-4 text-amber-400" />
                          <span>{t(lang, 'biometricUnlock')}</span>
                        </button>
                      )}
                    </div>
                  </form>
                ) : (
                  <form onSubmit={handleDriverLogin} className="space-y-4">
                    <div>
                      <div className="text-xs font-medium text-slate-400 mb-2">
                        {t(lang, 'quickPickDriver')}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {authStatus.drivers.map((drv) => (
                          <button
                            key={drv.driverCode}
                            type="button"
                            onClick={() => setDriverCode(drv.driverCode)}
                            className={`px-3 py-1.5 text-xs rounded-md border transition-colors cursor-pointer ${
                              driverCode.toUpperCase() === drv.driverCode
                                ? 'bg-emerald-500/15 border-emerald-500/60 text-emerald-300'
                                : 'bg-[#0B0F17] border-slate-800 text-slate-300 hover:border-slate-700'
                            }`}
                          >
                            <span className="font-mono font-medium">{drv.driverCode}</span>
                            <span className="mx-1.5 text-slate-500">·</span>
                            <span>{drv.name}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <label className="block text-xs font-medium text-slate-300 mb-1.5">
                          {t(lang, 'driverIdLabel')}
                        </label>
                        <input
                          type="text"
                          required
                          value={driverCode}
                          onChange={(e) => setDriverCode(e.target.value.toUpperCase())}
                          className="w-full h-11 px-3.5 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono text-slate-100 focus:outline-none focus:border-emerald-500"
                          placeholder="DRV-101"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-slate-300 mb-1.5">
                          {t(lang, 'driverPinLabel')}
                        </label>
                        <input
                          type="password"
                          required
                          value={driverPin}
                          onChange={(e) => setDriverPin(e.target.value)}
                          className="w-full h-11 px-3.5 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono text-slate-100 focus:outline-none focus:border-emerald-500"
                          placeholder="••••"
                        />
                      </div>
                    </div>

                    {error && (
                      <p className="text-xs text-red-400 bg-red-950/40 border border-red-900/60 rounded-lg px-3 py-2">
                        {error}
                      </p>
                    )}

                    <div className="flex flex-col sm:flex-row gap-3 pt-1">
                      <button
                        type="submit"
                        disabled={loading}
                        className="flex-1 h-11 px-4 bg-emerald-500 hover:bg-emerald-400 text-[#0B0F17] font-semibold text-sm rounded-lg transition-colors disabled:opacity-50 whitespace-nowrap cursor-pointer"
                      >
                        {loading ? '...' : t(lang, 'signInDriver')}
                      </button>

                      {webAuthnAvailable && (
                        <button
                          type="button"
                          onClick={handleBiometricLogin}
                          disabled={loading || !selectedDriverMeta?.hasBiometric}
                          title={
                            selectedDriverMeta?.hasBiometric
                              ? t(lang, 'biometricUnlock')
                              : 'Sign in once with PIN to register biometrics'
                          }
                          className="h-11 px-4 bg-[#171F30] hover:bg-slate-800 text-slate-100 border border-slate-700 font-medium text-sm rounded-lg inline-flex items-center justify-center gap-2 transition-colors disabled:opacity-40 whitespace-nowrap cursor-pointer"
                        >
                          <Fingerprint className="w-4 h-4 text-emerald-400" />
                          <span>{t(lang, 'biometricUnlock')}</span>
                        </button>
                      )}
                    </div>
                  </form>
                )}
              </div>
            )}
          </section>
        </div>
      </main>

      <footer className="relative z-10 max-w-6xl w-full mx-auto px-6 py-4 border-t border-slate-800/80 flex items-center justify-between text-xs text-slate-500">
        <span>FleetPulse Travels</span>
        <span>{lang === 'hi' ? 'सुरक्षित रोल-आधारित एक्सेस' : 'Role-Based Fleet Access'}</span>
      </footer>
    </div>
  );
};
