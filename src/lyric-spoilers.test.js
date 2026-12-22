import { expect, it } from 'vitest';
import { labelIn, spoilers } from '../scripts/check-spoilers.mjs';

const names = ['Kotori', 'ことり', '花陽', '絵里', 'RM', 'Jungkook'];

it('knows a singer label from a name in the words', () => {
  expect(labelIn('ことり）知られてないよ No brand', names)).toBe('ことり）');
  expect(labelIn('花陽・絵里）(Oh yeah!)', names)).toBe('花陽・絵里）');
  expect(labelIn('[RM/Jungkook] who are you?', names)).toBe('[RM/Jungkook]');
  expect(labelIn('Kotori: mada mada', names)).toBe('Kotori:');
  expect(labelIn('Dandy voice (Jungkook)', names)).toBe('');
  expect(labelIn('(Kotori)', names)).toBe('');
  expect(labelIn('ことりの歌', names)).toBe('');
});

it('no song shows who sings a line in its lyrics', () => {
  expect(spoilers().map((s) => `${s.file} line ${s.line}: ${s.text}`)).toEqual([]);
});
