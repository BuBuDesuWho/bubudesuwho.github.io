import './win.css';
import { about, claimWins, gatherEvidence, pictureUrl, singerName, wonText } from './album';
import { loadIndex } from './config';
import { h } from './dom';

// What finishing a game has won, for the end of its round. Loaded only then, so
// a game page carries no outfits and asks for no pictures before its answer is out.

/** Puts it in the album and says so; null when nothing was won. */
export async function winSection(): Promise<HTMLElement | null> {
  const won = claimWins(gatherEvidence(await loadIndex()));
  const { outfits: [first, ...others], pics } = won;
  if (!first && !pics.length) return null;

  // One outfit shows three of its girls; otherwise a single picture stands for the lot.
  const front = first ? Object.values(first.outfit.wear).slice(0, others.length ? 1 : 3) : pics.slice(0, 1);
  const { group, id } = about(front[0]);
  const album = `album.html#${group}`;
  return h('div', { class: 'al-win' },
    h('a', { class: `al-win-pic${front.length > 1 ? ' three' : ''}`, href: first ? album : `${album}/${id}/${front[0]}`, 'aria-label': first ? 'Your album' : `${singerName(group, id)} in your album` },
      ...front.map((pic) => h('img', { src: pictureUrl(group, pic), width: 260, height: 420, alt: '' }))),
    h('div', {},
      h('b', {}, first ? (others.length ? `You won ${others.length + 1} outfits` : 'You won an outfit') : pics.length > 1 ? `You won ${pics.length} pictures` : 'You won a picture'),
      h('p', {}, first ? wonText(won) : [...new Set(pics.map((p) => singerName(about(p).group, about(p).id)))].slice(0, 6).join(', ')),
      h('a', { href: album }, 'See your album')));
}
