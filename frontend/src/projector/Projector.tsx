import { useEffect, useRef, useState } from 'react';
import Socket, { type WsMessage } from '../lib/ws';
import type { LiveState, RenderSlide } from '../lib/types';
import ScaledSlide from './ScaledSlide';
import LoopVideo from './LoopVideo';
import { bgVideoOf } from './SlideView';

// the program's own display windows say so in their address
const APP_WINDOW = new URLSearchParams(location.search).has('window');

/** Full screen projector page: /projector/N */
export default function Projector({ disp }: { disp: number }) {
  const [state, setState] = useState<LiveState | null>(null);
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  const socketRef = useRef<Socket | null>(null);
  // counts the connections to the program
  const [connection, setConnection] = useState(0);
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    const s = new Socket('projector', disp);
    socketRef.current = s;
    const off = s.on((m: WsMessage) => {
      if (m.type === 'state') setState(m.state);
      else if (m.type === 'video') {
        const v = videoRef.current;
        if (!v) return;
        switch (m.cmd) {
          case 'play':
            v.play().catch(() => {});
            break;
          case 'pause':
            v.pause();
            break;
          case 'stop':
            v.pause();
            v.currentTime = 0;
            break;
          case 'seek':
            v.currentTime = m.value || 0;
            break;
          case 'volume':
            v.volume = Math.max(0, Math.min(1, (m.value || 0) / 100));
            break;
          case 'mute':
            v.muted = !!m.value || disp > 1;
            break;
        }
      }
    });
    // every connection, also one made again after the first was lost, is told what this page has (see below)
    s.onStatus = (connected) => { if (connected) setConnection((n) => n + 1); };
    s.start();
    const onResize = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    const onKey = (e: KeyboardEvent) => {
      if (['ArrowRight', 'ArrowDown', 'PageDown', 'Enter', ' '].includes(e.key)) s.send({ type: 'next' });
      else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(e.key)) s.send({ type: 'prev' });
      else if (e.key === 'Escape') s.send({ type: 'exit' });
      else if (e.key === 'Delete') s.send({ type: 'stop' });
    };
    window.addEventListener('keydown', onKey);
    return () => {
      off();
      s.stop();
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKey);
    };
  }, [disp]);

  // Tell the program when this page has a state (a new window is shown only then) and, for each later one, when it is in
  // the document: that happens also while the window is hidden, when nothing is drawn and the animation frames below do
  // not run. After a reconnect both are said again: the program forgets a page whose connection it lost.
  const readySent = useRef(0); // the connection that was told this page is ready
  const version = state?.version;
  useEffect(() => {
    if (version === undefined || !connection) return;
    if (readySent.current !== connection) {
      readySent.current = connection;
      socketRef.current?.send({ type: 'ready', disp });
    }
    socketRef.current?.send({ type: 'applied', disp, version });
  }, [version, disp, connection]);
  // Tell the program when this page has drawn each state (the window is hidden only then, so it never keeps an old
  // picture that would flash the next time it is shown). Turning off is a cut, so this takes a couple of frames.
  // whether the window is meant to be on screen with this state, and was with the one before: a state that turns the window
  // on is drawn at once (nothing fades in from what the window showed when it went away)
  const onScreen = !!state && (state.test || (state.singleScreen ? state.showing : state.displayOn));
  // A window of the program that is off draws nothing but black. A hidden window keeps the last picture it painted and shows
  // it again for a moment when it comes back, so what was projected before (or the theme used before) must not be that
  // picture. A page in a browser (no window of the program) is never hidden, and goes on showing what the program sends.
  const blank = APP_WINDOW && !onScreen;
  const wasOnScreen = useRef(false);
  const instant = !wasOnScreen.current;
  useEffect(() => {
    wasOnScreen.current = onScreen;
  }, [state, onScreen]);
  const fadeMs = (() => {
    const sl = (state?.displays.find((d) => d.disp === disp) || state?.displays[0])?.slide;
    return sl?.fade && !instant ? sl.fadeMillis || 500 : 0;
  })();
  useEffect(() => {
    if (version === undefined) return;
    let raf2 = 0;
    let timer = 0;
    const raf1 = requestAnimationFrame(() => {
      raf2 = requestAnimationFrame(() => {
        if (fadeMs > 0) timer = window.setTimeout(() => socketRef.current?.send({ type: 'settled', disp, version }), fadeMs + 10);
        else socketRef.current?.send({ type: 'settled', disp, version });
      });
    });
    return () => {
      cancelAnimationFrame(raf1);
      cancelAnimationFrame(raf2);
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version, connection]);

  const display = state?.displays.find((d) => d.disp === disp) || state?.displays[0];
  const slide = display?.slide;
  return (
    <div style={{ position: 'fixed', inset: 0, background: '#000', overflow: 'hidden', cursor: 'none' }}>
      {slide && !blank && <Stage slide={slide} width={size.w} height={size.h} videoRef={videoRef} socket={socketRef} disp={disp} state={state} instant={instant} />}
      {state?.controls.visible && disp === 1 && <Controls state={state} socket={socketRef} w={size.w} h={size.h} />}
    </div>
  );
}

/**
 * Cross fades between layers when the slide changes. The layers stay composited (will-change), so the text is drawn the same
 * way while it fades and after, instead of shifting a little when the fade ends.
 * Three layers take turns: every layer is always in the page (an
 * empty one at opacity 0), so a new slide is faded in from 0 instead of appearing at once on a layer that was only just
 * added, and a quick second change does not reuse a layer that is still fading out.
 */
function Stage({ slide, width, height, videoRef, socket, disp, state, instant }: {
  slide: RenderSlide; width: number; height: number; videoRef: React.RefObject<HTMLVideoElement | null>;
  socket: React.RefObject<Socket | null>; disp: number; state: LiveState | null; instant: boolean;
}) {
  // every slide is a layer of its own, stacked in order: a new one fades in over whatever is showing (a layer with no background of its own, because a video plays under it, fades out as the new one fades in) (however many
  // are still fading) and the layers under it are dropped once it is fully opaque
  type Layer = { id: number; slide: RenderSlide; fade: boolean; ms: number };
  const nextId = useRef(1);
  const timers = useRef<number[]>([]);
  const [layers, setLayers] = useState<Layer[]>([{ id: 0, slide, fade: false, ms: 500 }]);
  const lastKey = useRef(JSON.stringify(slide));
  useEffect(() => {
    const key = JSON.stringify(slide);
    if (key === lastKey.current) return;
    lastKey.current = key;
    // a hidden window can't run its fade, and one that is only now being turned on does not fade either: change instantly
    // so nothing stale is left when it is shown
    const layer: Layer = { id: nextId.current++, slide, fade: slide.fade && !document.hidden && !instant, ms: slide.fadeMillis || 500 };
    setLayers((l) => [...l, layer]);
    const id = window.setTimeout(() => setLayers((l) => l.filter((x) => x.id >= layer.id)), layer.fade ? layer.ms + 30 : 0);
    timers.current.push(id);
  }, [slide]);
  useEffect(() => () => timers.current.forEach((id) => window.clearTimeout(id)), []);
  // when the window becomes visible again, show the current slide at once (no fade from whatever it showed before)
  useEffect(() => {
    const snap = () => {
      if (document.hidden) return;
      lastKey.current = JSON.stringify(slide);
      timers.current.forEach((id) => window.clearTimeout(id));
      setLayers([{ id: nextId.current++, slide, fade: false, ms: 500 }]);
    };
    document.addEventListener('visibilitychange', snap);
    return () => document.removeEventListener('visibilitychange', snap);
  }, [slide]);
  // The video behind the slide (the theme's idle screen) plays in a layer of its own under the slides, so that it goes on while
  // the text on it changes; a slide whose video is another one draws its own.
  const bgVideo = bgVideoOf(slide?.background);
  const render = (layer: Layer, visible: boolean, next?: Layer) => { const s = layer.slide; const own = bgVideoOf(s?.background); const hollow = !!bgVideo && own?.url === bgVideo.url; return (
      <div key={layer.id} style={{ position: 'absolute', inset: 0, animation: next?.fade && hollow ? `wp-fade-out ${next.ms / 1000}s ease both` : layer.fade ? `wp-fade-in ${layer.ms / 1000}s ease both` : 'none', pointerEvents: 'none', willChange: 'opacity' }}>
        {!s ? null : s.kind === 'video' && s.video ? (
          <video
            ref={visible ? videoRef : undefined}
            src={s.video.url}
            autoPlay
            muted={s.video.muted}
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'contain', background: '#000' }}
            onTimeUpdate={(e) => {
              if (disp !== 1) return;
              const v = e.currentTarget;
              socket.current?.send({ type: 'videoStatus', disp, position: v.currentTime, duration: v.duration || 0, playing: !v.paused && !v.ended, ended: v.ended });
            }}
            onEnded={(e) => {
              const v = e.currentTarget;
              socket.current?.send({ type: 'videoStatus', disp, position: v.currentTime, duration: v.duration || 0, playing: false, ended: true });
            }}
            onPlay={(e) => {
              const v = e.currentTarget;
              if (state && state.video.volume >= 0) v.volume = state.video.volume / 100;
              socket.current?.send({ type: 'videoStatus', disp, position: v.currentTime, duration: v.duration || 0, playing: true, ended: false });
            }}
            onPause={(e) => {
              const v = e.currentTarget;
              socket.current?.send({ type: 'videoStatus', disp, position: v.currentTime, duration: v.duration || 0, playing: false, ended: v.ended });
            }}
          />
        ) : (
          <ScaledSlide slide={s} width={width} height={height} hollow={hollow} />
        )}
      </div>
    ); };
  return (
    <>
      {bgVideo?.url && <div key="bgvideo" style={{ position: 'absolute', inset: 0, pointerEvents: 'none', background: slide?.background?.type === 'color' ? slide.background.color || '#000' : '#000' }}><LoopVideo key={bgVideo.url} url={bgVideo.url} fit={bgVideo.fit || 'fill'} style={{ opacity: slide?.background?.type === 'color' ? Math.max(0, Math.min(100, slide.background.cover ?? 0)) / 100 : 1 }} /></div>}
      {layers.map((l, i) => render(l, i === layers.length - 1, layers[i + 1]))}
    </>
  );
}

function Controls({ state, socket, w, h }: { state: LiveState; socket: React.RefObject<Socket | null>; w: number; h: number }) {
  const c = state.controls;
  const sizes = [16, 24, 32, 48, 64, 96];
  const size = sizes[c.buttonSize] ?? 48;
  const margin = 20;
  const total = size * 3 + 20;
  const y = c.alignV === 0 ? margin : c.alignV === 1 ? (h - size) / 2 : h - size - margin;
  const x = c.alignH === 0 ? margin : c.alignH === 1 ? (w - total) / 2 : w - total - margin;
  const [hover, setHover] = useState(false);
  const btn = (name: string, onClick: () => void) => (
    <img
      src={`/icons/control${name}.png`}
      alt={name}
      width={size}
      height={size}
      style={{ cursor: 'pointer', pointerEvents: 'auto' }}
      onMouseDown={(e) => {
        e.preventDefault();
        onClick();
      }}
    />
  );
  return (
    <div
      style={{ position: 'absolute', left: x, top: y, display: 'flex', gap: 10, opacity: hover ? 1 : c.opacity, transition: 'opacity 0.2s', cursor: 'default' }}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      {btn('Prev', () => socket.current?.send({ type: 'prev' }))}
      {btn('Next', () => socket.current?.send({ type: 'next' }))}
      {btn('Exit', () => socket.current?.send({ type: 'exit' }))}
    </div>
  );
}
