import { ruby } from './logic';

export type Kid = Node | string | null | false | undefined;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (typeof v === 'function') el.addEventListener(k, v as EventListener);
    else if (k === 'html') el.innerHTML = String(v);
    else if (k === 'aria-pressed') el.setAttribute(k, String(v));
    else if (v !== undefined && v !== false) el.setAttribute(k, v === true ? '' : String(v));
  }
  el.append(...kids.filter((x): x is Node | string => !!x));
  return el;
}

export const button = (cls: string, label: Kid, click: (e: Event) => void, props: Record<string, unknown> = {}): HTMLButtonElement =>
  h('button', { type: 'button', class: cls, click, ...props }, label);

/** Japanese with its furigana. */
export function written(text: string, reading: string): Node[] {
  return ruby(text, reading).map(([t, r]) => (r ? h('ruby', {}, t, h('rt', {}, r)) : document.createTextNode(t)));
}
