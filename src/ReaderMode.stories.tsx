import type { Meta, StoryObj } from '@storybook/react-vite';
import { expect, fireEvent, waitFor, within } from 'storybook/test';
import './index.css';
import { clearChapterMetadataCache } from './context/LibraryContext';
import { FullAppHarness } from './storybook/FullAppHarness';
import {
  installReaderModeFixture,
  readerModeChapters,
  readerModeComments,
  type ReaderModeChapter,
} from './storybook/readerModeFixture';

const meta = {
  title: 'Reader Mode',
  component: FullAppHarness,
  parameters: { layout: 'fullscreen' },
  args: {
    initialHash: '#/',
    isLoggedIn: false,
    isSupporter: false,
    simulateTouch: true,
    storageState: { SELECTED_BOOK: 'WtDR', WtDR_SELECTED_CHAPTER: readerModeChapters[0].chapterId },
    commentsApiMockState: readerModeComments,
  },
  argTypes: {
    initialHash: { control: false },
    isLoggedIn: { control: false },
    isSupporter: { control: false },
    simulateTouch: { control: false },
    simulateIOS: { control: false },
    storageState: { control: false },
    commentsApiMockState: { control: false },
  },
} satisfies Meta<typeof FullAppHarness>;

export default meta;
type Story = StoryObj<typeof meta>;
type UserEvent = Parameters<NonNullable<Story['play']>>[0]['userEvent'];

const readerScrollStorageKey = 'reader_scroll:WtDR';
const activeRestoreObservers = new Set<MutationObserver>();
const chapterRoute = (chapter: ReaderModeChapter) => `#/reader/WtDR/${chapter.chapterId}`;

const disconnectRestoreObservers = () => {
  for (const observer of activeRestoreObservers) {
    observer.disconnect();
  }
  activeRestoreObservers.clear();
};

const getScroller = () => {
  const scroller = document.querySelector<HTMLElement>('.app-scroll-container');
  if (!scroller) {
    throw new Error('The app reader scroller was not rendered.');
  }
  return scroller;
};

const getControl = (name: 'header' | 'navigator') => {
  const control = document.querySelector<HTMLElement>(`[data-reader-control="${name}"]`);
  if (!control) {
    throw new Error(`The ${name} reader control was not rendered.`);
  }
  return control;
};

const expectControls = async (headerOpen: boolean, navigatorOpen: boolean, context = 'Reader controls') => {
  await waitFor(() => {
    expect(getControl('header').dataset.readerControlOpen, `${context}: header`).toBe(String(headerOpen));
    expect(getControl('navigator').dataset.readerControlOpen, `${context}: navigator`).toBe(String(navigatorOpen));
  });
};

const expectControlOpen = async (name: 'navigator') => {
  try {
    await waitFor(() => expect(getControl(name).dataset.readerControlOpen).toBe('true'));
  } catch {
    throw new Error(`The ${name} control did not reach its fully open state in the interaction harness.`);
  }
};

const expectHash = async (chapter: ReaderModeChapter) => {
  await waitFor(() => expect(window.location.hash).toBe(chapterRoute(chapter)));
};

const getCurrentReaderMarker = () =>
  document.querySelector<HTMLIFrameElement>('iframe[title="Embedded Content"]')
    ?.contentDocument?.querySelector<HTMLElement>('[data-reader-mode-chapter]')?.dataset.readerModeChapter;

const expectChapterReady = async (chapter: ReaderModeChapter) => {
  await expectHash(chapter);
  await waitFor(() => {
    const iframe = document.querySelector<HTMLIFrameElement>('iframe[title="Embedded Content"]');
    const scroller = getScroller();
    expect(getCurrentReaderMarker()).toBe(chapter.marker);
    expect(iframe?.contentDocument?.documentElement?.dataset.readerDocument).toBe(encodeURIComponent(`WtDR:${chapter.chapterId}`));
    expect(Number(iframe?.style.height.replace('px', ''))).toBeGreaterThan(0);
    expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
    expect(scroller.dataset.readerRestoreUntil).toBeUndefined();
    expect(scroller.dataset.readerArrival).toBeUndefined();
  }, { timeout: 10000 });
}

const trackRestoreCycle = () => {
  const scroller = getScroller();
  let sawRestore = scroller.hasAttribute('data-reader-restore-until');
  let restoreFinished = false;
  const observer = new MutationObserver(() => {
    if (scroller.hasAttribute('data-reader-restore-until')) {
      sawRestore = true;
    } else if (sawRestore) {
      restoreFinished = true;
    }
  });
  activeRestoreObservers.add(observer);
  observer.observe(scroller, { attributes: true, attributeFilter: ['data-reader-restore-until'] });

  return async () => {
    try {
      await waitFor(() => {
        if (scroller.hasAttribute('data-reader-restore-until')) {
          sawRestore = true;
        } else if (sawRestore) {
          restoreFinished = true;
        }
        expect(sawRestore && restoreFinished).toBe(true);
      }, { timeout: 10000 });
    } finally {
      observer.disconnect();
      activeRestoreObservers.delete(observer);
    }
  };
};

const scrollTo = async (top: number) => {
  const scroller = getScroller();
  await waitFor(() => expect(scroller.dataset.readerRestoreUntil).toBeUndefined());
  const previousTop = scroller.scrollTop;
  const maxTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
  const requestedTop = Math.min(Math.max(0, top), maxTop);
  const headerSpacer = document.querySelector<HTMLElement>('[data-reader-header-spacer="true"]');
  const spacerHeight = headerSpacer ? Number.parseFloat(headerSpacer.style.height) : 0;
  const headerWasVisible = getControl('header').dataset.readerControlOpen === 'true';
  const compensationWillHideHeader = headerWasVisible && spacerHeight > 0 && requestedTop >= spacerHeight;
  const expectedTop = compensationWillHideHeader
    ? Math.min(requestedTop, Math.max(0, maxTop - spacerHeight))
    : requestedTop;
  const requestedScrollTop = compensationWillHideHeader ? expectedTop + spacerHeight : expectedTop;
  expect(expectedTop).not.toBe(previousTop);
  scroller.scrollTo({ top: requestedScrollTop, behavior: 'auto' });
  fireEvent.scroll(scroller);
  await waitFor(() => {
    expect(scroller.scrollTop).not.toBe(previousTop);
    expect(Math.abs(scroller.scrollTop - expectedTop)).toBeLessThanOrEqual(1);
  });
  return scroller;
};

const getHeaderHiddenAmount = () => Math.max(0, -getControl('header').getBoundingClientRect().top);

const expectHeaderHiddenAmount = async (minimum: number, maximum = Number.POSITIVE_INFINITY, context?: string) => {
  await waitFor(() => {
    const hiddenAmount = getHeaderHiddenAmount();
    const header = getControl('header');
    const scroller = getScroller();
    const diagnostic = context ? `${context}: ${JSON.stringify({
      scrollTop: scroller.scrollTop, headerHeight: header.getBoundingClientRect().height,
      hiddenAmount, settling: header.dataset.readerSettling,
      arrival: scroller.hasAttribute('data-reader-arrival'), restoration: scroller.hasAttribute('data-reader-restore-until'),
      focusedHeader: header.contains(document.activeElement), input: header.dataset.readerHeaderInput,
    })}` : undefined;
    expect(hiddenAmount, diagnostic).toBeGreaterThanOrEqual(minimum);
    expect(hiddenAmount, diagnostic).toBeLessThanOrEqual(maximum);
  });
};

const restoreBookmark = (previousBookmark: string | null) => {
  if (previousBookmark === null) {
    window.localStorage.removeItem(readerScrollStorageKey);
  } else {
    window.localStorage.setItem(readerScrollStorageKey, previousBookmark);
  }
};

const prepareReaderMode = async (chapter = readerModeChapters[0]) => {
  await waitFor(() => expect(document.querySelector('.app-scroll-container')).not.toBeNull());
  const previousBookmark = window.localStorage.getItem(readerScrollStorageKey);
  const previousFetch = window.fetch;
  const previousHistoryState = window.history.state;
  const previousCommentsRequestLog = readerModeComments.requestLog;
  readerModeComments.requestLog = [];
  window.localStorage.removeItem(readerScrollStorageKey);
  clearChapterMetadataCache();
  const restoreFixtureFetch = installReaderModeFixture(previousFetch.bind(window));
  const waitForRestore = trackRestoreCycle();
  let cleaned = false;
  const cleanup = async () => {
    if (cleaned) {
      return;
    }
    cleaned = true;
    try {
      // Unmount the fixture reader before restoring its bookmark: route cleanup flushes a pending scroll save.
      window.location.hash = '#/';
      await waitFor(() => expect(window.location.hash).toBe('#/'));
      await waitFor(() => expect(document.querySelector('iframe[title="Embedded Content"]')).toBeNull());
      // Route teardown clears/flushes the scroll-save timeout in its effect cleanup.
      // Allow that commit's passive effects to finish, rather than guessing a save-timer delay.
      await nextAnimationFrame();
      await nextAnimationFrame();
    } finally {
      disconnectRestoreObservers();
      restoreFixtureFetch();
      window.fetch = previousFetch;
      clearChapterMetadataCache();
      restoreBookmark(previousBookmark);
      if (previousCommentsRequestLog === undefined) {
        delete readerModeComments.requestLog;
      } else {
        readerModeComments.requestLog = previousCommentsRequestLog;
      }
      window.history.replaceState(previousHistoryState, document.title, window.location.href);
    }
    expect(window.fetch).toBe(previousFetch);
    expect(window.localStorage.getItem(readerScrollStorageKey)).toBe(previousBookmark);
    expect(window.history.state).toEqual(previousHistoryState);
    expect(readerModeComments.requestLog).toBe(previousCommentsRequestLog);
    expect(activeRestoreObservers.size).toBe(0);
    await waitFor(() => {
      const scroller = getScroller();
      expect(scroller.isConnected).toBe(true);
      expect(scroller.dataset.readerRestoreUntil).toBeUndefined();
      expect(scroller.dataset.readerArrival).toBeUndefined();
    });
  };
  window.location.hash = chapterRoute(chapter);

  try {
    await expectChapterReady(chapter);
    await waitForRestore();
  } catch (error) {
    await cleanup();
    throw error;
  }

  return cleanup;
};

const revealNextChapterButton = async () => {
  const scroller = getScroller();
  const button = within(document.body).getByRole('button', { name: 'Next Chapter' });
  button.scrollIntoView({ block: 'center', behavior: 'auto' });
  await waitFor(() => {
    // Lazy comments replace their placeholder heading; never keep that detached node.
    const commentsHeading = within(document.body).getByRole('heading', { name: '1 Comment' });
    const scrollerRect = scroller.getBoundingClientRect();
    const buttonRect = button.getBoundingClientRect();
    expect(buttonRect.top).toBeGreaterThanOrEqual(scrollerRect.top);
    expect(buttonRect.bottom).toBeLessThanOrEqual(scrollerRect.bottom);
    expect(buttonRect.bottom).toBeLessThan(commentsHeading.getBoundingClientRect().top);
    expect(scroller.scrollTop).toBeGreaterThan(0);
    expect(scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop).toBeGreaterThan(100);
  });
  return button;
};

const nextChapter = async (current: ReaderModeChapter, next: ReaderModeChapter, userEvent: UserEvent) => {
  const button = await revealNextChapterButton();
  const waitForRestore = trackRestoreCycle();
  await expectControls(false, false, 'Before activating the reachable Next Chapter');
  let exposedDuringArrival = false;
  const header = getControl('header');
  const observer = new MutationObserver((records) => {
    exposedDuringArrival ||= header.dataset.readerControlOpen === 'true' ||
      records.some((record) => record.oldValue === 'true');
  });
  observer.observe(header, { attributes: true, attributeFilter: ['data-reader-control-open'], attributeOldValue: true });
  try {
    await userEvent.click(button);
    await expectChapterReady(next);
    await waitForRestore();
    // Include the existing late height/restoration follow-up, not only the first
    // loaded document. Neither reflow nor restoration is upward reading intent.
    await new Promise((resolve) => window.setTimeout(resolve, 500));
    await expectControls(false, false);
    await expectHeaderHiddenAmount(header.getBoundingClientRect().height - 1);
    expect(exposedDuringArrival).toBe(false);
    expect(getScroller().scrollTop).toBeLessThanOrEqual(1);
    expect(getCurrentReaderMarker()).not.toBe(current.marker);
  } finally {
    observer.disconnect();
  }
};

const touch = (target: Element, clientX: number, clientY: number, identifier = 7) =>
  new Touch({
    identifier,
    target,
    clientX,
    clientY,
    // MUI reads pageX for horizontal movement but clientY for vertical movement.
    pageX: clientX + window.scrollX,
    pageY: clientY + window.scrollY,
  });

const nextAnimationFrame = () => new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));

const moveCancelableTouch = (target: Element, moved: Touch, cancelable = true) => {
  const event = new TouchEvent('touchmove', {
    touches: [moved], changedTouches: [moved], bubbles: true, cancelable,
  });
  fireEvent(target, event);
  return event;
};

const modelOneMomentumRun = (scroller: HTMLElement) => {
  // Fixture-only: browser programmatic scrollTop assignments each generate
  // their own trusted completion. This story models ONE contact/momentum run,
  // not those independent programmatic runs. Real native input/E2E never uses
  // this guard; the product's scrollend handler is unchanged and receives the
  // explicit modeled completion after actual travel/paint have been asserted.
  const ignoreProgrammaticCompletion = (event: Event) => {
    if (event.isTrusted) event.stopImmediatePropagation();
  };
  scroller.addEventListener('scrollend', ignoreProgrammaticCompletion, true);
  const dispose = () => scroller.removeEventListener('scrollend', ignoreProgrammaticCompletion, true);
  return {
    dispose,
    finish: () => {
      dispose();
      fireEvent(scroller, new Event('scrollend'));
    },
  };
};

const dispatchTouchGesture = async (
  target: Element,
  start: { x: number; y: number },
  end: { x: number; y: number },
  canceled = false
) => {
  // Synthetic touch events exercise the app's DOM gesture path only; they do not emulate native iOS Safari scrolling.
  const frame = target.ownerDocument.defaultView?.frameElement;
  const initialFrameBounds = frame?.getBoundingClientRect();
  const point = (x: number, y: number) => {
    const bounds = frame?.getBoundingClientRect();
    return touch(target,
      x + (initialFrameBounds?.left ?? 0) - (bounds?.left ?? 0),
      y + (initialFrameBounds?.top ?? 0) - (bounds?.top ?? 0));
  };
  const startTouch = point(start.x, start.y);
  fireEvent.touchStart(target, { touches: [startTouch], changedTouches: [startTouch] });
  // MUI's swipe recognizer uses an initial move to determine direction and resets its origin;
  // subsequent moves must demonstrate enough travel to cross the reveal threshold.
  const distance = Math.max(Math.abs(end.x - start.x), Math.abs(end.y - start.y));
  const steps = Math.max(4, Math.ceil(distance / 40));
  for (let index = 1; index <= steps; index += 1) {
    // Distinct frames avoid zero/negative elapsed time in MUI's velocity estimator
    // and allow touchstart's drawer mount/effects to complete before movement.
    await nextAnimationFrame();
    const fraction = index / steps;
    const movedTouch = point(
      start.x + (end.x - start.x) * fraction,
      start.y + (end.y - start.y) * fraction
    );
    moveCancelableTouch(target, movedTouch);
  }
  const endTouch = point(end.x, end.y);
  await nextAnimationFrame();
  fireEvent[canceled ? 'touchCancel' : 'touchEnd'](target, { touches: [], changedTouches: [endTouch] });
};

const findRevealSurface = async (control: 'navigator') =>
  waitFor(() => {
    const surface = document.querySelector<HTMLElement>('[data-reader-reveal-surface="true"]');
    if (!surface) {
      throw new Error(`The reader ${control} edge-reveal surface was not rendered.`);
    }
    return surface;
  }, { timeout: 5000 });

const enterReaderModeNaturally = async () => {
  // Touch readers start with the navigator closed. Enter reading by scrolling
  // the chapter naturally; no control toggle or manual dismissal is required.
  await scrollTo(260);
  await expectControls(false, false);
};

export const NaturalReadingEntryHidesControls: Story = {
  tags: ['mobile-reader-g1'],
  play: async () => {
    const cleanup = await prepareReaderMode();
    try {
      await expectControls(true, false, 'Before the first reading scroll');
      await expect(await within(document.body).findByRole('button', { name: 'Toggle chapter navigator' })).toBeVisible();
      expect(getControl('header').getAttribute('aria-hidden')).toBe('false');
      const topSpacer = document.querySelector<HTMLElement>('[data-reader-header-spacer="true"]');
      expect(Number.parseFloat(topSpacer?.style.height ?? '0')).toBe(getControl('header').getBoundingClientRect().height);
      const initialTop = getScroller().scrollTop;
      const firstDownwardTop = (await scrollTo(260)).scrollTop;
      expect(firstDownwardTop).toBeGreaterThan(initialTop);
      await expectControls(false, false, 'After naturally entering reading with a downward content scroll');
    } finally {
      await cleanup();
    }
  },
};

export const LeavingReadingRestoresControls: Story = {
  tags: ['mobile-reader-g1'],
  play: async ({ userEvent }) => {
    // Add an app-owned Home history entry first. Going Back below must leave
    // the reader hash route, not navigate Storybook's own iframe history.
    window.history.pushState(window.history.state, document.title, window.location.href);
    const cleanup = await prepareReaderMode();
    try {
      await enterReaderModeNaturally();
      await expectControls(false, false, 'Before leaving the hidden reader');

      window.history.back();
      await waitFor(() => expect(window.location.hash).toBe('#/'));
      await expectControls(true, false, 'After browser Back leaves the reader route');

      const navigatorToggle = within(document.body).getByRole('button', { name: 'Toggle chapter navigator' });
      await expect(navigatorToggle).toBeVisible();
      await userEvent.click(navigatorToggle);
      await expectControls(true, true, 'After deliberately opening the navigator from the library');
    } finally {
      await cleanup();
    }
  },
};

export const OrdinaryReadingKeepsHiddenControlsHidden: Story = {
  tags: ['mobile-reader-g1'],
  play: async ({ canvas }) => {
    const cleanup = await prepareReaderMode();
    try {
      await enterReaderModeNaturally();

      const scroller = getScroller();
      const downwardPosition = (await scrollTo(640)).scrollTop;
      expect(downwardPosition).toBeGreaterThan(0);
      expect(downwardPosition).toBeLessThan(scroller.scrollHeight - scroller.clientHeight);
      await expectControls(false, false);

      const insufficientCorrection = (await scrollTo(downwardPosition - 40)).scrollTop;
      expect(insufficientCorrection).toBeLessThan(downwardPosition);
      await expectControls(false, false);
      await new Promise((resolve) => window.setTimeout(resolve, 260));
      await expectControls(false, false, 'After waiting longer than the settling window below the qualification distance');
      await expectHeaderHiddenAmount(getControl('header').getBoundingClientRect().height - 1);

      const firstParagraph = await waitFor(() => {
        const frame = document.querySelector<HTMLIFrameElement>('iframe[title="Embedded Content"]');
        expect(getCurrentReaderMarker()).toBe(readerModeChapters[0].marker);
        const paragraph = frame?.contentDocument?.querySelector('p');
        if (!paragraph?.isConnected) throw new Error('The current reader document has no connected prose paragraph.');
        return paragraph;
      });
      fireEvent.click(firstParagraph);
      await expectControls(false, false);
      await expect(await canvas.findByRole('button', { name: 'Next Chapter' })).toBeVisible();
    } finally {
      await cleanup();
    }
  },
};

export const ScrollLinkedHeaderMotionSettlesAtEndpoints: Story = {
  tags: ['mobile-reader-g1', 'header-feedback-regression'],
  play: async () => {
    const cleanup = await prepareReaderMode();
    try {
      const scroller = getScroller();
      // Complete arrival and measured layout before observing the first motion.
      await nextAnimationFrame();
      await nextAnimationFrame();
      await waitFor(() => {
        expect(scroller.dataset.readerArrival).toBeUndefined();
        expect(scroller.dataset.readerRestoreUntil).toBeUndefined();
        expect(scroller.scrollTop).toBe(0);
        expect(getControl('header').dataset.readerControlOpen).toBe('true');
        expect(getControl('header').dataset.readerSettling).toBe('false');
      });
      const headerHeight = getControl('header').getBoundingClientRect().height;
      const readerFrame = document.querySelector<HTMLIFrameElement>('iframe[title="Embedded Content"]');
      if (!readerFrame) throw new Error('The reader frame was not rendered for direct-motion geometry checks.');
      const initialFrameTop = readerFrame.getBoundingClientRect().top;
      let contact = touch(scroller, 180, 400);
      fireEvent.touchStart(scroller, { touches: [contact], changedTouches: [contact] });
      scroller.scrollTop = 24;
      fireEvent.scroll(scroller);
      contact = touch(scroller, 180, 376);
      moveCancelableTouch(scroller, contact);
      // Read direct tracking DURING the held contact, not after an isolated
      // 24px programmatic run has already snapped to its nearer visible end.
      await expectHeaderHiddenAmount(23, 25, 'First held-contact downward tracking');
      expect(scroller.scrollTop).toBe(0);
      expect(readerFrame.getBoundingClientRect().top - initialFrameTop).toBeCloseTo(-24, 0);
      expect(getControl('header').dataset.readerSettling).toBe('false');

      const secondDownwardDistance = Math.max(0, headerHeight + 12 - 24);
      const beforeSecondDownward = scroller.scrollTop;
      scroller.scrollTop = beforeSecondDownward + secondDownwardDistance;
      fireEvent.scroll(scroller);
      contact = touch(scroller, 180, 376 - secondDownwardDistance);
      moveCancelableTouch(scroller, contact);
      await expectHeaderHiddenAmount(headerHeight - 1, headerHeight + 1);

      const thirdDownwardDistance = 240 - scroller.scrollTop;
      scroller.scrollTop += thirdDownwardDistance;
      fireEvent.scroll(scroller);
      contact = touch(scroller, 180, 376 - secondDownwardDistance - thirdDownwardDistance);
      moveCancelableTouch(scroller, contact);
      await expectHeaderHiddenAmount(headerHeight - 1, headerHeight + 1);
      await expectControls(false, false, 'After direct downward tracking reaches the hidden endpoint');
      fireEvent.touchEnd(scroller, { touches: [], changedTouches: [contact] });

      const correctionStart = touch(scroller, 180, 260);
      const correction = touch(scroller, 180, 300);
      fireEvent.touchStart(scroller, { touches: [correctionStart], changedTouches: [correctionStart] });
      scroller.scrollTop = 200;
      fireEvent.scroll(scroller);
      moveCancelableTouch(scroller, correction);
      await expectControls(false, false, 'After a below-threshold upward correction');
      fireEvent.touchEnd(scroller, { touches: [], changedTouches: [correction] });
      await new Promise((resolve) => window.setTimeout(resolve, 260));
      await expectHeaderHiddenAmount(headerHeight - 1, headerHeight + 1);

      const partialRecoveryTop = Math.max(0, scroller.scrollTop - (60 + headerHeight * 0.75));
      const recoveryStartTop = scroller.scrollTop;
      const recoveryStart = touch(scroller, 180, 260);
      fireEvent.touchStart(scroller, { touches: [recoveryStart], changedTouches: [recoveryStart] });
      scroller.scrollTop = partialRecoveryTop;
      fireEvent.scroll(scroller);
      const recoveryInputDistance = recoveryStartTop - partialRecoveryTop;
      const recovery = touch(scroller, 180, 260 + recoveryInputDistance);
      moveCancelableTouch(scroller, recovery);
      await expectHeaderHiddenAmount(headerHeight * 0.25 - 1, headerHeight * 0.25 + 1);
      fireEvent.touchEnd(scroller, { touches: [], changedTouches: [recovery] });
      await new Promise((resolve) => window.setTimeout(resolve, 260));
      await expectHeaderHiddenAmount(0, 1);
      await expectControls(true, false, 'A partial upward recovery snaps to the nearer visible endpoint');

      const finalDownStart = touch(scroller, 180, 400);
      fireEvent.touchStart(scroller, { touches: [finalDownStart], changedTouches: [finalDownStart] });
      const actualFinalDown = headerHeight * 0.5;
      // Settling to visible has grown and compensated the spacer since recovery.
      // Use the current real baseline, not its pre-settle/pre-layout position.
      const finalDownStartTop = scroller.scrollTop;
      scroller.scrollTop = finalDownStartTop + actualFinalDown;
      expect(scroller.scrollTop - finalDownStartTop).toBeCloseTo(actualFinalDown, 0);
      fireEvent.scroll(scroller);
      const finalDown = touch(scroller, 180, 400 - actualFinalDown);
      moveCancelableTouch(scroller, finalDown);
      await expectHeaderHiddenAmount(headerHeight * 0.5 - 1, headerHeight * 0.5 + 1);
      fireEvent.touchEnd(scroller, { touches: [], changedTouches: [finalDown] });
      await new Promise((resolve) => window.setTimeout(resolve, 260));
      await expectHeaderHiddenAmount(headerHeight - 1, headerHeight + 1);
    } finally {
      await cleanup();
    }
  },
};

export const HeaderSettlingSurvivesRepeatedCompletionEvents: Story = {
  tags: ['mobile-reader-g1', 'header-feedback-regression'],
  play: async () => {
    const cleanup = await prepareReaderMode();
    try {
      const scroller = getScroller();
      const header = getControl('header');
      await nextAnimationFrame();
      const height = header.getBoundingClientRect().height;
      const start = touch(scroller, 180, 400);
      fireEvent.touchStart(scroller, { touches: [start], changedTouches: [start] });
      scroller.scrollTop = height * 0.75;
      fireEvent.scroll(scroller);
      fireEvent.touchEnd(scroller, { touches: [], changedTouches: [start] });

      await waitFor(() => expect(header.dataset.readerSettling).toBe('true'));
      const beforeRepeatedCompletion = header.getBoundingClientRect();
      expect(beforeRepeatedCompletion.bottom).toBeGreaterThan(0);
      expect(beforeRepeatedCompletion.bottom).toBeLessThan(beforeRepeatedCompletion.height);

      // scrollend and the inactivity fallback may report one run more than
      // once. Neither is permission to skip an already-running endpoint paint.
      fireEvent(scroller, new Event('scrollend'));
      await nextAnimationFrame();
      await new Promise((resolve) => window.setTimeout(resolve, 40));
      expect(header.dataset.readerSettling).toBe('true');
      expect(getComputedStyle(header).visibility).toBe('visible');
      const intermediate = header.getBoundingClientRect();
      expect(intermediate.bottom).toBeGreaterThan(0);
      expect(intermediate.bottom).toBeLessThan(beforeRepeatedCompletion.bottom);

      await waitFor(() => {
        expect(header.dataset.readerSettling).toBe('false');
        expect(getComputedStyle(header).visibility).toBe('hidden');
        expect(-header.getBoundingClientRect().top).toBeGreaterThanOrEqual(height - 1);
      });
    } finally {
      await cleanup();
    }
  },
};

export const HeaderInputInterruptsSettlingFromItsPaintedPosition: Story = {
  tags: ['mobile-reader-g1', 'header-feedback-regression'],
  play: async () => {
    const cleanup = await prepareReaderMode();
    try {
      const scroller = getScroller();
      const header = getControl('header');
      const height = header.getBoundingClientRect().height;
      const start = touch(scroller, 180, 400);
      fireEvent.touchStart(scroller, { touches: [start], changedTouches: [start] });
      scroller.scrollTop = height * 0.75;
      fireEvent.scroll(scroller);
      await expectHeaderHiddenAmount(height * 0.75 - 1, height * 0.75 + 1);
      fireEvent.touchEnd(scroller, { touches: [], changedTouches: [start] });
      await waitFor(() => expect(header.dataset.readerSettling).toBe('true'));
      await nextAnimationFrame();
      const correction = touch(scroller, 180, 400);
      fireEvent.touchStart(scroller, { touches: [correction], changedTouches: [correction] });
      const paintedHidden = getHeaderHiddenAmount();
      expect(paintedHidden).toBeGreaterThan(height * 0.75 - 1);
      expect(paintedHidden).toBeLessThan(height - 2);
      const previousTop = scroller.scrollTop;
      scroller.scrollTop = previousTop + 2;
      expect(scroller.scrollTop - previousTop).toBe(2);
      fireEvent.scroll(scroller);
      await expectHeaderHiddenAmount(paintedHidden + 1, paintedHidden + 3);
      expect(header.dataset.readerSettling).toBe('false');
      expect(getComputedStyle(header).transitionDuration).toBe('0s');
      fireEvent.touchEnd(scroller, { touches: [], changedTouches: [correction] });
      await expectHeaderHiddenAmount(height - 1, height + 1);
      await expectControls(false, false);
    } finally {
      await cleanup();
    }
  },
};

export const TopSettlingSpacerTracksPaintedHeaderInBothDirections: Story = {
  tags: ['mobile-reader-g1', 'header-feedback-regression'],
  play: async () => {
    const cleanup = await prepareReaderMode();
    try {
      const scroller = getScroller();
      const header = getControl('header');
      const height = header.getBoundingClientRect().height;
      const frame = document.querySelector<HTMLIFrameElement>('iframe[title="Embedded Content"]');
      const paragraph = frame?.contentDocument?.querySelector('p');
      if (!frame || !paragraph) throw new Error('The reader prose was not ready for top-settling geometry checks.');

      const paintedVisibleHeight = () => Math.min(
        height,
        Math.max(0, header.getBoundingClientRect().bottom - scroller.getBoundingClientRect().top)
      );
      const expectTopGeometryMatchesPaint = () => {
        const paintedHeight = paintedVisibleHeight();
        const spacer = document.querySelector<HTMLElement>('[data-reader-header-spacer="true"]');
        const spacerHeight = Number.parseFloat(spacer?.style.height ?? '0');
        expect(scroller.scrollTop).toBe(0);
        expect(spacerHeight).toBeCloseTo(paintedHeight, 0);
        expect(frame.getBoundingClientRect().top - scroller.getBoundingClientRect().top).toBeCloseTo(spacerHeight, 0);
        const proseTop = frame.getBoundingClientRect().top + paragraph.getBoundingClientRect().top;
        expect(proseTop).toBeGreaterThanOrEqual(scroller.getBoundingClientRect().top + paintedHeight - 1);
        return paintedHeight;
      };

      // Start a partial hidden state at the actual top. The flow spacer must
      // match the header's current paint, not the endpoint target published for
      // the upcoming CSS settle.
      scroller.scrollTop = height * 0.75;
      fireEvent.scroll(scroller);
      await expectHeaderHiddenAmount(height * 0.75 - 1, height * 0.75 + 1);
      await waitFor(() => expectTopGeometryMatchesPaint());
      expectTopGeometryMatchesPaint();
      fireEvent(scroller, new Event('scrollend'));
      await waitFor(() => expect(header.dataset.readerSettling).toBe('true'));

      let priorPaint = expectTopGeometryMatchesPaint();
      expect(priorPaint).toBeGreaterThan(0);
      expect(priorPaint).toBeLessThan(height);
      for (let frameIndex = 0; frameIndex < 4; frameIndex += 1) {
        await nextAnimationFrame();
        const currentPaint = expectTopGeometryMatchesPaint();
        expect(currentPaint).toBeLessThanOrEqual(priorPaint + 1);
        priorPaint = currentPaint;
      }
      await waitFor(() => {
        expect(header.dataset.readerSettling).toBe('false');
        expect(getComputedStyle(header).visibility).toBe('hidden');
      });
      expectTopGeometryMatchesPaint();

      // A fresh qualifying boundary gesture reveals from the exact clamped top.
      // Its visible endpoint settles in the opposite direction; sample actual
      // header paint and prose geometry throughout that transition too.
      const start = touch(scroller, 180, 260);
      fireEvent.touchStart(scroller, { touches: [start], changedTouches: [start] });
      const recoveryDistance = 60 + height * 0.75;
      const recovery = touch(scroller, 180, 260 + recoveryDistance);
      const recoveryEvent = moveCancelableTouch(scroller, recovery);
      expect(recoveryEvent.defaultPrevented).toBe(true);
      await expectHeaderHiddenAmount(height * 0.25 - 1, height * 0.25 + 1);
      await waitFor(() => expectTopGeometryMatchesPaint());
      fireEvent.touchEnd(scroller, { touches: [], changedTouches: [recovery] });
      await waitFor(() => expect(header.dataset.readerSettling).toBe('true'));

      priorPaint = expectTopGeometryMatchesPaint();
      expect(priorPaint).toBeGreaterThan(height * 0.5);
      expect(priorPaint).toBeLessThan(height);
      for (let frameIndex = 0; frameIndex < 4; frameIndex += 1) {
        await nextAnimationFrame();
        const currentPaint = expectTopGeometryMatchesPaint();
        expect(currentPaint).toBeGreaterThanOrEqual(priorPaint - 1);
        priorPaint = currentPaint;
      }
      await waitFor(() => {
        expect(header.dataset.readerSettling).toBe('false');
        expect(header.dataset.readerControlOpen).toBe('true');
      });
      expectTopGeometryMatchesPaint();
      expect(Number.parseFloat(document.querySelector<HTMLElement>('[data-reader-header-spacer="true"]')?.style.height ?? '0'))
        .toBeCloseTo(height, 0);
    } finally {
      await cleanup();
    }
  },
};

export const ReturningToTopRestoresReaderSpacingContinuously: Story = {
  tags: ['mobile-reader-g1', 'header-feedback-regression'],
  play: async () => {
    const cleanup = await prepareReaderMode();
    try {
      const scroller = getScroller();
      const header = getControl('header');
      const height = header.getBoundingClientRect().height;

      await scrollTo(700);
      await expectControls(false, false, 'The hidden reader has no return spacer at depth');
      expect(document.querySelector('[data-reader-header-spacer="true"]')).toBeNull();

      // Reveal at depth, then approach the content top in small real scroller
      // updates. The spacer should grow with the visible header at depth while
      // offset compensation preserves prose geometry, then remain stable during
      // the return so it cannot add a second copy of the input movement.
      scroller.scrollTop -= 60 + height * 1.25;
      fireEvent.scroll(scroller);
      await expectControls(true, false, 'A qualifying deep correction reveals only the header');
      expect(scroller.scrollTop).toBeGreaterThan(height * 2);
      const deepSpacer = document.querySelector<HTMLElement>('[data-reader-header-spacer="true"]');
      expect(Number.parseFloat(deepSpacer?.style.height ?? '0')).toBeCloseTo(height, 0);

      const frame = document.querySelector<HTMLIFrameElement>('iframe[title="Embedded Content"]');
      const paragraph = frame?.contentDocument?.querySelector('p');
      if (!frame || !paragraph) throw new Error('The reader prose was not ready for top-spacing geometry checks.');

      while (scroller.scrollTop > height + 12) {
        const previousTop = scroller.scrollTop;
        const previousFrameTop = frame.getBoundingClientRect().top;
        scroller.scrollTop = Math.max(height + 12, scroller.scrollTop - 40);
        fireEvent.scroll(scroller);
        await nextAnimationFrame();
        const topDelta = previousTop - scroller.scrollTop;
        expect(frame.getBoundingClientRect().top - previousFrameTop).toBeCloseTo(topDelta, 0);
      }

      let previousSpacer = Number.parseFloat(
        document.querySelector<HTMLElement>('[data-reader-header-spacer="true"]')?.style.height ?? '0'
      );
      let previousFrameTop = frame.getBoundingClientRect().top;
      while (scroller.scrollTop > 0) {
        const previousTop = scroller.scrollTop;
        scroller.scrollTop = Math.max(0, previousTop - 8);
        fireEvent.scroll(scroller);
        await nextAnimationFrame();

        const spacer = Number.parseFloat(
          document.querySelector<HTMLElement>('[data-reader-header-spacer="true"]')?.style.height ?? '0'
        );
        const frameTop = frame.getBoundingClientRect().top;
        expect(spacer - previousSpacer).toBeLessThanOrEqual(9);
        expect(frameTop - previousFrameTop).toBeCloseTo(previousTop - scroller.scrollTop, 0);
        previousSpacer = spacer;
        previousFrameTop = frameTop;
      }

      const spacer = document.querySelector<HTMLElement>('[data-reader-header-spacer="true"]');
      expect(scroller.scrollTop).toBe(0);
      expect(Number.parseFloat(spacer?.style.height ?? '0')).toBeCloseTo(height, 0);
      const visibleProseTop = frame.getBoundingClientRect().top + paragraph.getBoundingClientRect().top;
      expect(visibleProseTop).toBeGreaterThanOrEqual(scroller.getBoundingClientRect().top + height - 1);
      await expectControls(true, false, 'The visible header and first prose are both available at the reader top');
    } finally {
      await cleanup();
    }
  },
};

export const ImmediateReversalAfterSpacerCompensationCountsAsUserInput: Story = {
  tags: ['mobile-reader-g1'],
  play: async () => {
    const cleanup = await prepareReaderMode();
    try {
      const scroller = getScroller();
      const headerHeight = getControl('header').getBoundingClientRect().height;
      // Inspect the reversal during one continuous contact. Standalone
      // scrollTop assignments can emit scrollend before the paint assertion.
      const contact = touch(scroller, 180, 400);
      fireEvent.touchStart(scroller, { touches: [contact], changedTouches: [contact] });
      scroller.scrollTop = headerHeight + 160;
      fireEvent.scroll(scroller);

      // The visible-start spacer is removed with a matching offset, leaving the
      // content at the same visual position. Reproduce an immediate 70px reversal
      // coalesced with the queued compensation event.
      await waitFor(() => expect(scroller.scrollTop).toBe(160));
      await expectHeaderHiddenAmount(headerHeight - 1, headerHeight + 1);
      // Model the pending compensation event explicitly: native event delivery
      // may already have consumed its target while the React layout commits.
      scroller.dataset.readerHeaderAdjustTo = '160';
      scroller.scrollTop = 90;
      fireEvent.scroll(scroller);

      await expectHeaderHiddenAmount(headerHeight - 11, headerHeight - 9);
      await expectControls(false, false, 'The coalesced 70px reversal contributes only its 10px qualified excess');
      expect(scroller.dataset.readerHeaderAdjustTo).toBeUndefined();
      fireEvent.touchEnd(scroller, { touches: [], changedTouches: [contact] });
      await expectHeaderHiddenAmount(headerHeight - 1, headerHeight + 1, 'After release the small reveal settles hidden');
    } finally {
      await cleanup();
    }
  },
};

export const UpwardQualificationRequiresDistanceAndWorksAtAnyDepth: Story = {
  tags: ['mobile-reader-g1'],
  play: async () => {
    const cleanup = await prepareReaderMode();
    try {
      await enterReaderModeNaturally();
      let scroller = getScroller();
      await scrollTo(700);
      await expectControls(false, false, 'At a deep reading position before upward recovery');

      scroller = getScroller();
      scroller.scrollTop -= 45;
      fireEvent.scroll(scroller);
      await expectControls(false, false, 'A short upward movement does not paint any header');
      await new Promise((resolve) => window.setTimeout(resolve, 260));
      await expectHeaderHiddenAmount(getControl('header').getBoundingClientRect().height - 1);

      scroller.scrollTop += 20;
      fireEvent.scroll(scroller);
      scroller.scrollTop -= 50;
      fireEvent.scroll(scroller);
      await expectControls(false, false, 'A downward reversal clears the unqualified upward run');
      await new Promise((resolve) => window.setTimeout(resolve, 260));

      scroller.scrollTop -= 180;
      fireEvent.scroll(scroller);
      await expectHeaderHiddenAmount(0, 1);
      await expectControls(true, false, 'A sufficiently long upward movement reveals from deep content');

      scroller.scrollTop = 800;
      fireEvent.scroll(scroller);
      await expectControls(false, false, 'Downward travel hides again before a second-depth check');
      scroller.scrollTop -= 180;
      fireEvent.scroll(scroller);
      await expectHeaderHiddenAmount(0, 1);
      await expectControls(true, false, 'A second deep position also recovers without an origin gesture');
    } finally {
      await cleanup();
    }
  },
};

export const QualifiedUpwardMomentumReachesTheVisibleTieEndpoint: Story = {
  tags: ['mobile-reader-g1', 'header-feedback-regression'],
  play: async () => {
    const cleanup = await prepareReaderMode();
    let disposeModeledRun = () => {};
    try {
      await enterReaderModeNaturally();
      const scroller = await scrollTo(800);
      const headerHeight = getControl('header').getBoundingClientRect().height;
      const gestureStartTop = scroller.scrollTop;
      const modeledRun = modelOneMomentumRun(scroller);
      disposeModeledRun = modeledRun.dispose;
      const contactDistance = 60 + headerHeight * 0.25;
      const start = touch(scroller, 180, 260);
      fireEvent.touchStart(scroller, { touches: [start], changedTouches: [start] });
      scroller.scrollTop = gestureStartTop - contactDistance;
      // Capture actual reader travel before the ensuing painted-spacer commit
      // compensates scrollTop. Layout compensation is not contact distance.
      const actualContactDistance = gestureStartTop - scroller.scrollTop;
      fireEvent.scroll(scroller);
      expect(actualContactDistance).toBeGreaterThan(60);
      expect(actualContactDistance).toBeLessThan(60 + headerHeight * 0.5);
      const moved = touch(scroller, 180, 260 + actualContactDistance);
      fireEvent.touchMove(scroller, { touches: [moved], changedTouches: [moved] });
      await expectHeaderHiddenAmount(headerHeight * 0.75 - 1, headerHeight * 0.75 + 1);
      fireEvent.touchEnd(scroller, { touches: [], changedTouches: [moved] });
      const releasedInput = JSON.parse(getControl('header').dataset.readerHeaderInput ?? '{}');
      expect(releasedInput.active).toBe(false);
      expect(releasedInput.upward).toBe(actualContactDistance);
      expect(getControl('header').dataset.readerSettling).toBe('false');

      // Continue the SAME qualified run from the current compensated baseline.
      // An absolute target based on gestureStartTop would replay the spacer's
      // growth as extra upward travel. Derive the remaining distance from actual
      // contact travel so rounding cannot silently move the intended midpoint.
      const momentumStartTop = scroller.scrollTop;
      const remainingMomentumDistance = 60 + headerHeight * 0.5 - actualContactDistance;
      expect(remainingMomentumDistance).toBeGreaterThan(0);
      scroller.scrollTop = momentumStartTop - remainingMomentumDistance;
      const actualMomentumDistance = momentumStartTop - scroller.scrollTop;
      const actualRunDistance = actualContactDistance + actualMomentumDistance;
      expect(actualRunDistance).toBeCloseTo(60 + headerHeight * 0.5, 6);
      fireEvent.scroll(scroller);
      await expectHeaderHiddenAmount(headerHeight * 0.5 - 1, headerHeight * 0.5 + 1, 'One modeled momentum run at the actual upward midpoint');
      expect(JSON.parse(getControl('header').dataset.readerHeaderInput ?? '{}').upward).toBe(actualRunDistance);
      expect(getControl('header').dataset.readerSettling).toBe('false');
      const beforeCompletion = getControl('header').dataset.readerHeaderInput;
      modeledRun.finish();
      await expectControls(true, false,
        `Upward midpoint completion: actualTravel=${actualRunDistance}, height=${headerHeight}, input=${beforeCompletion}`);
      await expectHeaderHiddenAmount(0, 1);
    } finally {
      disposeModeledRun();
      await cleanup();
    }
  },
};

export const SeparateShortTouchContactsDoNotAggregateQualification: Story = {
  tags: ['mobile-reader-g1'],
  play: async () => {
    const cleanup = await prepareReaderMode();
    try {
      await enterReaderModeNaturally();
      const scroller = await scrollTo(800);
      const headerHeight = getControl('header').getBoundingClientRect().height;
      const first = touch(scroller, 180, 260, 7);
      const firstEnd = touch(scroller, 180, 300, 7);
      fireEvent.touchStart(scroller, { touches: [first], changedTouches: [first] });
      scroller.scrollTop -= 40;
      fireEvent.scroll(scroller);
      fireEvent.touchMove(scroller, { touches: [firstEnd], changedTouches: [firstEnd] });
      fireEvent.touchEnd(scroller, { touches: [], changedTouches: [firstEnd] });
      // No inactivity wait: a new contact itself must discard the first run.
      const second = touch(scroller, 180, 260, 8);
      const secondEnd = touch(scroller, 180, 300, 8);
      fireEvent.touchStart(scroller, { touches: [second], changedTouches: [second] });
      scroller.scrollTop -= 40;
      fireEvent.scroll(scroller);
      const move = new TouchEvent('touchmove', {
        touches: [secondEnd], changedTouches: [secondEnd], bubbles: true, cancelable: true,
      });
      fireEvent(scroller, move);
      expect(move.defaultPrevented).toBe(false);
      await nextAnimationFrame();
      await nextAnimationFrame();
      await expectHeaderHiddenAmount(headerHeight - 1, headerHeight + 1);
      await expectControls(false, false, 'Two separate 40px contacts do not create an 80px run');
      fireEvent.touchEnd(scroller, { touches: [], changedTouches: [secondEnd] });
      await new Promise((resolve) => window.setTimeout(resolve, 260));
      await expectHeaderHiddenAmount(headerHeight - 1, headerHeight + 1);
    } finally {
      await cleanup();
    }
  },
};

export const KeyboardFocusTransfersBeforeHybridReadingHidesHeader: Story = {
  tags: ['mobile-reader-g1'],
  play: async () => {
    const cleanup = await prepareReaderMode();
    try {
      const header = getControl('header');
      const button = within(document.body).getByRole('button', { name: 'Toggle chapter navigator' });
      fireEvent.keyDown(document, { key: 'Tab' });
      button.focus();
      expect(document.activeElement).toBe(button);
      const scroller = getScroller();
      const contact = touch(scroller, 180, 400);
      fireEvent.pointerDown(scroller, { pointerType: 'touch' });
      fireEvent.touchStart(scroller, { touches: [contact], changedTouches: [contact] });
      scroller.scrollTop = 260;
      fireEvent.scroll(scroller);
      await expectControls(false, false);
      expect(document.activeElement).toBe(scroller);
      expect(header.contains(document.activeElement)).toBe(false);
      expect(header.inert).toBe(true);
      fireEvent.touchEnd(scroller, { touches: [], changedTouches: [contact] });
      await scrollTo(scroller.scrollTop + 200);
      scroller.scrollTop -= 180;
      fireEvent.scroll(scroller);
      await expectControls(true, false);
      expect(header.inert).toBe(false);
      expect(document.activeElement).toBe(scroller);
    } finally {
      await cleanup();
    }
  },
};

export const DiagonalUpwardTravelKeepsItsScrollQualification: Story = {
  tags: ['mobile-reader-g1'],
  play: async () => {
    const cleanup = await prepareReaderMode();
    try {
      await enterReaderModeNaturally();
      const scroller = await scrollTo(800);
      await expectControls(false, false);

      const headerHeight = getControl('header').getBoundingClientRect().height;
      let moved = touch(scroller, 180, 260);
      fireEvent.touchStart(scroller, { touches: [moved], changedTouches: [moved] });

      for (let index = 1; index <= 15; index += 1) {
        scroller.scrollTop -= 5;
        fireEvent.scroll(scroller);
        moved = touch(scroller, 180 + index, 260 + index * 5);
        fireEvent.touchMove(scroller, { touches: [moved], changedTouches: [moved] });
      }
      await expectHeaderHiddenAmount(1, headerHeight - 1);
      await expectControls(false, false, 'Small diagonal touch jitter preserves upward scroll qualification');

      for (let index = 16; index <= 30; index += 1) {
        scroller.scrollTop -= 5;
        fireEvent.scroll(scroller);
        moved = touch(scroller, 180 + index, 260 + index * 5);
        fireEvent.touchMove(scroller, { touches: [moved], changedTouches: [moved] });
      }
      fireEvent.touchEnd(scroller, { touches: [], changedTouches: [moved] });
      await expectHeaderHiddenAmount(0, 1);
      await expectControls(true, false, 'Sufficient diagonal upward travel reveals while the navigator stays closed');
    } finally {
      await cleanup();
    }
  },
};

export const TopBoundaryContinuesAndFreshGesturesRecover: Story = {
  tags: ['mobile-reader-g1', 'header-feedback-regression'],
  play: async ({ step }) => {
    const cleanup = await prepareReaderMode();
    try {
      await enterReaderModeNaturally();
      const scroller = getScroller();
      await scrollTo(220);
      await expectControls(false, false);
      // Complete this setup correction before the separate short runs below.
      await new Promise((resolve) => window.setTimeout(resolve, 230));
      await expectHeaderHiddenAmount(getControl('header').getBoundingClientRect().height - 1);

      await step('Separate insufficient upward gestures reach the top without showing the header', async () => {
        while (scroller.scrollTop > 0) {
          const nextTop = Math.max(0, scroller.scrollTop - 40);
          scroller.scrollTop = nextTop;
          fireEvent.scroll(scroller);
          await new Promise((resolve) => window.setTimeout(resolve, 230));
          await expectControls(false, false);
        }
        expect(scroller.scrollTop).toBe(0);
        expect(document.querySelector('[data-reader-header-spacer="true"]')).toBeNull();
        await expectHeaderHiddenAmount(getControl('header').getBoundingClientRect().height - 1);
        const frame = document.querySelector<HTMLIFrameElement>('iframe[title="Embedded Content"]');
        expect(frame?.isConnected).toBe(true);
        expect(Math.abs(frame!.getBoundingClientRect().top - scroller.getBoundingClientRect().top)).toBeLessThanOrEqual(1);
      });

      await step('A slow sub-threshold run and a new sub-threshold run remain hidden after waiting', async () => {
        const start = touch(scroller, 180, 260);
        const halfway = touch(scroller, 180, 285);
        fireEvent.touchStart(scroller, { touches: [start], changedTouches: [start] });
        fireEvent.touchMove(scroller, { touches: [halfway], changedTouches: [halfway] });
        await new Promise((resolve) => window.setTimeout(resolve, 230));
        const end = touch(scroller, 180, 290);
        fireEvent.touchMove(scroller, { touches: [end], changedTouches: [end] });
        fireEvent.touchEnd(scroller, { touches: [], changedTouches: [end] });
        await new Promise((resolve) => window.setTimeout(resolve, 230));
        await expectControls(false, false);

        await dispatchTouchGesture(getScroller(), { x: 180, y: 260 }, { x: 180, y: 300 });
        await expectControls(false, false, 'A fresh upward run also remains hidden below threshold');
      });

      await step('A continuous boundary drag and a new gesture from the top can each reveal', async () => {
        scroller.scrollTop = 30;
        fireEvent.scroll(scroller);
        await new Promise((resolve) => window.setTimeout(resolve, 230));
        const start = touch(scroller, 180, 260);
        const beforeTop = touch(scroller, 180, 290);
        fireEvent.touchStart(scroller, { touches: [start], changedTouches: [start] });
        const crossingEvent = moveCancelableTouch(scroller, beforeTop);
        expect(crossingEvent.defaultPrevented).toBe(true);
        await waitFor(() => expect(scroller.scrollTop).toBe(0));
        await nextAnimationFrame();
        await nextAnimationFrame();
        // The narrowly owned gesture reaches the actual top through the product
        // scroller, without a second synthetic content-pan update from the test.
        const firstPastTop = touch(scroller, 180, 330);
        fireEvent.touchMove(scroller, { touches: [firstPastTop], changedTouches: [firstPastTop] });
        const headerHeight = getControl('header').getBoundingClientRect().height;
        await expectHeaderHiddenAmount(headerHeight - 11, headerHeight - 9);
        const pastTop = touch(scroller, 180, 420);
        fireEvent.touchMove(scroller, { touches: [pastTop], changedTouches: [pastTop] });
        fireEvent.touchEnd(scroller, { touches: [], changedTouches: [pastTop] });
        await expectControls(true, false, 'Continued upward effort reveals after scroll position clamps at the top');

        await scrollTo(180);
        await expectControls(false, false);
        // Reach the logical top using separate short corrections, leaving the
        // header hidden; the next contact begins at the top boundary itself.
        while (scroller.scrollTop > 0) {
          scroller.scrollTop = Math.max(0, scroller.scrollTop - 35);
          fireEvent.scroll(scroller);
          await new Promise((resolve) => window.setTimeout(resolve, 230));
        }
        const iframe = document.querySelector<HTMLIFrameElement>('iframe[title="Embedded Content"]');
        const iframeBody = iframe?.contentDocument?.body;
        if (!iframe || !iframeBody) throw new Error('The reader iframe was not ready for a top-boundary gesture.');
        const frameBounds = iframe.getBoundingClientRect();
        const localStart = { x: 180 - frameBounds.left, y: 250 - frameBounds.top };
        await dispatchTouchGesture(iframeBody, localStart, { x: localStart.x, y: localStart.y + 180 });
        await expectControls(true, false, 'A fresh sufficient gesture beginning at the top recovers the header');
      });
    } finally {
      await cleanup();
    }
  },
};

export const LeftSideReaderOriginRecoversHeaderWithoutOpeningNavigator: Story = {
  tags: ['mobile-reader-g1'],
  play: async () => {
    const cleanup = await prepareReaderMode();
    try {
      await enterReaderModeNaturally();
      const scroller = getScroller();
      while (scroller.scrollTop > 0) {
        scroller.scrollTop = Math.max(0, scroller.scrollTop - 40);
        fireEvent.scroll(scroller);
        await new Promise((resolve) => window.setTimeout(resolve, 230));
        await expectControls(false, false);
      }
      scroller.scrollTop = 40;
      fireEvent.scroll(scroller);
      const frame = document.querySelector<HTMLIFrameElement>('iframe[title="Embedded Content"]');
      const body = frame?.contentDocument?.body;
      if (!frame || !body) throw new Error('The left-side reader gesture requires the loaded chapter frame.');
      const at = (x: number, travel: number) => {
        const bounds = frame.getBoundingClientRect();
        return touch(body, x - bounds.left, 260 + travel - bounds.top);
      };
      const start = at(30, 0);
      fireEvent.touchStart(body, { touches: [start], changedTouches: [start] });
      expect(moveCancelableTouch(body, at(30, 35)).defaultPrevented).toBe(true);
      await waitFor(() => expect(scroller.scrollTop).toBe(5));
      expect(moveCancelableTouch(body, at(30, 55)).defaultPrevented).toBe(true);
      await waitFor(() => expect(scroller.scrollTop).toBe(0));
      expect(document.querySelector('[data-reader-header-spacer="true"]')).toBeNull();
      await expectHeaderHiddenAmount(getControl('header').getBoundingClientRect().height - 1);
      const height = getControl('header').getBoundingClientRect().height;
      // Drift while still below qualification, with navigator observation active.
      // Vertical first intent must not turn into navigator reveal after drift.
      expect(moveCancelableTouch(body, at(200, 55)).defaultPrevented).toBe(true);
      await nextAnimationFrame();
      await nextAnimationFrame();
      await expectControls(false, false);
      expect(moveCancelableTouch(body, at(200, 80)).defaultPrevented).toBe(true);
      await expectHeaderHiddenAmount(height - 21, height - 19);
      const release = at(200, 60 + height * 0.75);
      expect(moveCancelableTouch(body, release).defaultPrevented).toBe(true);
      await expectHeaderHiddenAmount(height * 0.25 - 1, height * 0.25 + 1);
      fireEvent.touchEnd(body, { touches: [], changedTouches: [release] });
      await expectControls(true, false, 'Left-side vertical recovery has no designated horizontal screen origin');
    } finally {
      await cleanup();
    }
  },
};

export const OwnedBoundaryRecoveryCountsTravelOnceInTheActualReaderFrame: Story = {
  tags: ['mobile-reader-g1'],
  play: async () => {
    const cleanup = await prepareReaderMode();
    try {
      await enterReaderModeNaturally();
      const scroller = getScroller();
      while (scroller.scrollTop > 0) {
        scroller.scrollTop = Math.max(0, scroller.scrollTop - 40);
        fireEvent.scroll(scroller);
        await new Promise((resolve) => window.setTimeout(resolve, 230));
        await expectControls(false, false);
      }
      scroller.scrollTop = 40;
      fireEvent.scroll(scroller);
      await expectHeaderHiddenAmount(getControl('header').getBoundingClientRect().height - 1);
      const frame = document.querySelector<HTMLIFrameElement>('iframe[title="Embedded Content"]');
      if (!frame?.contentDocument?.body) throw new Error('The actual reader frame is not ready.');
      const frameTop = frame.getBoundingClientRect().top;
      const paragraph = Array.from(frame.contentDocument.querySelectorAll('p')).find((element) => {
        const bounds = element.getBoundingClientRect();
        return bounds.top + frameTop <= 260 && bounds.bottom + frameTop >= 260;
      });
      if (!paragraph) throw new Error('There is no actual reader paragraph at the boundary gesture origin.');
      const contactAt = (travel: number) => {
        const bounds = frame.getBoundingClientRect();
        return touch(paragraph, 180 - bounds.left, 260 + travel - bounds.top);
      };
      const start = contactAt(0);
      fireEvent.touchStart(paragraph, { touches: [start], changedTouches: [start] });
      const first = moveCancelableTouch(paragraph, contactAt(35));
      expect(first.defaultPrevented).toBe(true);
      await waitFor(() => expect(scroller.scrollTop).toBe(5));
      await nextAnimationFrame();
      await nextAnimationFrame();
      await expectHeaderHiddenAmount(getControl('header').getBoundingClientRect().height - 1);
      expect(moveCancelableTouch(paragraph, contactAt(55)).defaultPrevented).toBe(true);
      await waitFor(() => expect(scroller.scrollTop).toBe(0));
      await nextAnimationFrame();
      await nextAnimationFrame();
      expect(document.querySelector('[data-reader-header-spacer="true"]')).toBeNull();
      expect(Math.abs(frame.getBoundingClientRect().top - scroller.getBoundingClientRect().top)).toBeLessThanOrEqual(1);
      await expectHeaderHiddenAmount(getControl('header').getBoundingClientRect().height - 1);
      expect(moveCancelableTouch(paragraph, contactAt(80)).defaultPrevented).toBe(true);
      const height = getControl('header').getBoundingClientRect().height;
      await expectHeaderHiddenAmount(height - 21, height - 19);
      expect(scroller.scrollTop).toBe(0);
      // Native queued scroll events must not charge the same 40px content twice.
      await nextAnimationFrame();
      await nextAnimationFrame();
      await expectHeaderHiddenAmount(height - 21, height - 19);
      const releaseDistance = 60 + height * 0.75;
      const release = contactAt(releaseDistance);
      expect(moveCancelableTouch(paragraph, release).defaultPrevented).toBe(true);
      await expectHeaderHiddenAmount(height * 0.25 - 1, height * 0.25 + 1);
      fireEvent.touchEnd(paragraph, { touches: [], changedTouches: [release] });
      await expectControls(true, false);
      await expectHeaderHiddenAmount(0, 1);
    } finally {
      await cleanup();
    }
  },
};

export const OwnedFrameReversalAndSpacerCompensationShareOneBaseline: Story = {
  tags: ['mobile-reader-g1', 'header-feedback-regression'],
  play: async () => {
    const cleanup = await prepareReaderMode();
    try {
      await enterReaderModeNaturally();
      const scroller = getScroller();
      while (scroller.scrollTop > 0) {
        scroller.scrollTop = Math.max(0, scroller.scrollTop - 40);
        fireEvent.scroll(scroller);
        await new Promise((resolve) => window.setTimeout(resolve, 230));
        await expectControls(false, false);
      }
      const frame = document.querySelector<HTMLIFrameElement>('iframe[title="Embedded Content"]');
      const frameBounds = frame?.getBoundingClientRect();
      const scrollerBounds = scroller.getBoundingClientRect();
      const paragraph = Array.from(frame?.contentDocument?.querySelectorAll('p') ?? []).find((element) => {
        const bounds = element.getBoundingClientRect();
        const paragraphTop = bounds.top + (frameBounds?.top ?? 0);
        const paragraphBottom = bounds.bottom + (frameBounds?.top ?? 0);
        return paragraphBottom > scrollerBounds.top && paragraphTop < scrollerBounds.bottom;
      });
      if (!frame || !frameBounds || !paragraph) throw new Error('Owned reversal requires visible actual reader prose.');
      const paragraphBounds = paragraph.getBoundingClientRect();
      const contactX = frameBounds.left + paragraphBounds.left + Math.min(paragraphBounds.width / 2, 20);
      const paragraphTop = frameBounds.top + paragraphBounds.top;
      const paragraphBottom = frameBounds.top + paragraphBounds.bottom;
      const contactY = (Math.max(paragraphTop, scrollerBounds.top) + Math.min(paragraphBottom, scrollerBounds.bottom)) / 2;
      const height = getControl('header').getBoundingClientRect().height;
      const contactAt = (travel: number) => {
        // Keep the finger in root CSS-pixel coordinates while the painted
        // spacer moves the embedded document underneath it. The hook adds the
        // CURRENT frame offset to synthetic client coordinates on every move.
        const currentFrameBounds = frame.getBoundingClientRect();
        return touch(paragraph, contactX - currentFrameBounds.left, contactY + travel - currentFrameBounds.top);
      };
      const start = contactAt(0);
      fireEvent.touchStart(paragraph, { touches: [start], changedTouches: [start] });
      expect(moveCancelableTouch(paragraph, contactAt(60)).defaultPrevented).toBe(true);
      await expectHeaderHiddenAmount(height - 1, height + 1);
      expect(document.querySelector('[data-reader-header-spacer="true"]')).toBeNull();
      expect(moveCancelableTouch(paragraph, contactAt(80)).defaultPrevented).toBe(true);
      await expectHeaderHiddenAmount(height - 21, height - 19);
      await waitFor(() => {
        expect(scroller.scrollTop).toBe(0);
        expect(frame.getBoundingClientRect().top - scroller.getBoundingClientRect().top).toBeCloseTo(20, 0);
      });

      // The owned contact writes top=5, then the shrinking painted spacer
      // compensates it back to zero. Native delivery may coalesce both writes.
      expect(moveCancelableTouch(paragraph, contactAt(75)).defaultPrevented).toBe(true);
      expect(JSON.parse(getControl('header').dataset.readerHeaderInput ?? '{}').inputDy).toBeCloseTo(-5, 6);
      await expectHeaderHiddenAmount(height - 16, height - 14);
      await waitFor(() => expect(scroller.scrollTop).toBe(0));
      fireEvent.scroll(scroller);
      await nextAnimationFrame();
      await expectHeaderHiddenAmount(height - 16, height - 14);
      expect(scroller.dataset.readerHeaderAdjustTo).toBeUndefined();
      expect(JSON.parse(getControl('header').dataset.readerHeaderInput ?? '{}').upward).toBe(0);
      expect(frame.getBoundingClientRect().top - scroller.getBoundingClientRect().top).toBeCloseTo(15, 0);

      // A genuine later/coalesced delta must NOT be discarded with the duplicate.
      scroller.scrollTop = 3;
      fireEvent.scroll(scroller);
      await expectHeaderHiddenAmount(height - 13, height - 11);
      await waitFor(() => expect(scroller.scrollTop).toBe(0));
      fireEvent.scroll(scroller);
      await expectHeaderHiddenAmount(height - 13, height - 11);
      expect(moveCancelableTouch(paragraph, contactAt(135)).defaultPrevented).toBe(true);
      expect(JSON.parse(getControl('header').dataset.readerHeaderInput ?? '{}').inputDy).toBeCloseTo(60, 6);
      await expectHeaderHiddenAmount(height - 13, height - 11);
      expect(JSON.parse(getControl('header').dataset.readerHeaderInput ?? '{}').upward).toBe(60);
      expect(moveCancelableTouch(paragraph, contactAt(139)).defaultPrevented).toBe(true);
      expect(JSON.parse(getControl('header').dataset.readerHeaderInput ?? '{}').inputDy).toBeCloseTo(4, 6);
      await expectHeaderHiddenAmount(height - 17, height - 15);
      expect(frame.getBoundingClientRect().top - scroller.getBoundingClientRect().top).toBeCloseTo(16, 0);
      fireEvent.touchCancel(paragraph, { touches: [], changedTouches: [contactAt(139)] });
      await expectHeaderHiddenAmount(height - 1, height + 1);
      await waitFor(() => {
        expect(scroller.scrollTop).toBe(0);
        expect(document.querySelector('[data-reader-header-spacer="true"]')).toBeNull();
        expect(frame.getBoundingClientRect().top - scroller.getBoundingClientRect().top).toBeCloseTo(0, 0);
      });
      await expectControls(false, false, 'Cancel rolls back only the owned boundary reveal and leaves no spacer gap');
    } finally {
      await cleanup();
    }
  },
};

export const BoundaryArbitrationLeavesOrdinaryAndUnrelatedGesturesNative: Story = {
  tags: ['mobile-reader-g1'],
  play: async () => {
    const cleanup = await prepareReaderMode();
    try {
      const scroller = getScroller();
      const visibleStart = touch(scroller, 180, 260);
      const visibleMove = touch(scroller, 180, 295);
      fireEvent.touchStart(scroller, { touches: [visibleStart], changedTouches: [visibleStart] });
      expect(moveCancelableTouch(scroller, visibleMove).defaultPrevented).toBe(false);
      fireEvent.touchEnd(scroller, { touches: [], changedTouches: [visibleMove] });
      await enterReaderModeNaturally();
      await scrollTo(800);
      const deepStart = touch(scroller, 180, 260);
      const deepMove = touch(scroller, 180, 340);
      fireEvent.touchStart(scroller, { touches: [deepStart], changedTouches: [deepStart] });
      expect(moveCancelableTouch(scroller, deepMove).defaultPrevented).toBe(false);
      // Only this unowned contact is modeled with a separate native scroll delta.
      scroller.scrollTop -= 80;
      fireEvent.scroll(scroller);
      const height = getControl('header').getBoundingClientRect().height;
      await expectHeaderHiddenAmount(height - 21, height - 19);
      fireEvent.touchEnd(scroller, { touches: [], changedTouches: [deepMove] });
      await scrollTo(900); // Downward reversal hides and clears the previous run.
      while (scroller.scrollTop > 0) {
        scroller.scrollTop = Math.max(0, scroller.scrollTop - 40);
        fireEvent.scroll(scroller);
        await new Promise((resolve) => window.setTimeout(resolve, 230));
        await expectControls(false, false);
      }
      const downStart = touch(scroller, 180, 300);
      const downMove = touch(scroller, 180, 265);
      fireEvent.touchStart(scroller, { touches: [downStart], changedTouches: [downStart] });
      expect(moveCancelableTouch(scroller, downMove).defaultPrevented).toBe(false);
      expect(scroller.scrollTop).toBe(0); // The observer did not substitute native panning.
      scroller.scrollTop = 35;
      fireEvent.scroll(scroller);
      fireEvent.touchEnd(scroller, { touches: [], changedTouches: [downMove] });
      const horizontalStart = touch(scroller, 180, 260);
      const horizontalMove = touch(scroller, 280, 260);
      fireEvent.touchStart(scroller, { touches: [horizontalStart], changedTouches: [horizontalStart] });
      expect(moveCancelableTouch(scroller, horizontalMove).defaultPrevented).toBe(false);
      const laterVertical = touch(scroller, 280, 290);
      expect(moveCancelableTouch(scroller, laterVertical).defaultPrevented).toBe(false);
      fireEvent.touchEnd(scroller, { touches: [], changedTouches: [laterVertical] });
      const surface = document.querySelector<HTMLElement>('[data-reader-reveal-surface="true"]');
      if (!surface) throw new Error('The reader root surface is not rendered.');
      const unrelatedStart = touch(surface, 180, 260);
      const unrelatedMove = touch(surface, 180, 340);
      fireEvent.touchStart(surface, { touches: [unrelatedStart], changedTouches: [unrelatedStart] });
      expect(moveCancelableTouch(surface, unrelatedMove).defaultPrevented).toBe(false);
      fireEvent.touchEnd(surface, { touches: [], changedTouches: [unrelatedMove] });
      await expectHeaderHiddenAmount(height - 1, height + 1);
      await expectControls(false, false);
    } finally {
      await cleanup();
    }
  },
};

export const OwnedBoundaryCancellationAndReversalLeaveNoScrollLock: Story = {
  tags: ['mobile-reader-g1'],
  play: async () => {
    const cleanup = await prepareReaderMode();
    try {
      await enterReaderModeNaturally();
      const scroller = getScroller();
      while (scroller.scrollTop > 0) {
        scroller.scrollTop = Math.max(0, scroller.scrollTop - 40);
        fireEvent.scroll(scroller);
        await new Promise((resolve) => window.setTimeout(resolve, 230));
      }
      const start = touch(scroller, 180, 260);
      const up = touch(scroller, 180, 340);
      fireEvent.touchStart(scroller, { touches: [start], changedTouches: [start] });
      expect(moveCancelableTouch(scroller, up).defaultPrevented).toBe(true);
      const height = getControl('header').getBoundingClientRect().height;
      await expectHeaderHiddenAmount(height - 21, height - 19);
      const reversed = touch(scroller, 180, 320);
      expect(moveCancelableTouch(scroller, reversed).defaultPrevented).toBe(true);
      await expectHeaderHiddenAmount(height - 1, height + 1);
      const shortResume = touch(scroller, 180, 355);
      expect(moveCancelableTouch(scroller, shortResume).defaultPrevented).toBe(true);
      await expectHeaderHiddenAmount(height - 1, height + 1);
      const qualifiedAgain = touch(scroller, 180, 400);
      expect(moveCancelableTouch(scroller, qualifiedAgain).defaultPrevented).toBe(true);
      await expectHeaderHiddenAmount(height - 21, height - 19);
      const secondFinger = touch(scroller, 184, 400, 8);
      fireEvent.touchStart(scroller, { touches: [qualifiedAgain, secondFinger], changedTouches: [secondFinger] });
      await expectHeaderHiddenAmount(height - 1, height + 1);
      fireEvent.touchEnd(scroller, { touches: [], changedTouches: [qualifiedAgain, secondFinger] });
      const freshStart = touch(scroller, 180, 260);
      const freshUp = touch(scroller, 180, 340);
      fireEvent.touchStart(scroller, { touches: [freshStart], changedTouches: [freshStart] });
      expect(moveCancelableTouch(scroller, freshUp).defaultPrevented).toBe(true);
      await expectHeaderHiddenAmount(height - 21, height - 19);
      fireEvent.touchCancel(scroller, { touches: [], changedTouches: [freshUp] });
      await expectHeaderHiddenAmount(height - 1, height + 1);
      expect(document.querySelector('[data-reader-header-spacer="true"]')).toBeNull();
      const nativeStart = touch(scroller, 180, 300);
      const nativeDown = touch(scroller, 180, 265);
      fireEvent.touchStart(scroller, { touches: [nativeStart], changedTouches: [nativeStart] });
      expect(moveCancelableTouch(scroller, nativeDown).defaultPrevented).toBe(false);
      const before = scroller.scrollTop;
      scroller.scrollTop += 35;
      fireEvent.scroll(scroller);
      expect(scroller.scrollTop).toBeGreaterThan(before);
      fireEvent.touchEnd(scroller, { touches: [], changedTouches: [nativeDown] });
      await expectControls(false, false);
    } finally {
      await cleanup();
    }
  },
};

export const DelayedNativeClampRetainsCrossingDistance: Story = {
  tags: ['mobile-reader-g1'],
  play: async () => {
    const cleanup = await prepareReaderMode();
    try {
      await enterReaderModeNaturally();
      const scroller = getScroller();
      while (scroller.scrollTop > 0) {
        scroller.scrollTop = Math.max(0, scroller.scrollTop - 40);
        fireEvent.scroll(scroller);
        await new Promise((resolve) => window.setTimeout(resolve, 230));
        await expectControls(false, false);
      }
      scroller.scrollTop = 30;
      fireEvent.scroll(scroller);
      await new Promise((resolve) => window.setTimeout(resolve, 230));
      const headerHeight = getControl('header').getBoundingClientRect().height;
      const start = touch(scroller, 180, 260);
      const crossing = touch(scroller, 180, 310);
      fireEvent.touchStart(scroller, { touches: [start], changedTouches: [start] });
      // This observation-only branch models a first move that is already
      // uncancelable, so the hook must not claim or duplicate native panning.
      const firstMove = moveCancelableTouch(scroller, crossing, false);
      expect(firstMove.defaultPrevented).toBe(false);
      // Model native clamping after the touch reconciliation frame, not before.
      await nextAnimationFrame();
      await nextAnimationFrame();
      await expectHeaderHiddenAmount(headerHeight - 1);
      scroller.scrollTop = 0;
      fireEvent.scroll(scroller);
      await expectHeaderHiddenAmount(headerHeight - 1);
      expect(document.querySelector('[data-reader-header-spacer="true"]')).toBeNull();
      const continued = touch(scroller, 180, 330);
      fireEvent.touchMove(scroller, { touches: [continued], changedTouches: [continued] });
      // 30px consumed content + 20px crossing residual + 20px continued input:
      // 70px of one run paints exactly its 10px qualified excess, not 40px.
      await expectHeaderHiddenAmount(headerHeight - 11, headerHeight - 9);
      const release = touch(scroller, 180, 330 + headerHeight * 0.75 - 10);
      fireEvent.touchMove(scroller, { touches: [release], changedTouches: [release] });
      await expectHeaderHiddenAmount(headerHeight * 0.25 - 1, headerHeight * 0.25 + 1);
      fireEvent.touchEnd(scroller, { touches: [], changedTouches: [release] });
      await expectControls(true, false);
      await expectHeaderHiddenAmount(0, 1);
    } finally {
      await cleanup();
    }
  },
};

export const NavigatorGestureRemainsIndependentOfHeaderRecovery: Story = {
  tags: ['mobile-reader-g1'],
  play: async ({ userEvent, step }) => {
    const cleanup = await prepareReaderMode();
    try {
      await enterReaderModeNaturally();
      await scrollTo(320);
      await expectControls(false, false);

      await step('A former screen-origin header swipe no longer bypasses distance qualification', async () => {
        const surface = document.querySelector<HTMLElement>('[data-reader-reveal-surface="true"]');
        if (!surface) throw new Error('The app input surface was not rendered.');
        await dispatchTouchGesture(surface, { x: 180, y: 2 }, { x: 180, y: 190 });
        await expectControls(false, false);
      });

      await step('The edge stays native; a deliberate inset gesture opens only the navigator', async () => {
        const surface = await findRevealSurface('navigator');
        await dispatchTouchGesture(surface, { x: 2, y: 280 }, { x: 242, y: 280 });
        await expectControls(false, false);
        await dispatchTouchGesture(surface, { x: 80, y: 280 }, { x: 242, y: 280 });
        await expectControlOpen('navigator');
        expect(getControl('header').dataset.readerControlOpen).toBe('false');
        const backdrop = document.querySelector<HTMLElement>('.MuiBackdrop-root');
        if (!backdrop) throw new Error('The deliberately opened navigator backdrop was not rendered.');
        await userEvent.click(backdrop);
        await expectControls(false, false, 'After closing the intentionally opened navigator');
      });
    } finally {
      await cleanup();
    }
  },
};

export const CanceledAndReversedBoundaryGesturesDoNotReveal: Story = {
  tags: ['mobile-reader-g1'],
  play: async () => {
    const cleanup = await prepareReaderMode();
    try {
      await enterReaderModeNaturally();
      const scroller = getScroller();
      // Set up with downward travel, not the qualifying 80px upward reversal
      // from natural entry's 260px position to the old 180px fixture target.
      await scrollTo(340);
      await expectControls(false, false, 'Before separate insufficient corrections');
      while (scroller.scrollTop > 0) {
        scroller.scrollTop = Math.max(0, scroller.scrollTop - 40);
        fireEvent.scroll(scroller);
        await new Promise((resolve) => window.setTimeout(resolve, 230));
        await expectControls(false, false, 'Each completed correction remains below threshold');
      }

      await expectHeaderHiddenAmount(getControl('header').getBoundingClientRect().height - 1);
      expect(document.querySelector('[data-reader-header-spacer="true"]')).toBeNull();

      const start = touch(scroller, 180, 260);
      const belowThreshold = touch(scroller, 180, 305);
      fireEvent.touchStart(scroller, { touches: [start], changedTouches: [start] });
      fireEvent.touchMove(scroller, { touches: [belowThreshold], changedTouches: [belowThreshold] });
      fireEvent.touchCancel(scroller, { touches: [], changedTouches: [belowThreshold] });
      await new Promise((resolve) => window.setTimeout(resolve, 230));
      await expectControls(false, false, 'After a canceled below-threshold boundary gesture');

      await dispatchTouchGesture(scroller, { x: 180, y: 250 }, { x: 180, y: 420 }, true);
      await expectControls(false, false, 'Canceling after enough boundary travel rolls back the uncommitted reveal');

      const interruptedStart = touch(scroller, 180, 260, 7);
      const partiallyRevealed = touch(scroller, 180, 355, 7);
      fireEvent.touchStart(scroller, { touches: [interruptedStart], changedTouches: [interruptedStart] });
      fireEvent.touchMove(scroller, { touches: [partiallyRevealed], changedTouches: [partiallyRevealed] });
      await expectHeaderHiddenAmount(1, getControl('header').getBoundingClientRect().height - 1);
      const secondFinger = touch(scroller, 184, 355, 8);
      fireEvent.touchStart(scroller, {
        touches: [partiallyRevealed, secondFinger],
        changedTouches: [secondFinger],
      });
      await expectHeaderHiddenAmount(getControl('header').getBoundingClientRect().height - 1);
      await expectControls(false, false, 'A second-finger interruption rolls back a partial boundary reveal');
      fireEvent.touchEnd(scroller, { touches: [], changedTouches: [partiallyRevealed, secondFinger] });

      const reverseStart = touch(scroller, 180, 260);
      const upward = touch(scroller, 180, 295);
      const reversed = touch(scroller, 180, 275);
      const resumed = touch(scroller, 180, 310);
      fireEvent.touchStart(scroller, { touches: [reverseStart], changedTouches: [reverseStart] });
      fireEvent.touchMove(scroller, { touches: [upward], changedTouches: [upward] });
      fireEvent.touchMove(scroller, { touches: [reversed], changedTouches: [reversed] });
      fireEvent.touchMove(scroller, { touches: [resumed], changedTouches: [resumed] });
      fireEvent.touchEnd(scroller, { touches: [], changedTouches: [resumed] });
      await expectControls(false, false, 'A reversal resets accumulated upward travel before the fresh run qualifies');
    } finally {
      await cleanup();
    }
  },
};

export const CanceledNavigatorGestureLeavesReadingUsable: Story = {
  tags: ['mobile-reader-g1'],
  play: async () => {
    const cleanup = await prepareReaderMode();
    try {
      await enterReaderModeNaturally();
      const scroller = getScroller();
      const surface = await findRevealSurface('navigator');
      await dispatchTouchGesture(surface, { x: 80, y: 280 }, { x: 230, y: 280 }, true);
      await dispatchTouchGesture(surface, { x: 80, y: 280 }, { x: 120, y: 280 });
      await expectControls(false, false, 'After an unqualified navigator gesture is canceled');

      const before = scroller.scrollTop;
      const after = (await scrollTo(before + 120)).scrollTop;
      expect(after).toBeGreaterThan(before);
      await expectControls(false, false, 'After content scrolling following navigator cancellation');
    } finally {
      await cleanup();
    }
  },
};

export const NextChapterLandsAtTopEvenForAVisitedChapter: Story = {
  tags: ['mobile-reader-g1'],
  play: async ({ userEvent }) => {
    const [first, second, third] = readerModeChapters;
    if (!first || !second || !third) {
      throw new Error('The reader-mode metadata must contain at least three chapters.');
    }
    const cleanup = await prepareReaderMode(first);
    try {
      await enterReaderModeNaturally();
      await scrollTo(340);
      await nextChapter(first, second, userEvent);

      await scrollTo(410);
      await waitFor(() => {
        const bookmark = JSON.parse(window.localStorage.getItem(readerScrollStorageKey) || 'null') as
          | { chapter?: string; scrollTop?: number }
          | null;
        expect(bookmark?.chapter).toBe(second.chapterId);
        expect(bookmark?.scrollTop).toBeGreaterThan(0);
      }, { timeout: 5000 });
      await nextChapter(second, third, userEvent);

      // Leave a real nonzero bookmark in the destination before testing another Next into that visited chapter.
      await scrollTo(500);
      await waitFor(() => {
        const bookmark = JSON.parse(window.localStorage.getItem(readerScrollStorageKey) || 'null') as
          | { chapter?: string; scrollTop?: number }
          | null;
        expect(bookmark?.chapter).toBe(third.chapterId);
        expect(bookmark?.scrollTop).toBeGreaterThan(0);
      }, { timeout: 5000 });

      const waitForRestore = trackRestoreCycle();
      window.location.hash = chapterRoute(second);
      await expectChapterReady(second);
      await waitForRestore();
      await scrollTo(280);
      await expectControls(false, false);
      await nextChapter(second, third, userEvent);
    } finally {
      await cleanup();
    }
  },
};

export const NextChapterTraversesTheCompleteStoryWithControlsHidden: Story = {
  tags: ['mobile-reader-g1'],
  play: async ({ userEvent }) => {
    if (readerModeChapters.length < 2) {
      throw new Error('The source chapter metadata must describe a complete multi-chapter story.');
    }
    const cleanup = await prepareReaderMode(readerModeChapters[0]);
    try {
      await enterReaderModeNaturally();
      let current = readerModeChapters[0];
      for (const next of readerModeChapters.slice(1)) {
        await scrollTo(360);
        await nextChapter(current, next, userEvent);
        current = next;
      }

      const scroller = getScroller();
      const button = await revealNextChapterButton();
      await userEvent.click(button);
      await waitFor(() => expect(window.location.hash).toBe('#/reader/end'));
      await waitFor(() => expect(document.body.textContent).toContain("You've Reached the End of the Book"));
      await expectControls(false, false);
      expect(scroller).toBe(getScroller());
    } finally {
      await cleanup();
    }
  },
};

export const ReadingResumesImmediatelyAfterChapterArrival: Story = {
  tags: ['mobile-reader-g1'],
  play: async ({ userEvent }) => {
    const [first, second] = readerModeChapters;
    const cleanup = await prepareReaderMode(first);
    try {
      await enterReaderModeNaturally();
      const button = await revealNextChapterButton();
      await userEvent.click(button);
      await waitFor(() => {
        expect(getCurrentReaderMarker()).toBe(second.marker);
        expect(getScroller().dataset.readerArrival).toBeUndefined();
        expect(getScroller().dataset.readerRestoreUntil).toBeDefined();
        expect(getScroller().scrollTop).toBeLessThanOrEqual(1);
      });
      const scroller = getScroller();
      scroller.scrollTop = 260;
      fireEvent.scroll(scroller);
      await expectControls(false, false);
      scroller.scrollTop -= 180;
      fireEvent.scroll(scroller);
      await expectControls(true, false, 'New reading input is not suppressed by the legacy restoration timer');
      await expectHeaderHiddenAmount(0, 1);
    } finally {
      await cleanup();
    }
  },
};

export const NextChapterArrivalIsConsumedBeforeBookmarkResume: Story = {
  tags: ['mobile-reader-g1'],
  play: async ({ userEvent }) => {
    const [first, second] = readerModeChapters;
    const cleanup = await prepareReaderMode(first);
    const originalPushState = window.history.pushState;
    const nextPath = chapterRoute(second).slice(1);
    let pushedKey: unknown;
    let pushedIndex: unknown;
    let sawNextEntry = false;
    window.history.pushState = (data, unused, url) => {
      if (data?.usr?.readerChapterArrival === nextPath) {
        sawNextEntry = true;
        pushedKey = data.key;
        pushedIndex = data.idx;
        data = { ...data, readerFixtureEnvelope: 'preserved', usr: { ...data.usr, readerFixtureUserState: 'preserved' } };
      }
      originalPushState.call(window.history, data, unused, url);
    };
    try {
      await enterReaderModeNaturally();
      await nextChapter(first, second, userEvent);
      expect(sawNextEntry).toBe(true);
      expect(window.history.state.usr.readerChapterArrival).toBeUndefined();
      expect(window.history.state.usr.readerFixtureUserState).toBe('preserved');
      expect(window.history.state.readerFixtureEnvelope).toBe('preserved');
      expect(window.history.state.key).toBe(pushedKey);
      expect(window.history.state.idx).toBe(pushedIndex);
      await scrollTo(500);
      await waitFor(() => {
        const saved = JSON.parse(window.localStorage.getItem(readerScrollStorageKey) || 'null');
        expect(saved?.chapter).toBe(second.chapterId);
        expect(saved?.scrollTop).toBe(500);
      });
      const savedBookmark = window.localStorage.getItem(readerScrollStorageKey)!;
      const saved = JSON.parse(savedBookmark) as { scrollTop: number; scrollHeight: number; clientHeight: number };
      const resumeHistoryState = window.history.state;
      // Storybook cannot reload its own runner. Remount the real reader with the
      // retained bookmark/history checkpoint to exercise the same one-shot rule.
      window.location.hash = '#/';
      await waitFor(() => expect(document.querySelector('iframe[title="Embedded Content"]')).toBeNull());
      await nextAnimationFrame();
      await nextAnimationFrame();
      window.localStorage.setItem(readerScrollStorageKey, savedBookmark);
      const waitForRestore = trackRestoreCycle();
      window.location.hash = chapterRoute(second);
      window.history.replaceState(resumeHistoryState, document.title, window.location.href);
      await expectChapterReady(second);
      await waitForRestore();
      const scroller = getScroller();
      const maxTop = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      const expectedTop = Math.abs(scroller.scrollHeight - saved.scrollHeight) > 8
        ? saved.scrollTop / Math.max(1, saved.scrollHeight - saved.clientHeight) * maxTop
        : saved.scrollTop;
      expect(scroller.scrollTop).toBeGreaterThan(0);
      expect(Math.abs(scroller.scrollTop - Math.min(expectedTop, maxTop))).toBeLessThanOrEqual(2);
      await expectControls(true, false, 'A fresh reader restores its ordinary bookmark, not Next Chapter zero');
      expect(window.history.state.usr.readerChapterArrival).toBeUndefined();
      expect(window.history.state.usr.readerFixtureUserState).toBe('preserved');
      expect(window.history.state.readerFixtureEnvelope).toBe('preserved');
    } finally {
      window.history.pushState = originalPushState;
      await cleanup();
      expect(window.history.pushState).toBe(originalPushState);
    }
  },
};
