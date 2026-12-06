import React, { useMemo } from 'react';
import { t } from '../i18n/translations';
import type { Language, TripEntry, VehicleExpense } from '../shared/types';
import { formatDisplayDate, formatINR, type PeriodSummary } from '../utils/formatters';

interface InsightsChartsProps {
  lang: Language;
  entries: TripEntry[];
  expenses: VehicleExpense[];
  summary: PeriodSummary;
  annualSummary: PeriodSummary;
}

export const InsightsCharts: React.FC<InsightsChartsProps> = ({
  lang,
  entries,
  expenses,
  summary,
  annualSummary,
}) => {
  // Group last 7 active dates for visual bar comparison
  const dailyBars = useMemo(() => {
    const byDate = new Map<
      string,
      { date: string; gross: number; fuel: number; ownerProfit: number }
    >();
    for (const e of entries) {
      const prev = byDate.get(e.date) || { date: e.date, gross: 0, fuel: 0, ownerProfit: 0 };
      prev.gross += e.grossEarning;
      prev.fuel += e.fuelCost;
      prev.ownerProfit += e.ownerGrossShare;
      byDate.set(e.date, prev);
    }
    for (const ex of expenses) {
      if (ex.category === 'service' || ex.category === 'maintenance') {
        const prev = byDate.get(ex.date);
        if (prev) {
          prev.ownerProfit -= ex.amount;
        }
      }
    }
    return Array.from(byDate.values())
      .sort((a, b) => a.date.localeCompare(b.date))
      .slice(-7);
  }, [entries, expenses]);

  const maxBarValue = useMemo(() => {
    let maxVal = 1000;
    for (const b of dailyBars) {
      maxVal = Math.max(maxVal, b.gross, b.fuel);
    }
    return maxVal;
  }, [dailyBars]);

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* Daily Earnings vs Fuel & Owner Net Bar Chart */}
      <div className="lg:col-span-7 bg-[#121826] border border-slate-800/90 rounded-xl p-5 flex flex-col justify-between">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-5">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-50">
              {lang === 'hi' ? 'दैनिक कमाई बनाम ईंधन और मुनाफा' : 'Daily Earning vs Fuel & Owner Profit'}
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              {lang === 'hi' ? 'अंतिम सक्रिय तिथियाँ' : 'Recent active dates'}
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs text-slate-300">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-amber-400 inline-block" />
              {t(lang, 'grossEarning')}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-red-500/80 inline-block" />
              {t(lang, 'fuelCost')}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-emerald-500 inline-block" />
              {t(lang, 'ownerFinalProfit')}
            </span>
          </div>
        </div>

        {dailyBars.length === 0 ? (
          <div className="h-52 flex items-center justify-center text-sm text-slate-500 border border-dashed border-slate-800 rounded-lg">
            {t(lang, 'noTripsYet')}
          </div>
        ) : (
          <div className="h-56 flex items-end justify-between gap-3 pt-4 border-b border-slate-800/80 pb-2">
            {dailyBars.map((bar) => {
              const grossH = Math.max(6, Math.round((bar.gross / maxBarValue) * 100));
              const fuelH = Math.max(4, Math.round((bar.fuel / maxBarValue) * 100));
              const profitH = Math.max(
                4,
                Math.round((Math.max(0, bar.ownerProfit) / maxBarValue) * 100)
              );
              return (
                <div key={bar.date} className="flex-1 flex flex-col items-center gap-2 min-w-0">
                  <div className="w-full h-40 flex items-end justify-center gap-1">
                    <div
                      className="w-3 sm:w-4 bg-amber-400 rounded-t transition-all duration-150"
                      style={{ height: `${grossH}%` }}
                      title={`${t(lang, 'grossEarning')}: ${formatINR(bar.gross)}`}
                    />
                    <div
                      className="w-3 sm:w-4 bg-red-500/80 rounded-t transition-all duration-150"
                      style={{ height: `${fuelH}%` }}
                      title={`${t(lang, 'fuelCost')}: ${formatINR(bar.fuel)}`}
                    />
                    <div
                      className="w-3 sm:w-4 bg-emerald-500 rounded-t transition-all duration-150"
                      style={{ height: `${profitH}%` }}
                      title={`${t(lang, 'ownerFinalProfit')}: ${formatINR(bar.ownerProfit)}`}
                    />
                  </div>
                  <span className="text-[11px] font-mono text-slate-400 truncate max-w-full">
                    {formatDisplayDate(bar.date).replace(/ \d{4}$/, '')}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Profit Waterfall Breakdown */}
      <div className="lg:col-span-5 bg-[#121826] border border-slate-800/90 rounded-xl p-5">
        <h3 className="font-display text-base font-semibold text-slate-50">
          {t(lang, 'waterfallTitle')}
        </h3>
        <p className="text-xs text-slate-400 mt-0.5">{t(lang, 'formulaOwnerNote')}</p>

        <div className="mt-4 space-y-2.5 text-xs sm:text-sm">
          <div className="flex items-center justify-between py-1">
            <span className="text-slate-300">{t(lang, 'grossEarning')}</span>
            <span className="font-mono text-slate-100 tabular-nums">
              {formatINR(summary.grossEarning)}
            </span>
          </div>
          <div className="flex items-center justify-between py-1">
            <span className="text-slate-400">− {t(lang, 'fuelCost')}</span>
            <span className="font-mono text-red-400 tabular-nums">
              −{formatINR(summary.fuelCost)}
            </span>
          </div>
          <div className="flex items-center justify-between py-1.5 border-t border-slate-800/80">
            <span className="font-medium text-slate-200">{t(lang, 'netAfterFuel')}</span>
            <span className="font-mono font-semibold text-slate-100 tabular-nums">
              {formatINR(summary.netAfterFuel)}
            </span>
          </div>
          <div className="flex items-center justify-between py-1">
            <span className="text-slate-400">→ {t(lang, 'driverShare50')}</span>
            <span className="font-mono text-emerald-400 tabular-nums">
              {formatINR(summary.driverShare50)}
            </span>
          </div>
          <div className="flex items-center justify-between py-1">
            <span className="text-slate-300">→ {t(lang, 'ownerShare50')}</span>
            <span className="font-mono text-amber-300 tabular-nums">
              {formatINR(summary.ownerShare50)}
            </span>
          </div>
          <div className="flex items-center justify-between py-1">
            <span className="text-slate-400">− {t(lang, 'serviceAndMaint')}</span>
            <span className="font-mono text-red-400 tabular-nums">
              −{formatINR(summary.serviceAndMaint)}
            </span>
          </div>
          <div className="flex items-center justify-between py-2 border-t border-slate-700/80">
            <span className="font-semibold text-slate-50">{t(lang, 'ownerFinalProfit')}</span>
            <span
              className={`font-mono font-bold tabular-nums ${
                summary.ownerFinalProfit >= 0 ? 'text-emerald-400' : 'text-red-400'
              }`}
            >
              {formatINR(summary.ownerFinalProfit)}
            </span>
          </div>
        </div>

        {/* Annual Insurance & PUC Final Deduction */}
        <div className="mt-4 pt-4 border-t border-slate-800 space-y-2 text-xs">
          <div className="font-medium text-slate-300">{t(lang, 'formulaAnnualNote')}</div>
          <div className="flex items-center justify-between text-slate-400">
            <span>− {t(lang, 'insuranceCost')}</span>
            <span className="font-mono text-red-400 tabular-nums">
              −{formatINR(annualSummary.insuranceCost)}
            </span>
          </div>
          <div className="flex items-center justify-between text-slate-400">
            <span>− {t(lang, 'pucCost')}</span>
            <span className="font-mono text-red-400 tabular-nums">
              −{formatINR(annualSummary.pucCost)}
            </span>
          </div>
          <div className="flex items-center justify-between pt-1.5 border-t border-slate-800/80 text-sm">
            <span className="font-semibold text-amber-300">{t(lang, 'finalAnnualEarning')}</span>
            <span className="font-mono font-bold text-amber-400 tabular-nums">
              {formatINR(annualSummary.finalAnnualEarning)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
