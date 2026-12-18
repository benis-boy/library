import { useEffect } from 'react';

const EDGE_GUTTER = 48;
const OPEN_DISTANCE = 80;
const CLOSE_DISTANCE = 44;

// Observe rather than cancel panning. A canceled contact (including OS takeover)
// never commits. The modal stays over the prose until the closing finger lifts.
export function useNavigatorSwipe({ rootRef, enabled, open, setOpen, allowLeftEdge }: {
  rootRef: React.RefObject<HTMLDivElement | null>;
  enabled: boolean;
  allowLeftEdge: boolean;
  open: boolean;
  setOpen: (open: boolean) => void;
}) {
  useEffect(() => {
    const root = rootRef.current;
    if (!enabled || !root) return;

    const listen = (surface: HTMLElement | Document, frame?: HTMLIFrameElement) => {
      let start: { id: number; x: number; y: number; lastX: number; lastY: number } | undefined;
      const reset = () => { start = undefined; };
      const point = (touch: Touch) => {
        const rect = frame?.getBoundingClientRect();
        return { x: touch.clientX + (rect?.left ?? 0), y: touch.clientY + (rect?.top ?? 0) };
      };
      const begin = (event: TouchEvent) => {
        reset();
        if (event.touches.length !== 1 || event.defaultPrevented || (window.visualViewport?.scale ?? 1) > 1) return;
        const target = event.target as Element;
        if (!open && (target.closest?.('a,button,input,textarea,select,[role="button"],[role="dialog"],[contenteditable],[data-reader-control]') ||
          target.ownerDocument?.getSelection()?.isCollapsed === false)) return;
        if (!open && !frame && target !== root && !target.closest?.('.app-scroll-container')) return;
        const touch = event.touches[0];
        const { x, y } = point(touch);
        if (x < (allowLeftEdge ? 0 : EDGE_GUTTER) || x > innerWidth - EDGE_GUTTER || y < 48 || y > innerHeight - 32) return;
        start = { id: touch.identifier, x, y, lastX: x, lastY: y };
      };
      const track = (event: TouchEvent) => {
        if (!start) return;
        const end = event.type === 'touchend';
        const touches = end ? event.changedTouches : event.touches;
        if (event.touches.length !== (end ? 0 : 1) || touches?.length !== 1 || touches[0].identifier !== start.id) return reset();
        const { x, y } = point(touches[0]);
        const dx = (x - start.x) * (open ? -1 : 1);
        const dy = Math.abs(y - start.y);
        // Reject vertical intent permanently, even if it later drifts sideways.
        if (dy > Math.abs(dx) || (Math.abs(dx) >= 8 && dx < 2 * dy) || dx <= -8) return reset();
        // A pronounced turn into a scroll isn't a swipe, even after a long horizontal lead-in.
        const stepX = Math.abs(x - start.lastX);
        const stepY = Math.abs(y - start.lastY);
        if (stepY >= 16 && stepY > stepX) return reset();
        if (stepX >= 8) {
          start.lastX = x;
          start.lastY = y;
        }
        if (!end) return;
        reset();
        if (dx >= (open ? CLOSE_DISTANCE : OPEN_DISTANCE) && (open || (event.target as Element).ownerDocument?.getSelection()?.isCollapsed !== false)) {
          if (event.cancelable) event.preventDefault(); // no compatibility click on a link
          setOpen(!open);
        }
      };
      const controller = new AbortController();
      const options = { capture: true, passive: true, signal: controller.signal };
      surface.addEventListener('touchstart', begin as EventListener, options);
      surface.addEventListener('touchmove', track as EventListener, options);
      surface.addEventListener('touchend', track as EventListener, { ...options, passive: false });
      surface.addEventListener('touchcancel', reset, options);
      return () => controller.abort();
    };

    // Events from the chapter and chapter-list documents don't bubble to React.
    const detachRoot = listen(root);
    let frame: HTMLIFrameElement | null = null;
    let doc: Document | null = null;
    let detachFrame: (() => void) | undefined;
    const attach = () => {
      const next = root.querySelector<HTMLIFrameElement>(open ? 'iframe[title="External HTML"]' : 'iframe[title="Embedded Content"]');
      if (next === frame && next?.contentDocument === doc) return;
      detachFrame?.();
      frame?.removeEventListener('load', attach);
      frame = next;
      doc = frame?.contentDocument ?? null;
      frame?.addEventListener('load', attach);
      detachFrame = frame && doc ? listen(doc, frame) : undefined;
    };
    const observer = new MutationObserver(attach);
    observer.observe(root, { childList: true, subtree: true });
    attach();
    return () => {
      observer.disconnect();
      frame?.removeEventListener('load', attach);
      detachFrame?.();
      detachRoot();
    };
  }, [allowLeftEdge, enabled, open, rootRef, setOpen]);
}
