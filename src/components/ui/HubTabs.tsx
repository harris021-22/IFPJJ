import type { LucideIcon } from 'lucide-react';

export interface HubTabItem<T extends string = string> {
  id: T;
  label: string;
  icon?: LucideIcon;
  badge?: number;
}

interface HubTabsProps<T extends string = string> {
  tabs: readonly HubTabItem<T>[];
  activeTab: T;
  onChange: (id: T) => void;
  className?: string;
}

/**
 * Barra de abas reutilizável para telas unificadas (hubs) do sistema.
 */
export function HubTabs<T extends string = string>({
  tabs,
  activeTab,
  onChange,
  className = 'mb-5',
}: HubTabsProps<T>) {
  return (
    <div
      role="tablist"
      className={`${className} flex flex-wrap gap-2 rounded-2xl border border-slate-200 bg-white p-1.5 shadow-2xs`}
    >
      {tabs.map((item) => {
        const Icon = item.icon;
        const active = activeTab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={active}
            onClick={() => onChange(item.id)}
            className={`inline-flex min-h-10 items-center gap-2 rounded-xl px-4 py-2 text-xs font-bold transition-colors sm:text-sm ${
              active
                ? 'bg-[#0F172A] text-white'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            {Icon ? <Icon className="h-4 w-4 shrink-0" /> : null}
            <span>{item.label}</span>
            {item.badge !== undefined && item.badge > 0 ? (
              <span
                className={`tabular-nums rounded-full px-2 py-0.5 text-[10px] font-extrabold ${
                  active ? 'bg-[#C81E1E] text-white' : 'bg-red-100 text-[#C81E1E]'
                }`}
              >
                {item.badge}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
