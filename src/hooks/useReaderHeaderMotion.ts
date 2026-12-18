import { useCallback, useLayoutEffect, useRef, useState } from 'react';

const UPWARD_REVEAL_DEAD_ZONE = 60;
export const READER_HEADER_SCROLL_IDLE_MS = 180;
export const READER_HEADER_SETTLE_TRANSITION_MS = 180;

type Motion = {
  hiddenProgress: number;
  settling: boolean;
};

type TouchTrack = {
  identifier: number;
  lastX: number;
  lastY: number;
  useScreenCoordinates: boolean;
  sampleScrollTop: number;
  pendingUpward: number;
  pendingHorizontal: number;
  frameId: number | undefined;
  boundaryStartProgress: number | null;
  crossingResidual: number;
  initialScrollTop: number;
  readerOrigin: boolean;
  boundaryCandidate: boolean;
  boundaryOwned: boolean;
};

/**
 * Reader-only, scroll-linked header motion. Downward content travel hides the
 * header directly. Upward travel is ignored until a continuous 60px run has
 * qualified; only travel beyond that dead zone moves it back into view.
 */
export const useReaderHeaderMotion = ({
  rootRef,
  scrollerRef,
  headerRef,
  enabled,
  ignoreRestoreUntil,
  routeKey,
  headerHeight,
}: {
  rootRef: React.RefObject<HTMLDivElement | null>;
  scrollerRef: React.RefObject<HTMLDivElement | null>;
  headerRef: React.RefObject<HTMLDivElement | null>;
  enabled: boolean;
  ignoreRestoreUntil: boolean;
  routeKey: string;
  headerHeight: number;
}) => {
  const [motion, setMotion] = useState<Motion>({ hiddenProgress: 0, settling: false });
  const stateRef = useRef({
    ...motion,
    lastScrollTop: 0,
    lastMaxScrollTop: 0,
    upwardDistance: 0,
    appliedUpwardDistance: 0,
    lastDirection: 0,
    settleTimer: undefined as number | undefined,
    settlingTimer: undefined as number | undefined,
    activeTouch: null as TouchTrack | null,
  });
  const attachedRouteKeyRef = useRef(routeKey);

  const publish = useCallback((hiddenProgress: number, settling = false) => {
    if (!settling && stateRef.current.settlingTimer !== undefined) {
      window.clearTimeout(stateRef.current.settlingTimer);
      stateRef.current.settlingTimer = undefined;
    }
    const clampedProgress = Math.min(1, Math.max(0, hiddenProgress));
    stateRef.current.hiddenProgress = clampedProgress;
    stateRef.current.settling = settling;
    setMotion({ hiddenProgress: clampedProgress, settling });
  }, []);

  const clearSettleTimer = useCallback(() => {
    if (stateRef.current.settleTimer !== undefined) {
      window.clearTimeout(stateRef.current.settleTimer);
      stateRef.current.settleTimer = undefined;
    }
  }, []);

  const finishSettling = useCallback(() => {
    if (stateRef.current.settlingTimer !== undefined) {
      window.clearTimeout(stateRef.current.settlingTimer);
      stateRef.current.settlingTimer = undefined;
    }
    if (stateRef.current.settling) {
      publish(stateRef.current.hiddenProgress, false);
    }
  }, [publish]);

  const resetUpwardRun = useCallback(() => {
    stateRef.current.upwardDistance = 0;
    stateRef.current.appliedUpwardDistance = 0;
    if (stateRef.current.activeTouch) stateRef.current.activeTouch.crossingResidual = 0;
  }, []);

  const settle = useCallback((resetQualification = true) => {
    clearSettleTimer();
    const current = stateRef.current;
    // scrollend and the inactivity fallback can report the same completed run.
    // Once an endpoint transition starts, only its transition/timer completion
    // may make the endpoint disappear from the intermediate paint.
    if (current.settling) {
      return;
    }
    const progress = current.hiddenProgress;
    if (progress > 0 && progress < 1) {
      const snapHidden = progress > 0.5 || (progress === 0.5 && current.lastDirection >= 0);
      const snapProgress = snapHidden ? 1 : 0;
      publish(snapProgress, true);
      if (current.settlingTimer !== undefined) {
        window.clearTimeout(current.settlingTimer);
      }
      // The timeout is only a fallback for browsers that miss transitionend.
      // Leave room for the first paint after the CSS transition is committed.
      current.settlingTimer = window.setTimeout(finishSettling, READER_HEADER_SETTLE_TRANSITION_MS + 34);
    } else {
      finishSettling();
      publish(progress, false);
    }
    if (resetQualification) {
      resetUpwardRun();
    }
  }, [clearSettleTimer, finishSettling, publish, resetUpwardRun]);

  const scheduleSettle = useCallback((resetQualification = true) => {
    clearSettleTimer();
    stateRef.current.settleTimer = window.setTimeout(() => {
      stateRef.current.settleTimer = undefined;
      if (!stateRef.current.activeTouch) {
        settle(resetQualification);
      }
    }, READER_HEADER_SCROLL_IDLE_MS);
  }, [clearSettleTimer, settle]);

  const interruptSettling = useCallback(() => {
    if (!stateRef.current.settling) return;
    const header = headerRef.current;
    if (!header) return;
    // The published progress is a CSS endpoint during settling, not the current
    // paint. New input must track from the painted position rather than jumping
    // to that endpoint before applying its first real pixel.
    const bounds = header.getBoundingClientRect();
    publish(Math.max(0, -bounds.top) / Math.max(1, bounds.height), false);
  }, [headerRef, publish]);

  const addUpwardTravel = useCallback((distance: number) => {
    if (distance <= 0) {
      return;
    }
    interruptSettling();
    const current = stateRef.current;
    current.lastDirection = -1;
    current.upwardDistance += distance;
    const qualifiedDistance = Math.max(0, current.upwardDistance - UPWARD_REVEAL_DEAD_ZONE);
    const newlyQualifiedDistance = qualifiedDistance - current.appliedUpwardDistance;
    current.appliedUpwardDistance = qualifiedDistance;
    if (newlyQualifiedDistance > 0) {
      publish(current.hiddenProgress - newlyQualifiedDistance / Math.max(1, headerHeight));
    } else {
      publish(current.hiddenProgress, false);
    }
  }, [headerHeight, interruptSettling, publish]);

  const addDownwardTravel = useCallback((distance: number) => {
    if (distance <= 0) {
      return;
    }
    interruptSettling();
    const current = stateRef.current;
    current.lastDirection = 1;
    resetUpwardRun();
    const activeElement = document.activeElement;
    if (headerRef.current?.contains(activeElement)) {
      // Input modality is not permission to inert a still-focused control.
      // Transfer focus intentionally, without moving the reading position.
      scrollerRef.current?.focus({ preventScroll: true });
      if (headerRef.current.contains(document.activeElement)) {
        publish(0, false);
        return;
      }
    }
    publish(current.hiddenProgress + distance / Math.max(1, headerHeight));
  }, [headerHeight, headerRef, interruptSettling, scrollerRef, publish, resetUpwardRun]);

  const reset = useCallback(() => {
    clearSettleTimer();
    finishSettling();
    resetUpwardRun();
    if (stateRef.current.activeTouch?.frameId !== undefined) {
      window.cancelAnimationFrame(stateRef.current.activeTouch.frameId);
    }
    stateRef.current.activeTouch = null;
    const scroller = scrollerRef.current;
    stateRef.current.lastScrollTop = scroller ? Math.max(0, scroller.scrollTop) : 0;
    stateRef.current.lastMaxScrollTop = scroller ? Math.max(0, scroller.scrollHeight - scroller.clientHeight) : 0;
    stateRef.current.lastDirection = 0;
    publish(0, false);
  }, [clearSettleTimer, finishSettling, publish, resetUpwardRun, scrollerRef]);

  const preserveHiddenOnNext = useCallback(() => {
    // A scroll can queue a reveal that React hasn't painted when Next is
    // activated. Preserve the endpoint the reader actually saw at the click,
    // without suppressing genuine upward travel or hiding visible controls.
    const header = headerRef.current;
    if (!header || header.getBoundingClientRect().bottom > 0 || !header.inert ||
        header.contains(document.activeElement)) return;
    clearSettleTimer();
    resetUpwardRun();
    publish(1, false);
  }, [clearSettleTimer, headerRef, publish, resetUpwardRun]);

  const reconcileProgrammaticScroll = useCallback((scrollTop: number, maxScrollTop?: number) => {
    const scroller = scrollerRef.current;
    // An immediate owned/layout write supersedes every earlier queued target.
    // The next event is measured from this baseline, so genuine input coalesced
    // AFTER the write is retained, without replaying an older compensation.
    if (scroller) delete scroller.dataset.readerHeaderAdjustTo;
    stateRef.current.lastScrollTop = Math.max(0, scrollTop);
    stateRef.current.lastMaxScrollTop = maxScrollTop ?? (scroller
      ? Math.max(0, scroller.scrollHeight - scroller.clientHeight)
      : 0);
  }, [scrollerRef]);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    const root = rootRef.current;
    if (!enabled || !scroller || !root) {
      return;
    }

    resetUpwardRun();
    finishSettling();
    if (attachedRouteKeyRef.current !== routeKey) {
      delete scroller.dataset.readerHeaderAdjustTo;
      attachedRouteKeyRef.current = routeKey;
    }
    stateRef.current.lastScrollTop = Math.max(0, scroller.scrollTop);
    stateRef.current.lastMaxScrollTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    stateRef.current.activeTouch = null;

    const current = stateRef.current;
    const diagnosticHeader = headerRef.current;
    const isArrival = () => scroller.hasAttribute('data-reader-arrival');
    const diagnostics = {
      source: 'none', starts: 0, moves: 0, cancels: 0, ends: 0, scrolls: 0,
      startingTop: 0, inputDy: 0, clientY: 0, screenY: 0, frameTop: 0,
      consumed: 0, residual: 0, inputTravel: 0, canceledUpward: 0, screenCoordinates: false,
      moveCancelable: false, moveDefaultPrevented: false,
      ownership: 'native', claimRejected: 'none', ownedContent: 0,
    };
    // A bounded scalar snapshot only: no prose, route/identity, or network data.
    const trace = (event: string) => {
      if (diagnosticHeader) {
        diagnosticHeader.dataset.readerHeaderInput = JSON.stringify({
          ...diagnostics, event, top: Math.max(0, scroller.scrollTop),
          active: Boolean(current.activeTouch), upward: current.upwardDistance,
          pending: current.activeTouch?.pendingUpward ?? 0,
          crossing: current.activeTouch?.crossingResidual ?? 0,
          readerOrigin: current.activeTouch?.readerOrigin ?? false,
          candidate: current.activeTouch?.boundaryCandidate ?? false,
          owned: current.activeTouch?.boundaryOwned ?? false,
          progress: current.hiddenProgress, arrival: isArrival(), moveObservation: 'non-passive',
        });
      }
    };
    const applyCrossingResidual = () => {
      const touch = current.activeTouch;
      if (!touch || !touch.readerOrigin || touch.boundaryOwned || isArrival() || Math.max(0, scroller.scrollTop) !== 0 || touch.crossingResidual <= 0) return;
      touch.boundaryStartProgress ??= current.hiddenProgress;
      diagnostics.residual = touch.crossingResidual;
      addUpwardTravel(touch.crossingResidual);
      touch.crossingResidual = 0;
      touch.sampleScrollTop = 0;
    };
    const handleScroll = (event?: Event) => {
      if (event) diagnostics.scrolls += 1;
      const y = Math.max(0, scroller.scrollTop);
      if (isArrival()) {
        delete scroller.dataset.readerHeaderAdjustTo;
        stateRef.current.lastScrollTop = y;
        stateRef.current.lastMaxScrollTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
        resetUpwardRun();
        clearSettleTimer();
        trace('arrival-scroll');
        return;
      }

      const expectedHeaderAdjustment = scroller.dataset.readerHeaderAdjustTo;
      if (expectedHeaderAdjustment !== undefined) {
        delete scroller.dataset.readerHeaderAdjustTo;
        const expectedTop = Number(expectedHeaderAdjustment);
        if (Number.isFinite(expectedTop)) {
          const userDeltaAfterAdjustment = y - expectedTop;
          reconcileProgrammaticScroll(y);
          if (userDeltaAfterAdjustment > 0) {
            addDownwardTravel(userDeltaAfterAdjustment);
          } else if (userDeltaAfterAdjustment < 0) {
            addUpwardTravel(-userDeltaAfterAdjustment);
          }
          if (userDeltaAfterAdjustment !== 0) {
            publish(stateRef.current.hiddenProgress, false);
            scheduleSettle();
          }
          trace('adjustment-scroll');
          return;
        }
      }

      const restoreUntil = Number(scroller.dataset.readerRestoreUntil || 0);
      if (ignoreRestoreUntil && restoreUntil > Date.now()) {
        // Preserve the established desktop restoration guard: a session
        // restore is position setup, not scroll-linked reading input. Touch
        // readers intentionally continue to use their arrival lifecycle path.
        stateRef.current.lastScrollTop = y;
        stateRef.current.lastMaxScrollTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
        resetUpwardRun();
        clearSettleTimer();
        trace('restoration-scroll');
        return;
      }

      const maxScrollTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      const previousScrollTop = stateRef.current.lastScrollTop;
      const delta = y - previousScrollTop;
      const previousMaxScrollTop = stateRef.current.lastMaxScrollTop;
      stateRef.current.lastScrollTop = y;
      stateRef.current.lastMaxScrollTop = maxScrollTop;
      const nearBottomClamp = delta < 0 && current.hiddenProgress >= 1 && previousMaxScrollTop > 0 &&
        y >= maxScrollTop - 2 && previousScrollTop >= previousMaxScrollTop - 2 &&
        maxScrollTop < previousMaxScrollTop;
      if (delta > 0) {
        addDownwardTravel(delta);
      } else if (delta < 0 && !nearBottomClamp) {
        addUpwardTravel(-delta);
      }
      if (delta !== 0 && !nearBottomClamp) {
        publish(stateRef.current.hiddenProgress, false);
        scheduleSettle();
      }
      applyCrossingResidual();
      trace('scroll');
    };

    const handleScrollEnd = () => {
      if (!stateRef.current.activeTouch) {
        settle();
      }
    };

    const handleWheel = (event: WheelEvent) => {
      if (isArrival() || event.defaultPrevented || event.ctrlKey) return;
      if (Math.max(0, scroller.scrollTop) !== 0 || event.deltaY === 0) {
        return;
      }
      const wheelScale = event.deltaMode === WheelEvent.DOM_DELTA_LINE
        ? 16
        : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? scroller.clientHeight : 1;
      const delta = event.deltaY * wheelScale;
      if (delta < 0) {
        addUpwardTravel(-delta);
      } else {
        resetUpwardRun();
        stateRef.current.lastDirection = 1;
      }
      // Wheel input has no portable end event. The shared inactivity fallback
      // completes the run; it never qualifies upward travel by elapsed time.
      scheduleSettle();
    };

    const consumeExternalAdjustmentTarget = () => {
      const expected = scroller.dataset.readerHeaderAdjustTo;
      if (expected === undefined) return;
      const expectedTop = Number(expected);
      if (!Number.isFinite(expectedTop)) return;
      // The external arrival producer writes its target and scroll position in
      // one task. Rebase to the TARGET, never to a later observed position: that
      // position may already contain coalesced reader input. No-op/clamped
      // targets must be consumed even when no native scroll event is delivered.
      reconcileProgrammaticScroll(expectedTop);
    };
    const adjustmentObserver = new MutationObserver(consumeExternalAdjustmentTarget);
    adjustmentObserver.observe(scroller, {
      attributes: true,
      attributeFilter: ['data-reader-header-adjust-to'],
    });

    const cancelActiveTouch = () => {
      const touch = stateRef.current.activeTouch;
      if (touch) {
        diagnostics.cancels += 1;
        diagnostics.canceledUpward = current.upwardDistance;
      }
      if (touch?.frameId !== undefined) window.cancelAnimationFrame(touch.frameId);
      stateRef.current.activeTouch = null;
      resetUpwardRun();
      if (touch?.boundaryStartProgress !== null && touch?.boundaryStartProgress !== undefined) {
        publish(touch.boundaryStartProgress, false);
      }
      scheduleSettle();
      trace('touch-cancel');
    };

    const flushBoundaryTravel = () => {
      const touch = stateRef.current.activeTouch;
      if (!touch) return;
      if (touch.frameId !== undefined) window.cancelAnimationFrame(touch.frameId);
      touch.frameId = undefined;
      if (touch.boundaryOwned || !touch.readerOrigin) return;
      const top = Math.max(0, scroller.scrollTop);
      // Reconcile after native panning, not in touchmove before the browser has
      // updated scrollTop. Scroll events own the consumed content distance;
      // only the residual at the clamp belongs to the unowned touch path.
      // First consume an earlier packet whose native clamp arrived late. Its
      // distance is independent of the current pending touchmove packet.
      handleScroll();
      const consumed = Math.max(0, touch.sampleScrollTop - top);
      const residual = Math.max(0, touch.pendingUpward - consumed);
      diagnostics.consumed = consumed;
      diagnostics.residual = residual;
      if (!isArrival() && top === 0) {
        if (touch.pendingUpward > touch.pendingHorizontal && residual > 0) {
          touch.boundaryStartProgress ??= stateRef.current.hiddenProgress;
          addUpwardTravel(residual);
        } else if (touch.pendingHorizontal > 0 && touch.pendingHorizontal >= touch.pendingUpward) {
          resetUpwardRun();
        }
      } else if (!isArrival() && touch.pendingUpward > touch.pendingHorizontal) {
        // A touchmove can precede native/compositor position updates by more
        // than one frame. Retain only input beyond this packet's remaining
        // content distance, and apply it only if an actual clamp is observed.
        touch.crossingResidual += touch.crossingResidual > 0
          ? touch.pendingUpward : Math.max(0, touch.pendingUpward - touch.sampleScrollTop);
      }
      touch.sampleScrollTop = top;
      touch.pendingUpward = 0;
      touch.pendingHorizontal = 0;
      trace('touch-reconcile');
    };

    const isReaderOrigin = (target: EventTarget | null, frameDocument?: Document) => {
      const node = target as Node | null;
      if (!node || typeof node.nodeType !== 'number' || !(frameDocument ? frameDocument.contains(node) : scroller.contains(node))) return false;
      // Node/Element instanceof checks do not cross iframe realms.
      const element = node.nodeType === 1 ? node as Element : node.parentElement;
      return !element?.closest('button, a, input, textarea, select, [contenteditable], [role="button"], [role="dialog"], [data-reader-control]');
    };

    const beginTouch = (touches: ArrayLike<Touch>, offset = { x: 0, y: 0 }, trusted = false, source = 'root', readerOrigin = false) => {
      if (isArrival()) return;
      if (touches.length !== 1) {
        cancelActiveTouch();
        return;
      }
      const touch = touches[0];
      if (stateRef.current.activeTouch) cancelActiveTouch();
      resetUpwardRun();
      const useScreenCoordinates = trusted && Number.isFinite(touch.screenX) && Number.isFinite(touch.screenY) &&
        (touch.screenX !== 0 || touch.screenY !== 0);
      const initialScrollTop = Math.max(0, scroller.scrollTop);
      const fullyHidden = current.hiddenProgress === 1 && !current.settling &&
        Boolean(diagnosticHeader && diagnosticHeader.getBoundingClientRect().bottom <= 1);
      const boundaryCandidate = readerOrigin && fullyHidden && initialScrollTop <= UPWARD_REVEAL_DEAD_ZONE;
      Object.assign(diagnostics, {
        source, starts: diagnostics.starts + 1, moves: 0, cancels: 0, ends: 0, scrolls: 0,
        startingTop: Math.max(0, scroller.scrollTop), inputDy: 0,
        clientY: touch.clientY, screenY: touch.screenY, frameTop: offset.y,
        consumed: 0, residual: 0, inputTravel: 0, canceledUpward: 0, screenCoordinates: useScreenCoordinates,
        moveCancelable: false, moveDefaultPrevented: false,
        ownership: 'native', ownedContent: 0,
        claimRejected: !readerOrigin ? 'origin' : !fullyHidden ? 'visible'
          : initialScrollTop > UPWARD_REVEAL_DEAD_ZONE ? 'depth' : 'none',
      });
      stateRef.current.activeTouch = {
        identifier: touch.identifier,
        lastX: useScreenCoordinates ? touch.screenX : touch.clientX + offset.x,
        lastY: useScreenCoordinates ? touch.screenY : touch.clientY + offset.y,
        useScreenCoordinates,
        sampleScrollTop: Math.max(0, scroller.scrollTop),
        pendingUpward: 0,
        pendingHorizontal: 0,
        frameId: undefined,
        boundaryStartProgress: null,
        crossingResidual: 0,
        initialScrollTop,
        readerOrigin,
        boundaryCandidate,
        boundaryOwned: false,
      };
      clearSettleTimer();
      trace('touch-start');
    };

    const moveOwnedBoundary = (distance: number) => {
      const touch = current.activeTouch;
      if (!touch?.boundaryOwned || isArrival()) return;
      // Arrival/spacer targets are reconciled before writing our own target.
      handleScroll();
      const before = Math.max(0, scroller.scrollTop);
      const maximum = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      const next = Math.min(maximum, Math.max(0, before - distance));
      if (next !== before) {
        scroller.scrollTop = next;
        const actualTop = Math.max(0, scroller.scrollTop);
        reconcileProgrammaticScroll(actualTop);
      }
      diagnostics.ownedContent = before - Math.max(0, scroller.scrollTop);
      diagnostics.consumed = Math.max(0, diagnostics.ownedContent);
      diagnostics.residual = Math.max(0, distance - diagnostics.consumed);
      // Content travel and effort beyond its clamp are one distance source.
      // The queued programmatic scroll consumes the target, not this input again.
      if (distance > 0) addUpwardTravel(distance);
      else if (distance < 0) addDownwardTravel(-distance);
      touch.sampleScrollTop = Math.max(0, scroller.scrollTop);
      trace('owned-boundary-move');
    };

    const moveTouch = (touches: ArrayLike<Touch>, offset = { x: 0, y: 0 }, event?: TouchEvent) => {
      const activeTouch = stateRef.current.activeTouch;
      if (touches.length !== 1) {
        cancelActiveTouch();
        return;
      }
      if (!activeTouch) {
        resetUpwardRun();
        scheduleSettle();
        return;
      }
      const touch = Array.from(touches).find((candidate) => candidate.identifier === activeTouch.identifier);
      if (!touch) {
        cancelActiveTouch();
        return;
      }

      // Trusted screen coordinates remain in one CSS-pixel coordinate space
      // while the embedded document moves asynchronously beneath the finger.
      const nextX = activeTouch.useScreenCoordinates ? touch.screenX : touch.clientX + offset.x;
      const nextY = activeTouch.useScreenCoordinates ? touch.screenY : touch.clientY + offset.y;
      const deltaX = nextX - activeTouch.lastX;
      const deltaY = nextY - activeTouch.lastY;
      activeTouch.lastX = nextX;
      activeTouch.lastY = nextY;
      diagnostics.moves += 1;
      diagnostics.inputDy = deltaY;
      diagnostics.inputTravel += deltaY;
      diagnostics.clientY = touch.clientY;
      diagnostics.screenY = touch.screenY;
      diagnostics.frameTop = offset.y;
      if (isArrival()) {
        cancelActiveTouch();
        trace('arrival-touch');
        return;
      }
      let ownedDistance = deltaY;
      if (activeTouch.boundaryCandidate && (deltaX !== 0 || deltaY !== 0)) {
        activeTouch.boundaryCandidate = false;
        const dominantUpward = deltaY > Math.abs(deltaX);
        if (!dominantUpward) diagnostics.claimRejected = 'direction';
        else if (!event?.cancelable) diagnostics.claimRejected = 'uncancelable';
        else if (event.defaultPrevented) diagnostics.claimRejected = 'already-canceled';
        else if (current.hiddenProgress !== 1 || current.settling) diagnostics.claimRejected = 'visible';
        else {
          // Claim before native panning becomes irreversible. This is limited to
          // one hidden-header, near-top, reader-origin upward recovery contact.
          event.preventDefault();
          if (event.defaultPrevented) {
            handleScroll();
            // If any real content travel was already delivered, do not replay it.
            ownedDistance = Math.max(0, deltaY - Math.max(0, activeTouch.initialScrollTop - scroller.scrollTop));
            activeTouch.boundaryOwned = true;
            activeTouch.boundaryStartProgress = 1;
            activeTouch.crossingResidual = 0;
            activeTouch.pendingUpward = 0;
            activeTouch.pendingHorizontal = 0;
            if (activeTouch.frameId !== undefined) window.cancelAnimationFrame(activeTouch.frameId);
            activeTouch.frameId = undefined;
            diagnostics.ownership = 'boundary';
          } else diagnostics.claimRejected = 'not-canceled';
        }
      }
      if (activeTouch.boundaryOwned) {
        // No mid-contact browser handoff: signed reversal uses the same real
        // scroller, and cancellation/multitouch discard ownership immediately.
        if (event?.cancelable) event.preventDefault();
        diagnostics.moveDefaultPrevented = event?.defaultPrevented ?? false;
        moveOwnedBoundary(ownedDistance);
        return;
      }
      if (deltaY < 0) {
        flushBoundaryTravel();
        resetUpwardRun();
        activeTouch.crossingResidual = 0;
        activeTouch.sampleScrollTop = Math.max(0, scroller.scrollTop);
      } else {
        activeTouch.pendingUpward += deltaY;
        activeTouch.pendingHorizontal += Math.abs(deltaX);
        if (activeTouch.frameId === undefined) {
          activeTouch.frameId = window.requestAnimationFrame(flushBoundaryTravel);
        }
      }
      trace('touch-move');
    };

    const endTouch = (canceled: boolean) => {
      if (canceled) {
        cancelActiveTouch();
        return;
      }
      const wasOwned = stateRef.current.activeTouch?.boundaryOwned ?? false;
      if (wasOwned) handleScroll();
      else flushBoundaryTravel();
      diagnostics.ends += 1;
      stateRef.current.activeTouch = null;
      // Release is not scroll-run completion: the same qualified or incomplete
      // run continues through native momentum. scrollend/inactivity finishes it;
      // beginTouch starts a fresh contact and cancellation/reversal still reset.
      if (wasOwned) settle(); // Native panning was canceled, so there is no compositor momentum.
      else scheduleSettle();
      trace('touch-end');
    };

    const handleRootTouchStart = (event: TouchEvent) => {
      beginTouch(event.touches, { x: 0, y: 0 }, event.isTrusted, 'root', isReaderOrigin(event.target));
    };
    const observeTouchMove = (event: TouchEvent, offset = { x: 0, y: 0 }) => {
      diagnostics.moveCancelable = event.cancelable;
      diagnostics.moveDefaultPrevented = event.defaultPrevented;
      // Only a first cancelable boundary-recovery move can claim ownership.
      // Every other contact stays on the native scroll/momentum path.
      moveTouch(event.touches, offset, event);
      diagnostics.moveDefaultPrevented = event.defaultPrevented;
    };
    const handleRootTouchMove = (event: TouchEvent) => observeTouchMove(event);
    const handleRootTouchEnd = (event: TouchEvent) => endTouch(event.touches.length > 0);
    const handleRootTouchCancel = () => endTouch(true);

    scroller.addEventListener('scroll', handleScroll, { passive: true });
    scroller.addEventListener('wheel', handleWheel, { passive: true });
    scroller.addEventListener('scrollend', handleScrollEnd);
    root.addEventListener('touchstart', handleRootTouchStart, { capture: true, passive: true });
    root.addEventListener('touchmove', handleRootTouchMove, { capture: true, passive: false });
    root.addEventListener('touchend', handleRootTouchEnd, { capture: true, passive: true });
    root.addEventListener('touchcancel', handleRootTouchCancel, { capture: true, passive: true });

    let attachedFrame: HTMLIFrameElement | null = null;
    let attachedDocument: Document | null = null;
    let removeFrameListeners = () => {};
    const attachFrameDocument = () => {
      const frame = root.querySelector<HTMLIFrameElement>('iframe[title="Embedded Content"]');
      if (frame === attachedFrame && frame?.contentDocument === attachedDocument) {
        return;
      }
      if (attachedFrame) {
        cancelActiveTouch();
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
      const frameOffset = () => {
        const rect = frame.getBoundingClientRect();
        return { x: rect.left, y: rect.top };
      };
      const frameStart = (event: TouchEvent) => {
        beginTouch(event.touches, frameOffset(), event.isTrusted, 'frame',
          scroller.contains(frame) && isReaderOrigin(event.target, frameDocument));
      };
      const frameMove = (event: TouchEvent) => observeTouchMove(event, frameOffset());
      const frameEnd = (event: TouchEvent) => endTouch(event.touches.length > 0);
      const frameCancel = () => endTouch(true);
      // At the top there is no scroll delta, and wheel events over prose
      // do not bubble across the document boundary to the outer scroller.
      frameDocument.addEventListener('wheel', handleWheel, { passive: true });
      frameDocument.addEventListener('touchstart', frameStart, { capture: true, passive: true });
      frameDocument.addEventListener('touchmove', frameMove, { capture: true, passive: false });
      frameDocument.addEventListener('touchend', frameEnd, { capture: true, passive: true });
      frameDocument.addEventListener('touchcancel', frameCancel, { capture: true, passive: true });
      removeFrameListeners = () => {
        frameDocument.removeEventListener('wheel', handleWheel);
        frameDocument.removeEventListener('touchstart', frameStart, true);
        frameDocument.removeEventListener('touchmove', frameMove, true);
        frameDocument.removeEventListener('touchend', frameEnd, true);
        frameDocument.removeEventListener('touchcancel', frameCancel, true);
      };
    };

    const observer = new MutationObserver(attachFrameDocument);
    observer.observe(root, { childList: true, subtree: true });
    attachFrameDocument();

    return () => {
      observer.disconnect();
      adjustmentObserver.disconnect();
      attachedFrame?.removeEventListener('load', attachFrameDocument);
      removeFrameListeners();
      scroller.removeEventListener('scroll', handleScroll);
      scroller.removeEventListener('wheel', handleWheel);
      scroller.removeEventListener('scrollend', handleScrollEnd);
      root.removeEventListener('touchstart', handleRootTouchStart, true);
      root.removeEventListener('touchmove', handleRootTouchMove, true);
      root.removeEventListener('touchend', handleRootTouchEnd, true);
      root.removeEventListener('touchcancel', handleRootTouchCancel, true);
      clearSettleTimer();
      if (current.settlingTimer !== undefined) {
        window.clearTimeout(current.settlingTimer);
        current.settlingTimer = undefined;
      }
      if (current.activeTouch?.frameId !== undefined) window.cancelAnimationFrame(current.activeTouch.frameId);
      current.activeTouch = null;
      if (diagnosticHeader) delete diagnosticHeader.dataset.readerHeaderInput;
    };
  }, [
    addDownwardTravel,
    addUpwardTravel,
    clearSettleTimer,
    enabled,
    finishSettling,
    headerRef,
    ignoreRestoreUntil,
    reconcileProgrammaticScroll,
    resetUpwardRun,
    rootRef,
    routeKey,
    scheduleSettle,
    scrollerRef,
    settle,
    publish,
  ]);

  return { ...motion, finishSettling, preserveHiddenOnNext, reconcileProgrammaticScroll, reset };
};
