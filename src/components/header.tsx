import { Fragment, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { type ChapterNavigationEntry, getReaderRoute, LibraryContext, loadNavigationChapters } from '../context/LibraryContext';
import type { SourceType } from '../constants';
import { PatreonContext } from '../context/PatreonContext';
import { Box, useMediaQuery, useTheme } from '@mui/material';
import basicBookData from '../basicBookData';
import { fetchNotificationSummary } from '../comments/comments-api';
import { NotificationsModal } from './notifications-modal';
import { getHeaderHeightPx } from '../header-layout';
import { READER_HEADER_SETTLE_TRANSITION_MS } from '../hooks/useReaderHeaderMotion';

const navigationButtonClassName = 'bg-[#BE3144] h-11 w-11 flex shrink-0 items-center justify-center';

// A native picker remains usable without the drawer document or its link messages.
function ChapterPicker({ book, current, onPick }: { book: SourceType; current?: string; onPick: () => void }) {
  const [entries, setEntries] = useState<ChapterNavigationEntry[]>([]);
  const navigate = useNavigate();
  useEffect(() => {
    let active = true;
    void loadNavigationChapters(book).then(chapters => {
      if (active) setEntries(chapters);
    }).catch(() => { /* The HTML navigator remains independent of metadata failure. */ });
    return () => { active = false; };
  }, [book]);
  if (!entries.length) return null;
  const selected = current && entries.find(entry => entry.chapter === current || entry.chapterId === current);
  return (
    <>
      <span aria-hidden="true"> ▾</span>
      <select aria-label="Jump to chapter" className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        value={selected ? selected.chapterId ?? selected.chapter : ''}
        onChange={event => {
          onPick();
          navigate(getReaderRoute(book, event.target.value));
        }}>
        <option disabled value="">Jump to chapter</option>
        {entries.map(entry => (
          <option key={entry.chapter} value={entry.chapterId ?? entry.chapter}>{entry.title}</option>
        ))}
      </select>
    </>
  );
}

const WebsiteHeader = ({
  isHeaderVisible,
  isReaderRoute,
  hiddenProgress,
  settling,
  finishSettling,
  setNavigatorVisible,
  ref,
}: {
  isHeaderVisible: boolean;
  isReaderRoute: boolean;
  hiddenProgress: number;
  settling: boolean;
  finishSettling: () => void;
  setNavigatorVisible: React.Dispatch<React.SetStateAction<boolean>>;
  ref: React.RefObject<HTMLDivElement | null>;
}) => {
  const navigate = useNavigate();
  const lContext = useContext(LibraryContext);
  const pContext = useContext(PatreonContext);
  const hasTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  // Define responsive styles
  const theme = useTheme();
  const isLargeScreen = useMediaQuery(theme.breakpoints.up('lg'));
  const isPortrait = useMediaQuery('(orientation: portrait)');
  const headerHeight = getHeaderHeightPx({ isPortrait, isLargeScreen });
  const isFullyHidden = isReaderRoute ? hiddenProgress >= 1 && !settling : !isHeaderVisible;
  const canInteract = isReaderRoute ? hiddenProgress === 0 && !settling : isHeaderVisible;

  const [notificationUnreadCount, setNotificationUnreadCount] = useState(0);
  const [notificationLastCheckedAt, setNotificationLastCheckedAt] = useState(0);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [modalUnreadCutoff, setModalUnreadCutoff] = useState<number | null>(null);
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);
  const accountMenuRef = useRef<HTMLDivElement | null>(null);

  const isLoggedIn = pContext?.isLoggedIn ?? false;
  const patreonUserId = pContext?.patreonUserId ?? null;
  const userInfo = pContext?.userInfo ?? null;
  const signedUser = pContext?.signedUser ?? null;
  const notificationOwner = useMemo(
    () =>
      isLoggedIn && userInfo?.userName && patreonUserId && signedUser
        ? { userName: userInfo.userName, patreonUserId, signedUser }
        : null,
    [isLoggedIn, patreonUserId, signedUser, userInfo?.userName]
  );

  useEffect(() => {
    if (!notificationOwner) {
      setNotificationUnreadCount(0);
      setNotificationLastCheckedAt(0);
      setIsNotificationsOpen(false);
      setModalUnreadCutoff(null);
      setIsAccountMenuOpen(false);
      return;
    }

    let cancelled = false;
    void fetchNotificationSummary(notificationOwner)
      .then((summary) => {
        if (cancelled) {
          return;
        }
        setNotificationUnreadCount(summary.unreadCount);
        setNotificationLastCheckedAt(summary.lastCheckedAt);
      })
      .catch(() => {
        if (!cancelled) {
          setNotificationUnreadCount(0);
        }
      });

    return () => {
      cancelled = true;
    };
  }, [notificationOwner]);

  useEffect(() => {
    if (!isAccountMenuOpen) {
      return;
    }

    const handlePointerDown = (event: PointerEvent) => {
      if (!accountMenuRef.current?.contains(event.target as Node)) {
        setIsAccountMenuOpen(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
    };
  }, [isAccountMenuOpen]);

  const openNotifications = () => {
    setModalUnreadCutoff((cutoff) => cutoff ?? notificationLastCheckedAt);
    setIsNotificationsOpen(true);
  };

  const closeNotifications = () => {
    setIsNotificationsOpen(false);
  };

  if (!lContext) return <Fragment />;
  if (!pContext) return <Fragment />;
  const { libraryData: { selectedBook, selectedChapter } } = lContext;
  const { handleLogin, handleLogout } = pContext;
  const title = basicBookData.find((bbd) => bbd.id === selectedBook)?.title ?? 'Error - book not found';

  const handleMobileLogout = () => {
    setIsAccountMenuOpen(false);
    handleLogout();
  };

  return (
    <>
      <Box
        ref={ref}
        data-reader-control="header"
        data-reader-control-open={canInteract ? 'true' : 'false'}
        data-reader-settling={isReaderRoute && settling ? 'true' : 'false'}
        sx={{
          position: isReaderRoute ? 'fixed' : hasTouch && !isHeaderVisible ? 'fixed' : 'relative',
          top: 0,
          zIndex: 1500,
          width: '100%',
          height: headerHeight,
          overflow: 'visible',
          margin: 0,
          border: 0,
          backgroundColor: '#09122C',
          color: '#FFFFFF',
          boxShadow: theme.shadows[4],
          transform: isReaderRoute
            ? `translateY(-${hiddenProgress * 100}%)`
            : isHeaderVisible ? 'translateY(0)' : 'translateY(-100%)',
          transition: isReaderRoute
            ? settling ? `transform ${READER_HEADER_SETTLE_TRANSITION_MS}ms ease-out` : 'none'
            : 'transform 0.225s ease',
          '@media (prefers-reduced-motion: reduce)': {
            transition: 'none',
          },
          visibility: isFullyHidden ? 'hidden' : 'visible',
          pointerEvents: canInteract ? 'auto' : 'none',
        }}
        className="w-full"
        aria-hidden={!canInteract}
        inert={!canInteract}
        onTransitionEnd={(event) => {
          if (isReaderRoute && event.target === event.currentTarget && event.propertyName === 'transform') {
            finishSettling();
          }
        }}
      >
      <Box
        sx={{
          height: headerHeight,
        }}
        className="relative w-full flex items-center justify-between overflow-visible px-4 portrait:px-2"
      >
        <div className="flex items-center my-2 space-x-2">
          <button
            id="toggleNav"
            type="button"
            aria-label="Toggle chapter navigator"
            className={`${navigationButtonClassName} p-2`}
            onClick={() => {
              setNavigatorVisible((old) => !old);
            }}
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="h-full w-full"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M3 6h18M3 12h18M3 18h18" />
            </svg>
          </button>
          <button
            id="home-button"
            aria-label="Home"
            onClick={() => navigate('/')}
            className={`${navigationButtonClassName} p-2`}
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="w-full h-full"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M3 9l9-7 9 7v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V9z" />
              <path d="M9 22V12h6v10" />
            </svg>
          </button>
          <button
            id="patreon-link"
            onClick={() => window.open('https://patreon.com/BenisBoy16', '_blank')}
            className={`${navigationButtonClassName} p-1`}
          >
            <img src="assets/pfp_patreon.png" alt="Patreon" width="36" height="36" className="inline" />
          </button>
        </div>
        <div className="relative flex min-h-11 flex-grow items-center justify-center text-center text-gray-200 focus-within:outline">
          <h1 id="bookTitle" className="text-2xl lg:text-3xl font-bold portrait:text-[14px]">{title}</h1>
          {hasTouch && isReaderRoute && selectedBook && (
            <ChapterPicker key={selectedBook} book={selectedBook} current={selectedChapter} onPick={() => setNavigatorVisible(false)} />
          )}
        </div>
        <div id="patreon-section" className="flex items-center">
          {!isLoggedIn && (
            <button id="patreon-login" className="bg-[#BE3144] px-4 py-1" onClick={handleLogin}>
              Login with Patreon
            </button>
          )}
          {isLoggedIn && (
            <div ref={accountMenuRef} className="relative flex items-center gap-2">
              {notificationOwner ? (
                <button
                  id="notification-bell"
                  type="button"
                  aria-label="Open reply notifications"
                  className="relative flex h-10 w-10 items-center justify-center rounded-full bg-[#BE3144] text-white"
                  onClick={openNotifications}
                >
                  <svg
                    xmlns="http://www.w3.org/2000/svg"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    className="h-5 w-5"
                  >
                    <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
                    <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                  </svg>
                  {notificationUnreadCount > 0 ? (
                    <span className="absolute -bottom-2 -right-2 min-w-5 rounded-full bg-white px-1 text-xs font-bold text-[#872341]">
                      {notificationUnreadCount > 99 ? '99+' : notificationUnreadCount}
                    </span>
                  ) : null}
                </button>
              ) : null}
              <span id="patreon-username" className="ml-2 hidden text-lg font-bold text-white sm:inline portrait:text-[12px]">
                User: <span className="portrait:text-[14px]">{userInfo?.userName}</span>
              </span>
              <button id="patreon-logout" className="hidden bg-[#BE3144] px-4 py-2 sm:inline-block portrait:px-2" onClick={handleLogout}>
                Logout
              </button>
              <button
                id="patreon-mobile-menu"
                type="button"
                aria-label="Open account menu"
                aria-expanded={isAccountMenuOpen}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-[#BE3144] text-white sm:hidden"
                onClick={() => setIsAccountMenuOpen((isOpen) => !isOpen)}
              >
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  className="h-5 w-5"
                >
                  <path d="M4 6h16" />
                  <path d="M4 12h16" />
                  <path d="M4 18h16" />
                </svg>
              </button>
              {isAccountMenuOpen ? (
                <div className="absolute flex flex-col right-0 top-full z-10 mt-2 rounded-xl border border-slate-700 bg-[#09122C] p-3 shadow-2xl sm:hidden">
                  <p className="text-sm font-bold text-white text-nowrap">User: {userInfo?.userName}</p>
                  <button
                    type="button"
                    className="ml-auto mt-3 bg-[#BE3144] px-4 py-2 text-left text-sm font-semibold text-white"
                    onClick={handleMobileLogout}
                  >
                    Logout
                  </button>
                </div>
              ) : null}
            </div>
          )}
        </div>
      </Box>
      </Box>
      {notificationOwner && modalUnreadCutoff !== null ? (
        <NotificationsModal
          open={isNotificationsOpen}
          owner={notificationOwner}
          initialUnreadCutoff={modalUnreadCutoff}
          onClose={closeNotifications}
          onSummaryChange={({ unreadCount, lastCheckedAt }) => {
            setNotificationUnreadCount(unreadCount);
            setNotificationLastCheckedAt(lastCheckedAt);
          }}
        />
      ) : null}
    </>
  );
};

export default WebsiteHeader;
