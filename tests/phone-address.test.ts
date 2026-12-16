import { normalizePhone, formatPhone } from '../src/shared/phone.ts';
import { addressKey } from '../src/shared/address.ts';
import { isAbsentee } from '../src/shared/contact.ts';

describe('normalizePhone', () => {
  it.each([
    ['(727) 555-0100', '7275550100'],
    ['727.555.0100', '7275550100'],
    ['+1 727 555 0100', '7275550100'],
    ['17275550100', '7275550100'],
    ['7275550100', '7275550100'],
  ])('%s -> %s', (raw, out) => expect(normalizePhone(raw)).toBe(out));
  it('rejects partial numbers', () => {
    expect(normalizePhone('555-0100')).toBeNull();
    expect(normalizePhone('')).toBeNull();
  });
  it('formats', () => expect(formatPhone('7275550100')).toBe('(727) 555-0100'));
});

describe('addressKey', () => {
  it('treats common spellings as the same address', () => {
    expect(addressKey('123 Main Street North', '33701')).toBe(
      addressKey('123 main st. n', '33701-1234'),
    );
    expect(addressKey('45 Bay Avenue, Apt 2')).toBe(addressKey('45 bay ave # 2'));
  });
  it('returns null for empty', () => expect(addressKey('  ')).toBeNull());
});

describe('isAbsentee', () => {
  it('is false when owner mails to the property', () => {
    expect(
      isAbsentee({
        propertyAddress: '12 Palm Ln',
        ownerMailingAddress: '12 PALM LN, LARGO FL 33770',
      }),
    ).toBe(false);
  });
  it('is true when mailing address differs', () => {
    expect(
      isAbsentee({ propertyAddress: '12 Palm Ln', ownerMailingAddress: '9 Oak St, Akron OH' }),
    ).toBe(true);
  });
  it('is false when either is unknown', () => {
    expect(isAbsentee({ propertyAddress: '12 Palm Ln', ownerMailingAddress: null })).toBe(false);
  });
});
