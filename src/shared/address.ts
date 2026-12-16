const SUFFIXES: Record<string, string> = {
  street: 'st',
  avenue: 'ave',
  av: 'ave',
  boulevard: 'blvd',
  drive: 'dr',
  road: 'rd',
  lane: 'ln',
  court: 'ct',
  circle: 'cir',
  place: 'pl',
  terrace: 'ter',
  parkway: 'pkwy',
  highway: 'hwy',
  way: 'way',
  trail: 'trl',
  square: 'sq',
  point: 'pt',
  north: 'n',
  south: 's',
  east: 'e',
  west: 'w',
  northeast: 'ne',
  northwest: 'nw',
  southeast: 'se',
  southwest: 'sw',
  apartment: 'unit',
  apt: 'unit',
  suite: 'unit',
  ste: 'unit',
  '#': 'unit',
};

/** Key used for duplicate detection: lowercase, no punctuation, standard suffixes. */
export function addressKey(street: string | null | undefined, zip?: string | null): string | null {
  if (!street) return null;
  const words = street
    .toLowerCase()
    .replace(/#/g, ' # ')
    .replace(/[.,]/g, ' ')
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => SUFFIXES[w] ?? w);
  if (words.length === 0) return null;
  const z = (zip ?? '').trim().slice(0, 5);
  return z ? `${words.join(' ')}|${z}` : words.join(' ');
}
