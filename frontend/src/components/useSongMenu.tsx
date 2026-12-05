import { useCallback, useState } from 'react';
import ContextMenu, { type ContextMenuAt } from './ContextMenu';
import { api } from '../lib/api';
import { copyText } from '../lib/clipboard';
import type { Song } from '../lib/types';
import { t } from '../i18n';

const copyGlyph = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 8m0 2a2 2 0 0 1 2 -2h8a2 2 0 0 1 2 2v8a2 2 0 0 1 -2 2h-8a2 2 0 0 1 -2 -2z" /><path d="M16 8v-2a2 2 0 0 0 -2 -2h-8a2 2 0 0 0 -2 2v8a2 2 0 0 0 2 2h2" /></svg>;
const lyricsGlyph = <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M14 3v4a1 1 0 0 0 1 1h4" /><path d="M17 21h-10a2 2 0 0 1 -2 -2v-14a2 2 0 0 1 2 -2h7l5 5v11a2 2 0 0 1 -2 2" /><path d="M9 9h1" /><path d="M9 13h6" /><path d="M9 17h6" /></svg>;

/** The right click menu of a song in a list: copy its title or its lyrics. Put `menu` in the list's panel. */
export function useSongMenu() {
  const [at, setAt] = useState<ContextMenuAt | null>(null);
  const close = useCallback(() => setAt(null), []);
  const open = async (e: React.MouseEvent, song: Song) => {
    e.preventDefault();
    const { clientX: x, clientY: y } = e;
    // the words are read before the menu is shown: copying has to happen in the click itself
    let full = song;
    if ((song.text === undefined || !song.title) && song.id > 0) {
      try { full = await api.song(song.id); } catch { /* what the list holds is copied */ }
    }
    setAt({
      x, y,
      items: [
        { label: t('Copy Title'), glyph: copyGlyph, disabled: !full.title, onClick: () => void copyText(full.title) },
        { label: t('Copy Lyrics'), glyph: lyricsGlyph, disabled: !full.text, onClick: () => void copyText(full.text || '') },
      ],
    });
  };
  return { open, menu: at && <ContextMenu menu={at} close={close} /> };
}
