export const money = (n: number) =>
  n.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });

/** "today at 3:04 PM", "yesterday at ...", or a date. */
export function relativeTime(iso: string | null, timeZone: string, now = new Date()): string {
  if (!iso) return 'never';
  const d = new Date(iso);
  const dayFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const time = d.toLocaleTimeString('en-US', { timeZone, hour: 'numeric', minute: '2-digit' });
  const today = dayFmt.format(now);
  const yesterday = dayFmt.format(new Date(now.getTime() - 86_400_000));
  const day = dayFmt.format(d);
  if (day === today) return `today at ${time}`;
  if (day === yesterday) return `yesterday at ${time}`;
  return `${d.toLocaleDateString('en-US', { timeZone, month: 'short', day: 'numeric' })} at ${time}`;
}

export function shortDate(iso: string | null, timeZone: string): string {
  if (!iso) return '—';
  // Local dates (YYYY-MM-DD) are shown as-is in the user's calendar, not shifted by time zone.
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) {
    const [y, m, d] = iso.split('-').map(Number) as [number, number, number];
    return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-US', {
      timeZone: 'UTC',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  }
  return new Date(iso).toLocaleDateString('en-US', {
    timeZone,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function dateTime(iso: string, timeZone: string): string {
  return new Date(iso).toLocaleString('en-US', {
    timeZone,
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}
