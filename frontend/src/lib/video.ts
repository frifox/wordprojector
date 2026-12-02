import { alertDialog } from '../components/Modal';
import { t } from '../i18n';
import type { Slide } from './types';

/** Where the page can load a video slide that is not saved yet from: the file where it lies. */
export const videoSourceURL = (s: Slide) => `/api/media/file?path=${encodeURIComponent(s.path)}`;

/**
 * Loads a video in a hidden player, as far as its first frames. It answers with a JPEG of a frame (for the pictures of the slide
 * in lists), or null when this computer cannot play the video: the web view plays what the codecs of the computer allow, so
 * this is also how a format that cannot be played is told.
 */
export function videoFrame(url: string, timeoutMs = 20000): Promise<Blob | null> {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    v.muted = true;
    v.preload = 'auto';
    v.playsInline = true;
    let done = false;
    const finish = (b: Blob | null) => {
      if (done) return;
      done = true;
      window.clearTimeout(timer);
      v.removeAttribute('src');
      v.load();
      resolve(b);
    };
    const timer = window.setTimeout(() => finish(null), timeoutMs);
    v.onerror = () => finish(null);
    v.onloadedmetadata = () => {
      if (!v.videoWidth) return finish(null); // an audio file, or a video the computer has no decoder for
      try { v.currentTime = Math.min(2, (v.duration || 1) / 10); } catch { /* seeked by the first frame below */ }
    };
    v.onseeked = () => {
      const w = Math.min(640, v.videoWidth);
      const c = document.createElement('canvas');
      c.width = w;
      c.height = Math.max(1, Math.round((w * v.videoHeight) / v.videoWidth));
      const ctx = c.getContext('2d');
      if (!ctx) return finish(null);
      ctx.drawImage(v, 0, 0, c.width, c.height);
      c.toBlob((b) => finish(b), 'image/jpeg', 0.85);
    };
    v.src = url;
  });
}

/**
 * The video slides in a list that was just made by the program: each is played for a moment to see that this computer can play it,
 * and a frame of it becomes its picture. The ones that cannot be played are left out, and the person is told which.
 */
export async function finishVideoSlides(list: Slide[]): Promise<Slide[]> {
  const out: Slide[] = [];
  const failed: string[] = [];
  for (const s of list) {
    if (!s.video || !s.temp) { out.push(s); continue; }
    const frame = await videoFrame(videoSourceURL(s));
    if (!frame) { failed.push(s.name); continue; }
    try {
      await fetch(`/api/slideshows/poster?temp=${encodeURIComponent(s.temp)}`, { method: 'POST', headers: { 'Content-Type': 'image/jpeg' }, body: frame });
    } catch { /* the slide keeps its plain picture */ }
    out.push(s);
  }
  if (failed.length) {
    alertDialog(t('These videos cannot be played on this computer'), `${failed.join('\n')}\n\n${t('This computer has no codec for them. Another format, such as MP4 (H.264), usually works.')}`);
  }
  return out;
}
