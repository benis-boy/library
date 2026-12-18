import { Box } from '@mui/material';
import React, { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { GalleryNavigator } from './components/gallery/GalleryNavigator';
import { GalleryTagOption } from './components/gallery/tagUtils';
import WebsiteHeader from './components/header';
import { Navigator } from './components/navigator';
import { ConfigurationProvider } from './context/ConfigurationProvider';
import { getHeaderHeight, HEADER_VISIBLE_SCROLLER_CLASSES } from './header-layout';
import { DEFAULT_BOOK, getReaderRoute, parseReaderRoute } from './context/LibraryContext';
import { LibraryProvider } from './context/LibraryProvider';
import { PatreonProvider } from './context/PatreonProvider';
import { setReaderScroll } from './storage/appStorage';
import { capturePassage } from './readerPassage';
import { useNavigatorSwipe } from './hooks/useNavigatorSwipe';
import { navigatorExperiment } from './navigatorExperiment';
import { useReaderHeaderMotion } from './hooks/useReaderHeaderMotion';

const Homepage = lazy(() => import('./components/homepage').then((module) => ({ default: module.Homepage })));
const GalleryPage = lazy(() =>
  import('./components/gallery/GalleryPage').then((module) => ({ default: module.GalleryPage }))
);
const ConfigurationView = lazy(() =>
  import('./components/ConfigurationView').then((module) => ({ default: module.ConfigurationView }))
);
const DataViewer = lazy(() => import('./components/data-viewer').then((module) => ({ default: module.DataViewer })));
const EndOfBookMessage = lazy(() => import('./components/endOfBook'));

const ROUTE_PATHS = {
  home: '/',
  gallery: '/gallery',
  settings: '/settings',
  readerBookChapter: '/reader/:bookId/:chapter',
  readerBook: '/reader/:bookId',
  readerEnd: '/reader/end',
} as const;

// color palette https://colorhunt.co/palette/09122c872341be3144e17564

export function InnerApp() {
  const location = useLocation();
  const isReaderRoute = location.pathname.startsWith('/reader/');
  const isGalleryRoute = location.pathname === ROUTE_PATHS.gallery;
  const hasTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  const [isNavigatorVisible, setIsNavigatorVisible] = useState(() => !hasTouch);
  const [galleryTagOptions, setGalleryTagOptions] = useState<GalleryTagOption[]>([]);
  const previousReaderRouteRef = useRef(isReaderRoute);
  const scrollerRef = useRef<HTMLDivElement>(null);
  const appRootRef = useRef<HTMLDivElement>(null);
  const drawerRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const scrollSaveTimeoutRef = useRef<number | undefined>(undefined);

  const [headerHeight, setHeaderHeight] = useState<number>(() => getHeaderHeight({
    isPortrait: window.matchMedia('(orientation: portrait)').matches,
    isLargeScreen: window.matchMedia('(min-width: 1200px)').matches,
  }));

  useLayoutEffect(() => {
    // Mark the route commit before loading can remove/shrink the old iframe.
    // Arrival is lifecycle state, not a timed input-suppression window.
    if (isReaderRoute && scrollerRef.current) {
      scrollerRef.current.dataset.readerArrival = location.pathname;
      if (location.pathname === ROUTE_PATHS.readerEnd) {
        const previousTop = scrollerRef.current.scrollTop;
        scrollerRef.current.scrollTop = 0;
        if (scrollerRef.current.scrollTop !== previousTop) {
          scrollerRef.current.dataset.readerHeaderAdjustTo = '0';
        } else {
          delete scrollerRef.current.dataset.readerHeaderAdjustTo;
        }
        delete scrollerRef.current.dataset.readerArrival;
      }
    } else if (scrollerRef.current) {
      delete scrollerRef.current.dataset.readerArrival;
    }
  }, [isReaderRoute, location.pathname]);

  useLayoutEffect(() => {
    const header = headerRef.current;
    if (!header) {
      return;
    }
    const updateHeight = () => {
      const nextHeight = header.getBoundingClientRect().height;
      if (nextHeight > 0) {
        setHeaderHeight(nextHeight);
      }
    };
    updateHeight();
    const observer = new ResizeObserver(updateHeight);
    observer.observe(header);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const scroller = scrollerRef.current;
    return () => {
      if (scroller) {
        delete scroller.dataset.readerHeaderAdjustTo;
      }
    };
  }, []);

  const headerMotion = useReaderHeaderMotion({
    rootRef: appRootRef,
    scrollerRef,
    headerRef,
    enabled: isReaderRoute,
    ignoreRestoreUntil: !hasTouch,
    routeKey: location.pathname,
    headerHeight,
  });
  const isMotionReaderRoute = isReaderRoute;
  const isHeaderVisible = isMotionReaderRoute ? headerMotion.hiddenProgress < 1 : true;
  const { reconcileProgrammaticScroll } = headerMotion;
  const [readerHeaderSpacerHeight, setReaderHeaderSpacerHeight] = useState<number>(headerHeight);
  const readerHeaderSpacerHeightRef = useRef(headerHeight);
  const pendingSpacerScrollRef = useRef<{ previousTop: number; delta: number } | null>(null);

  useLayoutEffect(() => {
    if (previousReaderRouteRef.current && !isReaderRoute) {
      pendingSpacerScrollRef.current = null;
      headerMotion.reset();
      if (scrollerRef.current) {
        delete scrollerRef.current.dataset.readerHeaderAdjustTo;
      }
      readerHeaderSpacerHeightRef.current = headerHeight;
      setReaderHeaderSpacerHeight(headerHeight);
    }
    if (!previousReaderRouteRef.current && isReaderRoute) {
      const spacerHeight = headerMotion.hiddenProgress >= 1 ? 0 : headerHeight;
      readerHeaderSpacerHeightRef.current = spacerHeight;
      setReaderHeaderSpacerHeight(spacerHeight);
    }
    previousReaderRouteRef.current = isReaderRoute;
  }, [headerHeight, headerMotion, isReaderRoute]);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!isMotionReaderRoute || !scroller) {
      return;
    }

    const syncSpacerToPaintedHeader = (flush = false) => {
      const header = headerRef.current;
      if (!header) return;
      const visibleHeaderHeight = Math.min(
        headerHeight,
        Math.max(0, header.getBoundingClientRect().bottom - scroller.getBoundingClientRect().top)
      );
      const spacerDelta = visibleHeaderHeight - readerHeaderSpacerHeightRef.current;
      if (spacerDelta === 0) return;

      pendingSpacerScrollRef.current = { previousTop: scroller.scrollTop, delta: spacerDelta };
      readerHeaderSpacerHeightRef.current = visibleHeaderHeight;
      const updateSpacer = () => setReaderHeaderSpacerHeight(visibleHeaderHeight);
      if (flush) flushSync(updateSpacer);
      else updateSpacer();
    };

    syncSpacerToPaintedHeader();
    if (!headerMotion.settling) return;

    let frameId = 0;
    const sampleSettlingPaint = () => {
      syncSpacerToPaintedHeader(true);
      frameId = window.requestAnimationFrame(sampleSettlingPaint);
    };
    frameId = window.requestAnimationFrame(sampleSettlingPaint);
    return () => window.cancelAnimationFrame(frameId);
  }, [
    headerHeight,
    headerMotion.hiddenProgress,
    headerMotion.settling,
    isMotionReaderRoute,
  ]);

  useLayoutEffect(() => {
    const adjustment = pendingSpacerScrollRef.current;
    const scroller = scrollerRef.current;
    if (!adjustment || !scroller || !isMotionReaderRoute) return;
    if (readerHeaderSpacerHeight !== readerHeaderSpacerHeightRef.current) return;
    pendingSpacerScrollRef.current = null;
    // React has now committed the painted spacer. Growing it before writing
    // scrollTop avoids clamping against the OLD scroll range; shrinking it is
    // likewise reconciled after the browser's layout clamp, before input resumes.
    const maximum = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
    const nextTop = adjustment.previousTop > 1
      ? Math.min(maximum, Math.max(0, adjustment.previousTop + adjustment.delta))
      : Math.min(maximum, adjustment.previousTop);
    scroller.scrollTop = nextTop;
    reconcileProgrammaticScroll(Math.max(0, scroller.scrollTop), maximum);
  }, [isMotionReaderRoute, readerHeaderSpacerHeight, reconcileProgrammaticScroll]);

  const activeReaderRoute = useMemo(() => {
    const match = location.pathname.match(/^\/reader\/([^/]+)\/([^/]+)$/);
    return parseReaderRoute(match?.[1], match?.[2]);
  }, [location.pathname]);

  const saveReaderScrollNow = useCallback(
    (scroller: HTMLDivElement | null = scrollerRef.current, leaving = false) => {
      if (!activeReaderRoute || !scroller || scroller.hasAttribute('data-reader-arrival')) return;
      const frame = scroller.querySelector<HTMLIFrameElement>('iframe[title="Embedded Content"]');
      const identity = encodeURIComponent(`${activeReaderRoute.book}:${activeReaderRoute.chapter}`);
      if (!frame || frame.contentDocument?.documentElement?.dataset.readerDocument !== identity) return;

      const payload = {
        chapter: activeReaderRoute.chapter,
        passage: capturePassage(scroller, frame),
        scrollTop: scroller.scrollTop,
        scrollHeight: scroller.scrollHeight,
        clientHeight: scroller.clientHeight,
        updatedAt: Date.now(),
      };
      setReaderScroll(activeReaderRoute.book, payload);
      // The router may already have pushed Home. Don't attach the outgoing
      // reader's payload to the destination history entry.
      if (leaving) return;
      window.history.replaceState(
        { ...window.history.state, readerScroll: payload },
        document.title,
        window.location.href
      );
    },
    [activeReaderRoute]
  );

  const scheduleReaderScrollSave = useCallback(
    (scroller: HTMLDivElement) => {
      if (!activeReaderRoute || scrollSaveTimeoutRef.current !== undefined) {
        return;
      }

      scrollSaveTimeoutRef.current = window.setTimeout(() => {
        scrollSaveTimeoutRef.current = undefined;
        saveReaderScrollNow(scroller);
      }, 250);
    },
    [activeReaderRoute, saveReaderScrollNow]
  );

  const experimentActive = isReaderRoute && location.pathname !== ROUTE_PATHS.readerEnd && navigatorExperiment.edge;
  useLayoutEffect(() => {
    if (!experimentActive || !navigatorExperiment.overscroll) return;
    const style = document.createElement('style');
    style.textContent = 'html, body, body #root { overscroll-behavior-x: none; }';
    document.head.appendChild(style);
    return () => style.remove();
  }, [experimentActive]);

  useNavigatorSwipe({
    rootRef: isNavigatorVisible ? drawerRef : appRootRef,
    enabled: hasTouch && !isGalleryRoute && (isNavigatorVisible || isReaderRoute),
    allowLeftEdge: experimentActive && !isNavigatorVisible,
    open: isNavigatorVisible,
    setOpen: setIsNavigatorVisible,
  });

  const [drawerWidth, setDrawerWidth] = useState(0);
  useEffect(() => {
    if (drawerRef.current) {
      setDrawerWidth(drawerRef.current.getBoundingClientRect().width);
    }
  }, [isNavigatorVisible]);

  const handleScroll = useCallback(
    (e: React.UIEvent<HTMLDivElement, UIEvent>) => {
      const scroller = e.currentTarget;
      const restoreUntil = Number(scroller.dataset.readerRestoreUntil || 0);
      if (scroller.hasAttribute('data-reader-arrival') || restoreUntil > Date.now()) {
        return;
      }

      scheduleReaderScrollSave(scroller);
    },
    [scheduleReaderScrollSave]
  );

  useEffect(() => {
    const flushReaderScroll = () => {
      if (scrollSaveTimeoutRef.current !== undefined) {
        window.clearTimeout(scrollSaveTimeoutRef.current);
        scrollSaveTimeoutRef.current = undefined;
      }
      saveReaderScrollNow();
    };

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushReaderScroll();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', flushReaderScroll);
    window.addEventListener('beforeunload', flushReaderScroll);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', flushReaderScroll);
      window.removeEventListener('beforeunload', flushReaderScroll);
      // DataViewer captures the outgoing document before it is removed. At
      // passive cleanup this same scroller can already contain Home instead.
      if (scrollSaveTimeoutRef.current !== undefined) {
        window.clearTimeout(scrollSaveTimeoutRef.current);
        scrollSaveTimeoutRef.current = undefined;
      }
    };
  }, [saveReaderScrollNow]);

  return (
    <div ref={appRootRef} className="w-full h-full" data-reader-reveal-surface="true">
      <WebsiteHeader
        isHeaderVisible={isHeaderVisible}
        isReaderRoute={isMotionReaderRoute}
        hiddenProgress={isMotionReaderRoute ? headerMotion.hiddenProgress : 0}
        settling={isMotionReaderRoute && headerMotion.settling}
        finishSettling={headerMotion.finishSettling}
        setNavigatorVisible={setIsNavigatorVisible}
        ref={headerRef}
      />
      {isGalleryRoute ? (
        <GalleryNavigator
          open={isNavigatorVisible}
          setOpen={setIsNavigatorVisible}
          ref={drawerRef}
          isHeaderVisible={isHeaderVisible}
          tagOptions={galleryTagOptions}
        />
      ) : (
        <Navigator
          open={isNavigatorVisible}
          setOpen={setIsNavigatorVisible}
          ref={drawerRef}
          isHeaderVisible={isHeaderVisible}
        />
      )}
      <Box
        ref={scrollerRef}
        tabIndex={isMotionReaderRoute ? -1 : undefined}
        role={isMotionReaderRoute ? 'region' : undefined}
        aria-label={isMotionReaderRoute ? 'Chapter reader' : undefined}
        sx={{
          paddingLeft: !hasTouch && isNavigatorVisible ? `${drawerWidth}px` : 0,
          marginTop: isMotionReaderRoute ? 0 : isHeaderVisible ? 0 : `${hasTouch ? 0 : -headerHeight}px`,
          height: isMotionReaderRoute ? '100vh' : undefined,
          minHeight: isMotionReaderRoute ? '100vh' : undefined,
          maxHeight: isMotionReaderRoute ? '100vh' : undefined,
          transition: isMotionReaderRoute ? 'none' : 'all 0.3s ease',
          // Header-spacer compensation is explicit; browser anchoring must not
          // apply the same displacement a second time during direct tracking.
          overflowAnchor: isMotionReaderRoute ? 'none' : undefined,
          // Keep a clamped reading gesture with its actual scroll owner instead
          // of chaining it into page pull-to-refresh/browser overscroll.
          overscrollBehaviorY: isMotionReaderRoute ? 'none' : undefined,
          overscrollBehaviorX: experimentActive && navigatorExperiment.overscroll ? 'none' : undefined,
          touchAction: experimentActive && navigatorExperiment.selective ? 'pan-y pinch-zoom' : undefined,
        }}
        className={`app-scroll-container flex flex-col overflow-auto ${isMotionReaderRoute ? 'max-h-[100vh] min-h-[100vh]' : `${isHeaderVisible ? HEADER_VISIBLE_SCROLLER_CLASSES : 'max-h-[100vh] min-h-[100vh]'}`}`}
        onScroll={handleScroll}
      >
        {isMotionReaderRoute && readerHeaderSpacerHeight > 0 ? (
          <div
            data-reader-header-spacer="true"
            aria-hidden="true"
            style={{ height: readerHeaderSpacerHeight, flex: '0 0 auto' }}
          />
        ) : null}
        <Suspense fallback={null}>
          <Routes>
            <Route path={ROUTE_PATHS.home} element={<Homepage />} />
            <Route path={ROUTE_PATHS.gallery} element={<GalleryPage onTagOptionsChange={setGalleryTagOptions} />} />
            <Route path={ROUTE_PATHS.settings} element={<ConfigurationView />} />
            <Route path={ROUTE_PATHS.readerBookChapter} element={<DataViewer scrollerRef={scrollerRef} onNextChapter={headerMotion.preserveHiddenOnNext} saveScroll={saveReaderScrollNow} />} />
            <Route path={ROUTE_PATHS.readerBook} element={<DataViewer scrollerRef={scrollerRef} onNextChapter={headerMotion.preserveHiddenOnNext} saveScroll={saveReaderScrollNow} />} />
            <Route path="/reader" element={<Navigate to={getReaderRoute(DEFAULT_BOOK)} replace />} />
            <Route path={ROUTE_PATHS.readerEnd} element={<EndOfBookMessage />} />
            <Route path="*" element={<Navigate to={ROUTE_PATHS.home} replace />} />
          </Routes>
        </Suspense>
      </Box>
    </div>
  );
}

const App = () => (
  <PatreonProvider>
    <LibraryProvider>
      <ConfigurationProvider>
        <InnerApp />
      </ConfigurationProvider>
    </LibraryProvider>
  </PatreonProvider>
);

export default App;
