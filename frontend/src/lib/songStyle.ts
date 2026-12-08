// Theme options laid over each other: a theme, the song's own options, and what an event sets for one of its songs.
import type { ScheduleItem, SongStyle, Theme } from './types';

const FONTS = ['textFont', 'infoFont', 'endingFont'] as const;

/** `over` on top of `base`: each of its options takes the place of base's, a font part by part. */
export function mergeStyle(base?: SongStyle, over?: SongStyle): SongStyle | undefined {
  if (!over) return base;
  const out: SongStyle = { ...base, ...over };
  for (const k of FONTS) if (base?.[k] || over[k]) out[k] = { ...base?.[k], ...over[k] };
  return out;
}

/** The theme as a song with these options is shown with it (what the options of an event start from). */
export function themeWithStyle(theme: Theme, style?: SongStyle): Theme {
  if (!style) return theme;
  const { backgroundColor, backgroundOpacity, useBackground, backgroundFit, imageId: _image, textFont, infoFont, endingFont, ...song } = style;
  return {
    ...theme,
    backgroundColor: backgroundColor ?? theme.backgroundColor,
    backgroundOpacity: useBackground === undefined ? theme.backgroundOpacity : backgroundOpacity ?? theme.backgroundOpacity,
    passive: { ...theme.passive, useBackground: useBackground ?? theme.passive.useBackground, backgroundFit: backgroundFit ?? theme.passive.backgroundFit },
    song: {
      ...theme.song, ...song,
      textFont: { ...theme.song.textFont, ...textFont }, infoFont: { ...theme.song.infoFont, ...infoFont }, endingFont: { ...theme.song.endingFont, ...endingFont },
    },
  };
}

/** Only a song of the database can have options of its own in a schedule (its pictures are kept by its id). */
export const canOverride = (it: ScheduleItem) => it.type === 'song' && !!it.song && it.song.id > 0 && !it.fromFile && !it.missing;
