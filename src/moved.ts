import { showNotice } from './notice';
import { importProfileDoc } from './profile';
import { unpack } from './sync-plan';

// Someone sent on from the old GitHub address, with what they had saved there
// (github-pages/redirect.html). It is added to what is here, like a backup file.

const FROM = 'https://bubudesuwho.github.io';

export async function takeIn(): Promise<void> {
  const text = location.hash.slice('#moved='.length);
  history.replaceState(null, '', location.pathname + location.search);
  // Anyone can write a link; only the old address may bring progress in.
  if (new URL(document.referrer || location.href).origin !== FROM) return;
  try {
    importProfileDoc({ kind: 'bubudesuwho-profile', data: await unpack(text) });
  } catch (err) {
    console.error(err);
    showNotice("Your progress from the old address couldn't be brought over. It is still saved there.");
    return;
  }
  location.reload();
}
