import { addDays, isWeekday, localDateOf } from '../src/shared/time.ts';

describe('localDateOf', () => {
  const tz = 'America/New_York';
  it('uses the local date, not UTC, around midnight', () => {
    // 11:30 PM Eastern on Dec 16 is already Dec 17 in UTC.
    expect(localDateOf(new Date('2026-12-17T04:30:00Z'), tz)).toBe('2026-12-16');
    expect(localDateOf(new Date('2026-12-17T05:00:00Z'), tz)).toBe('2026-12-17');
  });
  it('handles daylight saving time', () => {
    expect(localDateOf(new Date('2026-07-01T03:59:00Z'), tz)).toBe('2026-06-30');
    expect(localDateOf(new Date('2026-07-01T04:00:00Z'), tz)).toBe('2026-07-01');
  });
});

describe('date arithmetic', () => {
  it('adds days across months and DST', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-07', 2)).toBe('2026-03-09');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
  it('knows weekdays', () => {
    expect(isWeekday('2026-12-16')).toBe(true); // Wednesday
    expect(isWeekday('2026-12-19')).toBe(false); // Saturday
    expect(isWeekday('2026-12-20')).toBe(false); // Sunday
  });
});
