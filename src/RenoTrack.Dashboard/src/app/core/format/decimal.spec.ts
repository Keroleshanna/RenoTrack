import { decimalText, hasCentsAtMost, parseDecimal } from './decimal';

describe('parseDecimal', () => {
  const read: readonly (readonly [string, number | null])[] = [
    ['12', 12],
    ['12,5', 12.5],
    ['12.5', 12.5],
    ['9460,50', 9460.5],
    ['1.234', 1234],
    ['1.234,56', 1234.56],
    ['1.234.567,8', 1234567.8],
    ['1,234.56', 1234.56],
    ['0.125', 0.125],
    ['0,125', 0.125],
    [' 99 € ', 99],
    ['', null],
    ['zwölf', null],
    ['-5', null],
    ['1,2,3', null],
    ['12,', null],
  ];

  for (const [text, value] of read) {
    it(`reads "${text}" as ${value}`, () => expect(parseDecimal(text)).toBe(value));
  }

  it('writes a value back with a comma', () => {
    expect(decimalText(9460.5)).toBe('9460,5');
    expect(parseDecimal(decimalText(1234.56))).toBe(1234.56);
  });

  it('knows a third decimal', () => {
    expect(hasCentsAtMost(1.1)).toBeTrue();
    expect(hasCentsAtMost(0.125)).toBeFalse();
  });
});
