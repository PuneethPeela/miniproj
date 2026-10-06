import { describe, expect, it } from 'vitest';
import {
  COLLEGE_DOMAIN,
  MIN_PASSWORD_LENGTH,
  PASSWORD_TOO_SHORT_MESSAGE,
  deriveRollNumber,
  isCollegeEmail,
  normalizeEmail,
  passwordStrength,
  rollNumberMatchesEmail,
} from './account-rules';

describe('normalizeEmail', () => {
  it('trims whitespace and lowercases', () => {
    expect(normalizeEmail('  Student206@Matrusri.EDU.IN  ')).toBe('student206@matrusri.edu.in');
  });

  it('leaves an already normalized email untouched', () => {
    expect(normalizeEmail('student206@matrusri.edu.in')).toBe('student206@matrusri.edu.in');
  });
});

describe('isCollegeEmail', () => {
  it('accepts an address on the college domain', () => {
    expect(isCollegeEmail(`student206@${COLLEGE_DOMAIN}`)).toBe(true);
  });

  it('is case-insensitive and ignores surrounding whitespace', () => {
    expect(isCollegeEmail(`  Student206@${COLLEGE_DOMAIN.toUpperCase()} `)).toBe(true);
  });

  it('rejects other domains', () => {
    expect(isCollegeEmail('student206@gmail.com')).toBe(false);
  });

  it('rejects subdomains of the college domain', () => {
    expect(isCollegeEmail('student206@mail.matrusri.edu.in')).toBe(false);
  });

  it('rejects a missing local part', () => {
    expect(isCollegeEmail(`@${COLLEGE_DOMAIN}`)).toBe(false);
  });
});

describe('deriveRollNumber', () => {
  it('takes the last 3 characters of the local part', () => {
    expect(deriveRollNumber('bcd206@matrusri.edu.in')).toBe('206');
  });

  it('normalizes case before deriving', () => {
    expect(deriveRollNumber('ABC206@MATRUSRI.EDU.IN')).toBe('206');
  });

  it('returns the whole local part when it is shorter than 3 characters', () => {
    expect(deriveRollNumber('ab@matrusri.edu.in')).toBe('ab');
  });

  it('handles an email without an @ sign', () => {
    expect(deriveRollNumber('x206')).toBe('206');
  });
});

describe('rollNumberMatchesEmail', () => {
  it('accepts the derived roll number', () => {
    expect(rollNumberMatchesEmail('206', 'bcd206@matrusri.edu.in')).toBe(true);
  });

  it('ignores whitespace around the roll number', () => {
    expect(rollNumberMatchesEmail(' 206 ', 'bcd206@matrusri.edu.in')).toBe(true);
  });

  it('rejects a mismatched roll number', () => {
    expect(rollNumberMatchesEmail('207', 'bcd206@matrusri.edu.in')).toBe(false);
  });

  it('rejects when the email local part is too short to yield a roll number', () => {
    expect(rollNumberMatchesEmail('ab', 'ab@matrusri.edu.in')).toBe(false);
  });
});

describe('password rules', () => {
  it('exposes the shared minimum length', () => {
    expect(MIN_PASSWORD_LENGTH).toBe(8);
    expect(PASSWORD_TOO_SHORT_MESSAGE).toContain('8');
  });
});

describe('passwordStrength', () => {
  it('scores an empty password as Weak with no fill', () => {
    const strength = passwordStrength('');
    expect(strength.score).toBe(0);
    expect(strength.label).toBe('Weak');
    expect(strength.percent).toBe(0);
  });

  it('scores a short lowercase-only password as Weak', () => {
    const strength = passwordStrength('abcdefgh');
    expect(strength.score).toBe(1);
    expect(strength.label).toBe('Weak');
    expect(strength.percent).toBe(17);
    expect(strength.barClass).toBe('bg-red-500');
    expect(strength.textClass).toBe('text-red-600');
  });

  it('scores mixed-case + digit + symbol password as Strong', () => {
    const strength = passwordStrength('Abcdefgh1!');
    expect(strength.score).toBe(4);
    expect(strength.label).toBe('Strong');
    expect(strength.percent).toBe(67);
    expect(strength.barClass).toBe('bg-indigo-500');
  });

  it('scores a long, varied password as Very Strong', () => {
    const strength = passwordStrength('Abcdefghijklmnop1!');
    expect(strength.score).toBe(6);
    expect(strength.label).toBe('Very Strong');
    expect(strength.percent).toBe(100);
    expect(strength.barClass).toBe('bg-green-500');
    expect(strength.textClass).toBe('text-green-600');
  });

  it('scores a password below the minimum as Medium when variety compensates', () => {
    const strength = passwordStrength('Abcdef1');
    expect(strength.label).toBe('Medium');
    expect(strength.score).toBe(2);
    expect(strength.percent).toBe(33);
  });
});
