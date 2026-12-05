// Which fonts can draw a text. A font without the letters is not an error: the text is silently drawn in another one,
// so the font lists mark it.
import { createContext } from 'react';

/** The different Cyrillic letters of a text ('' when it has none). */
export const cyrillicLetters = (text: string) => [...new Set(text.match(/\p{Script=Cyrillic}/gu))].sort().join('');

/** The letters the fonts of a list have to draw; '' marks nothing. */
export const FontLetters = createContext('');

const known = new Map<string, boolean>();
let canvas: CanvasRenderingContext2D | null = null;

/** Whether the family draws all of the letters itself. */
export function fontDraws(family: string, letters: string): boolean {
  if (!letters) return true;
  const key = `${family}\n${letters}`;
  let draws = known.get(key);
  if (draws === undefined) {
    canvas ??= document.createElement('canvas').getContext('2d');
    if (!canvas) return true;
    // A letter the family does not have comes from the font named after it. So with two very different ones named after
    // it, the widths are the same only when the family drew the letters itself.
    const width = (fallback: string) => {
      canvas!.font = `100px "${family.replace(/["\\]/g, '\\$&')}", ${fallback}`;
      return canvas!.measureText(letters).width;
    };
    draws = width('monospace') === width('serif');
    known.set(key, draws);
  }
  return draws;
}
