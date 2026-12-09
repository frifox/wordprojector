import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { alertDialog } from '../components/Modal';
import { useStore } from '../lib/store';
import { api, uploadFiles } from '../lib/api';
import { t } from '../i18n';
import type { PassiveSettings, Slide, ThemeImage } from '../lib/types';
import { pickFiles, imageAndVideoFilter, isImageName, isVideoName } from '../lib/files';
import LoopVideo from '../projector/LoopVideo';
import { probeVideo, warnUnplayable } from '../lib/video';
import PhotoViewer from '../components/PhotoViewer';
import type { OptionWrap } from './SettingsDialog';

/** A pool of background pictures and videos: that of a theme, or of a song. */
export interface Pool {
  /** changes when another pool is meant */
  key: string;
  list: () => Promise<ThemeImage[]>;
  add: (paths: string[]) => Promise<ThemeImage[]>;
  rename: (id: number, name: string) => Promise<ThemeImage[]>;
  remove: (id: number) => Promise<ThemeImage[]>;
  url: (id: number) => string;
}

export const themePool = (themeId: number): Pool => ({
  key: `theme-${themeId}`,
  list: () => api.themeImages(themeId, 'passive', 1),
  add: (paths) => api.addThemeImages(themeId, 'passive', 1, paths),
  rename: (id, name) => api.renameThemeImage(themeId, 'passive', 1, id, name),
  remove: (id) => api.removeThemeImage(themeId, 'passive', 1, id),
  url: (id) => `/api/theme-images/${id}`,
});

/** One image in the collection. While the picture is still being added or loaded it shows a spinner instead. */
function BgTile({ src, video, name, selected, aspect, onChoose, onRemove, onRename }: { src: string | null; video?: boolean; name: string; selected: boolean; aspect: number; onChoose?: () => void; onRemove?: () => void; onRename?: (name: string) => void }) {
  const [loaded, setLoaded] = useState(false);
  const [editing, setEditing] = useState<string | null>(null); // the new name while it is being typed
  const finishRename = (save: boolean) => {
    const v = (editing ?? '').trim();
    setEditing(null);
    if (save && v && v !== name) onRename?.(v);
  };
  const ready = !!src && loaded;
  return (
    <div style={{ position: 'relative' }} className="bg-tile">
      <button className={`ui-thumb ${selected ? 'on' : ''}`} onClick={onChoose} disabled={!ready} aria-pressed={selected} aria-busy={!ready} title={name}>
        <div style={{ width: 120, aspectRatio: String(aspect), background: '#000', border: '1px solid var(--border)', borderRadius: 3, overflow: 'hidden', position: 'relative' }}>
          {src && !video && <img src={src} alt="" draggable={false} onLoad={() => setLoaded(true)} onError={() => setLoaded(true)}
            ref={(el) => { if (el && el.complete && el.naturalWidth > 0 && !loaded) setLoaded(true); }}
            style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', opacity: ready ? 1 : 0 }} />}
          {/* a video shows a frame of itself, with a little play sign */}
          {src && video && (
            <>
              <LoopVideo url={src} fit="cover" still onFail={() => setLoaded(true)} onReady={() => setLoaded(true)} style={{ opacity: ready ? 1 : 0 }} />
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" style={{ position: 'absolute', right: 4, bottom: 4, fill: '#fff', stroke: '#000', strokeWidth: 1, opacity: 0.9 }}><path d="M7 4v16l13 -8z" /></svg>
            </>
          )}
          {!ready && <div className="bg-spinner-wrap"><div className="bg-spinner" /></div>}
        </div>
        {editing === null && <span style={{ maxWidth: 120, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12 }}>{name}</span>}
      </button>
      {editing !== null && (
        <input data-esc-own autoFocus value={editing} onChange={(e) => setEditing(e.target.value)} onFocus={(e) => e.currentTarget.select()} onBlur={() => finishRename(true)}
          onKeyDown={(e) => { if (e.key === 'Enter') finishRename(true); else if (e.key === 'Escape') { e.stopPropagation(); finishRename(false); } }}
          style={{ position: 'absolute', left: 6, right: 6, bottom: 6, width: 'auto', fontSize: 12, padding: '1px 4px' }} />
      )}
      {ready && editing === null && (onRename || onRemove) && (
        <div className="bg-actions">
          {onRename && (
            <button title={t('Rename')} aria-label={t('Rename')} onClick={() => setEditing(name)}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4l10.5 -10.5a2.828 2.828 0 1 0 -4 -4l-10.5 10.5v4" /><path d="M13.5 6.5l4 4" /></svg>
            </button>
          )}
          {onRemove && (
            <button title={t('Remove')} aria-label={t('Remove')} onClick={onRemove}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16" /><path d="M10 11v6" /><path d="M14 11v6" /><path d="M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2 -2l1 -12" /><path d="M9 7v-3a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v3" /></svg>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Little pictures of the three ways an image can fill the screen (the screen is the outline). */
function ScaleIcon({ mode }: { mode: number }) {
  const img = 'var(--accent)';
  return (
    <svg viewBox="0 0 56 44" width={56} height={44} aria-hidden="true" style={{ display: 'block', color: 'var(--text)' }}>
      <defs><clipPath id={`screen-${mode}`}><rect x="4" y="9" width="48" height="26" /></clipPath></defs>
      {mode === 1 && (
        <>
          {/* Fill: the image is bigger than the screen, so its top and bottom are cut off */}
          <rect x="4" y="1" width="48" height="42" fill="none" stroke="currentColor" strokeWidth="1" strokeDasharray="2 2" opacity="0.6" />
          <rect x="4" y="1" width="48" height="42" fill={img} clipPath={`url(#screen-${mode})`} />
        </>
      )}
      {mode === 2 && (
        <>
          {/* Fit: the whole image, with bars where the proportions differ */}
          <rect x="4" y="9" width="48" height="26" fill="#000" />
          <rect x="15" y="9" width="26" height="26" fill={img} />
        </>
      )}
      {mode === 0 && (
        <>
          {/* Scale: stretched edge to edge in both directions */}
          <rect x="4" y="9" width="48" height="26" fill={img} />
          <g stroke="#fff" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" fill="none">
            <path d="M12 22h32M12 22l4 -3M12 22l4 3M44 22l-4 -3M44 22l-4 3" />
            <path d="M28 14v16M28 14l-3 4M28 14l3 4M28 30l-3 -4M28 30l3 -4" />
          </g>
        </>
      )}
      <rect x="4" y="9" width="48" height="26" fill="none" stroke="currentColor" strokeWidth="1.5" />
    </svg>
  );
}

/**
 * The background picture of a theme or of a song: the pool of pictures it has (added, renamed and removed at once), the
 * one chosen from it (kept when the theme or song is saved), and how it fills the screen. For a song, wrap lets each
 * option be set for it, and the pool is locked while it follows the theme.
 */
export default function BackgroundSection({ pool, v, onChange, onPool, top, opacity, wrap, locked }: {
  pool: Pool; v: PassiveSettings; onChange: (p: Partial<PassiveSettings>) => void; onPool: (ids: number[]) => void; top?: React.ReactNode; opacity?: React.ReactNode; wrap?: OptionWrap; locked?: boolean;
}) {
  const { boot } = useStore();
  // the pictures this theme keeps
  const [images, setImages] = useState<ThemeImage[]>([]);
  const [pending, setPending] = useState<string[]>([]);
  const selected = images.find((i) => i.id === v.imageId);
  // after the pool was changed the editor looks at what the server chose (the first picture is chosen at once, and so on)
  const apply = (list: ThemeImage[]) => {
    setImages(list);
    onPool(list.map((i) => i.id));
  };
  useEffect(() => {
    pool.list().then(setImages).catch(() => setImages([]));
  }, [pool.key]); // eslint-disable-line react-hooks/exhaustive-deps
  // pixel size of the selected image, for the size indicator
  useEffect(() => {
    if (!selected) { setNatural(null); return; }
    if (selected.video) {
      const v = document.createElement('video');
      v.preload = 'metadata';
      v.onloadedmetadata = () => setNatural({ w: v.videoWidth, h: v.videoHeight });
      v.onerror = () => setNatural(null);
      v.src = pool.url(selected.id);
      return () => { v.removeAttribute('src'); v.load(); };
    }
    const im = new Image();
    im.onload = () => setNatural({ w: im.naturalWidth, h: im.naturalHeight });
    im.src = pool.url(selected.id);
  }, [selected?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const addPaths = async (paths: string[]) => {
    if (!paths.length) return;
    setPending(paths.map((p) => p.split(/[\\/]/).pop() || p));
    try {
      const known = new Set(images.map((i) => i.id));
      let list = await pool.add(paths);
      // a video is tried before it is kept: one this computer cannot play would show an error sign on the displays
      const unplayable: ThemeImage[] = [];
      for (const img of list) if (img.video && !known.has(img.id) && !(await probeVideo(pool.url(img.id))).playable) unplayable.push(img);
      for (const img of unplayable) list = await pool.remove(img.id);
      apply(list);
      if (unplayable.length) warnUnplayable(unplayable.map((i) => i.name));
    } catch (e) { alertDialog(t('Error'), String((e as Error).message || e)); } finally { setPending([]); }
  };
  const add = async () => addPaths(await pickFiles(boot.desktop, t('Select images or videos for the wallpaper'), [imageAndVideoFilter], true));
  // pictures and videos can also be dragged onto the pool from the computer's own file manager
  const [over, setOver] = useState(false);
  const takesDrop = (e: React.DragEvent) => !locked && e.dataTransfer.types.includes('Files');
  const dragOver = (e: React.DragEvent) => {
    if (!takesDrop(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    setOver(true);
  };
  const dragLeave = (e: React.DragEvent) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(false); };
  const drop = async (e: React.DragEvent) => {
    setOver(false);
    if (!takesDrop(e)) return;
    e.preventDefault();
    const files = Array.from(e.dataTransfer.files).filter((f) => isImageName(f.name) || isVideoName(f.name));
    if (!files.length || pending.length) return;
    setPending(files.map((f) => f.name));
    // a dropped file has no path here: a copy is sent over, added to the pool and then thrown away
    let paths: string[] = [];
    try {
      paths = await uploadFiles(files, true);
      await addPaths(paths);
    } catch (err) {
      alertDialog(t('Error'), String((err as Error).message || err));
    } finally {
      setPending([]);
      if (paths.length) api.discardUploads(paths).catch(() => {});
    }
  };
  // Space shows the highlighted picture full window, like the slides of a slide show
  const [viewing, setViewing] = useState(false);
  const viewSlides: Slide[] = images.map((img, i) => ({ id: img.id, order: i, name: img.name, path: '', video: img.video, width: 0, height: 0 }));
  // the dialog closes on Esc unless the key is meant for the focused part: here it closes the viewer
  useEffect(() => {
    if (!viewing) return;
    document.body.setAttribute('data-esc-own', '');
    return () => document.body.removeAttribute('data-esc-own');
  }, [viewing]);
  // the picture on view moves with the arrows; the highlighted one changes only with "Use This"
  const [viewIndex, setViewIndex] = useState(0);
  const openViewer = () => { setViewIndex(Math.max(0, images.findIndex((img) => img.id === v.imageId))); setViewing(true); };
  const choose = (img: ThemeImage) => onChange({ imageId: img.id, useBackground: true, video: !!img.video });
  const renameImg = async (img: ThemeImage, name: string) => {
    try { apply(await pool.rename(img.id, name)); } catch (e) { alertDialog(t('Error'), String((e as Error).message || e)); }
  };
  const removeImg = async (img: ThemeImage) => { apply(await pool.remove(img.id)); };
  const fit = v.backgroundFit ?? 0; // 0 scale, 1 fill, 2 fit (the tiles show Fill, Fit, Scale)
  // size of the picture and of the screen it is shown on, for the "% of original" indicator
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const { live } = useStore();
  const disp = live.displays[0];
  const screenW = disp?.width || 1920;
  const screenH = disp?.height || 1080;
  let info: { image: string; screen: string; shown: string } | null = null;
  if (natural && selected) {
    const sx = screenW / natural.w;
    const sy = screenH / natural.h;
    const pct = (x: number) => `${Math.round(x * 100)}%`;
    const shown = fit === 1 ? pct(Math.max(sx, sy)) : fit === 2 ? pct(Math.min(sx, sy)) : Math.abs(sx - sy) < 0.005 ? pct(sx) : `${pct(sx)} × ${pct(sy)}`;
    info = { image: `${natural.w} × ${natural.h} px`, screen: `${screenW} × ${screenH} px`, shown };
  }
  return (
    <fieldset className="group">
      <legend>{t('Background')}</legend>
      {top}
      {wrap ? (
        <div style={{ margin: '10px 0 6px' }}>{wrap('useBackground', null, { label: t('Add Background Media'), value: v.useBackground, set: (x) => onChange({ useBackground: x }) })}</div>
      ) : (
        <label className="chk" style={{ margin: top ? '10px 0 6px' : '0 0 6px' }}><input type="checkbox" checked={v.useBackground} onChange={(e) => onChange({ useBackground: e.target.checked })} />{t('Add Background Media')}</label>
      )}
      {/* without the picture the rest of the section fades: the pictures, how they fill the screen, their sizes */}
      <div style={{ opacity: v.useBackground ? 1 : 0.45, transition: 'opacity 0.2s ease' }}>
        {/* the collection: its own framed box with a header bar and a scrolling area of thumbnails */}
        <fieldset className="plain" disabled={locked} style={{ opacity: locked ? 0.45 : 1 }}>
        <div className={over ? 'drop-over' : undefined} onDragEnter={dragOver} onDragOver={dragOver} onDragLeave={dragLeave} onDrop={drop}
          style={{ border: '1px solid var(--border)', borderRadius: 4, background: 'var(--base)', display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
          <div className="row" style={{ padding: '4px 8px', background: 'var(--panel)', borderBottom: '1px solid var(--border)' }}>
            <b style={{ fontSize: 12 }}>{t('Images')}</b>
            <span className="muted" style={{ fontSize: 12 }}>{images.length}</span>
            <span className="grow" />
            {!wrap && <button className="small" disabled={!selected} onClick={openViewer} title={t('Show the highlighted image full window')}>{t('Preview')}</button>}
            <button className="small" onClick={add} title={t('Add images...')}>{t('Add')}</button>
          </div>
          <div className="row" tabIndex={0} style={{ gap: 10, alignItems: 'flex-start', flexWrap: 'wrap', padding: 8, minHeight: 90, maxHeight: 260, overflow: 'auto', outline: 'none' }}
            onKeyDown={(e) => {
              if (e.key === ' ' && !wrap && !locked && !(e.target instanceof HTMLInputElement) && selected) { e.preventDefault(); openViewer(); }
            }}>
            {images.map((img) => (
              <BgTile key={img.id} src={pool.url(img.id)} video={img.video} name={img.name} selected={img.id === v.imageId} aspect={screenW / screenH} onChoose={() => choose(img)} onRemove={() => removeImg(img)} onRename={(n) => renameImg(img, n)} />
            ))}
            {/* files being added: placeholders with a spinner until the server has them ready */}
            {pending.map((name, i) => <BgTile key={`pending-${i}-${name}`} src={null} name={name} selected={false} aspect={screenW / screenH} />)}
            {images.length === 0 && pending.length === 0 && <div className="muted" style={{ alignSelf: 'center', width: '100%', textAlign: 'center' }}>{t('No images or videos yet. Use Add to choose some.')}</div>}
          </div>
        </div>
        </fieldset>
        {/* for a song the opacity goes with "add background media", like the scaling */}
        {opacity && <fieldset className="plain" disabled={!!wrap && (!!locked || !v.useBackground)} style={{ opacity: wrap && locked ? 0.45 : 1, margin: '8px 0 0' }}>{opacity}</fieldset>}
        <div className="col" style={{ marginTop: 6, gap: 4, alignItems: wrap ? 'flex-start' : undefined }}>
          {/* for a song the scaling is part of "add background media": its own to set when that is set to Yes */}
          <fieldset className="plain" disabled={!!wrap && (!!locked || !v.useBackground)} style={{ opacity: wrap && locked ? 0.45 : 1 }}>
            <div className="row" style={{ gap: 10, alignItems: 'flex-start', flexWrap: 'wrap' }} role="radiogroup" aria-label={t('Image scaling:')}>
              {([[1, t('Fill')], [2, t('Fit')], [0, t('Scale')]] as const).map(([value, label]) => (
                <button key={value} className={`ui-thumb ${fit === value ? 'on' : ''}`} disabled={!selected && !wrap} role="radio" aria-checked={fit === value}
                  onClick={() => onChange({ backgroundFit: value })}
                  title={value === 1 ? t('Fills the whole screen; the edges of the image may be cut off.') : value === 2 ? t('Shows the whole image; black bars appear when its proportions differ from the screen.') : t('Stretches the image edge to edge and ignores its proportions.')}>
                  <ScaleIcon mode={value} />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </fieldset>
          {info && (
            <div className="form-grid" style={{ gridTemplateColumns: 'auto auto', justifyContent: 'start', columnGap: 12, rowGap: 2, fontSize: 12 }}>
              <span className="muted">{t('Image size:')}</span><span>{info.image}</span>
              <span className="muted">{t('Screen size:')}</span><span>{info.screen}</span>
              <span className="muted">{t('Shown at:')}</span><span style={{ fontWeight: 600 }}>{info.shown}</span>
            </div>
          )}
        </div>
      </div>
      {viewing && viewSlides.length > 0 && createPortal(
        <PhotoViewer slides={viewSlides} index={viewIndex} videoThumbs url={(sl) => pool.url(sl.id)}
          onIndex={setViewIndex} onUse={(n) => { const img = images[n]; if (img) choose(img); }} onClose={() => setViewing(false)} />, document.body)}
    </fieldset>
  );
}

