import type { Deal, LocalDate, Settings } from './types.ts';

const cents = (n: number) => Math.round(n * 100) / 100;

/** Gross commission on the deal before the brokerage split. */
export function grossCommission(d: Pick<Deal, 'salePrice' | 'commissionPct'>): number {
  return cents((d.salePrice * d.commissionPct) / 100);
}

/** Take-home = sale price × commission % × split %. */
export function takeHome(d: Pick<Deal, 'salePrice' | 'commissionPct' | 'splitPct'>): number {
  return cents((d.salePrice * d.commissionPct * d.splitPct) / 10_000);
}

/** 0-based quarter of a local date. */
export function quarterOf(date: LocalDate): 0 | 1 | 2 | 3 {
  return Math.floor((Number(date.slice(5, 7)) - 1) / 3) as 0 | 1 | 2 | 3;
}

export interface IncomeSummary {
  year: number;
  quarter: 0 | 1 | 2 | 3;
  /** Closed take-home with a closed date in this calendar year, up to today. */
  ytd: number;
  /** Closed take-home in the current quarter. */
  quarterClosed: number;
  quarterTarget: number;
  yearlyGoal: number;
  goalYear: number;
  /** Take-home on pending deals. Shown, never counted. */
  pending: number;
  closedCount: number;
  pendingCount: number;
}

/** Only closed deals count as income. Pending is reported separately; fell-through is ignored. */
export function incomeSummary(
  deals: Deal[],
  s: Pick<Settings, 'yearlyGoal' | 'goalYear' | 'quarterlyTargets'>,
  today: LocalDate,
): IncomeSummary {
  const year = Number(today.slice(0, 4));
  const quarter = quarterOf(today);
  let ytd = 0;
  let quarterClosed = 0;
  let pending = 0;
  let closedCount = 0;
  let pendingCount = 0;
  for (const d of deals) {
    if (d.status === 'pending') {
      pending += takeHome(d);
      pendingCount++;
    } else if (d.status === 'closed' && d.closedDate) {
      if (d.closedDate > today || Number(d.closedDate.slice(0, 4)) !== year) continue;
      const t = takeHome(d);
      ytd += t;
      closedCount++;
      if (quarterOf(d.closedDate) === quarter) quarterClosed += t;
    }
  }
  return {
    year,
    quarter,
    ytd: cents(ytd),
    quarterClosed: cents(quarterClosed),
    quarterTarget: s.quarterlyTargets[quarter],
    yearlyGoal: s.yearlyGoal,
    goalYear: s.goalYear,
    pending: cents(pending),
    closedCount,
    pendingCount,
  };
}
