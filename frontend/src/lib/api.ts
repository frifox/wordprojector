import { trackPicker } from './picker';
import { liveSent, report } from './diag';
import type {
  Announcement, BibleInfo, Book, Bootstrap, ChapterVerse, CountRow, MediaItem, Module, SavedEvent, ScheduleItem, ScheduleState, SongStyle,
  InstallInfo, InstallOptions, UninstallOptions, RenderSlide, ThemeImage, UpdateStatus, SearchHit, Settings, Slide, SlideShow, SlideShowFull, Song, Songbook, Theme, ThemeInfo, Screen,
} from './types';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const live = method === 'POST' && url.startsWith('/api/live/');
  const t0 = performance.now();
  if (live) liveSent(url);
  const res = await fetch(url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  if (live && performance.now() - t0 > 400) report(`${url} answered after ${Math.round(performance.now() - t0)} ms`);
  if (!res.ok) {
    let msg = res.statusText;
    try {
      const j = await res.json();
      if (j && j.error) msg = j.error;
    } catch {
      /* ignore */
    }
    throw new ApiError(res.status, msg);
  }
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export const get = <T>(url: string) => req<T>('GET', url);
export const post = <T>(url: string, body?: unknown) => req<T>('POST', url, body ?? {});
export const put = <T>(url: string, body?: unknown) => req<T>('PUT', url, body ?? {});
export const patch = <T>(url: string, body?: unknown) => req<T>('PATCH', url, body ?? {});
export const del = <T>(url: string) => req<T>('DELETE', url);

export const api = {
  bootstrap: () => get<Bootstrap>('/api/bootstrap'),
  fonts: () => get<string[]>('/api/fonts'),
  screens: () => get<Screen[]>('/api/screens'),
  quit: () => post('/api/app/quit'),
  openURL: (url: string) => post('/api/open-url', { url }),

  songbooks: () => get<Songbook[]>('/api/songbooks'),
  addSongbook: (name: string, info: string) => post<{ id: number }>('/api/songbooks', { name, info }),
  updateSongbook: (id: number, name: string, info: string) => put(`/api/songbooks/${id}`, { name, info }),
  deleteSongbook: (id: number) => del(`/api/songbooks/${id}`),
  songs: () => get<Song[]>('/api/songs'),
  song: (id: number) => get<Song>(`/api/songs/${id}`),
  stanzaRanges: (text: string) => post<{ text: string; start: number; end: number }[]>('/api/songs/stanza-ranges', { text }),
  stanzas: (text: string) => post<string[]>('/api/songs/stanzas', { text }),
  createSong: (song: Song, mediaDraft = '') => post<{ id: number }>('/api/songs', { song, mediaDraft }),
  updateSong: (song: Song) => put(`/api/songs/${song.id}`, { song }),
  // the pool of background pictures and videos of a song; owner is its id, or the draft name of a new song
  songMedia: (owner: string) => get<ThemeImage[]>(`/api/song-media/${owner}`),
  discardUploads: (paths: string[]) => post('/api/upload/discard', { paths }),
  addSongMedia: (owner: string, paths: string[]) => post<ThemeImage[]>(`/api/song-media/${owner}`, { paths }),
  renameSongMedia: (owner: string, img: number, name: string) => put<ThemeImage[]>(`/api/song-media/${owner}/${img}`, { name }),
  removeSongMedia: (owner: string, img: number) => del<ThemeImage[]>(`/api/song-media/${owner}/${img}`),
  copySongMedia: (owner: string, from: number) => post<Record<string, number>>(`/api/song-media/${owner}/copy`, { from }),
  dropSongMedia: (draft: string) => del(`/api/song-media/${draft}`),
  deleteSong: (id: number) => del(`/api/songs/${id}`),
  searchSongs: (text: string, type: number) => post<{ ids: number[]; highlight: string }>('/api/songs/search', { text, type }),
  nextNumber: (songbook: number) => get<{ number: number }>(`/api/songs/next-number?songbook=${songbook}`),
  matchSong: (songbookName: string, number: number, title: string) =>
    post<{ id: number; found: boolean }>('/api/songs/match', { songbookName, number, title }),
  counts: () => get<CountRow[]>('/api/songs/counts'),
  resetCounts: (id?: number) => post('/api/songs/counts/reset', { id: id ?? 0 }),

  bibles: () => get<BibleInfo[]>('/api/bibles'),
  updateBible: (b: BibleInfo) => put(`/api/bibles/${b.id}`, b),
  deleteBible: (id: number) => del(`/api/bibles/${id}`),
  books: (id: number) => get<Book[]>(`/api/bibles/${id}/books`),
  chapter: (id: number, book: number, chapter: number) =>
    get<ChapterVerse[]>(`/api/bibles/${id}/chapter?book=${book}&chapter=${chapter}`),
  bibleRef: (id: number, ids: string) =>
    get<{ bookId: number; bookName: string; chapter: number; first: number; last: number }>(
      `/api/bibles/${id}/ref?ids=${encodeURIComponent(ids)}`,
    ),
  searchBible: (id: number, text: string, exact: boolean, fullWord: boolean, range: number, book: number, chapter: number) =>
    post<{ hits: SearchHit[]; highlight: string }>(`/api/bibles/${id}/search`, { text, exact, fullWord, range, book, chapter }),
  chapterText: (id: number, book: number, chapter: number) =>
    get<{ bible: string; book: string; chapter: number; verses: ChapterVerse[] }>(
      `/api/bibles/${id}/chapter-text?book=${book}&chapter=${chapter}`,
    ),

  announcements: () => get<Announcement[]>('/api/announcements'),
  createAnnouncement: (a: Announcement) => post<{ id: number }>('/api/announcements', a),
  updateAnnouncement: (a: Announcement) => put(`/api/announcements/${a.id}`, a),
  deleteAnnouncement: (id: number) => del(`/api/announcements/${id}`),
  announceSlides: (text: string) => post<string[]>('/api/announcements/slides', { text }),

  slideshows: () => get<SlideShow[]>('/api/slideshows'),
  slideshow: (id: number) => get<SlideShowFull>(`/api/slideshows/${id}`),
  /** copies saved slides into memory (they come back with a temp key) so that removing them can be taken back */
  stashSlides: (show: number, ids: number[]) => post<Slide[]>('/api/slideshows/stash', { show, ids }),
  saveSlideshow: (ss: SlideShowFull) => post<{ id: number }>('/api/slideshows', ss),
  deleteSlideshow: (id: number) => del(`/api/slideshows/${id}`),
  folderImages: (path: string, recursive = true, link = false) => post<Slide[]>('/api/slideshows/folder-images', { path, recursive, link }),
  addImages: (paths: string[], link = false) => post<Slide[]>('/api/slideshows/images', { paths, link }),

  media: () => get<MediaItem[]>('/api/media'),
  addMedia: (paths: string[]) => post<{ added: number }>('/api/media', { paths }),
  removeMedia: (path: string) => del(`/api/media?path=${encodeURIComponent(path)}`),

  themes: () => get<ThemeInfo[]>('/api/themes'),
  theme: (id: number) => get<Theme>(`/api/themes/${id}`),
  themePreview: (id: number) => get<RenderSlide>(`/api/themes/${id}/preview`),
  createTheme: (name: string) => post<{ id: number }>('/api/themes', { name }),
  copyTheme: (id: number, name: string) => post<{ id: number }>(`/api/themes/${id}/copy`, { name }),
  renameTheme: (id: number, name: string) => put(`/api/themes/${id}/info`, { name }),
  saveTheme: (t: Theme) => put(`/api/themes/${t.id}`, t),
  deleteTheme: (id: number) => del(`/api/themes/${id}`),
  themeImages: (id: number, kind: string, disp: number) => get<ThemeImage[]>(`/api/themes/${id}/images/${kind}/${disp}`),
  addThemeImages: (id: number, kind: string, disp: number, paths: string[]) => post<ThemeImage[]>(`/api/themes/${id}/images/${kind}/${disp}`, { paths }),
  selectThemeImage: (id: number, kind: string, disp: number, img: number) => post<ThemeImage[]>(`/api/themes/${id}/images/${kind}/${disp}/${img}/select`),
  renameThemeImage: (id: number, kind: string, disp: number, img: number, name: string) => put<ThemeImage[]>(`/api/themes/${id}/images/${kind}/${disp}/${img}`, { name }),
  removeThemeImage: (id: number, kind: string, disp: number, img: number) => del<ThemeImage[]>(`/api/themes/${id}/images/${kind}/${disp}/${img}`),

  settings: () => get<Settings>('/api/settings'),
  updateStatus: (refresh = false) => get<UpdateStatus>(`/api/update${refresh ? '?refresh=1' : ''}`),
  installUpdate: (tag: string, restart: boolean) => post('/api/update/install', { tag, restart }),
  restartApp: () => post('/api/update/restart', {}),
  installInfo: () => get<InstallInfo>('/api/install'),
  install: (o: InstallOptions) => post<{ exe: string; warning: string }>('/api/install', o),
  uninstall: (o: UninstallOptions) => post('/api/uninstall', o),
  remoteInfo: () => get<{ listen: string; urls: string[]; ips: string[] }>('/api/remote/info'),
  saveSettings: (s: Settings) => put('/api/settings', s),
  patchApp: (p: Partial<{ splitters: Record<string, number>; language: string; uiTheme: string; livePreview: boolean; slideshowOrder: number[]; bibleButtonOrder: string[]; moduleSource: string; moduleUrls: Record<string, string>; skipInstallPrompt: boolean }>) =>
    patch('/api/settings/app', p),

  // live
  showBible: (book: number, chapter: number, selection: number[]) => post('/api/live/show-bible', { book, chapter, selection }),
  showBibleRef: (verseIds: string) => post('/api/live/show-bible-ref', { verseIds }),
  showSong: (idOrSong: number | Song, row: number) =>
    post('/api/live/show-song', typeof idOrSong === 'number' ? { id: idOrSong, row } : { song: idOrSong, row }),
  previewSong: (idOrSong: number | Song, row: number) =>
    post<RenderSlide>('/api/live/preview-song', typeof idOrSong === 'number' ? { id: idOrSong, row } : { song: idOrSong, row }),
  showAnnouncement: (idOrA: number | Announcement, row: number) =>
    post('/api/live/show-announcement', typeof idOrA === 'number' ? { id: idOrA, row } : { announcement: idOrA, row }),
  showSlideshow: (ss: number | SlideShowFull, row: number) =>
    post('/api/live/show-slideshow', typeof ss === 'number' ? { id: ss, row } : { slideshow: ss, row }),
  showMedia: (m: MediaItem) => post('/api/live/show-media', m),
  showSchedule: (index: number) => post('/api/live/show-schedule', { index }),
  liveIndex: (index: number, force = false) => post('/api/live/index', { index, force }),
  previewBible: (book: number, chapter: number, selection: number[]) => post<RenderSlide>('/api/live/preview-bible', { book, chapter, selection }),
  previewSelection: (selection: number[]) => post<RenderSlide>('/api/live/preview-selection', { selection }),
  testDisplays: (slots: number[]) => post('/api/live/test-displays', { slots }),
  liveSelection: (selection: number[], project: boolean) => post('/api/live/selection', { selection, project }),
  multiVerse: (on: boolean) => post('/api/live/multiverse', { on }),
  next: () => post('/api/live/next'),
  prev: () => post('/api/live/prev'),
  show: () => post('/api/live/show'),
  hide: () => post('/api/live/hide'),
  clear: () => post('/api/live/clear'),
  previewSlide: (slide: unknown) => post('/api/live/preview-slide', slide),
  clearPreview: () => del('/api/live/preview-slide'),
  pause: () => post('/api/live/pause'),
  escape: () => post('/api/live/escape'),
  stop: () => post('/api/live/stop'),
  display: (on: boolean) => post('/api/live/display', { on }),
  video: (cmd: string, value = 0) => post('/api/live/video', { cmd, value }),

  // events
  events: () => get<SavedEvent[]>('/api/events'),
  /** a new event, empty or holding the schedule (which then is the open one) */
  eventAdd: (name: string, date: string, fromSchedule: boolean) => post<{ id: number }>('/api/events', { name, date, fromSchedule }),
  /** another event of the same name and date is replaced; without items, those stay as they are */
  eventUpdate: (id: number, name: string, date: string, items?: ScheduleItem[]) => put(`/api/events/${id}`, { name, date, items }),
  eventDelete: (id: number) => del(`/api/events/${id}`),
  /** gives an event the place of another one of the same day */
  eventOrder: (id: number, target: number) => post('/api/events/order', { id, target }),
  eventOpen: (id: number) => post(`/api/events/${id}/open`),
  eventSave: () => post('/api/events/save'),
  eventClose: () => post('/api/events/close'),

  // schedule
  schedule: () => get<ScheduleState>('/api/schedule'),
  scheduleAdd: (item: ScheduleItem) => post('/api/schedule/add', item),
  scheduleOverride: (index: number, override?: SongStyle) => post('/api/schedule/override', { index, override: override ?? null }),
  scheduleRemove: (index: number) => post('/api/schedule/remove', { index }),
  scheduleMove: (from: number, to: number) => post('/api/schedule/move', { From: from, To: to }),
  scheduleClear: () => post('/api/schedule/clear'),
  scheduleNew: () => post('/api/schedule/new'),
  scheduleClose: () => post('/api/schedule/close'),
  scheduleOpen: (path?: string) => post<{ ok?: boolean; cancelled?: boolean }>('/api/schedule/open', { path: path ?? '' }),
  scheduleSave: (as: boolean, path?: string) =>
    post<{ ok?: boolean; cancelled?: boolean; path?: string; download?: string }>('/api/schedule/save', { as, path: path ?? '' }),

  // manage
  dialogOpen: (title: string, filters: { name: string; pattern: string }[], multiple: boolean) =>
    post<{ paths: string[]; cancelled?: boolean }>('/api/dialog/open', { title, filters, multiple }),
  dialogFolder: (title: string) => post<{ path: string; name?: string; cancelled?: boolean }>('/api/dialog/folder', { title }),
  dialogSave: (title: string, filename: string, filters: { name: string; pattern: string }[]) =>
    post<{ path: string; cancelled?: boolean }>('/api/dialog/save', { title, filename, filters }),
  /** a theme as a zip file (theme.json and the pictures): the export opens a save dialog on the server */
  exportThemePack: (id: number) =>
    trackPicker(post<{ ok?: boolean; cancelled?: boolean; path?: string; name?: string; download?: string }>('/api/theme-pack/export', { id })),
  importThemePack: (path: string) => post<{ id: number; name: string }>('/api/theme-pack/import', { path }),
  importFiles: (kind: 'songbook' | 'bible' | 'theme', paths: string[]) => post<{ job: string }>(`/api/import/${kind}`, { paths }),
  exportFile: (kind: 'songbook' | 'bible' | 'theme', body: { id?: number; ids?: number[]; name?: string; path?: string }) =>
    // the export opens a native save dialog on the server
    trackPicker(post<{ ok?: boolean; cancelled?: boolean; path?: string; title?: string; download?: string }>(`/api/export/${kind}`, body)),
  moduleList: (kind: 'bible' | 'songbook' | 'theme', source = 'wordprojector', url = '') =>
    get<Module[]>(`/api/modules/list?kind=${kind}&source=${source}&url=${encodeURIComponent(url)}`),
  moduleDownload: (kind: string, modules: Module[]) => post<{ job: string }>('/api/modules/download', { kind, modules }),
};

/** Uploads files from the browser (used when native dialogs are unavailable). */
/** Sends files to the program and returns where it put them. temp ones are thrown away again with discardUploads. */
export async function uploadFiles(files: FileList | File[], temp = false): Promise<string[]> {
  const fd = new FormData();
  Array.from(files).forEach((f, i) => fd.append('file' + i, f, f.name));
  const res = await fetch(temp ? '/api/upload?temp=1' : '/api/upload', { method: 'POST', body: fd });
  if (!res.ok) throw new ApiError(res.status, 'upload failed');
  const j = (await res.json()) as { paths: string[] };
  return j.paths;
}
