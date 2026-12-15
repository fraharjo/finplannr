'use client';

import { useState } from 'react';
import { AppShell } from '@/components/AppShell';
import { GoalsView } from '@/components/goals/GoalsView';
import { RecurringBillsView } from '@/components/recurring/RecurringBillsView';
import type { FinancialGoalDTO } from '@/lib/actions/goals-rules';
import type { RecurringBillDTO } from '@/lib/actions/recurring-rules';
import type { WalletDTO } from '@/lib/actions/wallets-rules';

export interface TargetAndRecurringViewProps {
  householdName: string;
  initialTab: 'target' | 'rutin';
  initialGoals: FinancialGoalDTO[];
  goalsMigrationPending: boolean;
  suggestedEmergencyFundTarget: number;
  currentLiquidAssets: number;
  initialPreset?: string | null;
  initialBills: RecurringBillDTO[];
  recurringMigrationPending: boolean;
  wallets: WalletDTO[];
}

export function TargetAndRecurringView({
  householdName,
  initialTab,
  initialGoals,
  goalsMigrationPending,
  suggestedEmergencyFundTarget,
  currentLiquidAssets,
  initialPreset,
  initialBills,
  recurringMigrationPending,
  wallets,
}: TargetAndRecurringViewProps) {
  const [activeTab, setActiveTab] = useState<'target' | 'rutin'>(initialTab);

  return (
    <AppShell
      title="Target & Rutin"
      subtitle={`${householdName} · Target nabung & tagihan bulanan`}
    >
      <div className="space-y-4">
        <div
          role="tablist"
          aria-label="Sub-menu Target dan Rutin"
          className="grid grid-cols-2 gap-1 rounded-xl border border-border bg-surface p-1 shadow-xs"
        >
          {(
            [
              { id: 'target', label: 'Target Nabung' },
              { id: 'rutin', label: 'Tagihan Rutin' },
            ] as const
          ).map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(item.id)}
                className={[
                  'min-h-[40px] rounded-lg px-3 text-xs font-semibold transition-colors',
                  active
                    ? 'bg-accent text-white shadow-xs'
                    : 'text-text-secondary hover:text-text-primary',
                ].join(' ')}
              >
                {item.label}
              </button>
            );
          })}
        </div>

        {activeTab === 'target' ? (
          <GoalsView
            initialGoals={initialGoals}
            migrationPending={goalsMigrationPending}
            suggestedEmergencyFundTarget={suggestedEmergencyFundTarget}
            currentLiquidAssets={currentLiquidAssets}
            initialPreset={initialPreset}
          />
        ) : (
          <RecurringBillsView
            initialBills={initialBills}
            wallets={wallets}
            migrationPending={recurringMigrationPending}
          />
        )}
      </div>
    </AppShell>
  );
}
