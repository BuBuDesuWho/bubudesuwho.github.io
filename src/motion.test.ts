import { describe, expect, it } from 'vitest';
import { countUp, inkOn, shade } from './motion';

describe('inkOn', () => {
  it('keeps white on dark colours and uses dark ink on pale ones', () => {
    expect(inkOn('#0000a0')).toBe('#fff');
    expect(inkOn('#076CC4')).toBe('#fff');
    expect(inkOn('#FFFFFF')).toBe('#22303f');
    expect(inkOn('#ff0')).toBe('#22303f');
  });
});

describe('shade', () => {
  it('mixes toward white and black', () => {
    expect(shade('#000000', 1)).toBe('rgb(255,255,255)');
    expect(shade('#ffffff', -0.5)).toBe('rgb(128,128,128)');
    expect(shade('#f00', 0)).toBe('rgb(255,0,0)');
  });
});

describe('countUp', () => {
  it('writes the final value at once when there is no time to animate', () => {
    const el = { textContent: '' } as HTMLElement;
    countUp(el, 87, 0, '%');
    expect(el.textContent).toBe('87%');
  });
});
