import { formatCents } from '../../utils/bankingMath';

interface MonthlyStat {
  month: string;
  income: number;
  expense: number;
}

export function IncomeExpenseChart({ data }: { data: MonthlyStat[] }) {
  if (!data.length) {
    return (
      <div className="h-52 flex items-center justify-center text-sm text-slate-500 dark:text-slate-400">
        No monthly cashflow records available yet.
      </div>
    );
  }

  const maxVal = Math.max(...data.flatMap((d) => [d.income, d.expense]), 1000);
  const chartHeight = 160;

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
        <span>Monthly Cashflow (USD)</span>
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-blue-600 dark:bg-blue-400 inline-block" />
            Income
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-cyan-500 dark:bg-cyan-400 inline-block" />
            Expense
          </span>
        </div>
      </div>

      <div className="grid grid-cols-6 gap-3 items-end pt-4 border-b border-slate-200 dark:border-slate-800 pb-2">
        {data.map((item) => {
          const incH = Math.max(8, Math.round((item.income / maxVal) * chartHeight));
          const expH = Math.max(8, Math.round((item.expense / maxVal) * chartHeight));
          return (
            <div key={item.month} className="flex flex-col items-center gap-2">
              <div className="flex items-end gap-1.5 h-40">
                <div
                  title={`Income: $${item.income.toLocaleString()}`}
                  style={{ height: `${incH}px` }}
                  className="w-4 sm:w-5 rounded-t bg-gradient-to-t from-blue-700 to-blue-500 dark:from-blue-600 dark:to-blue-400 transition-all"
                />
                <div
                  title={`Expense: $${item.expense.toLocaleString()}`}
                  style={{ height: `${expH}px` }}
                  className="w-4 sm:w-5 rounded-t bg-gradient-to-t from-cyan-600 to-cyan-400 transition-all"
                />
              </div>
              <span className="text-xs font-medium text-slate-600 dark:text-slate-300 tabular-nums">
                {item.month}
              </span>
            </div>
          );
        })}
      </div>

      <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 tabular-nums">
        <span>Peak Month: ${Math.max(...data.map((d) => d.income)).toLocaleString()}</span>
        <span>6-Month Net Positive</span>
      </div>
    </div>
  );
}

interface SpendingItem {
  category: string;
  amountCents: number;
}

export function SpendingAnalysisChart({ items }: { items: SpendingItem[] }) {
  const total = items.reduce((s, i) => s + i.amountCents, 0) || 1;
  const colors = ['bg-blue-600', 'bg-cyan-500', 'bg-amber-500', 'bg-indigo-500'];

  return (
    <div className="space-y-4">
      {items.map((item, idx) => {
        const pct = Math.round((item.amountCents / total) * 100);
        return (
          <div key={item.category} className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-200">{item.category}</span>
              <span className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                {formatCents(item.amountCents)} ({pct}%)
              </span>
            </div>
            <div className="h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                style={{ width: `${Math.max(4, pct)}%` }}
                className={`h-full rounded-full ${colors[idx % colors.length]}`}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}
