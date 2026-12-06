import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/usePWAInstall';
import type { Language } from '../shared/types';

interface OfflineIndicatorProps {
  lang: Language;
}

export const OfflineIndicator: React.FC<OfflineIndicatorProps> = ({ lang }) => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-amber-500 px-3.5 py-2 text-xs font-semibold text-[#0B0F17] shadow-lg">
      <WifiOff className="w-3.5 h-3.5" />
      <span>
        {lang === 'hi'
          ? 'ऑफ़लाइन मोड — कैश्ड डेटा दिख रहा है।'
          : 'Offline Mode — Cached app shell active.'}
      </span>
    </div>
  );
};
