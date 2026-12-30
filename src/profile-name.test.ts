import { expect, it } from 'vitest';
import { backupName } from './profile';

it('names a backup after its device and the time there', () => {
  const at = new Date(2026, 11, 30, 17, 2);
  const name = (agent: string, touch = 0) => backupName('anime', agent, touch, at);
  expect(name('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/143')).toBe('bubudesuwho-mac-2026-12-30-1702.json');
  expect(name('Mozilla/5.0 (Linux; Android 10; K) Chrome/143 Mobile', 5)).toBe('bubudesuwho-android-2026-12-30-1702.json');
  expect(name('Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)', 5)).toBe('bubudesuwho-iphone-2026-12-30-1702.json');
  expect(name('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Version/19 Safari', 5)).toBe('bubudesuwho-ipad-2026-12-30-1702.json');
  expect(name('Mozilla/5.0 (Windows NT 10.0; Win64; x64)')).toBe('bubudesuwho-windows-2026-12-30-1702.json');
  expect(backupName('kpop', 'X11; Linux x86_64', 0, at)).toBe('whoranghae-linux-2026-12-30-1702.json');
});
