import { h } from '../dom';
import { ruby } from './logic';

export { button, h, type Kid } from '../dom';

/** Japanese with its furigana. */
export function written(text: string, reading: string): Node[] {
  return ruby(text, reading).map(([t, r]) => (r ? h('ruby', {}, t, h('rt', {}, r)) : document.createTextNode(t)));
}
