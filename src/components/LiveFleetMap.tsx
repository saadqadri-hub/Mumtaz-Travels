import React, { useMemo, useState } from 'react';
import { Compass, LocateFixed, Navigation, Radio } from 'lucide-react';
import { t } from '../i18n/translations';
import type { DriverPublic, Language, Vehicle } from '../shared/types';
import { formatShortTime } from '../utils/formatters';

interface LiveFleetMapProps {
  lang: Language;
  vehicles: Vehicle[];
  drivers: DriverPublic[];
  selectedVehicleId?: string;
  onSelectVehicle?: (vehicleId: string) => void;
  driverControls?: {
    isStreamingGps: boolean;
    onToggleGpsStream: () => void;
    onSendManualCheckin: () => void;
    gpsError: string | null;
  };
}

export const LiveFleetMap: React.FC<LiveFleetMapProps> = ({
  lang,
  vehicles,
  drivers,
  selectedVehicleId,
  onSelectVehicle,
  driverControls,
}) => {
  const [zoom, setZoom] = useState(1);

  const driverMap = useMemo(() => {
    const map = new Map<string, DriverPublic>();
    for (const d of drivers) {
      map.set(d.id, d);
    }
    return map;
  }, [drivers]);

  // Project lat/lng points onto a clean normalized tactical coordinate grid
  const projected = useMemo(() => {
    if (vehicles.length === 0) return [];
    const lats = vehicles.map((v) => v.currentLat);
    const lngs = vehicles.map((v) => v.currentLng);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);

    const latSpan = Math.max(maxLat - minLat, 0.04);
    const lngSpan = Math.max(maxLng - minLng, 0.04);
    const centerLat = (minLat + maxLat) / 2;
    const centerLng = (minLng + maxLng) / 2;

    return vehicles.map((veh) => {
      const normX = 50 + ((veh.currentLng - centerLng) / lngSpan) * 58 * zoom;
      const normY = 50 - ((veh.currentLat - centerLat) / latSpan) * 58 * zoom;
      return {
        vehicle: veh,
        x: Math.max(10, Math.min(90, normX)),
        y: Math.max(14, Math.min(86, normY)),
      };
    });
  }, [vehicles, zoom]);

  const activeVehicle =
    vehicles.find((v) => v.id === selectedVehicleId) || vehicles[0] || null;

  const statusText = (status: Vehicle['status']) => {
    if (status === 'on_duty') return t(lang, 'onDuty');
    if (status === 'maintenance') return t(lang, 'maintenance');
    return t(lang, 'idle');
  };

  const statusColorClass = (status: Vehicle['status']) => {
    if (status === 'on_duty') return 'text-emerald-400';
    if (status === 'maintenance') return 'text-amber-400';
    return 'text-slate-400';
  };

  return (
    <div className="bg-[#121826] border border-slate-800/90 rounded-xl overflow-hidden">
      {/* Header bar */}
      <div className="px-5 py-4 border-b border-slate-800/80 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-2.5">
          <Compass className="w-5 h-5 text-amber-400 shrink-0" />
          <div>
            <h3 className="font-display text-base font-semibold text-slate-50">
              {t(lang, 'liveTrackingTitle')}
            </h3>
            <p className="text-xs text-slate-400">
              {vehicles.length} {lang === 'hi' ? 'वाहन लाइव GPS से जुड़े हैं' : 'vehicles tracked in real time'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {driverControls && (
            <>
              <button
                type="button"
                onClick={driverControls.onToggleGpsStream}
                className={`h-9 px-3.5 text-xs font-semibold rounded-lg inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${
                  driverControls.isStreamingGps
                    ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/50'
                    : 'bg-emerald-500 hover:bg-emerald-400 text-[#0B0F17]'
                }`}
              >
                <Radio className="w-3.5 h-3.5" />
                <span>
                  {driverControls.isStreamingGps ? t(lang, 'stopGps') : t(lang, 'startGps')}
                </span>
              </button>
              <button
                type="button"
                onClick={driverControls.onSendManualCheckin}
                className="h-9 px-3 text-xs font-medium bg-[#0B0F17] hover:bg-slate-800 text-slate-200 border border-slate-700 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer"
              >
                <LocateFixed className="w-3.5 h-3.5 text-amber-400" />
                <span>{t(lang, 'sendTestPing')}</span>
              </button>
            </>
          )}

          <div className="flex items-center border border-slate-800 rounded-lg overflow-hidden bg-[#0B0F17]">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.6, Math.round((z - 0.2) * 10) / 10))}
              className="px-2.5 py-1.5 text-xs font-mono text-slate-300 hover:bg-slate-800 cursor-pointer"
              aria-label="Zoom out"
            >
              −
            </button>
            <span className="px-2 text-[11px] font-mono text-slate-400 tabular-nums">
              {zoom.toFixed(1)}x
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(2.2, Math.round((z + 0.2) * 10) / 10))}
              className="px-2.5 py-1.5 text-xs font-mono text-slate-300 hover:bg-slate-800 cursor-pointer"
              aria-label="Zoom in"
            >
              +
            </button>
          </div>
        </div>
      </div>

      {driverControls?.gpsError && (
        <div className="px-5 py-2.5 bg-amber-950/30 border-b border-amber-900/50 text-xs text-amber-300">
          {driverControls.gpsError}
        </div>
      )}

      {/* Map Viewport + Side Telemetry List */}
      <div className="grid grid-cols-1 lg:grid-cols-12">
        {/* Tactical Vector Radar Canvas */}
        <div className="lg:col-span-8 relative h-[340px] sm:h-[400px] bg-[#080C12] overflow-hidden border-b lg:border-b-0 lg:border-r border-slate-800/80">
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="w-full h-full block"
            aria-label="Live fleet GPS coordinate grid"
          >
            {/* Coordinate Grid Lines */}
            {[20, 40, 60, 80].map((pos) => (
              <React.Fragment key={pos}>
                <line
                  x1={pos}
                  y1={0}
                  x2={pos}
                  y2={100}
                  stroke="rgba(148,163,184,0.09)"
                  strokeWidth="0.25"
                />
                <line
                  x1={0}
                  y1={pos}
                  x2={100}
                  y2={pos}
                  stroke="rgba(148,163,184,0.09)"
                  strokeWidth="0.25"
                />
              </React.Fragment>
            ))}

            {/* Range Rings */}
            <circle
              cx="50"
              cy="50"
              r="22"
              fill="none"
              stroke="rgba(148,163,184,0.08)"
              strokeWidth="0.25"
              strokeDasharray="1 1"
            />
            <circle
              cx="50"
              cy="50"
              r="40"
              fill="none"
              stroke="rgba(148,163,184,0.06)"
              strokeWidth="0.25"
              strokeDasharray="1 1"
            />
          </svg>

          {/* Interactive Vehicle Pins */}
          {projected.map(({ vehicle, x, y }) => {
            const isSelected = activeVehicle?.id === vehicle.id;
            const drv = vehicle.assignedDriverId ? driverMap.get(vehicle.assignedDriverId) : null;
            return (
              <button
                key={vehicle.id}
                type="button"
                onClick={() => onSelectVehicle?.(vehicle.id)}
                style={{ left: `${x}%`, top: `${y}%` }}
                className="absolute -translate-x-1/2 -translate-y-1/2 group focus:outline-none cursor-pointer"
              >
                <div
                  className={`flex items-center gap-2 px-2.5 py-1.5 rounded-lg border transition-transform duration-150 ${
                    isSelected
                      ? 'bg-[#171F30] border-amber-400 scale-105 shadow-lg'
                      : 'bg-[#121826]/95 border-slate-700 hover:border-slate-500'
                  }`}
                >
                  <Navigation
                    className={`w-3.5 h-3.5 shrink-0 ${
                      vehicle.status === 'on_duty'
                        ? 'text-emerald-400'
                        : vehicle.status === 'maintenance'
                          ? 'text-amber-400'
                          : 'text-slate-400'
                    }`}
                    style={{ transform: `rotate(${vehicle.headingDeg}deg)` }}
                  />
                  <div className="text-left leading-tight whitespace-nowrap">
                    <div className="text-xs font-semibold text-slate-100">{vehicle.name}</div>
                    <div className="text-[10px] font-mono text-slate-400">
                      {drv ? drv.name : vehicle.registrationNumber} · {vehicle.speedKmh} km/h
                    </div>
                  </div>
                </div>
              </button>
            );
          })}

          {/* Corner Coordinate Readout */}
          {activeVehicle && (
            <div className="absolute bottom-3 left-3 bg-[#121826]/95 border border-slate-800 rounded-lg px-3 py-2 text-[11px] font-mono text-slate-300 tabular-nums">
              {activeVehicle.currentLat.toFixed(5)}° N, {activeVehicle.currentLng.toFixed(5)}° E ·{' '}
              {activeVehicle.locationLabel}
            </div>
          )}
        </div>

        {/* Vehicle Telemetry List */}
        <div className="lg:col-span-4 divide-y divide-slate-800/80 max-h-[400px] overflow-y-auto">
          {vehicles.map((veh) => {
            const drv = veh.assignedDriverId ? driverMap.get(veh.assignedDriverId) : null;
            const isSelected = activeVehicle?.id === veh.id;
            return (
              <button
                key={veh.id}
                type="button"
                onClick={() => onSelectVehicle?.(veh.id)}
                className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                  isSelected ? 'bg-[#171F30]' : 'hover:bg-[#151C2C]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-100 truncate">{veh.name}</span>
                  <span className={`text-xs font-medium ${statusColorClass(veh.status)}`}>
                    {statusText(veh.status)}
                  </span>
                </div>
                <div className="mt-1 text-xs text-slate-400 flex items-center gap-1.5">
                  <span className="font-mono text-slate-300">{veh.registrationNumber}</span>
                  <span aria-hidden="true">·</span>
                  <span>{drv ? drv.name : t(lang, 'unassigned')}</span>
                </div>
                <div className="mt-2 text-xs text-slate-300 truncate">{veh.locationLabel}</div>
                <div className="mt-2 flex items-center justify-between text-[11px] font-mono text-slate-400 tabular-nums">
                  <span>
                    {t(lang, 'speedLabel')}: {veh.speedKmh} km/h
                  </span>
                  <span>
                    {t(lang, 'lastUpdated')}: {formatShortTime(veh.lastGpsAt)}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
};
