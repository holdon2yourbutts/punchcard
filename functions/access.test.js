import { describe, expect, it } from 'vitest';
import { isAllowed, parseAllowed } from './access.js';

describe('parseAllowed', () => {
  it('splits on commas and spaces, lowercased', () => {
    expect([...parseAllowed(' A@x.com, b@y.com\nc@z.com ')]).toEqual(['a@x.com', 'b@y.com', 'c@z.com']);
  });
  it('is empty for nothing', () => {
    expect(parseAllowed('').size).toBe(0);
    expect(parseAllowed(undefined).size).toBe(0);
  });
});

describe('isAllowed', () => {
  const allowed = parseAllowed('me@example.com');
  it('lets in a verified email on the list, in any case', () => {
    expect(isAllowed({ email: 'Me@Example.com', email_verified: true }, allowed)).toBe(true);
    expect(isAllowed({ email: 'me@example.com', emailVerified: true }, allowed)).toBe(true);
  });
  it('turns away others, unverified emails and missing tokens', () => {
    expect(isAllowed({ email: 'someone@example.com', email_verified: true }, allowed)).toBe(false);
    expect(isAllowed({ email: 'me@example.com', email_verified: false }, allowed)).toBe(false);
    expect(isAllowed({ email: 'me@example.com' }, allowed)).toBe(false);
    expect(isAllowed(undefined, allowed)).toBe(false);
  });
  it('lets nobody in with an empty list', () => {
    expect(isAllowed({ email: 'me@example.com', email_verified: true }, parseAllowed(''))).toBe(false);
  });
});
