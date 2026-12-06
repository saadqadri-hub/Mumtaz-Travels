import React, { useState } from 'react';
import { Check, Copy, Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { Language } from '../shared/types';

interface PWAInstallButtonProps {
  lang: Language;
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({ lang }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [copied, setCopied] = useState(false);

  if (isInstalled) {
    return null;
  }

  const currentUrl =
    typeof window !== 'undefined' ? window.location.origin : '';

  const handleCopyUrl = async () => {
    try {
      await navigator.clipboard.writeText(currentUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // Ignore clipboard failure
    }
  };

  return (
    <>
      {isInstallable ? (
        <button
          type="button"
          onClick={() => void install()}
          className="h-8 px-3 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-[#0B0F17] rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{lang === 'hi' ? 'ऐप इंस्टॉल करें' : 'Install App'}</span>
        </button>
      ) : (
        <button
          type="button"
          onClick={() => setShowGuideModal(true)}
          className="h-8 px-3 text-xs font-medium bg-[#0B0F17] border border-slate-800 hover:border-amber-500/60 text-slate-200 rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Smartphone className="w-3.5 h-3.5 text-amber-400" />
          <span>{lang === 'hi' ? 'Android / मोबाइल ऐप' : 'Install / APK Guide'}</span>
        </button>
      )}

      {showGuideModal && (
        <div className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-[#121826] border border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-amber-400" />
                <h3 className="font-display text-base font-semibold text-slate-50">
                  {isIOS
                    ? lang === 'hi'
                      ? 'iPhone / iPad पर इंस्टॉल करें'
                      : 'Install on iPhone / iPad'
                    : lang === 'hi'
                      ? 'Android ऐप और APK गाइड'
                      : 'Android Install & APK Guide'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="p-1 text-slate-400 hover:text-white cursor-pointer"
                aria-label="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4 text-xs sm:text-sm text-slate-300 leading-relaxed">
              {isIOS ? (
                <div className="space-y-2">
                  <p>
                    {lang === 'hi'
                      ? '1. Safari टूलबार में Share बटन दबाएं।'
                      : '1. Tap the Share button in the Safari toolbar.'}
                  </p>
                  <p>
                    {lang === 'hi'
                      ? '2. नीचे स्क्रॉल करें और "Add to Home Screen" चुनें।'
                      : '2. Scroll down and tap "Add to Home Screen".'}
                  </p>
                </div>
              ) : (
                <>
                  <div className="bg-[#0B0F17] border border-slate-800 rounded-lg p-3.5 space-y-1.5">
                    <div className="text-xs font-semibold text-emerald-400">
                      {lang === 'hi'
                        ? 'विकल्प 1: Android फोन में सीधे इंस्टॉल करें (सबसे आसान)'
                        : 'Option 1: Install Directly on Android (Instant)'}
                    </div>
                    <p className="text-xs text-slate-300">
                      {lang === 'hi'
                        ? 'नीचे दिया ऐप लिंक Android Chrome में खोलें -> ऊपर दाएं मेन्यू (⋮) -> "Install app" या "Add to Home screen" पर टैप करें। यह फ़ोन में बिना Play Store के असली ऐप की तरह इंस्टॉल हो जाएगा।'
                        : 'Open this app URL in Android Chrome, tap the menu (⋮), and choose "Install app" to install FleetPulse directly to your home screen with GPS, biometrics, and push alerts.'}
                    </p>
                  </div>

                  <div className="bg-[#0B0F17] border border-slate-800 rounded-lg p-3.5 space-y-1.5">
                    <div className="text-xs font-semibold text-amber-400">
                      {lang === 'hi'
                        ? 'विकल्प 2: डाउनलोड करने योग्य .APK फाइल बनाएं'
                        : 'Option 2: Generate a Downloadable .APK Package'}
                    </div>
                    <p className="text-xs text-slate-300">
                      {lang === 'hi'
                        ? 'इस वेब प्रीव्यू एनवायरनमेंट में Android SDK/Gradle कंपाइलर नहीं होता, इसलिए सीधे .APK कंपाइल नहीं हो सकता। लेकिन यह ऐप अब 100% PWA-रेडी है—आप अपना पब्लिश्ड Shared App URL किसी भी Trusted Web Activity (जैसे PWABuilder.com) में डालकर तुरंत साइन्ड .APK डाउनलोड कर सकते हैं।'
                        : 'Because this web runtime does not include the Android SDK/Gradle compiler, a binary .APK cannot be compiled here directly. However, this app is fully PWA-compliant—paste your Shared App URL into PWABuilder.com to package and download a signed Android .APK.'}
                    </p>
                  </div>
                </>
              )}

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="text"
                  readOnly
                  value={currentUrl}
                  className="flex-1 h-9 px-3 bg-[#0B0F17] border border-slate-800 rounded-lg text-xs font-mono text-slate-300"
                />
                <button
                  type="button"
                  onClick={() => void handleCopyUrl()}
                  className="h-9 px-3 bg-[#171F30] hover:bg-slate-800 border border-slate-700 text-slate-200 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  {copied ? (
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>{copied ? 'Copied' : 'Copy URL'}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </>
  );
};
