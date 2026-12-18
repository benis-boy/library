import { Dialog } from '@mui/material';
import { Fragment, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router-dom';
import { getGalleryManifestPath } from '../cacheVersioning';
import { navigatorExperiment } from '../navigatorExperiment';
import { CommentSection } from '../comments/comment-section';
import { fetchPageCommentSummary } from '../comments/comments-api';
import { PageLocationId, ThreadLocationId } from '../comments/dataModel';
import { createParagraphLocation, findParagraphDev, type Paragraph, type ParagraphLocation } from '../comments/paragraph-comments/paragraph-locator';
import { ConfigurationContext } from '../context/ConfigurationContext';
import dataViewerIframeScript from './data-viewer-iframe-script.js?raw';
import { getAppDialogSlotProps } from './general/app-dialog';
import AccessRestrictedMessage from './notLoggedIn';
import PatreonMessage from './notASupporter';
import { ImageLightbox } from './gallery/ImageLightbox';
import { getReaderScroll } from '../storage/appStorage';
import { capturePassage, reflowTop } from '../readerPassage';
import {
  getNextChapterForBook,
  getReaderRoute,
  getReaderRouteForChapter,
  getStoredSelectedChapter,
  LibraryContext,
  normalizeChapterReference,
  normalizeRouteBookId,
  parseReaderRoute,
} from '../context/LibraryContext';

export const DataViewer = ({ scrollerRef, onNextChapter, saveScroll }: {
  scrollerRef: React.RefObject<HTMLDivElement | null>;
  onNextChapter: () => void;
  saveScroll: (scroller: HTMLDivElement, leaving: boolean) => void;
}) => {
  const navigate = useNavigate();
  const location = useLocation();
  const params = useParams<{ bookId?: string; chapter?: string }>();
  const { isDarkMode, selectedFont, fontSize } = useContext(ConfigurationContext);
  const lContext = useContext(LibraryContext);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const chapterCommentsSentinelRef = useRef<HTMLDivElement | null>(null);
  const lastRestoredReaderKeyRef = useRef<string | null>(null);
  const lastNextArrivalKeyRef = useRef<string | null>(null);
  const [galleryMap, setGalleryMap] = useState<Record<string, { fullSrc: string }>>({});
  const [lightboxImageId, setLightboxImageId] = useState<string | null>(null);
  const [paragraphCommentLocation, setParagraphCommentLocation] = useState<ThreadLocationId | null>(null);
  const [paragraphCommentCounts, setParagraphCommentCounts] = useState<Record<number, number>>({});
  const [activeParagraphCommentCount, setActiveParagraphCommentCount] = useState(0);
  const [isReaderFrameReady, setIsReaderFrameReady] = useState(false);
  const [shouldLoadChapterComments, setShouldLoadChapterComments] = useState(false);
  const [pendingParagraphScrollTargetKey, setPendingParagraphScrollTargetKey] = useState<string | null>(null);
  const lastRouteKeyRef = useRef<string | null>(null);
  const nextCommentTargetRequestIdRef = useRef(1);
  const handledCommentTargetKeyRef = useRef<string | null>(null);
  const lastParagraphScrollTargetKeyRef = useRef<string | null>(null);
  const {
    libraryData: { content, selectedBook, selectedChapter, accessDeniedReason, isLoading, loadError } = {
      content: '',
      selectedBook: undefined,
      selectedChapter: undefined,
      accessDeniedReason: null,
      isLoading: false,
      loadError: null,
    },
    setSelectedBook,
    setSelectedChapter,
  } = lContext || {};

  const baseUrl = import.meta.env.BASE_URL;
  const parsedCommentTarget = useMemo(() => {
    const searchParams = new URLSearchParams(location.search);
    const commentId = searchParams.get('commentId');
    const rawParagraphLocation = searchParams.get('paragraphLocation');
    let paragraphLocation = null;

    if (rawParagraphLocation) {
      try {
        paragraphLocation = JSON.parse(rawParagraphLocation);
      } catch {
        paragraphLocation = null;
      }
    }

    return commentId ? { commentId, paragraphLocation } : null;
  }, [location.search]);
  type ActiveCommentTarget = NonNullable<typeof parsedCommentTarget> & { requestId: number };
  const [activeCommentTarget, setActiveCommentTarget] = useState<ActiveCommentTarget | null>(null);
  const routeInfo = useMemo(() => parseReaderRoute(params.bookId, params.chapter), [params.bookId, params.chapter]);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    return () => {
      if (scroller) saveScroll(scroller, true);
    };
  }, [saveScroll, scrollerRef]);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    // Loading can shrink the old document before the restoration effect runs.
    // Claim this lifecycle in the commit, not after the browser clamps it.
    scroller.dataset.readerArrival = location.pathname;
    if (loadError || parsedCommentTarget) {
      scroller.dataset.readerHeaderAdjustTo = String(Math.max(0, scroller.scrollTop));
      delete scroller.dataset.readerArrival;
    }
  }, [location.pathname, isLoading, content, accessDeniedReason, loadError, parsedCommentTarget, scrollerRef]);

  const createActiveCommentTarget = useCallback(
    (target: NonNullable<typeof parsedCommentTarget>): ActiveCommentTarget => ({
      ...target,
      requestId: nextCommentTargetRequestIdRef.current++,
    }),
    []
  );

  useEffect(() => {
    if (!parsedCommentTarget) {
      return;
    }

    setActiveCommentTarget(createActiveCommentTarget(parsedCommentTarget));

    const searchParams = new URLSearchParams(location.search);
    searchParams.delete('commentId');
    searchParams.delete('paragraphLocation');
    const nextSearch = searchParams.toString();
    navigate(
      {
        pathname: location.pathname,
        search: nextSearch ? `?${nextSearch}` : '',
      },
      { replace: true }
    );
  }, [createActiveCommentTarget, location.pathname, location.search, navigate, parsedCommentTarget]);

  useEffect(() => {
    const routeKey = `${params.bookId ?? ''}:${params.chapter ?? ''}`;
    if (lastRouteKeyRef.current === null) {
      lastRouteKeyRef.current = routeKey;
      return;
    }

    if (lastRouteKeyRef.current !== routeKey) {
      lastRouteKeyRef.current = routeKey;
      setActiveCommentTarget(parsedCommentTarget ? createActiveCommentTarget(parsedCommentTarget) : null);
      return;
    }

    lastRouteKeyRef.current = routeKey;
  }, [createActiveCommentTarget, params.bookId, params.chapter, parsedCommentTarget]);

  useEffect(() => {
    setIsReaderFrameReady(accessDeniedReason !== null);
  }, [accessDeniedReason, content, params.bookId, params.chapter]);

  useEffect(() => {
    let cancelled = false;

    const syncReaderState = async () => {
      if (!setSelectedBook || !setSelectedChapter) {
        return;
      }

      const routeBook = normalizeRouteBookId(params.bookId);
      if (!routeBook) {
        navigate('/', { replace: true });
        return;
      }

      const routeInfo = parseReaderRoute(params.bookId, params.chapter);

      if (!routeInfo) {
        const activeChapter =
          (selectedBook === routeBook ? normalizeChapterReference(selectedChapter) : undefined) ||
          getStoredSelectedChapter(routeBook);

        if (activeChapter) {
          const currentPath = (window.location.hash.replace(/^#/, '') || '/').split('?')[0];
          const targetPath = await getReaderRouteForChapter(routeBook, activeChapter).catch(() =>
            getReaderRoute(routeBook, activeChapter)
          );
          if (!cancelled && currentPath !== targetPath) {
            navigate(targetPath, { replace: true });
          }
        } else {
          if (selectedBook === routeBook && (isLoading || loadError)) {
            return;
          }

          const result = await setSelectedBook(routeBook, true);
          if (cancelled || !result) {
            return;
          }

          const firstSelectedChapter = getStoredSelectedChapter(routeBook);
          if (!firstSelectedChapter) {
            return;
          }

          const currentPath = (window.location.hash.replace(/^#/, '') || '/').split('?')[0];
          const targetPath = await getReaderRouteForChapter(routeBook, firstSelectedChapter).catch(() =>
            getReaderRoute(routeBook, firstSelectedChapter)
          );
          if (!cancelled && currentPath !== targetPath) {
            navigate(targetPath, { replace: true });
          }
        }
        return;
      }

      const currentSelection = selectedBook === routeInfo.book ? normalizeChapterReference(selectedChapter) : undefined;
      const alreadyResolved =
        currentSelection === routeInfo.chapter && (isLoading || content || accessDeniedReason || loadError);
      // Claim the new selection synchronously, before this effect waits on route metadata.
      const chapterRequest = alreadyResolved ? undefined : setSelectedChapter(routeInfo.book, routeInfo.chapter);

      const currentPath = (window.location.hash.replace(/^#/, '') || '/').split('?')[0];
      const canonicalPath = await getReaderRouteForChapter(routeInfo.book, routeInfo.chapter).catch(() =>
        getReaderRoute(routeInfo.book, routeInfo.chapter)
      );
      if (!cancelled && currentPath !== canonicalPath) {
        navigate(`${canonicalPath}${location.search}`, { replace: true });
        return;
      }

      if (alreadyResolved) {
        return;
      }

      const result = await chapterRequest;
      if (cancelled || !result) {
        return;
      }
    };

    void syncReaderState();

    return () => {
      cancelled = true;
    };
  }, [
    accessDeniedReason,
    content,
    isLoading,
    loadError,
    location.search,
    navigate,
    params.bookId,
    params.chapter,
    selectedBook,
    selectedChapter,
    setSelectedBook,
    setSelectedChapter,
  ]);

  useEffect(() => {
    const iframe = iframeRef.current;
    const scroller = scrollerRef.current;
    if (!iframe || !scroller) return;
    let width = iframe.clientWidth;
    let passage: ReturnType<typeof capturePassage>;
    let timer: number | undefined;
    const adjustHeight = () => {
      const doc = iframe.contentDocument;
      if (!doc?.body) return;
      const height = `${doc.body.getBoundingClientRect().height}px`;
      iframe.style.height = height;
      doc.documentElement.style.height = height;
    };
    const remember = () => {
      if (iframe.clientWidth === width && !scroller.hasAttribute('data-reader-arrival')) {
        passage = capturePassage(scroller, iframe);
      }
    };
    const onLoad = () => {
      adjustHeight();
      window.clearTimeout(timer);
      timer = window.setTimeout(adjustHeight, 300);
    };
    const observer = new ResizeObserver(() => {
      if (!iframe.clientWidth || iframe.clientWidth === width) return;
      width = iframe.clientWidth;
      adjustHeight();
      if (passage && !scroller.hasAttribute('data-reader-arrival')) {
        const top = reflowTop(scroller, iframe, passage);
        if (top !== undefined) {
          scroller.scrollTop = top;
          scroller.dataset.readerHeaderAdjustTo = String(scroller.scrollTop);
        }
      }
      remember();
    });
    observer.observe(iframe);
    scroller.addEventListener('scroll', remember, { passive: true });
    iframe.addEventListener('load', onLoad);
    if (iframe.contentDocument?.readyState === 'complete') onLoad();
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
      scroller.removeEventListener('scroll', remember);
      iframe.removeEventListener('load', onLoad);
    };
  }, [content, scrollerRef, isLoading]);

  useEffect(() => {
    const scroller = scrollerRef.current;
    if (!routeInfo || !scroller || isLoading || selectedBook !== routeInfo.book ||
      normalizeChapterReference(selectedChapter) !== routeInfo.chapter ||
      (!content && !accessDeniedReason) || parsedCommentTarget) {
      return;
    }

    const readerKey = `${routeInfo.book}:${routeInfo.chapter}:${content ? 'content' : accessDeniedReason}:${selectedFont}:${fontSize}:${isDarkMode}`;
    if (lastRestoredReaderKeyRef.current === readerKey) {
      delete scroller.dataset.readerArrival;
      return;
    }

    const storedScroll = getReaderScroll(routeInfo.book);
    const nextArrival = (location.state as { readerChapterArrival?: string } | null)?.readerChapterArrival === location.pathname &&
      lastNextArrivalKeyRef.current !== location.key;

    let cancelled = false;
    let frameId: number | undefined;
    let timeoutId: number | undefined;
    let restoreFlagTimeoutId: number | undefined;
    let lastAppliedScrollTop: number | null = null;

    const restore = () => {
      if (cancelled) {
        return;
      }

      const currentScroller = scrollerRef.current;
      if (!currentScroller) {
        return;
      }

      const iframeHeight = iframeRef.current?.getBoundingClientRect().height ?? 0;
      const iframeDocument = iframeRef.current?.contentDocument;
      const documentRoot = iframeDocument?.documentElement;
      const expectedDocument = encodeURIComponent(`${routeInfo.book}:${routeInfo.chapter}`);
      if (!accessDeniedReason && (iframeHeight <= 0 || !iframeDocument || !documentRoot ||
        documentRoot.dataset.readerDocument !== expectedDocument ||
        !iframeDocument.querySelector('style[data-reader-settings]'))) {
        return;
      }

      const maxScrollTop = Math.max(0, currentScroller.scrollHeight - currentScroller.clientHeight);

      let top = 0;
      if (!nextArrival && storedScroll?.chapter === routeInfo.chapter) {
        const savedMaxScrollTop = Math.max(1, storedScroll.scrollHeight - storedScroll.clientHeight);
        const heightDelta = Math.abs(currentScroller.scrollHeight - storedScroll.scrollHeight);
        const anchored = storedScroll.passage && iframeRef.current
          ? reflowTop(currentScroller, iframeRef.current, storedScroll.passage) : undefined;
        top = anchored ?? (heightDelta > 8 ? (storedScroll.scrollTop / savedMaxScrollTop) * maxScrollTop : storedScroll.scrollTop);
      }

      const clampedTop = Math.min(Math.max(0, top), maxScrollTop);

      currentScroller.dataset.readerRestoreUntil = String(Date.now() + 200);
      currentScroller.dataset.readerHeaderAdjustTo = String(clampedTop);
      if (restoreFlagTimeoutId !== undefined) {
        window.clearTimeout(restoreFlagTimeoutId);
      }
      restoreFlagTimeoutId = window.setTimeout(() => {
        if (scrollerRef.current?.dataset.readerRestoreUntil === currentScroller.dataset.readerRestoreUntil) {
          delete currentScroller.dataset.readerRestoreUntil;
        }
        restoreFlagTimeoutId = undefined;
      }, 220);

      currentScroller.scrollTo({
        top: clampedTop,
        behavior: 'auto',
      });

      lastAppliedScrollTop = clampedTop;
      lastRestoredReaderKeyRef.current = readerKey;
      if (nextArrival) {
        lastNextArrivalKeyRef.current = location.key;
        // This reason belongs to one arrival, not to this history entry forever.
        // Preserve Router key/index, readerScroll, and every other user field.
        const historyState = window.history.state;
        if (historyState?.usr?.readerChapterArrival === location.pathname) {
          const remainingUserState = { ...historyState.usr };
          delete remainingUserState.readerChapterArrival;
          window.history.replaceState(
            { ...historyState, usr: remainingUserState }, document.title, window.location.href
          );
        }
      }
      delete currentScroller.dataset.readerArrival;
    };

    const scheduleRestore = () => {
      if (cancelled) {
        return;
      }

      if (frameId !== undefined) {
        window.cancelAnimationFrame(frameId);
      }

      frameId = window.requestAnimationFrame(() => {
        frameId = undefined;
        restore();
      });
    };

    const scheduleFollowUpRestore = () => {
      if (cancelled) {
        return;
      }

      if (timeoutId !== undefined) {
        window.clearTimeout(timeoutId);
      }

      timeoutId = window.setTimeout(() => {
        timeoutId = undefined;

        const currentScroller = scrollerRef.current;
        if (!currentScroller || lastAppliedScrollTop === null) {
          return;
        }

        if (Math.abs(currentScroller.scrollTop - lastAppliedScrollTop) > 2) {
          return;
        }

        scheduleRestore();
      }, 350);
    };

    const handleIframeReady = () => {
      scheduleRestore();
      scheduleFollowUpRestore();
    };

    const iframe = iframeRef.current;
    if (accessDeniedReason) {
      scheduleRestore();
    } else if (iframe) {
      iframe.addEventListener('load', handleIframeReady);

      if (iframe.contentDocument?.readyState === 'complete') {
        handleIframeReady();
      }
    }

    return () => {
      cancelled = true;
      if (iframe) {
        iframe.removeEventListener('load', handleIframeReady);
      }
      if (frameId !== undefined) {
        window.cancelAnimationFrame(frameId);
      }
      if (timeoutId !== undefined) {
        window.clearTimeout(timeoutId);
      }
      if (restoreFlagTimeoutId !== undefined) {
        window.clearTimeout(restoreFlagTimeoutId);
      }
      if (scroller) {
        delete scroller.dataset.readerRestoreUntil;
      }
    };
  }, [accessDeniedReason, content, fontSize, isDarkMode, isLoading, location.key, location.pathname, location.state,
    parsedCommentTarget, routeInfo, scrollerRef, selectedBook, selectedChapter, selectedFont]);

  useEffect(() => {
    injectStyles(iframeRef, { isDarkMode, selectedFont, fontSize });
  }, [content, fontSize, isDarkMode, selectedFont]);

  useEffect(() => {
    let cancelled = false;

    const loadGalleryMap = async () => {
      try {
        const response = await fetch(getGalleryManifestPath(baseUrl));
        if (!response.ok) {
          return;
        }

        const payload = (await response.json()) as { images?: Array<{ id?: string; fullSrc?: string }> };
        if (!Array.isArray(payload.images)) {
          return;
        }

        const nextMap: Record<string, { fullSrc: string }> = {};
        for (const image of payload.images) {
          if (typeof image?.id !== 'string' || typeof image?.fullSrc !== 'string') {
            continue;
          }
          nextMap[image.id] = { fullSrc: image.fullSrc };
        }

        if (!cancelled) {
          setGalleryMap(nextMap);
        }
      } catch {
        if (!cancelled) {
          setGalleryMap({});
        }
      }
    };

    void loadGalleryMap();

    return () => {
      cancelled = true;
    };
  }, [baseUrl]);

  useEffect(() => {
    const pageLocationId = routeInfo
      ? { bookId: routeInfo.book, chapterId: routeInfo.chapter }
      : selectedChapter
        ? { bookId: selectedBook, chapterId: selectedChapter }
        : null;
    let cancelled = false;

    const loadParagraphCommentCounts = async () => {
      if (!pageLocationId || accessDeniedReason) {
        setParagraphCommentCounts({});
        return;
      }

      try {
        const summary = await fetchPageCommentSummary(pageLocationId);
        if (cancelled) {
          return;
        }

        const countsByParagraphIndex: Record<number, number> = {};
        for (const threadKey of summary.lineThreadKeys) {
          const match = threadKey.match(/:paragraph:(\d+):[^:]+$/);
          if (!match) {
            continue;
          }

          const paragraphIndex = Number(match[1]);
          if (!Number.isInteger(paragraphIndex)) {
            continue;
          }

          countsByParagraphIndex[paragraphIndex] =
            (countsByParagraphIndex[paragraphIndex] ?? 0) + (summary.commentCountsByThreadKey[threadKey] ?? 0);
        }

        setParagraphCommentCounts(countsByParagraphIndex);
      } catch {
        if (!cancelled) {
          setParagraphCommentCounts({});
        }
      }
    };

    void loadParagraphCommentCounts();

    return () => {
      cancelled = true;
    };
  }, [accessDeniedReason, routeInfo, selectedBook, selectedChapter]);

  useEffect(() => {
    iframeRef.current?.contentWindow?.postMessage(
      {
        type: 'paragraph-comment-counts-updated',
        countsByParagraphIndex: paragraphCommentCounts,
      },
      '*'
    );
  }, [content, paragraphCommentCounts]);

  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const isTrustedOrigin =
        event.origin.startsWith('https://benis-boy.github.io') ||
        event.origin.startsWith('http://localhost:') ||
        event.origin.startsWith('http://127.0.0.1:');
      if (!isTrustedOrigin) {
        return;
      }

      if (event.data?.type === 'chapter-image-clicked') {
        const imageId = event.data?.imageId;
        if (typeof imageId !== 'string' || !galleryMap[imageId]) {
          return;
        }

        setLightboxImageId(imageId);
        return;
      }

      if (event.data?.type === 'paragraph-comment-requested') {
        const paragraphIndex = event.data?.paragraphIndex;
        const bookId = routeInfo?.book || selectedBook;
        const chapterId = routeInfo?.chapter || selectedChapter;
        if (typeof paragraphIndex !== 'number' || !bookId || !chapterId || !iframeRef.current?.contentDocument) {
          return;
        }

        const paragraphs: Paragraph[] = Array.from(
          iframeRef.current.contentDocument.querySelectorAll('p[data-paragraph-index]')
        ).map((paragraph) => ({ content: paragraph.textContent?.trim() ?? '' }));
        if (paragraphIndex < 0 || paragraphIndex >= paragraphs.length) {
          return;
        }

        const paragraphLocation = createParagraphLocation(bookId, chapterId, paragraphs, paragraphIndex);
        setActiveParagraphCommentCount(paragraphCommentCounts[paragraphIndex] ?? 0);
        setParagraphCommentLocation({ bookId, chapterId, paragraphLocation });
      }
    };

    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
    };
  }, [galleryMap, paragraphCommentCounts, routeInfo, selectedBook, selectedChapter]);

  const selectedLightboxImageSrc = useMemo(() => {
    if (!lightboxImageId) {
      return '';
    }

    const image = galleryMap[lightboxImageId];
    if (!image) {
      return '';
    }

    return `${baseUrl}${image.fullSrc.replace(/^\/+/, '')}`;
  }, [baseUrl, galleryMap, lightboxImageId]);

  const handleParagraphModalCommentCountChange = useCallback(
    (commentCount: number) => {
      setActiveParagraphCommentCount(commentCount);

      const paragraphIndex = paragraphCommentLocation?.paragraphLocation?.paragraphIndex;
      if (paragraphIndex === undefined) {
        return;
      }

      setParagraphCommentCounts((previousCounts) => {
        if ((previousCounts[paragraphIndex] ?? 0) === commentCount) {
          return previousCounts;
        }

        if (commentCount <= 0) {
          const nextCounts = { ...previousCounts };
          delete nextCounts[paragraphIndex];
          return nextCounts;
        }

        return {
          ...previousCounts,
          [paragraphIndex]: commentCount,
        };
      });
    },
    [paragraphCommentLocation]
  );

  const commentLocation: PageLocationId | null = useMemo(
    () =>
      routeInfo
        ? { bookId: routeInfo.book, chapterId: routeInfo.chapter }
        : selectedChapter
          ? { bookId: selectedBook, chapterId: selectedChapter }
          : null,
    [routeInfo, selectedBook, selectedChapter]
  );
  const showChapterComments = commentLocation !== null && accessDeniedReason === null;
  const chapterCommentLocationKey = commentLocation ? `${commentLocation.bookId}:${commentLocation.chapterId}` : null;

  const activeCommentTargetKey = useMemo(() => {
    if (!activeCommentTarget || !commentLocation) {
      return null;
    }

    return `${commentLocation.bookId}:${commentLocation.chapterId}:${activeCommentTarget.commentId}:${
      activeCommentTarget.paragraphLocation ? JSON.stringify(activeCommentTarget.paragraphLocation) : 'chapter'
    }:${activeCommentTarget.requestId}`;
  }, [activeCommentTarget, commentLocation]);
  const chapterHighlightedCommentId = activeCommentTarget && !activeCommentTarget.paragraphLocation ? activeCommentTarget.commentId : undefined;
  const paragraphHighlightedCommentId = activeCommentTarget?.paragraphLocation ? activeCommentTarget.commentId : undefined;

  const resolveParagraphElement = useCallback(
    (iframeDocument: Document, paragraphLocation: ParagraphLocation) => {
      const paragraphElements = Array.from(iframeDocument.querySelectorAll('p[data-paragraph-index]'));
      const paragraphs = paragraphElements.map((paragraph) => ({ content: paragraph.textContent?.trim() ?? '' }));
      const locationForLookup: ParagraphLocation = {
        ...paragraphLocation,
        tertiaryKey: { ...paragraphLocation.tertiaryKey },
      };

      const matchedParagraph = findParagraphDev(locationForLookup, paragraphs);
      if (!matchedParagraph) {
        return null;
      }

      const matchedIndex = paragraphs.indexOf(matchedParagraph);
      if (matchedIndex < 0) {
        return null;
      }

      return paragraphElements[matchedIndex] ?? null;
    },
    []
  );

  const flushPendingParagraphScroll = useCallback(() => {
    if (!activeCommentTarget?.paragraphLocation || !activeCommentTargetKey || pendingParagraphScrollTargetKey !== activeCommentTargetKey) {
      return false;
    }

    const iframe = iframeRef.current;
    const scroller = scrollerRef.current;
    const iframeDocument = iframe?.contentDocument;
    if (!iframe || !scroller || !iframeDocument) {
      return false;
    }

    const paragraph = resolveParagraphElement(iframeDocument, activeCommentTarget.paragraphLocation);
    if (!paragraph) {
      return false;
    }

    lastParagraphScrollTargetKeyRef.current = activeCommentTargetKey;
    iframeDocument.querySelectorAll('p.paragraph-comment-target').forEach((element) => {
      if (element !== paragraph) {
        element.classList.remove('paragraph-comment-target');
      }
    });
    paragraph.classList.add('paragraph-comment-target');
    scrollIframeParagraphIntoScroller(scroller, iframe, paragraph);
    setPendingParagraphScrollTargetKey(null);
    return true;
  }, [activeCommentTarget, activeCommentTargetKey, pendingParagraphScrollTargetKey, resolveParagraphElement, scrollerRef]);

  useEffect(() => {
    setShouldLoadChapterComments(false);
    setPendingParagraphScrollTargetKey(null);
    handledCommentTargetKeyRef.current = null;
    lastParagraphScrollTargetKeyRef.current = null;
  }, [chapterCommentLocationKey]);

  useEffect(() => {
    if (!activeCommentTarget || !commentLocation || !isReaderFrameReady || !activeCommentTargetKey) {
      return;
    }

    if (handledCommentTargetKeyRef.current === activeCommentTargetKey) {
      return;
    }

    handledCommentTargetKeyRef.current = activeCommentTargetKey;

    if (activeCommentTarget.paragraphLocation) {
      const targetLocation = {
        ...commentLocation,
        paragraphLocation: activeCommentTarget.paragraphLocation,
      };
      setParagraphCommentLocation(targetLocation);
      setActiveParagraphCommentCount(paragraphCommentCounts[activeCommentTarget.paragraphLocation.paragraphIndex] ?? 0);
      setPendingParagraphScrollTargetKey(activeCommentTargetKey);
      return;
    }

    setShouldLoadChapterComments(true);
    const sentinel = chapterCommentsSentinelRef.current;
    const scroller = scrollerRef.current;
    if (sentinel && scroller) {
      window.requestAnimationFrame(() => {
        scrollElementIntoScroller(scroller, sentinel);
      });
    }
  }, [activeCommentTarget, activeCommentTargetKey, commentLocation, isReaderFrameReady, paragraphCommentCounts, scrollerRef]);

  useEffect(() => {
    if (!isReaderFrameReady || !pendingParagraphScrollTargetKey) {
      return;
    }

    if (lastParagraphScrollTargetKeyRef.current === pendingParagraphScrollTargetKey) {
      return;
    }

    const frameId = window.requestAnimationFrame(() => {
      flushPendingParagraphScroll();
    });

    return () => {
      window.cancelAnimationFrame(frameId);
    };
  }, [flushPendingParagraphScroll, isReaderFrameReady, pendingParagraphScrollTargetKey]);

  useEffect(() => {
    if (shouldLoadChapterComments || !chapterCommentLocationKey || !isReaderFrameReady) {
      return;
    }

    const sentinel = chapterCommentsSentinelRef.current;
    const root = scrollerRef.current;
    if (!sentinel || !root || !('IntersectionObserver' in window)) {
      setShouldLoadChapterComments(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) {
            continue;
          }

          setShouldLoadChapterComments(true);
          observer.disconnect();
          return;
        }
      },
      {
        root,
        rootMargin: '800px 0px',
        threshold: 0,
      }
    );

    observer.observe(sentinel);
    return () => {
      observer.disconnect();
    };
  }, [chapterCommentLocationKey, isReaderFrameReady, scrollerRef, shouldLoadChapterComments]);

  if (!lContext) return <Fragment />;

  const readerBody = accessDeniedReason ? (
    accessDeniedReason === 'login_required' ? (
      <AccessRestrictedMessage />
    ) : (
      <PatreonMessage />
    )
  ) : isLoading ? (
    <div role="status" className="w-full px-4 py-8 text-center" data-reader-load-state="loading">
      Loading chapter…
    </div>
  ) : loadError ? (
    <div role="alert" className="w-full px-4 py-8 text-center" data-reader-load-state="error">
      <p>This chapter could not be loaded.</p>
      <p className="mt-2 text-sm">{loadError}</p>
      <button
        type="button"
        className="mt-4 rounded-lg bg-[#872341] px-5 py-2 font-semibold text-white"
        onClick={() => {
          const chapter = routeInfo?.chapter || selectedChapter;
          const book = routeInfo?.book || selectedBook;
          if (chapter && book && setSelectedChapter) {
            void setSelectedChapter(book, chapter);
          } else if (book && setSelectedBook) {
            void setSelectedBook(book, true);
          }
        }}
      >
        Retry loading chapter
      </button>
    </div>
  ) : (
    <div className="w-full flex">
        <iframe
          ref={iframeRef}
          onLoad={() => {
            injectStyles(iframeRef, { isDarkMode, selectedFont, fontSize }, true);
            setIsReaderFrameReady(true);
          iframeRef.current?.contentWindow?.postMessage(
            {
              type: 'paragraph-comment-counts-updated',
              countsByParagraphIndex: paragraphCommentCounts,
            },
            '*'
          );
          window.requestAnimationFrame(() => {
            flushPendingParagraphScroll();
          });
        }}
        srcDoc={`<html data-reader-document="${encodeURIComponent(`${selectedBook ?? ''}:${normalizeChapterReference(selectedChapter) ?? ''}`)}"><body style="margin: 0;margin-top: -16px;margin-bottom: -16px;"><div style="height:100%">${content}</div></html></body>`}
        className="block min-h-[1px] w-full flex-grow"
        title="Embedded Content"
      />
    </div>
  );

  const showNextChapterButton = !accessDeniedReason;

  return (
    <>
      <div className="w-full px-2 lg:pl-4 lg:pr-0 pb-8">
        {readerBody}

        {showNextChapterButton ? (
          <div className="flex justify-center mt-4 pb-4">
            <button
              className="px-6 py-2 bg-[#872341] hover:scale-105 text-white font-semibold rounded-lg shadow-md transition-all duration-300 focus:outline-none focus:ring-2 focus:ring-blue-400 focus:ring-opacity-50"
              style={{ maxWidth: '200px' }}
              onClick={async (e) => {
                e.currentTarget.blur();
                if (!setSelectedChapter) {
                  return;
                }

                const routeBook = normalizeRouteBookId(params.bookId);
                const routeInfo = parseReaderRoute(params.bookId, params.chapter);
                const book = routeInfo?.book || routeBook || selectedBook;
                const currentChapter =
                  routeInfo?.chapter ||
                  (book && selectedBook === book ? normalizeChapterReference(selectedChapter) : undefined) ||
                  (book ? getStoredSelectedChapter(book) : undefined);
                if (!book || !currentChapter) {
                  return;
                }

                onNextChapter();
                const nextChapter = await getNextChapterForBook(book, currentChapter);
                if (!nextChapter) {
                  if (scrollerRef.current) scrollerRef.current.dataset.readerArrival = '/reader/end';
                  navigate('/reader/end');
                  return;
                }

                const nextChapterReference = nextChapter.chapterId || nextChapter.chapter;
                const nextPath = getReaderRoute(book, nextChapterReference);
                if (scrollerRef.current) scrollerRef.current.dataset.readerArrival = nextPath;
                navigate(nextPath, { state: { readerChapterArrival: nextPath } });
              }}
            >
              Next Chapter
            </button>
          </div>
        ) : null}

        {showChapterComments ? (
          <>
            <div ref={chapterCommentsSentinelRef} className="mt-8 h-px w-full" aria-hidden="true" />
            {shouldLoadChapterComments ? (
              <CommentSection locationId={commentLocation} className="mb-4" highlightedCommentId={chapterHighlightedCommentId} />
            ) : (
              <section
                className={`mx-auto mb-4 w-full max-w-3xl rounded-2xl border px-4 py-5 ${
                  isDarkMode ? 'border-slate-700 bg-slate-900' : 'border-slate-200 bg-slate-50'
                }`}
              >
                <h2 className={`text-xl font-bold ${isDarkMode ? 'text-slate-100' : 'text-slate-950'}`}>Comments</h2>
                <p className={`mt-2 text-sm ${isDarkMode ? 'text-slate-400' : 'text-slate-600'}`}>
                  Comments load when this section gets near the viewport.
                </p>
              </section>
            )}
          </>
        ) : null}
      </div>

      <ImageLightbox
        open={Boolean(lightboxImageId && selectedLightboxImageSrc)}
        imageSrc={selectedLightboxImageSrc}
        imageAlt={lightboxImageId ? `Chapter image ${lightboxImageId}` : 'Chapter image'}
        onClose={() => setLightboxImageId(null)}
      />

      <Dialog
        open={paragraphCommentLocation !== null}
        onClose={() => setParagraphCommentLocation(null)}
        fullWidth
        maxWidth="md"
        slotProps={getAppDialogSlotProps({
          isDarkMode,
          zIndex: 2100,
          paperClassName: 'mx-3 w-full max-w-3xl rounded-2xl shadow-2xl',
          paperAriaLabel: 'Paragraph comments',
          paperSx: { maxHeight: 'calc(100% - 48px)' },
        })}
      >
        {paragraphCommentLocation ? (
          <div className="max-h-[calc(100vh-3rem)] overflow-y-auto p-5">
            <div className="mb-1 flex items-center justify-between gap-3">
              <h2 className={`text-lg font-bold ${isDarkMode ? 'text-slate-100' : 'text-slate-950'}`}>
                {activeParagraphCommentCount} Paragraph Comment{activeParagraphCommentCount === 1 ? '' : 's'}
              </h2>
              <button
                type="button"
                className={`rounded-full px-3 py-1 text-sm font-semibold ${
                  isDarkMode
                    ? 'bg-slate-800 text-slate-100 hover:bg-slate-700'
                    : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
                onClick={() => setParagraphCommentLocation(null)}
              >
                Close
              </button>
            </div>
            <CommentSection
              locationId={paragraphCommentLocation}
              hideDefaultHeader
              highlightedCommentId={paragraphHighlightedCommentId}
              onCommentCountChange={handleParagraphModalCommentCountChange}
            />
          </div>
        ) : null}
      </Dialog>
    </>
  );
};

const scrollElementIntoScroller = (scroller: HTMLDivElement, element: HTMLElement) => {
  const scrollerRect = scroller.getBoundingClientRect();
  const elementRect = element.getBoundingClientRect();
  const nextTop = scroller.scrollTop + (elementRect.top - scrollerRect.top) - Math.max(24, scroller.clientHeight * 0.18);

  scroller.scrollTo({
    top: Math.max(0, nextTop),
    behavior: 'auto',
  });
};

const scrollIframeParagraphIntoScroller = (scroller: HTMLDivElement, iframe: HTMLIFrameElement, paragraph: Element) => {
  const scrollerRect = scroller.getBoundingClientRect();
  const iframeRect = iframe.getBoundingClientRect();
  const paragraphRect = paragraph.getBoundingClientRect();
  const paragraphTopInScroller = iframeRect.top - scrollerRect.top + paragraphRect.top;
  const nextTop = scroller.scrollTop + paragraphTopInScroller - Math.max(24, scroller.clientHeight * 0.22);

  scroller.scrollTo({
    top: Math.max(0, nextTop),
    behavior: 'auto',
  });
};

const injectStyles = (
  iframeRef: React.RefObject<HTMLIFrameElement | null>,
  { isDarkMode, selectedFont, fontSize }: { isDarkMode: boolean; selectedFont: string; fontSize: number },
  initializeEnhancements = false
) => {
  const iframe = iframeRef.current;
  if (iframe) {
    const iframeDocument = iframe.contentDocument;
    // A replaced/provisional iframe document can exist before its head/body.
    // The real load event will initialize the destination document instead.
    if (iframeDocument?.head && iframeDocument.body) {
      let styleElement = iframeDocument.querySelector<HTMLStyleElement>('style[data-reader-settings]');
      if (!styleElement) {
        styleElement = iframeDocument.createElement('style');
        styleElement.dataset.readerSettings = 'true';
        iframeDocument.head.appendChild(styleElement);
      }
      styleElement.textContent = `
        html, body {
          ${navigatorExperiment.selective ? 'touch-action: pan-y pinch-zoom;' : ''}
          ${navigatorExperiment.overscroll ? 'overscroll-behavior-x: none;' : ''}
          margin: 0;
          padding: 0;
          overflow: hidden;
        }
        body { 
          margin: 0; 
          margin-top: -16px;
          margin-bottom: -16px;
          padding: 0; 
          padding-top: 32px; 
          padding-bottom: 16px; 
          width: 100%;
        }

        p {
          position: relative;
          color: ${isDarkMode ? '#ddd' : 'black'};
          font-family: ${selectedFont};
          font-size: ${fontSize}px;
          line-height: 1.6;
          text-align: justify;
          padding: 0.5em 10px;
        }

        p.paragraph-comment-target {
          border-radius: 10px;
          background: ${isDarkMode ? 'rgba(148, 163, 184, 0.12)' : 'rgba(241, 245, 249, 0.92)'};
          box-shadow: inset 0 0 0 1px ${isDarkMode ? 'rgba(148, 163, 184, 0.28)' : 'rgba(148, 163, 184, 0.45)'};
        }

        .paragraph-comment-count {
          display: inline-flex;
          align-items: center;
          justify-content: center;
          min-width: 1.6em;
          height: 1.35em;
          margin-left: 0.45em;
          padding: 0 0.45em;
          border-radius: 999px;
          background: ${isDarkMode ? '#334155' : '#e2e8f0'};
          color: ${isDarkMode ? '#e2e8f0' : '#334155'};
          font-family: ${selectedFont};
          font-size: ${Math.max(11, fontSize - 5)}px;
          font-style: normal;
          font-weight: 700;
          line-height: 1;
          vertical-align: 0.12em;
          cursor: pointer;
        }

        .paragraph-comment-count:hover {
          background: ${isDarkMode ? '#475569' : '#cbd5e1'};
        }

        .paragraph-comment-count:focus {
          outline: 2px solid ${isDarkMode ? '#93c5fd' : '#1d4ed8'};
          outline-offset: 2px;
        }

        .paragraph-comment-button-hit-area {
          position: absolute;
          z-index: 10;
          display: none;
          align-items: center;
          justify-content: center;
          width: min(260px, calc(100% - 16px));
          height: 58px;
        }

        .paragraph-comment-button-hit-area.is-visible {
          display: flex;
        }

        .paragraph-comment-button {
          position: relative;
          display: flex;
          align-items: center;
          justify-content: center;
          height: 34px;
          padding: 0 14px;
          border: 1px solid ${isDarkMode ? '#64748b' : '#94a3b8'};
          border-radius: 999px;
          background: ${isDarkMode ? '#1e293b' : '#ffffff'};
          color: ${isDarkMode ? '#e2e8f0' : '#334155'};
          font-family: ${selectedFont};
          font-size: 13px;
          font-weight: 700;
          line-height: 1;
          box-shadow: 0 8px 18px rgba(15, 23, 42, 0.22);
          cursor: pointer;
        }

        .paragraph-comment-button::after {
          content: '';
          position: absolute;
          left: 50%;
          bottom: -6px;
          width: 10px;
          height: 10px;
          border-right: 1px solid ${isDarkMode ? '#64748b' : '#94a3b8'};
          border-bottom: 1px solid ${isDarkMode ? '#64748b' : '#94a3b8'};
          background: ${isDarkMode ? '#1e293b' : '#ffffff'};
          transform: translateX(-50%) rotate(45deg);
        }

        .paragraph-comment-button:hover {
          background: ${isDarkMode ? '#334155' : '#f8fafc'};
        }

        .paragraph-comment-button:focus {
          outline: 2px solid ${isDarkMode ? '#93c5fd' : '#1d4ed8'};
          outline-offset: 2px;
        }

        .chapter-image-trigger {
          display: flex;
          justify-content: center;
          align-items: center;
          width: fit-content;
          max-width: calc(100% - 20px);
          margin: 16px auto;
          min-height: 44px;
          padding: 8px;
          border: 1px solid ${isDarkMode ? '#4a596f' : '#a5b4c5'};
          border-radius: 10px;
          background: ${isDarkMode ? '#1b2a41' : '#eef2f7'};
          color: ${isDarkMode ? '#f5f7fa' : '#1f2937'};
          font-family: ${selectedFont};
          font-size: ${Math.max(14, fontSize - 1)}px;
          text-align: left;
          cursor: pointer;
          overflow: hidden;
        }

        .chapter-image-trigger img {
          display: block;
          width: auto;
          max-width: min(100%, 320px);
          max-height: 320px;
          height: auto;
          object-fit: contain;
        }

        .chapter-image-trigger:hover {
          filter: brightness(1.05);
        }

        .chapter-image-trigger:focus {
          outline: 2px solid ${isDarkMode ? '#93c5fd' : '#1d4ed8'};
          outline-offset: 2px;
        }
      `;

      if (initializeEnhancements && !iframeDocument.querySelector('script[data-reader-enhancements]')) {
        const scriptElement = iframeDocument.createElement('script');
        scriptElement.dataset.readerEnhancements = 'true';
        scriptElement.textContent = dataViewerIframeScript;
        iframeDocument.head.appendChild(scriptElement);
      }
    }
  }
};
