import { describe, expect, it } from 'vitest';
import { PAY_CODES } from './payCodes';
import { projectedPunches } from './project';

const shift = { start: '14:00', end: '22:30' };
const e = (code: string, start: string, end: string) => ({ code, start, end });

describe('projectedPunches', () => {
  it('uses the shift alone when nothing is logged', () => {
    expect(projectedPunches(shift, [], PAY_CODES)).toEqual([{ in: '14:00', out: '22:30' }]);
  });
  it('joins early OT onto the shift', () => {
    expect(projectedPunches(shift, [e('VOT', '06:00', '14:00')], PAY_CODES)).toEqual([{ in: '06:00', out: '22:30' }]);
  });
  it('keeps OT after an overnight shift in one stretch', () => {
    expect(projectedPunches({ start: '22:00', end: '06:30' }, [e('VOT', '06:30', '10:30')], PAY_CODES)).toEqual([{ in: '22:00', out: '10:30' }]);
  });
  it('keeps separate stretches separate', () => {
    expect(projectedPunches(shift, [e('VOT', '23:00', '01:00')], PAY_CODES)).toEqual([{ in: '14:00', out: '22:30' }, { in: '23:00', out: '01:00' }]);
  });
  it('leaves out paid non-worked time', () => {
    expect(projectedPunches(shift, [e('PTO', '18:00', '22:30')], PAY_CODES)).toEqual([{ in: '14:00', out: '18:00' }]);
    expect(projectedPunches(shift, [e('PTO', '14:00', '22:30')], PAY_CODES)).toEqual([]);
  });
  it('projects a time trade (TTW) in place of your own shift', () => {
    expect(projectedPunches({ start: '15:00', end: '23:30' }, [e('TTW', '14:00', '22:30')], PAY_CODES)).toEqual([{ in: '14:00', out: '22:30' }]);
  });
  it('projects a full shift trade (STW) in place of your own shift, but PSTW on top of it', () => {
    expect(projectedPunches(shift, [e('STW', '15:00', '23:30')], PAY_CODES)).toEqual([{ in: '15:00', out: '23:30' }]);
    expect(projectedPunches(shift, [e('PSTW', '10:00', '14:00')], PAY_CODES)).toEqual([{ in: '10:00', out: '22:30' }]);
  });
  it('treats a full day of paid-not-worked time with no times as a day off', () => {
    expect(projectedPunches(shift, [{ code: 'HOL', start: '', end: '' }], PAY_CODES)).toEqual([]);
    expect(projectedPunches(shift, [{ code: 'PTO', start: '', end: '', hours: 8 }], PAY_CODES)).toEqual([]);
    expect(projectedPunches(shift, [{ code: 'ONW', start: '', end: '', hours: 2 }], PAY_CODES)).toEqual([{ in: '14:00', out: '22:30' }]);
  });
  it('needs no punches for hours-only worked entries', () => {
    expect(projectedPunches(shift, [{ code: 'TRO', start: '', end: '', hours: 2 }], PAY_CODES)).toEqual([{ in: '14:00', out: '22:30' }]);
  });
  it('works with no shift, and ignores unknown codes', () => {
    expect(projectedPunches(undefined, [e('VOT', '06:00', '12:00'), e('NOPE', '13:00', '14:00')], PAY_CODES)).toEqual([{ in: '06:00', out: '12:00' }]);
    expect(projectedPunches(undefined, [], PAY_CODES)).toEqual([]);
  });
});
