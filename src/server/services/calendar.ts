import type { Repositories } from '../repos/types.ts';
import {
  buildIcs,
  calendarItems,
  calendarRange,
  fingerprint,
  type CalendarItem,
  type CalendarRange,
} from '../../shared/ics.ts';
import type { Clock } from '../../shared/compliance.ts';
import type { Contact } from '../../shared/types.ts';

export interface CalendarStatus {
  lastExportAt: string | null;
  /** Items in the default range differ from what was last exported. */
  changedSinceExport: boolean;
  /** Last export is more than 3 days old (or never happened). */
  stale: boolean;
  upcoming: number;
}

const STALE_MS = 3 * 86_400_000;

export function createCalendarService(repos: Repositories, clock: () => Date) {
  const collect = (
    days?: number,
    preloaded?: Contact[],
  ): { items: CalendarItem[]; range: CalendarRange } => {
    const s = repos.settings.get();
    const clk: Clock = { now: clock(), timeZone: s.timezone };
    const range = calendarRange(clk, days ?? s.calendarRangeDays);
    const items = calendarItems(
      {
        tasks: repos.tasks.listAll(),
        contacts: preloaded ?? repos.contacts.listAll(),
        lastDial: repos.activities.lastDials(),
      },
      s,
      clk,
      range,
    );
    return { items, range };
  };

  return {
    preview(days?: number) {
      return collect(days);
    },

    /** Build the file and remember when, and what, was exported. */
    exportIcs(days?: number): { ics: string; count: number } {
      const { items } = collect(days);
      const now = clock();
      repos.meta.set('lastCalendarExportAt', now.toISOString());
      // The fingerprint always covers the default range, so the banner compares like with like.
      repos.meta.set('lastCalendarExportHash', fingerprint(collect().items));
      return { ics: buildIcs(items, now), count: items.length };
    },

    /** Pass contacts already loaded (the dashboard has them) to skip a second full read. */
    status(preloaded?: Contact[]): CalendarStatus {
      const last = repos.meta.get('lastCalendarExportAt');
      const { items } = collect(undefined, preloaded);
      const hash = repos.meta.get('lastCalendarExportHash');
      return {
        lastExportAt: last,
        changedSinceExport: last !== null && hash !== fingerprint(items),
        stale: !last || clock().getTime() - Date.parse(last) > STALE_MS,
        upcoming: items.length,
      };
    },
  };
}
