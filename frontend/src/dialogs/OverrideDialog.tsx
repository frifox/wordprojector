import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Modal, { useDiscardGuard } from '../components/Modal';
import { api } from '../lib/api';
import { useStore } from '../lib/store';
import { usePresent } from '../lib/usePresent';
import { mergeStyle, themeWithStyle } from '../lib/songStyle';
import type { RenderSlide, Song, SongStyle } from '../lib/types';
import { t } from '../i18n';
import SongStyleForm from './SongStyleForm';

/** The theme options of one song of a schedule or event: the form of the song editor's Theme Override tab. */
export default function OverrideDialog({ song, name, value, onApply, onClose }: {
  song: Song; name: string; value?: SongStyle; onApply: (override?: SongStyle) => void; onClose: () => void;
}) {
  const { theme } = useStore();
  const [own, setOwn] = useState(value);
  // the song as it is in the database now: its own options are what these are laid over
  const [full, setFull] = useState<Song>(song);
  useEffect(() => { api.song(song.id).then(setFull).catch(() => {}); }, [song.id]);
  const dirty = JSON.stringify(own) !== JSON.stringify(value);
  const apply = () => { onApply(own); onClose(); };
  const requestClose = useDiscardGuard(dirty, onClose, async () => apply());
  const { present, escStopsPreview } = usePresent();
  // while Preview is on, the first stanza of the song goes to the displays, again after every change
  const latest = useRef(0);
  const key = JSON.stringify([own, full.style, theme]);
  useEffect(() => {
    if (!present.on) return;
    const n = ++latest.current;
    api.previewSong({ ...full, style: mergeStyle(full.style, own) }, 0)
      .then((slide) => { if (n === latest.current) present.send(slide as RenderSlide); })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [present.on, key]);
  useEffect(() => () => { latest.current++; }, []);

  return createPortal(
    <Modal title={`${t('Theme Override')}: ${name}`} onClose={requestClose} closeOnEscape={!escStopsPreview} width={760} height="92vh"
      buttons={
        <>
          <button disabled={!own || !Object.keys(own).length} onClick={() => setOwn(undefined)}>{t('Reset All')}</button>
          <button className={present.on ? 'primary' : ''} aria-pressed={present.on} onClick={present.toggle}
            title={present.on ? t('Stop showing the preview on the displays') : t('Show the preview on the displays')}>{t('Preview')}</button>
          <span className="grow" />
          <button onClick={requestClose}>{t('Cancel')}</button>
          <button className="primary" onClick={apply}>{t('Save')}</button>
        </>
      }>
      <div className="song-style fill" style={{ overflow: 'auto' }}>
        <SongStyleForm theme={themeWithStyle(theme, full.style)} value={own} onChange={(fn) => setOwn((o) => fn(o ?? {}))} mediaOwner={String(song.id)} text={`${full.title}\n${full.text ?? ''}`} />
      </div>
    </Modal>,
    document.body,
  );
}
