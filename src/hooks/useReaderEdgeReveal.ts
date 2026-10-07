import { useCallback, useEffect, useRef } from 'react';

type EdgeGesture = 'header' | 'navigator' | null;

const REVEAL_EDGE_SIZE = 60;
const REVEAL_DISTANCE = 60;

/**
 * Recognizes deliberate reader-control reveal swipes without taking ownership
 * of the browser's scrolling gesture. Ordinary and canceled touches are never
 * prevented or captured beyond this app-root event delegation.
 */
export const useReaderEdgeReveal = ({
  rootRef,
  enabled,
  allowNavigator,
  onRevealHeader,
  onRevealNavigator,
}: {
  rootRef: React.RefObject<HTMLDivElement | null>;
  enabled: boolean;
  allowNavigator: boolean;
  onRevealHeader: () => void;
  onRevealNavigator: () => void;
}) => {
  const gestureRef = useRef<{
    kind: Exclude<EdgeGesture, null>;
    identifier: number;
    startX: number;
    startY: number;
  } | null>(null);

  const startGesture = useCallback((
    touches: Array<{ identifier: number; clientX: number; clientY: number }>,
    offset = { x: 0, y: 0 }
  ) => {
    gestureRef.current = null;
    if (!enabled || touches.length !== 1) {
      return;
    }

    const touch = touches[0];
    const clientX = touch.clientX + offset.x;
    const clientY = touch.clientY + offset.y;
    const kind = clientY <= REVEAL_EDGE_SIZE ? 'header' :
      allowNavigator && clientX <= REVEAL_EDGE_SIZE ? 'navigator' : null;
    if (!kind) {
      return;
    }

    gestureRef.current = {
      kind,
      identifier: touch.identifier,
      startX: clientX,
      startY: clientY,
    };
  }, [allowNavigator, enabled]);

  const moveGesture = useCallback((
    touches: Array<{ identifier: number; clientX: number; clientY: number }>,
    offset = { x: 0, y: 0 }
  ) => {
    const gesture = gestureRef.current;
    if (!gesture) {
      return;
    }
    if (touches.length !== 1) {
      gestureRef.current = null;
      return;
    }

    const touch = touches.find((candidate) => candidate.identifier === gesture.identifier);
    if (!touch) {
      gestureRef.current = null;
      return;
    }

    const deltaX = touch.clientX + offset.x - gesture.startX;
    const deltaY = touch.clientY + offset.y - gesture.startY;
    if (gesture.kind === 'header' && deltaY >= REVEAL_DISTANCE && deltaY > Math.abs(deltaX)) {
      gestureRef.current = null;
      onRevealHeader();
    } else if (
      gesture.kind === 'navigator' &&
      deltaX >= REVEAL_DISTANCE &&
      deltaX > Math.abs(deltaY)
    ) {
      gestureRef.current = null;
      onRevealNavigator();
    }
  }, [onRevealHeader, onRevealNavigator]);

  const onTouchStartCapture = useCallback((event: React.TouchEvent<HTMLDivElement>) => {
    startGesture(Array.from(event.touches));
  }, [startGesture]);

  const onTouchMoveCapture = useCallback((event: React.TouchEvent<HTMLDivElement>) => {
    moveGesture(Array.from(event.touches));
  }, [moveGesture]);

  const clearGesture = useCallback(() => {
    gestureRef.current = null;
  }, []);

  useEffect(() => {
    const root = rootRef.current;
    if (!enabled || !root) {
      return;
    }

    let attachedFrame: HTMLIFrameElement | null = null;
    let attachedDocument: Document | null = null;
    let removeFrameListeners = () => {};

    const attachFrameDocument = () => {
      const frame = root.querySelector<HTMLIFrameElement>('iframe[title="Embedded Content"]');
      if (frame === attachedFrame && frame?.contentDocument === attachedDocument) {
        return;
      }
      removeFrameListeners();
      attachedFrame?.removeEventListener('load', attachFrameDocument);
      attachedFrame = frame;
      attachedDocument = frame?.contentDocument ?? null;
      if (!frame) {
        return;
      }
      frame.addEventListener('load', attachFrameDocument);
      const frameDocument = attachedDocument;
      if (!frameDocument) {
        return;
      }

      const getOffset = () => {
        const rect = frame.getBoundingClientRect();
        return { x: rect.left, y: rect.top };
      };
      const handleFrameStart = (event: TouchEvent) => startGesture(Array.from(event.touches), getOffset());
      const handleFrameMove = (event: TouchEvent) => moveGesture(Array.from(event.touches), getOffset());
      const handleFrameEnd = () => clearGesture();
      frameDocument.addEventListener('touchstart', handleFrameStart, { capture: true, passive: true });
      frameDocument.addEventListener('touchmove', handleFrameMove, { capture: true, passive: true });
      frameDocument.addEventListener('touchend', handleFrameEnd, { capture: true, passive: true });
      frameDocument.addEventListener('touchcancel', handleFrameEnd, { capture: true, passive: true });
      removeFrameListeners = () => {
        frameDocument.removeEventListener('touchstart', handleFrameStart, true);
        frameDocument.removeEventListener('touchmove', handleFrameMove, true);
        frameDocument.removeEventListener('touchend', handleFrameEnd, true);
        frameDocument.removeEventListener('touchcancel', handleFrameEnd, true);
      };
    };

    const observer = new MutationObserver(attachFrameDocument);
    observer.observe(root, { childList: true, subtree: true });
    attachFrameDocument();
    return () => {
      observer.disconnect();
      attachedFrame?.removeEventListener('load', attachFrameDocument);
      removeFrameListeners();
      clearGesture();
    };
  }, [clearGesture, enabled, moveGesture, rootRef, startGesture]);

  return {
    onTouchStartCapture,
    onTouchMoveCapture,
    onTouchEndCapture: clearGesture,
    onTouchCancelCapture: clearGesture,
  };
};
