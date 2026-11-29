import { AudioLines, Cpu, WifiOff } from 'lucide-react';
import type { AppLanguage, EngineMode } from '../types/job';

interface TopBarProps {
  language: AppLanguage;
  onLanguageChange: (lang: AppLanguage) => void;
  engineMode: EngineMode | null;
  statusError: boolean;
  isOffline?: boolean;
}

const LANGUAGES: { code: AppLanguage; label: string }[] = [
  { code: 'hi-IN', label: 'HI' },
  { code: 'mr-IN', label: 'MR' },
  { code: 'en-IN', label: 'EN' },
];

export function TopBar({
  language,
  onLanguageChange,
  engineMode,
  statusError,
  isOffline = false,
}: TopBarProps) {
  const isHybrid = engineMode === 'hybrid_ai';

  return (
    <header className="flex items-start justify-between px-5 pt-4 pb-2">
      <div className="pt-0.5">
        <span className="text-[22px] font-extrabold tracking-tight text-bp-navy">
          BoliPatti
        </span>
      </div>

      <div className="flex flex-col items-end gap-1.5">
        {/* HI | MR | EN Language Switcher */}
        <div
          role="group"
          aria-label="Language selector"
          className="inline-flex items-center rounded-full border border-bp-navy/20 bg-white/80 p-0.5 shadow-sm backdrop-blur-sm"
        >
          {LANGUAGES.map((item, idx) => {
            const active = language === item.code;
            return (
              <div key={item.code} className="flex items-center">
                {idx > 0 && (
                  <span className="h-3 w-px bg-bp-navy/20" aria-hidden="true" />
                )}
                <button
                  type="button"
                  onClick={() => onLanguageChange(item.code)}
                  aria-pressed={active}
                  className={`rounded-full px-2.5 py-0.5 text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-bp-navy text-white'
                      : 'text-bp-navy/75 hover:text-bp-navy'
                  }`}
                >
                  {item.label}
                </button>
              </div>
            );
          })}
        </div>

        {/* Live Mode Pill from /api/status + Offline Badge */}
        <div className="flex items-center gap-1.5">
          {isOffline && (
            <span className="inline-flex items-center gap-1 rounded-full bg-bp-amberBg px-2 py-0.5 text-[10px] font-bold text-bp-amberText">
              <WifiOff className="h-3 w-3" />
              <span>Saved Offline</span>
            </span>
          )}
          <div
            title={
              statusError
                ? 'Could not reach /api/status — defaulting to Local Mode'
                : isHybrid
                  ? 'Cloud AI key detected'
                  : 'Zero-key offline-first local engine'
            }
            className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold tracking-tight ${
              isHybrid
                ? 'bg-bp-mint text-bp-mintText'
                : 'bg-bp-mint/80 text-bp-mintText'
            }`}
          >
            {isHybrid ? (
              <AudioLines className="h-3 w-3 text-bp-emerald" />
            ) : (
              <Cpu className="h-3 w-3 text-bp-emerald" />
            )}
            <span>
              {engineMode === null
                ? 'Checking...'
                : isHybrid
                  ? 'Hybrid AI'
                  : 'Local Mode'}
            </span>
          </div>
        </div>
      </div>
    </header>
  );
}
