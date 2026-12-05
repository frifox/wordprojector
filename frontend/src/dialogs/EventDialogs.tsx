import { useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import Modal, { alertDialog, confirmDialog } from '../components/Modal';
import { getLanguage, t } from '../i18n';
import { Icon } from '../lib/ui';
import MissingMark from '../components/MissingMark';
import { api } from '../lib/api';
import { isoDate, itemsKey, scheduleIcons } from '../lib/events';
import { canOverride } from '../lib/songStyle';
import OverrideButton from '../components/OverrideButton';
import OverrideDialog from './OverrideDialog';
import { useStore } from '../lib/store';
import type { SavedEvent, ScheduleItem } from '../lib/types';

/** The keys pressed while a dialog of this file is open are not shortcuts of the window behind it (Esc is the dialog's). */
function useOwnKeys() {
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key !== 'Escape') e.stopPropagation(); };
    window.addEventListener('keydown', h, true);
    return () => window.removeEventListener('keydown', h, true);
  }, []);
}

const showError = (e: unknown) => alertDialog(t('Event'), e instanceof Error ? e.message : String(e));

const confirmReplace = async (title: string) => (await confirmDialog({
  title,
  message: t('An event with this name already exists on this date. Replace it?'),
  buttons: [{ label: t('Replace'), value: 'yes', primary: true }, { label: t('Cancel'), value: 'cancel' }],
})) === 'yes';

/** Asks for the name and date of an event: a new one, empty or with `fromSchedule` holding the Schedule, or the `event`
 *  that is changed. */
export function SaveEventDialog({ title = t('Save Event'), event, fromSchedule = false, initialDate, onSaved, onClose }: {
  title?: string;
  event?: SavedEvent;
  fromSchedule?: boolean;
  initialDate?: string;
  onSaved?: (date: string, id: number) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(event?.name ?? '');
  const [date, setDate] = useState(event?.date ?? initialDate ?? isoDate(new Date()));
  const [busy, setBusy] = useState(false);
  const valid = !!name.trim() && !!date;
  useOwnKeys();

  const save = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!valid || busy) return;
    setBusy(true);
    const trimmed = name.trim();
    try {
      const other = (await api.events()).find((o) => o.name === trimmed && o.date === date);
      if (other && other.id !== event?.id && !(await confirmReplace(title))) return;
      let id = event?.id;
      if (id === undefined) id = (await api.eventAdd(trimmed, date, fromSchedule)).id;
      else await api.eventUpdate(id, trimmed, date);
      onSaved?.(date, id);
      onClose();
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  return createPortal(
    <Modal title={title} onClose={onClose} width={360}
      buttons={<>
        <button onClick={onClose}>{t('Cancel')}</button>
        <button className="primary" disabled={!valid || busy} onClick={() => save()}>{t('Save')}</button>
      </>}>
      <form className="form-grid" onSubmit={save}>
        <span>{t('Name')}</span>
        <input autoFocus value={name} onChange={(e) => setName(e.target.value)} />
        <span>{t('Date')}</span>
        <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        <button type="submit" style={{ display: 'none' }} />
      </form>
    </Modal>,
    document.body,
  );
}

const locale = () => ({ en: 'en-US', ua: 'uk' }[getLanguage()] ?? getLanguage());

/** What a row of the events list carries while it is dragged: the id of its event. */
const DRAG = 'application/x-wp-event';
const isEventDrag = (e: DragEvent) => e.dataTransfer.types.includes(DRAG);
/** How long an event is held over an arrow of the calendar until it turns to the next month, and again to the one after. */
const TURN_MS = 2000;

/** One month, `shown` being its first day. `day` (YYYY-MM-DD) is the picked day, empty for the whole month. */
function Calendar({ events, shown, day, onShown, onDay, onMove }: {
  events: SavedEvent[];
  shown: Date;
  day: string;
  onShown: (month: Date) => void;
  onDay: (day: string) => void;
  /** an event of the list was dropped on a day */
  onMove: (id: number, date: string) => void;
}) {
  // what a dragged event is over: a day, or an arrow (-1, 1)
  const [over, setOver] = useState<string | number>('');
  // the arrow held over: when its month is due. "dragover" repeats while the pointer rests, so no timer is needed that
  // would have to be stopped when the drag ends some other way
  const hold = useRef({ by: 0, since: 0, last: 0 });
  const today = isoDate(new Date());
  const year = shown.getFullYear();
  const month = shown.getMonth();
  const firstDay = getLanguage() === 'en' ? 0 : 1; // Sunday or Monday
  const blanks = (shown.getDay() - firstDay + 7) % 7;
  const days = new Date(year, month + 1, 0).getDate();
  const withEvents = new Set(events.map((e) => e.date));
  const weekday = new Intl.DateTimeFormat(locale(), { weekday: 'short' });
  const go = (by: number) => onShown(new Date(year, month + by, 1));
  const leave = (e: DragEvent) => {
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setOver('');
    hold.current.by = 0;
  };
  const accept = (e: DragEvent, target: string | number) => {
    if (!isEventDrag(e)) return false;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    setOver(target);
    return true;
  };
  const turner = (by: number) => ({
    onDragOver: (e: DragEvent) => {
      if (!accept(e, by)) return;
      const h = hold.current;
      const now = Date.now();
      if (h.by !== by || now - h.last > 500) Object.assign(h, { by, since: now });
      h.last = now;
      if (now - h.since >= TURN_MS) {
        h.since = now;
        go(by);
      }
    },
    onDragLeave: leave,
    // dropping on an arrow changes nothing
    onDrop: (e: DragEvent) => { e.preventDefault(); setOver(''); hold.current.by = 0; },
  });
  return (
    <div className="calendar">
      <div className="row" style={{ gap: 4 }}>
        <button className={over === -1 ? 'drop' : ''} title={t('Previous month')} aria-label={t('Previous month')} onClick={() => go(-1)} {...turner(-1)}>‹</button>
        <button className="grow" title={t('Show the events of this month')} onClick={() => onDay('')}>
          {new Intl.DateTimeFormat(locale(), { month: 'long', year: 'numeric' }).format(shown)}
        </button>
        <button className={over === 1 ? 'drop' : ''} title={t('Next month')} aria-label={t('Next month')} onClick={() => go(1)} {...turner(1)}>›</button>
      </div>
      <div className="calendar-grid">
        {/* 2023-01-01 was a Sunday */}
        {Array.from({ length: 7 }, (_, i) => <span key={`w${i}`} className="muted">{weekday.format(new Date(2023, 0, 1 + firstDay + i))}</span>)}
        {Array.from({ length: blanks }, (_, i) => <span key={`b${i}`} />)}
        {Array.from({ length: days }, (_, i) => {
          const date = isoDate(new Date(year, month, i + 1));
          const picked = day === date;
          return (
            <button key={date} className={`small calendar-day ${picked ? 'primary' : ''} ${date === today ? 'today' : ''} ${withEvents.has(date) ? 'has-events' : ''} ${over === date ? 'drop' : ''}`}
              onDragOver={(e) => accept(e, date)} onDragLeave={leave}
              onDrop={(e) => {
                e.preventDefault();
                setOver('');
                const id = e.dataTransfer.getData(DRAG);
                if (id) onMove(Number(id), date);
              }}
              aria-label={date} aria-pressed={picked} onClick={() => onDay(picked ? '' : date)}>
              {i + 1}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** What a row of the items list carries while it is dragged; not an event, so the calendar does not take it. */
const ITEM_DRAG = 'application/x-wp-event-item';

/** The items of an event: dragged to order them (the others slide aside, as in the Schedule) and removed with the
 *  button of a row. Without `onChange` they can only be read. */
function EventItems({ items, onChange }: { items: ScheduleItem[]; onChange?: (items: ScheduleItem[]) => void }) {
  const [drag, setDrag] = useState<{ from: number; over: number } | null>(null);
  const rowRefs = useRef<(HTMLDivElement | null)[]>([]);
  // the rows' resting places, measured within the list at drag start
  const slots = useRef<{ top: number; height: number }[]>([]);
  const inList = (el: HTMLElement, clientY: number) => clientY - el.getBoundingClientRect().top + el.scrollTop;
  const slotAt = (list: HTMLElement, clientY: number) => {
    const y = inList(list, clientY);
    if (y < (slots.current[0]?.top ?? 0)) return 0;
    const k = slots.current.findIndex((sl) => y >= sl.top && y < sl.top + sl.height);
    return k < 0 ? items.length - 1 : k;
  };
  const slideOffset = (i: number) => {
    if (!drag || drag.from === drag.over) return 0;
    const order = items.map((_, k) => k).filter((k) => k !== drag.from);
    order.splice(drag.over, 0, drag.from);
    let y = 0;
    for (const k of order) {
      if (k === i) break;
      y += slots.current[k]?.height ?? 0;
    }
    return y - slots.current.slice(0, i).reduce((sum, sl) => sum + sl.height, 0);
  };
  const hover = (over: number) => setDrag((d) => (d && d.over !== over ? { ...d, over } : d));
  // the song row whose theme options are being edited
  const [overriding, setOverriding] = useState<number | null>(null);
  const edited = overriding !== null ? items[overriding] : undefined;

  return (
    <>
    <div className="list hover-items grow"
      onDragOver={(e) => {
        if (!drag || !e.dataTransfer.types.includes(ITEM_DRAG)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        hover(slotAt(e.currentTarget, e.clientY));
      }}
      onDragLeave={(e) => { if (drag && !e.currentTarget.contains(e.relatedTarget as Node | null)) hover(drag.from); }}
      onDrop={(e) => {
        e.preventDefault();
        const d = drag;
        setDrag(null);
        if (!d || !onChange) return;
        const to = slotAt(e.currentTarget, e.clientY);
        if (to === d.from) return;
        const next = [...items];
        next.splice(to, 0, ...next.splice(d.from, 1));
        onChange(next);
      }}>
      {items.map((it, i) => (
        <div key={i} ref={(el) => { rowRefs.current[i] = el; }} className={`item event-item ${onChange ? 'movable' : ''}`} draggable={!!onChange}
          onDragStart={(e) => {
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData(ITEM_DRAG, String(i));
            const list = e.currentTarget.parentElement!;
            slots.current = items.map((_, k) => {
              const r = rowRefs.current[k]!.getBoundingClientRect();
              return { top: inList(list, r.top), height: r.height };
            });
            // the state change waits a tick so the browser snapshots the row before it fades
            setTimeout(() => setDrag({ from: i, over: i }), 0);
          }}
          onDragEnd={() => setDrag(null)}
          style={{
            transform: drag ? `translateY(${slideOffset(i)}px)` : undefined,
            opacity: drag?.from === i ? 0.45 : 1,
            transition: drag ? 'transform 0.15s ease' : undefined,
          }}>
          <Icon name={scheduleIcons[it.type]} />
          <span className="event-name">{it.name}</span>
          {it.missing && <MissingMark />}
          {onChange && canOverride(it) && <OverrideButton set={!!it.override} onClick={() => setOverriding(i)} />}
          {onChange && (
            <button className="sched-del" title={t('Delete')} aria-label={t('Delete')} draggable={false}
              onClick={() => onChange(items.filter((_, k) => k !== i))}>
              <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16" /><path d="M10 11v6" /><path d="M14 11v6" /><path d="M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2 -2l1 -12" /><path d="M9 7v-3a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v3" /></svg>
            </button>
          )}
        </div>
      ))}
    </div>
    {edited?.song && onChange && (
      <OverrideDialog song={edited.song} name={edited.name} value={edited.override}
        onApply={(o) => onChange(items.map((it, k) => (k === overriding ? { ...it, override: o } : it)))} onClose={() => setOverriding(null)} />
    )}
    </>
  );
}

/** The selected id when the user wants no event selected. */
const NONE = -1;

export function OpenEventDialog({ lockedId, onOpen, onClose }: {
  /** the open event while the Schedule holds unsaved changes of it: its items are not changed here */
  lockedId?: number;
  onOpen: (e: SavedEvent) => Promise<boolean>;
  onClose: () => void;
}) {
  // changes of items not saved yet, by event: they stay while other events are looked at
  const [drafts, setDrafts] = useState<Record<number, ScheduleItem[]>>({});
  // the dialog of New (an empty event) or Edit (that event) when open
  const [form, setForm] = useState<'new' | SavedEvent | null>(null);
  const [events, setEvents] = useState<SavedEvent[]>([]);
  const [shown, setShown] = useState(() => new Date(new Date().getFullYear(), new Date().getMonth(), 1));
  const [day, setDay] = useState('');
  const [selId, setSelId] = useState(0);
  useOwnKeys();
  const reload = async () => {
    try {
      const list = await api.events();
      setEvents(list);
      return list;
    } catch (err) {
      showError(err);
      return [];
    }
  };
  // read anew when events change, also elsewhere, and when what their items refer to does (the missing marks)
  const { dataVersion } = useStore();
  const version = ['events', 'songs', 'bibles', 'announcements', 'slideshows', 'media', 'all'].map((k) => dataVersion[k] || 0).join();
  useEffect(() => { reload(); }, [version]); // eslint-disable-line react-hooks/exhaustive-deps

  // the list never goes beyond the month of the calendar
  const listed = events.filter((e) => e.date.startsWith(day || isoDate(shown).slice(0, 7)));
  // the first event of the list is selected until another one is clicked, or none after a click beside the rows
  const selected = selId === NONE ? undefined : listed.find((e) => e.id === selId) ?? listed[0];

  // a new event gets the picked day; else today, or the first day of another month that is shown
  const today = isoDate(new Date());
  const newDate = day || (today.startsWith(isoDate(shown).slice(0, 7)) ? today : isoDate(shown));
  const edited = form && form !== 'new' ? form : undefined;

  // after New, Edit or a drag the calendar goes to the event, which is selected
  const saved = (date: string, id: number) => {
    reload();
    const [y, m] = date.split('-').map(Number);
    setShown(new Date(y, m - 1, 1));
    if (day !== date) setDay('');
    setSelId(id);
  };

  // an event dropped on a day of the calendar gets that date
  const move = async (id: number, date: string) => {
    const ev = events.find((e) => e.id === id);
    if (!ev || ev.date === date) return;
    try {
      if (events.some((o) => o.name === ev.name && o.date === date) && !(await confirmReplace(t('Event Manager')))) return;
      await api.eventUpdate(id, ev.name, date);
      saved(date, id);
    } catch (err) {
      showError(err);
    }
  };

  // rows are dragged among those of their day to order them; as in the Schedule, the others slide aside to preview where
  // it goes. Hit-testing uses the rows' resting places, taken at drag start, so that the sliding rows cannot feed back
  // into it; they are measured within the list, which may scroll during the drag
  const [drag, setDrag] = useState<{ from: number; over: number } | null>(null);
  const rowRefs = useRef<(HTMLDivElement | null)[]>([]);
  const slots = useRef<{ top: number; height: number }[]>([]);
  const inList = (el: HTMLElement, clientY: number) => clientY - el.getBoundingClientRect().top + el.scrollTop;
  // the row of the dragged event's day under the pointer; -1 over anything else
  const slotAt = (list: HTMLElement, clientY: number) => {
    const y = inList(list, clientY);
    const k = slots.current.findIndex((sl) => y >= sl.top && y < sl.top + sl.height);
    return drag && k >= 0 && listed[k]?.date === listed[drag.from]?.date ? k : -1;
  };
  const slideOffset = (i: number) => {
    if (!drag || drag.from === drag.over) return 0;
    const order = listed.map((_, k) => k).filter((k) => k !== drag.from);
    order.splice(drag.over, 0, drag.from);
    const height = (k: number) => slots.current[k]?.height ?? 0;
    let y = 0;
    for (const k of order) {
      if (k === i) break;
      y += height(k);
    }
    return y - slots.current.slice(0, i).reduce((sum, sl) => sum + sl.height, 0);
  };
  const dragStart = (list: HTMLElement, from: number) => {
    slots.current = listed.map((_, k) => {
      const r = rowRefs.current[k]!.getBoundingClientRect();
      return { top: inList(list, r.top), height: r.height };
    });
    // the state change waits a tick so the browser snapshots the row before it fades
    setTimeout(() => setDrag({ from, over: from }), 0);
  };
  const hover = (over: number) => setDrag((d) => (d && d.over !== over ? { ...d, over } : d));
  const drop = async (to: number) => {
    const d = drag;
    setDrag(null);
    if (!d || to < 0 || to === d.from) return;
    const id = listed[d.from].id;
    const target = listed[to].id;
    // shown in the new order at once, so the rows do not jump back while the server is asked
    setEvents((list) => {
      const next = [...list];
      const at = next.findIndex((e) => e.id === target);
      next.splice(at, 0, ...next.splice(next.findIndex((e) => e.id === id), 1));
      return next;
    });
    setSelId(id);
    try {
      await api.eventOrder(id, target);
    } catch (err) {
      showError(err);
      reload();
    }
  };

  const locked = !!selected && selected.id === lockedId;
  const draft = selected && drafts[selected.id];
  const forget = (id: number) => setDrafts(({ [id]: _gone, ...rest }) => rest);
  // changed back to what is saved is not a change
  const edit = (ev: SavedEvent, items: ScheduleItem[]) => {
    if (itemsKey(items) === itemsKey(ev.items)) forget(ev.id);
    else setDrafts((d) => ({ ...d, [ev.id]: items }));
  };
  const saveDraft = async (id: number, items: ScheduleItem[]) => {
    try {
      // read now: the event may have been renamed or moved since it was changed
      const ev = (await api.events()).find((e) => e.id === id);
      if (ev) await api.eventUpdate(id, ev.name, ev.date, items);
      await reload();
      forget(id);
      setSelId(id);
      return true;
    } catch (err) {
      showError(err);
      return false;
    }
  };
  // before the dialog goes: each changed event is saved or its changes discarded; false to stay
  const settleDrafts = async () => {
    for (const [key, items] of Object.entries(drafts)) {
      const id = Number(key);
      const ev = events.find((e) => e.id === id);
      if (!ev) continue;
      const r = await confirmDialog({
        title: t('Event Manager'),
        message: t('Save the changes to the event "{name}"?', { name: ev.name }),
        buttons: [{ label: t('Save'), value: 'save', primary: true }, { label: t('Discard'), value: 'discard' }, { label: t('Cancel'), value: 'cancel' }],
      });
      if (r === 'save') {
        if (!(await saveDraft(id, items))) return false;
      } else if (r === 'discard') forget(id);
      else return false;
    }
    return true;
  };
  const close = async () => {
    if (await settleDrafts()) onClose();
  };

  const open = async (ev: SavedEvent) => {
    if (!(await settleDrafts())) return;
    try {
      if (await onOpen(ev)) onClose();
    } catch (err) {
      showError(err);
    }
  };

  const remove = async (ev: SavedEvent) => {
    const r = await confirmDialog({
      title: t('Delete Event'),
      message: t('Delete the event "{name}" of {date}?', { name: ev.name, date: ev.date }),
      buttons: [{ label: t('Delete'), value: 'yes', primary: true }, { label: t('Cancel'), value: 'cancel' }],
    });
    if (r !== 'yes') return;
    try {
      await api.eventDelete(ev.id);
      forget(ev.id);
      reload();
    } catch (err) {
      showError(err);
    }
  };

  const manager = createPortal(
    <Modal title={t('Event Manager')} onClose={close} width={760} height="70vh"
      buttons={<>
        <button onClick={close}>{t('Cancel')}</button>
        <button className="primary" disabled={!selected} onClick={() => selected && open(selected)}>{t('Open')}</button>
      </>}>
      <div className="events-body">
        <div className="col events-side">
          <Calendar events={events} shown={shown} day={day} onShown={(m) => { setShown(m); setDay(''); setDrag(null); setSelId(0); }} onDay={(d) => { setDay(d); setSelId((id) => (id === NONE ? 0 : id)); }} onMove={move} />
          <div className="list hover-items grow active"
            onClick={(e) => { if (e.target === e.currentTarget) setSelId(NONE); }}
            onDragOver={(e) => {
              if (!drag || !isEventDrag(e)) return;
              const k = slotAt(e.currentTarget, e.clientY);
              hover(k < 0 ? drag.from : k);
              if (k < 0) return;
              e.preventDefault();
              e.dataTransfer.dropEffect = 'move';
            }}
            onDragLeave={(e) => { if (drag && !e.currentTarget.contains(e.relatedTarget as Node | null)) hover(drag.from); }}
            onDrop={(e) => { e.preventDefault(); drop(slotAt(e.currentTarget, e.clientY)); }}>
            {listed.map((ev, i) => (
              <div key={ev.id} className={`item event-item ${ev === selected ? 'sel' : ''}`} title={ev.name} draggable
                ref={(el) => { rowRefs.current[i] = el; }}
                onDragStart={(e) => { e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData(DRAG, String(ev.id)); dragStart(e.currentTarget.parentElement!, i); }}
                onDragEnd={() => setDrag(null)}
                style={{
                  transform: drag ? `translateY(${slideOffset(i)}px)` : undefined,
                  opacity: drag?.from === i ? 0.45 : 1,
                  transition: drag ? 'transform 0.15s ease' : undefined,
                }}
                onClick={() => setSelId(ev.id)} onDoubleClick={() => open(ev)}>
                <span className="event-name grow">{ev.name}</span>
                <button className="sched-del row-edit" title={t('Edit')} aria-label={t('Edit')} draggable={false}
                  onClick={(e) => { e.stopPropagation(); setSelId(ev.id); setForm(ev); }} onDoubleClick={(e) => e.stopPropagation()}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 20h4l10.5 -10.5a2.828 2.828 0 1 0 -4 -4l-10.5 10.5v4" /><path d="M13.5 6.5l4 4" /></svg>
                </button>
                <button className="sched-del" title={t('Delete')} aria-label={t('Delete')}
                  onClick={(e) => { e.stopPropagation(); remove(ev); }} onDoubleClick={(e) => e.stopPropagation()}>
                  <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 7h16" /><path d="M10 11v6" /><path d="M14 11v6" /><path d="M5 7l1 12a2 2 0 0 0 2 2h8a2 2 0 0 0 2 -2l1 -12" /><path d="M9 7v-3a1 1 0 0 1 1 -1h4a1 1 0 0 1 1 1v3" /></svg>
                </button>
                <span className="muted">{ev.date}</span>
              </div>
            ))}
            {listed.length === 0 && <div className="item muted">{day ? t('No events this day') : t('No events this month')}</div>}
          </div>
          <div className="row events-actions">
            <button onClick={() => setForm('new')}>{t('New')}</button>
            <button disabled={!selected} onClick={() => selected && setForm(selected)}>{t('Edit')}</button>
            <button disabled={!selected} onClick={() => selected && remove(selected)}>{t('Delete')}</button>
          </div>
        </div>
        <div className="col grow events-items">
          <EventItems key={selected?.id} items={draft ?? selected?.items ?? []}
            onChange={!selected || locked ? undefined : (items) => edit(selected, items)} />
          <div className="row">
            <span className="grow muted">{locked ? t('Save or close this event in the Schedule to change its items here.') : ''}</span>
            <button disabled={!draft} onClick={() => selected && forget(selected.id)}>{t('Revert')}</button>
            <button disabled={!draft} onClick={() => selected && draft && saveDraft(selected.id, draft)}>{t('Save')}</button>
          </div>
        </div>
      </div>
    </Modal>,
    document.body,
  );

  return (
    <>
      {manager}
      {form && (
        <SaveEventDialog title={edited ? t('Edit Event') : t('New Event')} event={edited}
          initialDate={newDate} onSaved={saved} onClose={() => setForm(null)} />
      )}
    </>
  );
}
