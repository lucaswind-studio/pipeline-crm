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
