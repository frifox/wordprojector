import { useEffect, useRef, useState } from 'react';
import Modal, { alertDialog, promptDialog, useDiscardGuard } from '../components/Modal';
import { useStore } from '../lib/store';
import { api } from '../lib/api';
import { usePresent } from '../lib/usePresent';
import { t } from '../i18n';
import type { RenderSlide, Song, Songbook, SongStyle } from '../lib/types';
import { HighlightTextarea, DropSelect } from '../components/Pickers';
import NameInfoDialog from './NameInfoDialog';
import StanzaText from '../components/StanzaText';
import SongStyleForm from './SongStyleForm';

function blankSong(): Song {
  return {
    id: 0, songbookId: 0, songbookName: '', number: 1, title: '', category: 0, tune: '', wordsBy: '', musicBy: '',
    text: t('Verse 1\n - words of verse go here\n\nRefrain\n- words of Chorus/Refrain\ngo here\n\nVerse 2\n - words of verse go here'),
    notes: '', count: 0, date: '',
  };
}

export default function EditSongDialog({ mode, song, onClose }: { mode: 'new' | 'edit' | 'copy'; song?: Song; onClose: () => void }) {
  const { songbooks, boot, theme, reloadSettings } = useStore();
  const [tab, setTab] = useState<'lyrics' | 'style'>('lyrics');
  const [s, setS] = useState<Song>(() => (song ? { ...song, text: song.text || '' } : blankSong()));
  const [isNew, setIsNew] = useState(mode !== 'edit');
  const [ready, setReady] = useState(mode === 'edit');
  // where the backgrounds of a song that is not in the database yet are kept until it is saved
  const [draft] = useState(() => `d-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`);
  const copying = useRef<Promise<Record<string, number>> | null>(null);
  const [addSongbook, setAddSongbook] = useState(false);
  // the state the editor opened with; taken once the song is ready to edit
  const baseline = useRef<string | null>(null);
  if (ready && baseline.current === null) baseline.current = JSON.stringify(s);
  const dirty = baseline.current !== null && JSON.stringify(s) !== baseline.current;
  // closing without saving: the backgrounds gathered for a new song go
  const leave = () => {
    api.dropSongMedia(draft).catch(() => {});
    onClose();
  };
  const requestClose = useDiscardGuard(dirty, leave, () => save());
  const [, setBooks] = useState<Songbook[]>(songbooks);
  const categories = boot.categories.map((name, id) => ({ id, name: t(name) })).sort((a, b) => a.name.localeCompare(b.name));
  const titles = [...boot.titles.verse, ...boot.titles.verse.map((w) => '&' + w), ...boot.titles.refrain, ...boot.titles.refrain.map((w) => '&' + w), ...boot.titles.slide];

  // while Preview is on, the first stanza of the song goes to the displays, again after every change
  const { present, escStopsPreview } = usePresent();
  const latest = useRef(0);
  const previewKey = JSON.stringify([s, theme]);
  useEffect(() => {
    if (!present.on || !ready || tab !== 'style') return;
    const n = ++latest.current;
    api.previewSong(s, 0)
      .then((slide) => { if (n === latest.current) present.send(slide as RenderSlide); })
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [present.on, ready, tab, previewKey]);
  useEffect(() => () => { latest.current++; }, []);

  // the stanzas the lyrics are parsed into: what the stanza list of the Songs tab shows
  const [stanzas, setStanzas] = useState<{ text: string; start: number; end: number }[]>([]);
  // the line of the lyrics the caret is on: the stanzas made of it (a refrain comes back after every verse) are marked
  const [caretLine, setCaretLine] = useState<number | null>(null);
  const [hoverLine, setHoverLine] = useState<number | null>(null);
  const stanzaBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const id = window.setTimeout(() => { api.stanzaRanges(s.text || '').then((l) => setStanzas(l ?? [])).catch(() => {}); }, 200);
    return () => window.clearTimeout(id);
  }, [s.text]);

  const marked = (r: { start: number; end: number }) => caretLine !== null && caretLine >= r.start && caretLine <= r.end;
  const hovered = (r: { start: number; end: number }) => hoverLine !== null && hoverLine >= r.start && hoverLine <= r.end;
  useEffect(() => {
    stanzaBox.current?.querySelector('.marked')?.scrollIntoView({ block: 'nearest' });
  }, [caretLine, stanzas]);

  const set = (p: Partial<Song>) => setS((x) => ({ ...x, ...p }));
  const setStyle = (fn: (own: SongStyle) => SongStyle | undefined) => setS((x) => ({ ...x, style: fn(x.style ?? {}) }));

  // On open: pick the songbook (new/copy) or verify the edited song exists.
  useEffect(() => {
    (async () => {
      if (mode === 'edit' && song) {
        if (song.id > 0) {
          const full = song.text !== undefined ? song : await api.song(song.id);
          setS({ ...full, text: full.text || '' });
          setReady(true);
          return;
        }
        const m = await api.matchSong(song.songbookName, song.number, song.title);
        if (m.found) {
          const full = await api.song(m.id);
          setS({ ...full });
          setReady(true);
          return;
        }
        setIsNew(true);
        await chooseSongbook(t('Cannot find exact match in database'), t('The exact match of a song you are editing was not found in database.\nIn order to edit this song, you need to add it to database.\n\nPlease select a Songbook to which you want to copy this song to:'));
        return;
      }
      if (mode === 'copy' && song && song.id > 0) {
        // the copy gets its own backgrounds
        copying.current ??= api.copySongMedia(draft, song.id);
        const ids = await copying.current.catch(() => ({} as Record<string, number>));
        setS((x) => {
          if (!x.style?.imageId) return x;
          const style: SongStyle = { ...x.style, imageId: ids[song.style?.imageId ?? 0] };
          if (!style.imageId) delete style.imageId;
          return { ...x, style };
        });
      }
      if (mode === 'copy') await chooseSongbook(t('Copy to a new Songbook'), t('Select a Songbook to which you want to copy this song to'));
      else await chooseSongbook(t('Add a new Songbook'), t('Select a Songbook to which you want to add a song'));
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const chooseSongbook = async (newLabel: string, caption: string) => {
    const list = await api.songbooks();
    setBooks(list);
    const options = [newLabel, ...list.map((b) => b.name)];
    const choice = await promptDialog({ title: t('Select Songbook'), message: caption, options, initial: Math.max(0, list.findIndex((b) => b.id === s.songbookId) + 1) });
    if (choice === null) {
      leave();
      return;
    }
    if (choice === newLabel) {
      setAddSongbook(true);
      return;
    }
    const sb = list.find((b) => b.name === choice)!;
    const n = await api.nextNumber(sb.id);
    set({ songbookId: sb.id, songbookName: sb.name, number: n.number, id: mode === 'edit' ? s.id : 0 });
    setReady(true);
  };

  const onSongbookAdded = async (name: string, info: string) => {
    const r = await api.addSongbook(name, info);
    await reloadSettings();
    setAddSongbook(false);
    const n = await api.nextNumber(r.id);
    set({ songbookId: r.id, songbookName: name, number: n.number });
    setReady(true);
  };

  const save = async () => {
    const title = s.title.trim().replace(/\s+/g, ' ');
    if (!title) {
      await alertDialog(t('Song title is missing'), t('Song title cannot be left empty.\nPlease enter song title.'));
      return;
    }
    const song: Song = { ...s, title, text: (s.text || '').trim() };
    try {
      if (isNew) await api.createSong({ ...song, id: 0 }, draft);
      else await api.updateSong(song);
    } catch (e) {
      await alertDialog(t('Error'), String((e as Error).message || e));
      return;
    }
    onClose();
  };

  if (addSongbook) {
    return <NameInfoDialog title={t('Add a Songbook')} nameLabel={t('Songbook Name:')} infoLabel={t('Information:')} onSave={onSongbookAdded} onClose={leave} />;
  }
  if (!ready) return null;

  return (
    <Modal
      title={t('Edit song')}
      onClose={requestClose}
      closeOnEscape={!escStopsPreview}
      width={760}
      height="92vh"
      buttons={
        <>
          {tab === 'style' && <button disabled={!s.style || !Object.keys(s.style).length} onClick={() => set({ style: undefined })}>{t('Reset All')}</button>}
          {tab === 'style' && <button className={present.on ? 'primary' : ''} aria-pressed={present.on} onClick={present.toggle}
            title={present.on ? t('Stop showing the preview on the displays') : t('Show the preview on the displays')}>{t('Preview')}</button>}
          <span className="grow" />
          <button onClick={requestClose}>{t('Cancel')}</button>
          <button className="primary" onClick={save}>{t('Save')}</button>
        </>
      }
    >
      <div onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') { e.preventDefault(); save(); } }} className="col fill" style={{ gap: 6 }}>
        <div className="form-grid">
          <span>{t('Songbook:')}</span>
          <b>{s.songbookName}</b>
          <span>{t('Number:')}</span>
          <div className="row">
            <input type="number" min={1} value={s.number} style={{ width: 80 }} onChange={(e) => set({ number: Number(e.target.value) || 1 })} />
            <span className="grow" />
            <span>{t('Category:')}</span>
            <DropSelect value={s.category} style={{ width: 280 }} onChange={(v) => set({ category: Number(v) })} options={categories.map((c) => ({ value: c.id, label: c.name }))} />
          </div>
          <span>{t('Title:')}</span>
          <div className="row">
            <input type="text" className="grow" value={s.title} autoFocus onChange={(e) => set({ title: e.target.value })} />
            <span>{t('Key:')}</span>
            <input type="text" value={s.tune} style={{ width: 120 }} onChange={(e) => set({ tune: e.target.value })} />
          </div>
          <span>{t('Words by:')}</span>
          <div className="row">
            <input type="text" className="grow" value={s.wordsBy} onChange={(e) => set({ wordsBy: e.target.value })} />
            <span>{t('Music by:')}</span>
            <input type="text" className="grow" value={s.musicBy} onChange={(e) => set({ musicBy: e.target.value })} />
          </div>
        </div>
        <div className="tabs framed" style={{ flex: 1, height: 'auto', minHeight: 260 }}>
          <div className="tabbar">
            {([['lyrics', t('Lyrics')], ['style', t('Theme Override')]] as const).map(([id, label]) => (
              <div key={id} className={`tab ${tab === id ? 'active' : ''}`} onClick={() => { if (id !== 'style' && present.on) present.toggle(); setTab(id); }}>{label}</div>
            ))}
          </div>
          {tab === 'lyrics' ? (
            <div className="tabpage" style={{ flexDirection: 'row', gap: 8 }}>
              <HighlightTextarea value={s.text || ''} onChange={(v) => set({ text: v })} titleWords={titles} onCaretLine={setCaretLine} onHoverLine={setHoverLine} style={{ flex: 1, minHeight: 0, minWidth: 0 }} />
              <div ref={stanzaBox} className="list" style={{ flex: 1, minWidth: 0, pointerEvents: 'none' }}>
                {stanzas.map((st, i) => (
                  <div key={i} className={`item spaced nowrap ${marked(st) ? 'marked' : ''} ${hovered(st) ? 'sel' : ''}`} style={marked(st) ? { background: 'var(--row-hover)' } : undefined}><StanzaText text={st.text} /></div>
                ))}
              </div>
            </div>
          ) : (
            <div className="tabpage song-style" style={{ overflow: 'auto', display: 'block' }}>
              <SongStyleForm theme={theme} value={s.style} onChange={setStyle} mediaOwner={isNew ? draft : String(s.id)} text={`${s.title}\n${s.text ?? ''}`} />
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
