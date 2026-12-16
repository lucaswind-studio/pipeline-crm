import type { Contact } from './types.ts';

// Plain outbound links. The app never reads these sites; it only opens them in a new tab.

export const PCPAO_HOME = 'https://www.pcpao.gov/';
export const SUNBIZ_NAME_SEARCH = 'https://search.sunbiz.org/Inquiry/CorporationSearch/ByName';
export const SKIP_GENIE_HOME = 'https://skipgenie.com/';
export const MATRIX_HOME = 'https://stellar.mlsmatrix.com/';

/** PCPAO quick search by address (verified 2026-12-16 to land on the results table). */
export function pcpaoUrl(c: Pick<Contact, 'propertyAddress'>): string {
  const addr = c.propertyAddress?.trim();
  if (!addr) return PCPAO_HOME;
  return `https://www.pcpao.gov/quick-search?qu=1&input=${encodeURIComponent(addr)}&search_option=address`;
}

/** Sunbiz entity-name search for an LLC owner (verified by Lucas 2026-12-16 to land on the results list); the plain search page otherwise. */
export function sunbizUrl(c: Pick<Contact, 'isLLC' | 'ownerOfRecord'>): string {
  const name = c.ownerOfRecord?.trim();
  if (!c.isLLC || !name) return SUNBIZ_NAME_SEARCH;
  return `https://search.sunbiz.org/Inquiry/CorporationSearch/SearchResults?inquiryType=EntityName&searchTerm=${encodeURIComponent(name)}`;
}
