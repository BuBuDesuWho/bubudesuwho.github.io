import { SlotState, type Slot } from '../types';

/** How long an unanswered line stays chosen after its end: people name a voice a moment after hearing it. */
export const LATE_S = 1.2;

const unanswered = (s: Slot) => s.state !== SlotState.Correct && !s.revealed && s.choices.length === 0;

/** With nobody singing, a line that went by unanswered can still be offered for this long. */
const QUIET_S = 5;

/**
 * The line to have chosen as the song plays, or null to leave things as they are.
 * `on` is the line the song last chose. While nobody has answered it, it keeps its
 * place for LATE_S past its end; lines that went by meanwhile then get their turn.
 */
export function lineToFollow(lines: Slot[], on: Slot | null, time: number): Slot | null {
  const now = lines.filter((s) => time >= s.range[0] && time < s.range[1]).pop() ?? null;
  if (!on || on === now || time < on.range[0] || time >= on.range[1] + QUIET_S) return now;
  if (unanswered(on) && time < on.range[1] + LATE_S) return on;
  const wait = now ? LATE_S : QUIET_S;
  return lines.find((s) => s.range[0] > on.range[0] && s.range[0] <= time && time < s.range[1] + wait && unanswered(s)) ?? now;
}
