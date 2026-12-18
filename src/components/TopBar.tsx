import { Plus } from 'lucide-react';
import type { ActiveTab } from '../types/portfolio.ts';

interface TopBarProps {
  activeTab: ActiveTab;
  onTabChange: (tab: ActiveTab) => void;
  onAddHolding: () => void;
}

const NAV_ITEMS: ReadonlyArray<{ id: ActiveTab; label: string }> = [
  { id: 'portfolio', label: 'ポートフォリオ' },
  { id: 'analytics', label: '分析' },
  { id: 'markets', label: 'マーケット' },
  { id: 'scraper', label: 'データ取得' },
];

export function TopBar({ activeTab, onTabChange, onAddHolding }: TopBarProps) {
  return (
    <div className="border-b border-white/[0.08] bg-[#090B0F]/90">
      <header className="mx-auto flex h-16 max-w-[1320px] items-center justify-between gap-8 px-4 sm:px-6 lg:px-8">
        <a
          href="#top"
          onClick={(e) => {
            e.preventDefault();
            onTabChange('portfolio');
          }}
          className="text-[17px] font-semibold tracking-[-0.02em] text-[#F3F5F8] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#60A5FA] rounded-sm"
        >
          Stock Portfolio
        </a>

        <nav
          aria-label="メインナビゲーション"
          className="hidden md:flex items-center gap-7"
        >
          {NAV_ITEMS.map((item) => {
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onTabChange(item.id)}
                aria-current={isActive ? 'page' : undefined}
                className={`relative py-5 text-[14px] font-medium transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#60A5FA] rounded-sm ${
                  isActive ? 'text-[#F3F5F8]' : 'text-[#9AA3B2] hover:text-[#F3F5F8]'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-[2px] bg-[#F3F5F8]"
                  />
                )}
              </button>
            );
          })}
        </nav>

        <button
          type="button"
          onClick={onAddHolding}
          className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-[#F3F5F8] px-4 text-[13px] font-semibold text-[#090B0F] transition-colors duration-150 hover:bg-white active:scale-[0.99] whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#60A5FA]"
        >
          <Plus className="h-4 w-4 stroke-[2.25]" aria-hidden="true" />
          <span>銘柄を追加</span>
        </button>
      </header>

      <nav
        aria-label="モバイルナビゲーション"
        className="flex md:hidden items-center gap-1 overflow-x-auto border-t border-white/[0.06] px-4 py-1.5"
      >
        {NAV_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onTabChange(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`min-h-[40px] rounded-md px-3 text-[13px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                isActive
                  ? 'bg-white/[0.09] text-[#F3F5F8]'
                  : 'text-[#9AA3B2] hover:text-[#F3F5F8]'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </div>
  );
}
