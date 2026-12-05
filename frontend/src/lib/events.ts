import type { ScheduleItem } from './types';

export const scheduleIcons: Record<ScheduleItem['type'], string> = { bible: 'book.png', song: 'song_tab.png', slideshow: 'photo.png', media: 'video.png', announce: 'announce.png' };

/** The content of a schedule as a text to compare; what the server adds to the items is not part of it. */
export const itemsKey = (items: ScheduleItem[]) => JSON.stringify(items.map((it) => ({ ...it, scid: undefined, missing: undefined })));

const pad = (n: number) => String(n).padStart(2, '0');
export const isoDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
