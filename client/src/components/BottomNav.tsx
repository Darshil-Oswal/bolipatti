import { Mic, ReceiptText, Wallet } from 'lucide-react';

export type TabId = 'speak' | 'jobs' | 'vault';

interface BottomNavProps {
  activeTab: TabId;
  onTabChange: (tab: TabId) => void;
}

const TABS: { id: TabId; label: string; Icon: typeof Mic }[] = [
  { id: 'speak', label: 'Speak', Icon: Mic },
  { id: 'jobs', label: 'Jobs', Icon: ReceiptText },
  { id: 'vault', label: 'Vault', Icon: Wallet },
];

export function BottomNav({ activeTab, onTabChange }: BottomNavProps) {
  return (
    <nav
      aria-label="Primary navigation"
      className="sticky bottom-0 z-20 mx-3 mb-3 mt-auto rounded-2xl border border-bp-border bg-white/95 px-2 py-1.5 shadow-card backdrop-blur-md"
    >
      <div className="grid grid-cols-3 gap-1">
        {TABS.map(({ id, label, Icon }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onTabChange(id)}
              aria-current={active ? 'page' : undefined}
              className={`flex flex-col items-center justify-center gap-0.5 rounded-xl py-1.5 text-xs font-semibold transition-colors ${
                active
                  ? 'text-bp-emerald'
                  : 'text-bp-slate hover:text-bp-navy'
              }`}
            >
              <Icon
                className={`h-5 w-5 transition-transform ${
                  active ? 'scale-105 stroke-[2.25]' : 'stroke-[1.75]'
                }`}
              />
              <span>{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
