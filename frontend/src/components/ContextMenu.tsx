import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MenuPopup, type MenuEntry } from './Menubar';

export interface ContextMenuAt {
  x: number;
  y: number;
  items: MenuEntry[];
}

/** A right click menu at the pointer. A press elsewhere, Esc, scrolling or leaving the window closes it. */
export default function ContextMenu({ menu, close }: { menu: ContextMenuAt; close: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ x: menu.x, y: menu.y });
  // kept inside the window
  useLayoutEffect(() => {
    const el = ref.current?.firstElementChild;
    if (!el) return;
    const r = el.getBoundingClientRect();
    setAt({ x: Math.max(0, Math.min(menu.x, window.innerWidth - r.width - 4)), y: Math.max(0, Math.min(menu.y, window.innerHeight - r.height - 4)) });
  }, [menu]);
  useEffect(() => {
    const outside = (e: Event) => { if (!ref.current?.contains(e.target as Node)) close(); };
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation(); // Esc must not also stop the presentation
      close();
    };
    window.addEventListener('mousedown', outside, true);
    window.addEventListener('wheel', outside, true);
    window.addEventListener('keydown', key, true);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('mousedown', outside, true);
      window.removeEventListener('wheel', outside, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('blur', close);
    };
  }, [close]);
  return createPortal(
    <div ref={ref}>
      <MenuPopup className="context" items={menu.items} close={close} style={{ position: 'fixed', left: at.x, top: at.y, zIndex: 1000 }} />
    </div>,
    document.body,
  );
}
