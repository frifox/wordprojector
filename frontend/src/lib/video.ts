import { alertDialog } from '../components/Modal';
import { t } from '../i18n';
import { probeVideo } from './probeVideo';

export { probeVideo } from './probeVideo';
export type { VideoProbe } from './probeVideo';
import type { Slide } from './types';

/** Where the page can load a video slide that is not saved yet from: the file where it lies. */
export const videoSourceURL = (s: Slide) => `/api/media/file?path=${encodeURIComponent(s.path)}`;

/** Tells the person which videos this computer cannot play. */
export function warnUnplayable(names: string[]) {
  alertDialog(t('These videos cannot be played on this computer'), `${names.join('\n')}\n\n${t('This computer has no codec for them. Another format, such as MP4 (H.264), usually works.')}`);
}

/**
 * The video slides in a list that was just made by the program: each is played for a moment to see that this computer can play it,
 * and a frame of it becomes its picture (a plain one stays when no usable frame came). The ones that cannot be played are left out, and the person is told which.
 */
export async function finishVideoSlides(list: Slide[]): Promise<Slide[]> {
  const out: Slide[] = [];
  const failed: string[] = [];
  for (const s of list) {
    if (!s.video || !s.temp) { out.push(s); continue; }
    const probe = await probeVideo(videoSourceURL(s));
    if (!probe.playable) { failed.push(s.name); continue; }
    if (probe.frame) {
      try {
        await fetch(`/api/slideshows/poster?temp=${encodeURIComponent(s.temp)}`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: probe.frame });
      } catch { /* the slide keeps its plain picture */ }
    }
    out.push(s);
  }
  if (failed.length) warnUnplayable(failed);
  return out;
}
