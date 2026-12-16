/**
 * Normalize a US phone number to 10 digits. Accepts "(727) 555-0100", "727.555.0100",
 * "+1 727 555 0100", "17275550100". Returns null if it is not a 10-digit US number.
 */
export function normalizePhone(raw: string): string | null {
  const digits = raw.replace(/\D/g, '');
  if (digits.length === 10) return digits;
  if (digits.length === 11 && digits.startsWith('1')) return digits.slice(1);
  return null;
}

export function formatPhone(n: string): string {
  if (!/^\d{10}$/.test(n)) return n;
  return `(${n.slice(0, 3)}) ${n.slice(3, 6)}-${n.slice(6)}`;
}
