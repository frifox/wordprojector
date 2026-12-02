// Tries a video in a hidden player (no dependencies, so that it can be tested on its own).

export interface VideoProbe {
  /** this computer decodes the video (frames come out of it); false for a file it has no codec for */
  playable: boolean;
  /** a JPEG of a frame, for the pictures of the slide in lists; null when the page could not take a usable one */
  frame: Blob | null;
}

const sleep = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

/** The number of frames the player has decoded so far (-1 when this web view does not tell). */
function decodedFrames(v: HTMLVideoElement): number {
  const q = v.getVideoPlaybackQuality?.();
  if (q) return q.totalVideoFrames;
  const n = (v as HTMLVideoElement & { webkitDecodedFrameCount?: number }).webkitDecodedFrameCount;
  return n ?? -1;
}

/** Draws the video as it is now and says how bright it is (0 to 255): a black picture is not worth showing in a list. */
function capture(v: HTMLVideoElement): { blob: Promise<Blob | null>; luma: number } | null {
  const w = Math.min(640, v.videoWidth);
  const c = document.createElement('canvas');
  c.width = w;
  c.height = Math.max(1, Math.round((w * v.videoHeight) / v.videoWidth));
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  try {
    ctx.drawImage(v, 0, 0, c.width, c.height);
    const px = ctx.getImageData(0, 0, c.width, c.height).data;
    let sum = 0;
    let n = 0;
    for (let i = 0; i < px.length; i += 4 * 97) { sum += 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]; n++; } // a sample of the picture
    return { blob: new Promise((r) => c.toBlob(r, 'image/jpeg', 0.85)), luma: n ? sum / n : 0 };
  } catch {
    return null;
  }
}

/**
 * Loads a video in a hidden player and plays it for a moment. The web view plays what the codecs of the computer allow, so this
 * is how a video that cannot be played is told: a file whose codec is missing still has a size and a length (the container is
 * read), but no frames come out of it. For one that plays, it takes the brightest of a few frames, as a picture of the video.
 */
export async function probeVideo(url: string, timeoutMs = 25000): Promise<VideoProbe> {
  const v = document.createElement('video');
  v.muted = true;
  v.preload = 'auto';
  v.playsInline = true;
  let failed = false;
  v.onerror = () => { failed = true; };
  const unplayable: VideoProbe = { playable: false, frame: null };
  const end = Date.now() + timeoutMs;
  const wait = async (until: () => boolean) => { while (!until() && !failed && Date.now() < end) await sleep(50); return until(); };
  try {
    v.src = url;
    if (!(await wait(() => v.readyState >= 1)) || !v.videoWidth) return unplayable; // no size: not a video, or no video codec
    try { await v.play(); } catch { return unplayable; }
    // decoding is proven by frames coming out; a web view that does not count them is trusted when the video moves
    if (decodedFrames(v) >= 0) {
      if (!(await wait(() => decodedFrames(v) > 0))) return unplayable;
    } else if (!(await wait(() => v.currentTime > 0.1))) return unplayable;
    // The picture comes from frames shown while the video plays (fast, muted): a canvas drawn from a paused video, after a seek, is
    // black in some web views (Edge on Windows) even when the picture is there. Frames of the first seconds are looked at, and the
    // brightest one is kept: some videos begin with black.
    v.playbackRate = 4;
    const dur = v.duration || 0;
    const from = Math.min(2, dur / 10);
    const last = Math.min(dur || 8, 8);
    const got: { best: { blob: Promise<Blob | null>; luma: number } | null } = { best: null };
    const look = () => {
      if (v.currentTime < from) return false;
      const c = capture(v);
      if (c && (!got.best || c.luma > got.best.luma)) got.best = c;
      return !!got.best && got.best.luma >= 12;
    };
    await new Promise<void>((resolve) => {
      const stop = Date.now() + 8000;
      const over = () => failed || Date.now() > stop || v.currentTime >= last || v.ended;
      // no more frames come after the end (or when the player stalls), so the wait has an end of its own
      v.addEventListener('ended', () => resolve());
      window.setTimeout(resolve, 8500);
      if ('requestVideoFrameCallback' in v) {
        const onFrame = () => { if (look() || over()) resolve(); else v.requestVideoFrameCallback(onFrame); };
        v.requestVideoFrameCallback(onFrame);
      } else {
        const iv = window.setInterval(() => { if (look() || over()) { window.clearInterval(iv); resolve(); } }, 100);
      }
    });
    v.pause();
    // frames that are all black (the web view cannot give them to a canvas, or the video begins dark) are not used
    return { playable: !failed, frame: got.best && got.best.luma >= 3 ? await got.best.blob : null };
  } finally {
    v.removeAttribute('src');
    v.load();
  }
}
