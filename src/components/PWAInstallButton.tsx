import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

interface Props {
  variant?: 'default' | 'header';
}

export const PWAInstallButton: React.FC<Props> = ({ variant = 'default' }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuide, setShowGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const buttonClass =
    variant === 'header'
      ? 'inline-flex items-center gap-1.5 min-h-[36px] rounded-xl bg-white/15 hover:bg-white/25 border border-white/25 px-3 py-1.5 text-xs font-medium text-white transition-colors whitespace-nowrap shrink-0'
      : 'inline-flex items-center gap-2 min-h-[40px] rounded-xl border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0';

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={
          variant === 'header'
            ? buttonClass
            : 'inline-flex items-center gap-2 min-h-[40px] rounded-xl bg-purple-700 px-4 py-2 text-xs font-medium text-white hover:bg-purple-800 transition-colors whitespace-nowrap shrink-0'
        }
      >
        <Download className="w-3.5 h-3.5" />
        <span>Install App</span>
      </button>
    );
  }

  return (
    <>
      <button type="button" onClick={() => setShowGuide(true)} className={buttonClass}>
        <Smartphone className={`w-3.5 h-3.5 ${variant === 'header' ? 'text-white' : 'text-purple-700'}`} />
        <span>{isIOS ? 'Install on iOS' : 'Install App'}</span>
      </button>

      {showGuide && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 backdrop-blur-xs p-4 text-left"
          role="dialog"
          aria-modal="true"
          aria-labelledby="install-guide-title"
        >
          <div className="w-full max-w-md rounded-2xl bg-white border border-slate-200 p-6 shadow-lg">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 id="install-guide-title" className="text-lg font-semibold text-slate-900">
                  Install MANUU Hostel App
                </h3>
                <p className="mt-1 text-xs text-slate-500">
                  Works natively on Android, iPhone/iPad, Windows, and macOS
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowGuide(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100"
                aria-label="Close install guide"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-5 space-y-4 text-sm text-slate-700">
              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <p className="font-semibold text-slate-900">iPhone &amp; iPad (Safari)</p>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                  Tap the <strong>Share</strong> icon in Safari&apos;s toolbar, then scroll down and
                  choose <strong>Add to Home Screen</strong>.
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <p className="font-semibold text-slate-900">Android Phone (Chrome)</p>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                  Open the browser menu (<strong>⋮</strong>) and tap <strong>Install app</strong> or{' '}
                  <strong>Add to Home screen</strong>.
                </p>
              </div>

              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5">
                <p className="font-semibold text-slate-900">Windows &amp; macOS PC (Chrome / Edge)</p>
                <p className="mt-1 text-xs text-slate-600 leading-relaxed">
                  Click the <strong>Install</strong> icon on the right side of the browser address
                  bar to launch MANUU Hostel as a standalone desktop window.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setShowGuide(false)}
              className="mt-5 w-full min-h-[44px] rounded-xl bg-purple-700 py-2.5 text-sm font-medium text-white hover:bg-purple-800 transition-colors"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </>
  );
};
