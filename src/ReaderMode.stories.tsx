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

const expectControlOpen = async (name: 'header' | 'navigator') => {
  try {
    await waitFor(() => expect(getControl(name).dataset.readerControlOpen).toBe('true'));
  } catch {
    throw new Error(`The designated ${name} swipe origin did not reveal that control in the synthetic-touch harness.`);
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
    expect(Number(iframe?.style.height.replace('px', ''))).toBeGreaterThan(0);
    expect(scroller.scrollHeight).toBeGreaterThan(scroller.clientHeight);
    expect(scroller.dataset.readerRestoreUntil).toBeUndefined();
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
  const expectedTop = Math.min(Math.max(0, top), maxTop);
  expect(expectedTop).not.toBe(previousTop);
  scroller.scrollTo({ top, behavior: 'auto' });
  fireEvent.scroll(scroller);
  await waitFor(() => {
    expect(scroller.scrollTop).not.toBe(previousTop);
    expect(Math.abs(scroller.scrollTop - expectedTop)).toBeLessThanOrEqual(1);
  });
  return scroller;
};

const hideHeaderByScrollingDown = async () => {
  const scroller = await scrollTo(260);
  await expectControls(false, getControl('navigator').dataset.readerControlOpen === 'true');
  return scroller;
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
    expect(getScroller().dataset.readerRestoreUntil).toBeUndefined();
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
  await userEvent.click(button);
  await expectChapterReady(next);
  await waitForRestore();
  await expectControls(false, false);
  expect(getScroller().scrollTop).toBeLessThanOrEqual(1);
  expect(getCurrentReaderMarker()).not.toBe(current.marker);
};

const touch = (target: Element, clientX: number, clientY: number) =>
  new Touch({
    identifier: 7,
    target,
    clientX,
    clientY,
    // MUI reads pageX for horizontal movement but clientY for vertical movement.
    pageX: clientX + window.scrollX,
    pageY: clientY + window.scrollY,
  });

const nextAnimationFrame = () => new Promise<void>((resolve) => window.requestAnimationFrame(() => resolve()));

const dispatchTouchGesture = async (
  target: Element,
  start: { x: number; y: number },
  end: { x: number; y: number },
  canceled = false
) => {
  // Synthetic touch events exercise the app's DOM gesture path only; they do not emulate native iOS Safari scrolling.
  const startTouch = touch(target, start.x, start.y);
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
    const movedTouch = touch(
      target,
      start.x + (end.x - start.x) * fraction,
      start.y + (end.y - start.y) * fraction
    );
    fireEvent.touchMove(target, { touches: [movedTouch], changedTouches: [movedTouch] });
  }
  const endTouch = touch(target, end.x, end.y);
  await nextAnimationFrame();
  fireEvent[canceled ? 'touchCancel' : 'touchEnd'](target, { touches: [], changedTouches: [endTouch] });
};

const findRevealSurface = async (control: 'header' | 'navigator') =>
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
  play: async ({ canvas, userEvent }) => {
    const cleanup = await prepareReaderMode();
    try {
      await enterReaderModeNaturally();

      const scroller = getScroller();
      const downwardPosition = (await scrollTo(640)).scrollTop;
      expect(downwardPosition).toBeGreaterThan(0);
      expect(downwardPosition).toBeLessThan(scroller.scrollHeight - scroller.clientHeight);
      await expectControls(false, false);

      const upwardPosition = (await scrollTo(220)).scrollTop;
      expect(upwardPosition).toBeLessThan(downwardPosition);
      await expectControls(false, false);

      const topPosition = (await scrollTo(0)).scrollTop;
      expect(topPosition).toBeLessThan(upwardPosition);
      expect(topPosition).toBe(0);
      await expectControls(false, false);

      const firstParagraph = document.querySelector<HTMLIFrameElement>('iframe[title="Embedded Content"]')
        ?.contentDocument?.querySelector('p');
      expect(firstParagraph).not.toBeNull();
      fireEvent.click(firstParagraph!);
      await expectControls(false, false);
      await expect(await canvas.findByRole('button', { name: 'Next Chapter' })).toBeVisible();
    } finally {
      await cleanup();
    }
  },
};

export const RevealGesturesRequireDesignatedOrigins: Story = {
  tags: ['mobile-reader-g1'],
  play: async ({ userEvent, step }) => {
    const cleanup = await prepareReaderMode();
    try {
      await enterReaderModeNaturally();

      await step('An equivalent swipe beginning in ordinary content does not reveal controls', async () => {
        const scroller = getScroller();
        await dispatchTouchGesture(scroller, { x: 190, y: 180 }, { x: 190, y: 360 });
        await expectControls(false, false);
      });

      await step('An equivalent horizontal swipe outside the navigator edge does not reveal controls', async () => {
        const scroller = getScroller();
        await dispatchTouchGesture(scroller, { x: 120, y: 300 }, { x: 360, y: 300 });
        await expectControls(false, false);
      });

      await step('A designated navigator gesture that starts inside the reader iframe is recognized', async () => {
        const iframe = document.querySelector<HTMLIFrameElement>('iframe[title="Embedded Content"]');
        const iframeBody = iframe?.contentDocument?.body;
        if (!iframe || !iframeBody) {
          throw new Error('The embedded chapter iframe was not ready for an edge gesture.');
        }
        const frameRect = iframe.getBoundingClientRect();
        const localStart = { x: 20 - frameRect.left, y: 280 - frameRect.top };
        await dispatchTouchGesture(
          iframeBody,
          localStart,
          { x: localStart.x + 240, y: localStart.y }
        );
        await expectControls(false, true, 'After a left-edge gesture originating inside chapter content');
        const backdrop = document.querySelector<HTMLElement>('.MuiBackdrop-root');
        if (!backdrop) {
          throw new Error('The intentionally opened navigator backdrop was not rendered.');
        }
        await userEvent.click(backdrop);
        await expectControls(false, false, 'After closing the navigator revealed from the chapter iframe');
      });

      await step('Starting at the header edge reveals the header', async () => {
        const surface = await findRevealSurface('header');
        const start = { x: 180, y: 2 };
        await dispatchTouchGesture(surface, start, { x: start.x, y: start.y + 180 });
        await expectControlOpen('header');
        expect(getControl('navigator').dataset.readerControlOpen).toBe('false');
      });

      // Re-hide through ordinary content scrolling before checking the navigator's separate left-edge region.
      await step('Ordinary downward scrolling can hide the header again without opening the navigator', async () => {
        const readerScroller = getScroller();
        readerScroller.scrollTo({ top: 300, behavior: 'auto' });
        fireEvent.scroll(readerScroller);
        await expectControls(false, false);
      });

      await step('Starting at the navigator edge reveals only the navigator', async () => {
        const surface = await findRevealSurface('navigator');
        const start = { x: 2, y: 280 };
        await dispatchTouchGesture(surface, start, { x: start.x + 240, y: start.y });
        await expectControlOpen('navigator');
        expect(getControl('header').dataset.readerControlOpen).toBe('false');
      });
    } finally {
      await cleanup();
    }
  },
};

export const ReleasedOrCanceledGesturesLeaveReadingUsable: Story = {
  tags: ['mobile-reader-g1'],
  play: async () => {
    const cleanup = await prepareReaderMode();
    try {
      await enterReaderModeNaturally();

      const surface = await findRevealSurface('header');
      await dispatchTouchGesture(surface, { x: 180, y: 2 }, { x: 180, y: 8 }, true);
      await expectControls(false, false, 'After canceled header touch');

      const scroller = getScroller();
      await dispatchTouchGesture(scroller, { x: 170, y: 250 }, { x: 170, y: 180 });
      await expectControls(false, false, 'After fresh content touch following header cancellation');
      const downPosition = (await scrollTo(480)).scrollTop;
      expect(downPosition).toBeGreaterThan(0);
      const upwardPosition = (await scrollTo(120)).scrollTop;
      expect(upwardPosition).toBeLessThan(downPosition);
      await expectControls(false, false, 'After scrolling both directions following header cancellation');
    } finally {
      await cleanup();
    }
  },
};

export const NavigatorCancellationLeavesReadingUsable: Story = {
  tags: ['mobile-reader-g1'],
  play: async () => {
    const cleanup = await prepareReaderMode();
    try {
      await enterReaderModeNaturally();

      const surface = await findRevealSurface('navigator');
      await dispatchTouchGesture(surface, { x: 2, y: 280 }, { x: 8, y: 280 }, true);
      await expectControls(false, false, 'After canceled navigator touch');

      const scroller = getScroller();
      await dispatchTouchGesture(scroller, { x: 170, y: 250 }, { x: 170, y: 180 });
      const beforeDownwardTouchFollowup = scroller.scrollTop;
      const afterDownwardTouchFollowup = (await scrollTo(520)).scrollTop;
      expect(afterDownwardTouchFollowup).not.toBe(beforeDownwardTouchFollowup);
      await expectControls(false, false, 'After content touch and scroll following navigator cancellation');
    } finally {
      await cleanup();
    }
  },
};

export const ReleasedGesturesLeaveReadingUsable: Story = {
  tags: ['mobile-reader-g1'],
  play: async () => {
    const cleanup = await prepareReaderMode();
    try {
      await enterReaderModeNaturally();

      const surface = await findRevealSurface('header');
      await dispatchTouchGesture(surface, { x: 180, y: 2 }, { x: 180, y: 190 });
      await expectControlOpen('header');
      expect(getControl('navigator').dataset.readerControlOpen).toBe('false');

      await scrollTo(0);
      const scroller = await hideHeaderByScrollingDown();
      await expectControls(false, false, 'After a completed header reveal was deliberately hidden');
      await dispatchTouchGesture(scroller, { x: 170, y: 250 }, { x: 170, y: 180 });
      await expectControls(false, false, 'After a fresh content touch following completed gesture release');

      const positionBeforeFollowupScroll = scroller.scrollTop;
      expect(positionBeforeFollowupScroll).toBeGreaterThan(0);
      const upwardPosition = (await scrollTo(0)).scrollTop;
      expect(upwardPosition).toBeLessThan(positionBeforeFollowupScroll);
      const downwardPosition = (await scrollTo(positionBeforeFollowupScroll)).scrollTop;
      expect(downwardPosition).toBeGreaterThan(upwardPosition);
      await expectControls(false, false, 'After scrolling both directions following completed gesture release');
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
