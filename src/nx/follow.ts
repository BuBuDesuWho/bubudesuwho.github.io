import { SlotState, type Slot } from '../types';

const unanswered = (s: Slot) => s.state !== SlotState.Correct && !s.revealed && s.choices.length === 0;

/** With nobody singing, a line that went by unanswered can still be offered for this long. */
const QUIET_S = 5;

/**
 * The line to have chosen as the song plays, or null to leave things as they are.
 * It is always the line being sung, so the highlight never trails the music. In a gap,
 * a line after `on` (the one the song last chose) that went by unanswered gets its turn.
 */
export function lineToFollow(lines: Slot[], on: Slot | null, time: number): Slot | null {
  const now = lines.filter((s) => time >= s.range[0] && time < s.range[1]).pop() ?? null;
  if (now || !on || time < on.range[0] || time >= on.range[1] + QUIET_S) return now;
  if (unanswered(on)) return on;
  return lines.find((s) => s.range[0] > on.range[0] && s.range[0] <= time && time < s.range[1] + QUIET_S && unanswered(s)) ?? null;
}
