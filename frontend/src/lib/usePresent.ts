import { useEffect, useRef, useState } from 'react';
import { api } from './api';
import { useStore } from './store';
import type { RenderSlide } from './types';
import type { PresentControl } from '../dialogs/SlidePreview';

/**
 * A Preview button of a dialog: while it is on, the slide given to `send` is on the real displays, until it is turned off
 * or the dialog closes. `escStopsPreview`: on a single screen the preview covers the dialog while the keyboard stays with
 * it, so Esc turns the preview off (the dialog must not close on that Esc).
 */
export function usePresent(): { present: PresentControl; escStopsPreview: boolean } {
  const [presenting, setPresenting] = useState(false);
  const { live } = useStore();
  const escStopsPreview = presenting && live.singleScreen;
  // the displays going dark while the preview is on (Esc on the preview itself, the server ending it) turns the button
  // off: left on, it would bring the preview back with the next change
  const shown = live.singleScreen ? live.showing : live.displayOn;
  const seenShown = useRef(false);
  useEffect(() => {
    if (!presenting) { seenShown.current = false; return; }
    if (shown) seenShown.current = true;
    else if (seenShown.current) setPresenting(false);
  }, [presenting, shown]);
  useEffect(() => {
    if (!escStopsPreview) return;
    const h = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      setPresenting(false);
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [escStopsPreview]);
  const lastSlide = useRef<RenderSlide | null>(null);
  useEffect(() => {
    if (!presenting) return;
    // the program drops a preview that is not renewed
    const keep = window.setInterval(() => { if (lastSlide.current) api.previewSlide(lastSlide.current).catch(() => {}); }, 10000);
    return () => {
      window.clearInterval(keep);
      api.clearPreview().catch(() => {});
    };
  }, [presenting]);
  const present: PresentControl = {
    on: presenting,
    toggle: () => setPresenting((on) => !on),
    send: (slide) => { lastSlide.current = slide; api.previewSlide(slide).catch(() => {}); },
  };
  return { present, escStopsPreview };
}
