import './win.css';
import { about, claimGames, gameCounts, homeGroup, LOOKS, needed, pictureUrl, singerName } from './album';
import { loadIndex } from './config';
import { h } from './dom';
import { groupLabel } from './groups';
import { stepsAt, type Game } from './rewards';

// What finishing a game has won, for the end of its round. Loaded only then, so
// a game page carries no outfits and asks for no pictures before its answer is out.

/** The song a finished round was about. `again`: Play had it cleared before this run. */
export interface Finish { game: Game; song: string; again?: boolean }

const LEFT: Record<Game, (n: number, group: string) => string> = {
  play: () => '',
  bubudle: (n, group) => `Solve ${n} more ${group} ${n === 1 ? 'daily' : 'dailies'} to win the next picture.`,
  utadle: (n, group) => `Name ${n} more ${group} ${n === 1 ? 'song' : 'songs'} to win the next picture.`,
};

/** Gives what's owed and says so; null when there's nothing to say. */
export async function winSection({ game, song, again = false }: Finish): Promise<HTMLElement | null> {
  const songs = await loadIndex();
  const entry = songs.find((s) => s.id === song);
  const group = entry && homeGroup(entry.group);
  if (!group || !LOOKS[group]) return null;

  const counts = gameCounts(songs, game === 'play' ? song : undefined);
  const given = claimGames(counts);
  const have = counts[game][group] ?? 0;
  // Only this round's own step is news; the rest were won before pictures could be.
  const step = !again && stepsAt(game, have) > stepsAt(game, have - 1);
  const own = step ? given.find((g) => g.game === game && g.group === group)?.pics.slice(-1)[0] : undefined;
  const earlier = given.reduce((n, g) => n + g.pics.length, 0) - (own ? 1 : 0);
  const next = needed(game, group);
  const left = !own && next && next > have ? LEFT[game](next - have, groupLabel(group)) : '';
  if (!own && !earlier && !left) return null;

  const album = `album.html#${group}`;
  const picture = own && about(own);
  return h('div', { class: 'al-win' },
    picture && h('a', { class: 'al-win-pic', href: `${album}/${picture.id}/${own}`, 'aria-label': `${singerName(group, picture.id)} in your album` },
      h('img', { src: pictureUrl(group, own), width: 260, height: 420, alt: '' })),
    h('div', {},
      picture && h('b', {}, 'You won a picture'),
      picture && h('p', {}, [singerName(group, picture.id), picture.outfit?.name].filter(Boolean).join(', ')),
      earlier > 0 && h('p', {}, `Your earlier games won ${earlier}${own ? ' more' : earlier === 1 ? ' picture' : ' pictures'}.`),
      left && h('p', {}, left),
      (picture || earlier > 0) && h('a', { href: album }, 'See your album')));
}
