import { useEffect, useRef, useState } from 'react';

/** How a picture or video fills its box: the CSS value for each of the fits the program uses. */
export const FIT_CSS = { cover: 'cover', contain: 'contain', fill: 'fill' } as const;

/**
 * A video that plays again from its start when it ends, without sound. Whatever the computer can play, the web view plays:
 * the formats are the ones of the computer's own codecs. `still` shows a frame instead of playing (thumbnails).
 */
export default function LoopVideo({ url, fit = 'cover', still = false, style, onFail, onReady }: {
  url: string; fit?: 'cover' | 'contain' | 'fill'; still?: boolean; style?: React.CSSProperties; onFail?: () => void; onReady?: () => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false); // a video the computer cannot play is not drawn: its player would show an error sign
  useEffect(() => setFailed(false), [url]);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    v.muted = true; // React does not pass `muted` on to the element once it exists
    if (still) return;
    const play = () => { if (!document.hidden && v.paused && !v.ended) v.play().catch(() => {}); };
    play();
    // a window that was hidden stops its pictures: playing goes on when it is shown again (not asked for while hidden: the web
    // view would stop it again at once)
    document.addEventListener('visibilitychange', play);
    return () => document.removeEventListener('visibilitychange', play);
  }, [url, still]);
  if (failed) return null;
  return (
    <video
      ref={ref}
      src={url}
      muted
      loop
      playsInline
      autoPlay={!still}
      preload={still ? 'metadata' : 'auto'}
      disablePictureInPicture
      disableRemotePlayback
      draggable={false}
      // a still shows the frame after the start: some videos begin with black
      onLoadedMetadata={still ? (e) => { const v = e.currentTarget; try { v.currentTime = Math.min(1, (v.duration || 1) / 10); } catch { /* not seekable yet */ } } : undefined}
      onError={() => { setFailed(true); onFail?.(); }}
      onLoadedData={onReady}
      style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: FIT_CSS[fit], background: '#000', pointerEvents: 'none', ...style }}
    />
  );
}
