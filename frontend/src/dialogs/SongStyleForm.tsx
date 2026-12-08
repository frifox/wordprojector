import { t } from '../i18n';
import type { Font, SongBackgroundStyle, SongSettings, SongStyle, Theme } from '../lib/types';
import { ColorField } from '../components/Pickers';
import { api } from '../lib/api';
import { FontLetters, cyrillicLetters } from '../lib/fontCover';
import BackgroundSection, { type Pool } from './BackgroundSection';
import { SongPage, type OptionWrap } from './SettingsDialog';

/** Everything a song can set for itself, as the theme has it. */
type Look = SongSettings & SongBackgroundStyle;
type Update = (fn: (own: SongStyle) => SongStyle | undefined) => void;

const songPool = (owner: string): Pool => ({
  key: `song-${owner}`,
  list: () => api.songMedia(owner),
  add: (paths) => api.addSongMedia(owner, paths),
  rename: (id, name) => api.renameSongMedia(owner, id, name),
  remove: (id) => api.removeSongMedia(owner, id),
  url: (id) => `/api/song-images/${id}`,
});

type FontKey = 'textFont' | 'infoFont' | 'endingFont';
const FONTS: string[] = ['textFont', 'infoFont', 'endingFont'];

/** The song look the song is shown with: the theme's, with the song's own options in place of it. */
function effective(base: Look, own: SongStyle): Look {
  return { ...base, ...own, textFont: { ...base.textFont, ...own.textFont }, infoFont: { ...base.infoFont, ...own.infoFont }, endingFont: { ...base.endingFont, ...own.endingFont } };
}

// a key is the name of an option, or of a font and its part: "textFont.bold"
function isOwn(own: SongStyle, key: string): boolean {
  const [k, part] = key.split('.');
  if (!part) return own[k as keyof SongStyle] !== undefined;
  return own[k as FontKey]?.[part as keyof Font] !== undefined;
}

/** The song's options with one more: it starts as what the theme in use has. */
function withOption(base: Look, own: SongStyle, key: string): SongStyle {
  const [k, part] = key.split('.');
  // the scaling and the opacity of the picture go with "add background media"
  if (k === 'useBackground') return { ...own, useBackground: base.useBackground, backgroundFit: base.backgroundFit, backgroundOpacity: base.backgroundOpacity };
  if (!part) return { ...own, [k]: base[k as keyof Look] };
  return { ...own, [k]: { ...own[k as FontKey], [part]: base[k as FontKey][part as keyof Font] } };
}

function without(own: SongStyle, key: string): SongStyle | undefined {
  const [k, part] = key.split('.');
  const next: Record<string, unknown> = { ...own };
  if (part) {
    const font: Partial<Font> = { ...own[k as FontKey] };
    delete font[part as keyof Font];
    if (Object.keys(font).length) next[k] = font;
    else delete next[k];
  } else delete next[k];
  if (k === 'useBackground') { delete next.imageId; delete next.backgroundFit; delete next.backgroundOpacity; }
  return Object.keys(next).length ? next as SongStyle : undefined;
}

/** The song's options after a change in the form. Only the options already set for the song take new values. */
function changed(own: SongStyle, patch: Partial<Look>): SongStyle {
  const next: Record<string, unknown> = { ...own };
  for (const [k, v] of Object.entries(patch)) {
    // the chosen picture, its scaling and its opacity are not options of their own: they go with "add background media"
    if ((k === 'imageId' || k === 'backgroundFit' || k === 'backgroundOpacity') && own.useBackground !== undefined) { next[k] = v; continue; }
    if (next[k] === undefined) continue;
    if (!FONTS.includes(k)) { next[k] = v; continue; }
    // a font arrives whole: only the parts set for the song are kept
    next[k] = Object.fromEntries(Object.keys(own[k as FontKey]!).map((p) => [p, (v as Font)[p as keyof Font]]));
  }
  return next as SongStyle;
}

/**
 * The forms of the Songs tab and of the General tab's background of the theme editor, for one song. Each option has a check box: ticked, the option is set for
 * the song and holds with every theme (also where it equals the theme in use); not ticked, it follows the theme in use.
 */
export default function SongStyleForm({ theme, value, onChange, mediaOwner, text }: { theme: Theme; value?: SongStyle; onChange: Update; mediaOwner: string;
  /** the words of the song: fonts that cannot draw its Cyrillic letters are marked */
  text: string }) {
  const own = value ?? {};
  const base: Look = {
    ...theme.song,
    backgroundColor: theme.backgroundColor || '#000000', backgroundOpacity: theme.backgroundOpacity ?? 100,
    useBackground: theme.passive.useBackground, backgroundFit: theme.passive.backgroundFit ?? 0,
    imageId: 0, // the theme's picture is not one of the song's pool
  };
  const v = effective(base, own);
  const apply = (p: Partial<Look>) => onChange((o) => changed(o, p));
  const wrap: OptionWrap = (key, node, flag) => {
    const on = isOwn(own, key);
    return (
      <span className={`ov ${on ? 'on' : ''}`} data-option={key}>
        <label className="chk" title={t('Set for this song')}>
          <input type="checkbox" checked={on} aria-label={flag ? undefined : t('Set for this song')}
            onChange={(e) => onChange((o) => (e.target.checked ? withOption(base, o, key) : without(o, key)))} />
          {flag?.label}
        </label>
        {/* a disabled fieldset disables every control in it */}
        <fieldset className="ov-body" disabled={!on}>
          {flag ? (
            <span className="btn-group" role="group" aria-label={flag.label}>
              {[false, true].map((x) => (
                <button key={String(x)} type="button" className={flag.value === x ? 'on' : ''} aria-pressed={flag.value === x} onClick={() => flag.set(x)}>{x ? t('Yes') : t('No')}</button>
              ))}
            </span>
          ) : node}
        </fieldset>
      </span>
    );
  };
  // pictures were added to or removed from the pool: keep the choice, or take the first one
  const onPool = (ids: number[]) => onChange((o) => {
    if (o.useBackground === undefined || (o.imageId && ids.includes(o.imageId))) return o;
    const next: SongStyle = { ...o, imageId: ids[0] };
    if (!ids.length) delete next.imageId;
    return next;
  });
  return (
    <>
      <FontLetters.Provider value={cyrillicLetters(text)}>
        <SongPage v={v} wrap={wrap} onChange={apply} />
      </FontLetters.Provider>
      <BackgroundSection pool={songPool(mediaOwner)} v={{ useBackground: v.useBackground, backgroundFit: v.backgroundFit, imageId: v.imageId }}
        wrap={wrap} locked={own.useBackground === undefined} onPool={onPool}
        onChange={({ video: _video, ...p }) => apply(p)}
        top={(
          <div className="row" style={{ gap: 8 }}>
            <span>{t('Color:')}</span>
            {wrap('backgroundColor', <ColorField bare value={v.backgroundColor} onChange={(c) => apply({ backgroundColor: c })} />)}
          </div>
        )}
        opacity={(
          <div className="row" style={{ gap: 8 }}>
            <span>{t('Opacity:')}</span>
            <input type="range" min={0} max={100} step={1} value={v.backgroundOpacity} onChange={(e) => apply({ backgroundOpacity: Number(e.target.value) })} />
            <span style={{ minWidth: 40 }}>{v.backgroundOpacity} %</span>
          </div>
        )} />
    </>
  );
}
