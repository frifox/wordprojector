import { DropSelect } from '../components/Pickers';
import { useEffect, useMemo, useRef, useState } from 'react';
import { phoneticContains, phoneticRange } from '../lib/translit';
import StanzaText from '../components/StanzaText';
import { startScheduleDrag } from '../lib/dnd';
import { focusLive } from '../lib/focus';
import { useStore } from '../lib/store';
import { api } from '../lib/api';
import { t } from '../i18n';
import { useRegisterPanel, useUI, GoLiveIcon } from '../lib/ui';
import Splitter from '../components/Splitter';
import { useData } from '../lib/hooks';
import type { Song, ScheduleItem, SongStyle } from '../lib/types';
import { mergeStyle } from '../lib/songStyle';
import { confirmDialog, alertDialog } from '../components/Modal';
import { Highlight } from '../components/Highlight';
import VirtualTable from '../components/VirtualTable';
import { OverrideIcon } from '../components/OverrideButton';
import { useSongMenu } from '../components/useSongMenu';

/** Title with the typed filter marked: a literal match, or failing that a phonetic (Latin for Cyrillic) one. */
function FilterMark({ text, filter }: { text: string; filter: string }) {
  const esc = filter.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\W*');
  let range: [number, number] | null = null;
  try {
    const m = new RegExp(esc, 'i').exec(text);
    if (m && m[0]) range = [m.index, m.index + m[0].length];
  } catch { /* fall through to phonetic */ }
  if (!range) range = phoneticRange(text, filter);
  if (!range) return <>{text}</>;
  return <>{text.slice(0, range[0])}<mark>{text.slice(range[0], range[1])}</mark>{text.slice(range[1])}</>;
}

/** Songs tab: songbook filter, song table, preview with stanzas. */
export default function SongsPanel({ active }: { active: boolean }) {
  const { songbooks, settings } = useStore();
  const ui = useUI();
  const songMenu = useSongMenu();
  const [songs, reloadSongs] = useData<Song[]>('songs', () => api.songs());
  const [songbook, setSongbook] = useState<number>(0); // 0 = all
  // the default songbook is pre-selected once, on a fresh start; afterwards the user's choice is kept
  const defaultApplied = useRef(false);
  const defaultTarget = useRef(0); // the default songbook until the state holds it (the first focus waits for that)
  useEffect(() => {
    if (defaultApplied.current || !songbooks.length) return;
    defaultApplied.current = true;
    const d = settings.app.defaultSongbook || 0;
    if (d && songbooks.some((b) => b.id === d)) {
      defaultTarget.current = d;
      setSongbook(d);
    }
  }, [songbooks, settings]);
  const [number, setNumber] = useState('');
  const [filter, setFilter] = useState('');
  const [searchType, setSearchType] = useState(0);
  // look in every songbook for now, whichever one is selected
  const [allBooks, setAllBooks] = useState(false);
  const [searchIds, setSearchIds] = useState<number[] | null>(null);
  const [highlight, setHighlight] = useState('');
  const [selectedId, setSelectedId] = useState<number>(0);
  const [preview, setPreview] = useState<Song | null>(null);
  const [stanzas, setStanzas] = useState<string[]>([]);
  const [stanzaIdx, setStanzaIdx] = useState(0);
  const [sort, setSort] = useState<{ col: 'number' | 'title' | 'songbookName'; dir: 1 | -1 }>({ col: 'number', dir: 1 });
  const fromSchedule = useRef(false);
  const fromFile = useRef(false); // the previewed song is the copy of a schedule file, not the one of the database
  // the schedule item's own theme options, for the song previewed from it (never part of the song itself)
  const override = useRef<{ id: number; style: SongStyle } | null>(null);
  const shownSong = (s: Song): Song => (fromSchedule.current && override.current?.id === s.id ? { ...s, style: mergeStyle(s.style, override.current.style) } : s);
  const searchInput = useRef<HTMLInputElement>(null);
  const numberInput = useRef<HTMLInputElement>(null);
  // coming to this tab (or starting on it) puts the cursor in the Number box; without a songbook that box is
  // disabled, so the search box gets it. The default songbook arrives a moment after a fresh start.
  const focusedOnShow = useRef(false);
  useEffect(() => {
    if (!active) { focusedOnShow.current = false; return; }
    if (focusedOnShow.current) return;
    if (!songbooks.length && !songbook) return; // still loading: the default songbook may come
    if (defaultTarget.current && songbook === defaultTarget.current) defaultTarget.current = 0;
    if (defaultTarget.current) return; // the default songbook is applied but not rendered yet: wait for it
    focusedOnShow.current = true;
    (songbook ? numberInput : searchInput).current?.focus();
  }, [active, songbook, songbooks]);
  const songTable = useRef<HTMLDivElement | null>(null);
  const stanzaList = useRef<HTMLDivElement>(null);


  const list = useMemo(() => {
    let l = songs || [];
    if (searchIds) {
      const set = new Set(searchIds);
      l = l.filter((s) => set.has(s.id));
    }
    if (songbook && !allBooks) l = l.filter((s) => s.songbookId === songbook);
    const f = filter.trim();
    if (f && !searchIds) {
      const esc = f.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\W*');
      const re = new RegExp(esc, 'i');
      l = l.filter((s) => re.test(String(s.number)) || re.test(s.title) || phoneticContains(s.title, f));
    }
    const dir = sort.dir;
    l = [...l].sort((a, b) => {
      const av = a[sort.col];
      const bv = b[sort.col];
      if (typeof av === 'number' && typeof bv === 'number') return (av - bv) * dir;
      return String(av).localeCompare(String(bv)) * dir;
    });
    return l;
  }, [songs, songbook, allBooks, filter, searchIds, sort]);

  // auto sort: by number, except a text filter sorts by title
  useEffect(() => {
    if (searchIds) return;
    setSort({ col: !filter || /^\d+$/.test(filter.trim()) ? 'number' : 'title', dir: 1 });
  }, [filter, searchIds]);

  const loadPreview = async (s: Song | null) => {
    if (!s) {
      setPreview(null);
      setStanzas([]);
      return;
    }
    const full = s.text !== undefined ? s : await api.song(s.id);
    setPreview(full);
    setStanzas((await api.stanzas(full.text || '')) ?? []);
    setStanzaIdx(0);
  };

  const select = (s: Song) => {
    setSelectedId(s.id);
    fromSchedule.current = false;
    fromFile.current = false;
    loadPreview(s);
  };

  // select first row whenever the filtered list changes and selection is gone
  useEffect(() => {
    if (fromSchedule.current) return;
    if (list.length && !list.find((s) => s.id === selectedId)) {
      select(list[0]);
    } else if (!list.length && !fromSchedule.current) {
      setSelectedId(0);
      loadPreview(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list]);

  // refresh preview after edits; select a song that was just created
  const knownIds = useRef<Set<number> | null>(null);
  useEffect(() => {
    if (songs && knownIds.current) {
      const added = songs.find((x) => !knownIds.current!.has(x.id));
      if (added) {
        knownIds.current = new Set(songs.map((x) => x.id));
        setFilter('');
        setSearchIds(null);
        select(added);
        return;
      }
    }
    if (songs) knownIds.current = new Set(songs.map((x) => x.id));
    if (preview && songs && !fromFile.current) {
      const s = songs.find((x) => x.id === preview.id);
      if (s) loadPreview(s);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [songs]);

  const recordHistory = (sg: Song | null) => {
    if (sg && sg.id > 0) ui.addSongHistory({ id: sg.id, label: `${sg.number}. ${sg.title}`, songbook: sg.songbookName });
  };
  // A press on a stanza selects it. Holding the button and moving over the others keeps selecting the one under the pointer: the press
  // was on the wrong one. It ends when the button is let go.
  const pressingStanza = useRef(false);
  const pressStanza = (e: React.MouseEvent, i: number) => {
    if (e.button !== 0) return;
    setStanzaIdx(i);
    pressingStanza.current = true;
    const up = () => {
      pressingStanza.current = false;
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mouseup', up);
  };
  // Space held in the stanza list: the preview box shows the selected stanza; releasing it brings back what was there
  const peeking = useRef(false);
  const peek = (on: boolean) => {
    peeking.current = on;
    const send = (slide: unknown) => window.dispatchEvent(new CustomEvent('wp-peek', { detail: slide }));
    if (!on) { send(null); return; }
    if (!preview) return;
    api.previewSong(preview.id > 0 && !fromSchedule.current ? preview.id : shownSong(preview), stanzaIdx).then((slide) => { if (peeking.current) send(slide); }).catch(() => {});
  };
  const goLive = () => {
    if (!preview) return;
    recordHistory(preview);
    api.showSong(preview.id > 0 && !fromSchedule.current ? preview.id : shownSong(preview), stanzaIdx);
    focusLive();
  };
  const addToSchedule = (s?: Song) => {
    const song = s || preview;
    if (!song) return;
    const item: ScheduleItem = { type: 'song', name: `${song.number} ${song.title}`, song: song.id > 0 ? ({ id: song.id } as Song) : song };
    api.scheduleAdd(item);
  };
  const edit = () => {
    if (!preview) return alertDialog(t('No song selected'), t('No song has been selected to edit.'), t('Please select a song to edit.'));
    ui.openDialog({ kind: 'editSong', mode: 'edit', song: preview });
  };
  const copy = () => {
    if (!preview) return alertDialog(t('No song selected'), t('No song has been selected to copy'), t('Please select a song to copy'));
    ui.openDialog({ kind: 'editSong', mode: 'copy', song: preview });
  };
  const remove = async () => {
    if (!preview || preview.id <= 0) return alertDialog(t('No song selected'), t('No song has been selected to delete'), t('Please select a song to delete'));
    const r = await confirmDialog({
      title: t('Delete song?'),
      message: t('Delete song "{title}"?', { title: preview.title }),
      info: t('This action will permanently delete this song'),
      buttons: [{ label: t('Yes'), value: 'yes', primary: true }, { label: t('No'), value: 'no' }],
    });
    if (r === 'yes') {
      await api.deleteSong(preview.id);
      setSelectedId(0);
      loadPreview(null);
      reloadSongs();
    }
  };
  const print = () => {
    if (!preview) return alertDialog(t('No song selected'), t('No song has been selected to be printed.'), t('Please select a song to be printed.'));
    let s = `${preview.songbookName} ${preview.number}\n${preview.title}\n`;
    if (preview.tune) s += t('Tune: {tune}', { tune: preview.tune }) + '\n';
    if (preview.wordsBy && preview.musicBy) s += t('Words By: {w}\tMusic By: {m}', { w: preview.wordsBy, m: preview.musicBy }) + '\n\n';
    else if (preview.wordsBy) s += t('Words By: {w}', { w: preview.wordsBy }) + '\n\n';
    else if (preview.musicBy) s += t('Music By: {m}', { m: preview.musicBy }) + '\n\n';
    else s += '\n';
    s += preview.text || '';
    if (preview.notes) s += `\n\n${t('Notes:')}\n${preview.notes}`;
    ui.openDialog({ kind: 'print', title: t('Print'), text: s, fontSize: 14 });
  };

  useRegisterPanel('songs', {
    newItem: () => ui.openDialog({ kind: 'editSong', mode: 'new' }),
    edit,
    copy,
    remove,
    goLive,
    addToSchedule: () => addToSchedule(),
    print,
    focusSearch: () => { searchInput.current?.focus(); searchInput.current?.select(); },
    focusBrowser: () => stanzaList.current?.focus(),
    // the Number box needs a songbook; without one the search box takes the focus
    focusNumber: () => { const n = numberInput.current; if (n && !n.disabled) { n.focus(); n.select(); } else { searchInput.current?.focus(); searchInput.current?.select(); } },
    hasSelection: () => !!preview,
    showFromSchedule: (item) => {
      const it = item as ScheduleItem;
      if (it.song) {
        fromSchedule.current = true;
        const id = it.song.id;
        override.current = it.override ? { id, style: it.override } : null;
        setSelectedId(id > 0 ? id : 0);
        // a song that the current songbook / filter / search hides would be selected but invisible: show everything
        if (id > 0 && !list.some((s) => s.id === id)) {
          setSongbook(0);
          setFilter('');
          setSearchIds(null);
          setHighlight('');
        }
        // the schedule holds a copy made when the song was added: show the song as it is now (a song of a schedule file, or
        // one that was deleted, only has the copy)
        const copy = it.song;
        fromFile.current = !!it.fromFile;
        if (id > 0 && !it.fromFile) api.song(id).then(loadPreview, () => loadPreview(copy));
        else loadPreview(copy);
      }
    },
  });

  // what the shown results were searched with, to search again when the songs change
  const lastSearch = useRef<{ text: string; type: number } | null>(null);
  const doSearch = async () => {
    const text = filter.trim();
    if (!text) {
      searchInput.current?.setAttribute('placeholder', t('Please enter search text'));
      return;
    }
    try {
      const r = await api.searchSongs(text, searchType);
      lastSearch.current = { text, type: searchType };
      setSearchIds(r.ids);
      setHighlight(r.highlight);
    } catch (e) {
      console.error(e);
    }
  };
  // choosing a songbook ends the look in all of them
  useEffect(() => setAllBooks(false), [songbook]);
  // songs were added or removed (a songbook was imported, added or deleted): the results are searched again, so that they
  // hold no song that is gone and all of a new songbook
  useEffect(() => {
    const last = lastSearch.current;
    if (!searchIds || !last) return;
    let live = true;
    api.searchSongs(last.text, last.type).then((r) => {
      if (live) { setSearchIds(r.ids); setHighlight(r.highlight); }
    }).catch(() => {});
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [songs, songbooks]);
  // the songbook that was chosen is gone
  useEffect(() => {
    if (songbook && songbooks.length && !songbooks.some((b) => b.id === songbook)) setSongbook(0);
  }, [songbooks, songbook]);
  const clearSearch = () => {
    lastSearch.current = null;
    setAllBooks(false);
    setSearchIds(null);
    setHighlight('');
    setFilter('');
    searchInput.current?.setAttribute('placeholder', '');
  };

  const selectByNumber = (value: string) => {
    setNumber(value);
    const n = Number(value);
    if (!n || !songbook) return;
    const s = (songs || []).find((x) => x.number === n && x.songbookId === songbook);
    if (s) {
      if (filter) setFilter('');
      select(s);
    }
  };

  // Enter in the number box projects that song straight away
  const goLiveNumber = () => {
    const n = Number(number);
    const s = n && songbook ? (songs || []).find((x) => x.number === n && x.songbookId === songbook) : undefined;
    if (!s) return;
    recordHistory(s);
    api.showSong(s.id, 0);
    focusLive();
  };

  // the # column is as wide as the widest number of the songs in reach (the songbook, or all of them), however the list is
  // filtered or searched
  const numberWidth = useMemo(() => {
    let digits = 1;
    for (const sg of songs || []) if ((!songbook || allBooks || sg.songbookId === songbook)) digits = Math.max(digits, String(sg.number).length);
    const ctx = document.createElement('canvas').getContext('2d');
    if (ctx) ctx.font = getComputedStyle(document.body).font;
    const text = '9'.repeat(digits);
    return Math.ceil((ctx ? ctx.measureText(text).width : digits * 8) + 6 + 0);
  }, [songs, songbook, allBooks]);
  const columns = [
    { key: 'number', label: '#', width: numberWidth },
    { key: 'title', label: t('Title'), width: 0 },
    ...(songbook && !allBooks ? [] : [{ key: 'songbookName', label: t('Songbook'), width: 200 }]),
  ] as { key: string; label: string; width: number }[];

  const searching = searchIds !== null;

  return (
    <Splitter id="songs-main" initial={0.5} saved={settings.app.splitters} className="fill" minFirst={300}>
      <div className="col fill" style={{ gap: 4 }}>
        <div className="row">
          <span style={{ minWidth: 46 }}>{t('Book:')}</span>
          <DropSelect className="grow" value={songbook} onChange={(v) => { const id = Number(v); setSongbook(id); if (!id) setNumber(''); }} title={t('Use this menu to show only songs belonging to a particular Songbook')}
            options={[{ value: 0, label: t('All songbooks') }, ...songbooks.map((sb) => ({ value: sb.id, label: sb.name }))]} />
          <span className="input-group">
            <input ref={numberInput} className="no-spin" type="number" min={1} placeholder={t('Number')} style={{ width: 70 }} value={number} disabled={!songbook} onChange={(e) => selectByNumber(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') goLiveNumber(); }} title={t('Selects a song by the number in the selected Songbook')} />
            <button className="primary golive" disabled={!songbook || !number} onClick={goLiveNumber} title={t('Go Live')}><GoLiveIcon size={13} /></button>
          </span>
        </div>
        <div className="row">
          <span style={{ minWidth: 46 }}>{t('Search:')}</span>
          <input ref={searchInput} className="grow" style={{ minWidth: 0 }} type="text" value={filter} onChange={(e) => setFilter(e.target.value)} onKeyDown={(e) => {
            // Right from the end of the box moves on to the stanza list
            if (e.key === 'ArrowRight' && !e.shiftKey && e.currentTarget.selectionStart === e.currentTarget.value.length && e.currentTarget.selectionEnd === e.currentTarget.value.length) { e.preventDefault(); stanzaList.current?.focus(); }
            // Up / Down step through the (filtered) song list without leaving the box
            else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && !e.ctrlKey && !e.metaKey && !e.altKey) {
              e.preventDefault();
              if (!list.length) return;
              const at = list.findIndex((s) => s.id === selectedId);
              const next = at < 0 ? 0 : Math.max(0, Math.min(list.length - 1, at + (e.key === 'ArrowDown' ? 1 : -1)));
              select(list[next]);
            }
            // Ctrl/Cmd+Enter searches the words of the songs; Enter sends the song that is selected (the first match, or the one stepped to with the arrows) live
            else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); doSearch(); }
            else if (e.key === 'Enter') { e.preventDefault(); goLive(); }
            // Esc empties the box and any search results; with nothing to clear it falls through and stops the presentation
            else if (e.key === 'Escape' && (filter !== '' || searching)) { e.preventDefault(); e.stopPropagation(); clearSearch(); }
          }} />
          {searching && (
            <DropSelect title={t('Search Type:')} value={searchType} onChange={(v) => setSearchType(Number(v))}
              options={[t('Contains Phrase'), t('Contains Word Phrase'), t('Line Begins'), t('Contains Any Word'), t('Contains All Words')].map((label, i) => ({ value: i, label }))} />
          )}
          <span className="btn-group">
            <button disabled={!searching && filter === '' && !allBooks} onClick={clearSearch}>{t('Clear')}</button>
            <button className={allBooks ? 'on' : ''} disabled={!songbook} aria-pressed={allBooks} onClick={() => setAllBooks((v) => !v)} title={t('Search all songbooks, not only the selected one')}>{t('All Books')}</button>
          </span>
        </div>
        <VirtualTable
          resizeId="songs"
          tableRef={songTable}
          // Right moves on to the stanza list
          onKeyExtra={(e) => { if (e.key === 'ArrowRight' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) { e.preventDefault(); stanzaList.current?.focus(); } }}
          className={`grow hover-rows num-tight ${active ? 'active' : ''}`}
          rows={list}
          rowKey={(s) => s.id}
          columns={columns.map((c) => ({ ...c, sort: sort.col === c.key ? sort.dir : 0 }))}
          selectedKey={selectedId}
          // typing while the list has focus starts a search: focus the box and let the character land in it
          onType={() => searchInput.current?.focus()}
          onRowDragStart={(s, e) => startScheduleDrag(e, { type: 'song', name: `${s.number} ${s.title}`, song: { id: s.id } as Song })}
          onSelect={(s) => select(s)}
          onRowContextMenu={(s, e) => { select(s); void songMenu.open(e, s); }}
          onActivate={(s) => { select(s); recordHistory(s); api.showSong(s.id, 0); focusLive(); }}
          onSort={(key) => setSort((s) => ({ col: key as typeof s.col, dir: s.col === key ? ((s.dir * -1) as 1 | -1) : 1 }))}
          render={(s, key) => {
            if (key !== 'title') return String((s as unknown as Record<string, unknown>)[key] ?? '');
            const title = highlight ? <Highlight text={s.title} pattern={highlight} /> : !searching && filter.trim() ? <FilterMark text={s.title} filter={filter.trim()} /> : s.title;
            // a song with theme options of its own is marked at the end of its title
            return s.style ? <>{title}<span className="song-set" title={t('Theme Override')} aria-label={t('Theme Override')}><OverrideIcon /></span></> : title;
          }}
        />
        {songMenu.menu}
      </div>
      <div className="col fill" style={{ gap: 4 }}>
        <div className="row" style={{ paddingLeft: 6 }}>
          <span
            className="grow"
            draggable={!!preview}
            onDragStart={(e) => {
              if (preview) startScheduleDrag(e, { type: 'song', name: `${preview.number} ${preview.title}`, song: preview.id > 0 ? ({ id: preview.id } as Song) : preview });
            }}
            title={preview ? t('Drag to the Schedule') : undefined}
            style={{ fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', minWidth: 0, cursor: preview ? 'grab' : undefined }}
          >{preview ? (preview.number > 0 ? `${preview.number}. ${preview.title}` : preview.title) : null}</span>
          <button className="primary golive" onClick={goLive} disabled={!preview} title={t('Go Live')} aria-label={t('Go Live')}><GoLiveIcon /></button>
        </div>
        {preview?.notes && <div className="muted" style={{ whiteSpace: 'pre-wrap', fontSize: 12 }}>{t('Notes:')}{'\n'}{preview.notes}</div>}
        <div ref={stanzaList} className="list grow hover-items" tabIndex={0} onKeyUp={(e) => { if (e.key === ' ') peek(false); }} onBlur={() => { if (peeking.current) peek(false); }} onKeyDown={(e) => {
          if (e.key === ' ' && !e.metaKey && !e.ctrlKey && !e.altKey) { e.preventDefault(); if (!e.repeat) peek(true); return; }
          if (e.key === 'ArrowLeft' && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey) { e.preventDefault(); songTable.current?.focus(); return; }
          if (e.key === 'ArrowDown') { setStanzaIdx((i) => Math.min(stanzas.length - 1, i + 1)); e.preventDefault(); }
          else if (e.key === 'ArrowUp') { setStanzaIdx((i) => Math.max(0, i - 1)); e.preventDefault(); }
          else if (e.key === 'Enter') goLive();
        }}>
          {stanzas.map((st, i) => (
            <div key={i} className={`item spaced nowrap ${i === stanzaIdx ? 'sel' : ''}`} onMouseDown={(e) => pressStanza(e, i)} onMouseEnter={() => { if (pressingStanza.current) setStanzaIdx(i); }} onDoubleClick={() => { setStanzaIdx(i); recordHistory(preview); api.showSong(preview && preview.id > 0 && !fromSchedule.current ? preview.id : shownSong(preview!), i); focusLive(); }}>
              <StanzaText text={st} pattern={highlight || undefined} />
            </div>
          ))}
        </div>
      </div>
    </Splitter>
  );
}
