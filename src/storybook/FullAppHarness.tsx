import { useContext, useLayoutEffect, useState } from 'react';
import { HashRouter } from 'react-router-dom';
import { InnerApp } from '../App';
import { commentLoadCache } from '../comments/comment-load-cache';
import type { SourceType } from '../constants';
import { ConfigurationProvider } from '../context/ConfigurationProvider';
import { LibraryProvider } from '../context/LibraryProvider';
import { ConfigurationContext } from '../context/ConfigurationContext';
import { installCommentsApiMock, type MockCommentsApiState } from './commentsApiMock';
import { MockPatreonProvider } from './MockPatreonProvider';
import { getStorybookChapterManifest, getStorybookChapterSourceUrl, getStorybookFixtureChapter, storybookBookFixtures } from './bookFixtures';

export type FullAppHarnessProps = {
  initialHash?: string;
  isLoggedIn?: boolean;
  isSupporter?: boolean;
  userName?: string;
  selectedBook?: SourceType;
  selectedChapter?: string;
  simulateTouch?: boolean;
  simulateIOS?: boolean;
  showConfigurationTestControls?: boolean;
  showAccessTestControls?: boolean;
  storageState?: Record<string, string>;
  commentsApiMockState?: MockCommentsApiState;
};

type FetchLike = typeof window.fetch;

const STORYBOOK_WTDR_PASSWORD = 'storybook-wtdr-key';

const STORYBOOK_ENCRYPTION_IV = new TextEncoder().encode('fixed_iv_123456_');
const encryptedChapterCache = new Map<string, Promise<string>>();
const keyCache = new Map<string, Promise<CryptoKey>>();

const getRequestUrl = (input: RequestInfo | URL) =>
  typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

const installBookFixtureFetchMock = (fetchImpl: FetchLike): (() => void) => {
  window.fetch = async (input, init) => {
    const requestUrl = getRequestUrl(input);
    const pathname = new URL(requestUrl, window.location.href).pathname;
    const metadataMatch = pathname.match(/\/navigation-data\/(PSSJ|WtDR|SoWB)_chapters\.json$/);
    if (metadataMatch) {
      const book = metadataMatch[1] as SourceType;
      return Response.json(getStorybookChapterManifest(book));
    }

    // URL normalizes the reader's Book/../Book path, including Request inputs.
    const chapterMatch = pathname.match(/\/book-data\/(PSSJ|WtDR|SoWB)\/(.+)$/);
    if (chapterMatch) {
      const book = chapterMatch[1] as SourceType;
      const chapterPath = `${book}/${decodeURIComponent(chapterMatch[2])}`;
      const chapter = getStorybookFixtureChapter(book, chapterPath);
      if (chapter) {
        return new Response(chapter.html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      }
      return new Response('Synthetic Storybook chapter fixture not found.', { status: 404 });
    }

    const sourceMatch = pathname.match(/\/storybook-book-data\/(PSSJ|WtDR|SoWB)\/(.+)$/);
    if (sourceMatch) {
      const book = sourceMatch[1] as SourceType;
      const chapterPath = `${book}/${decodeURIComponent(sourceMatch[2])}`;
      const chapter = getStorybookFixtureChapter(book, chapterPath);
      if (chapter) {
        return new Response(chapter.html, { headers: { 'Content-Type': 'text/html; charset=utf-8' } });
      }
      return new Response('Synthetic Storybook source fixture not found.', { status: 404 });
    }

    return fetchImpl(input, init);
  };

  return () => {
    window.fetch = fetchImpl;
  };
};

const mockedWtDRSecureChapterPaths = new Map(
  storybookBookFixtures.WtDR.filter((chapter) => chapter.isSecured).map((chapter) => [
    `/book-data/WtDR/${chapter.chapter.replace(/^WtDR\//, '').replace(/\\/g, '/')}`,
    getStorybookChapterSourceUrl('WtDR', chapter.chapter),
  ])
);

const getEncryptionKey = (password: string) => {
  const cached = keyCache.get(password);
  if (cached) {
    return cached;
  }

  const promise = (async () => {
    const enc = new TextEncoder();
    const keyMaterial = await window.crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveKey']);

    return window.crypto.subtle.deriveKey(
      {
        name: 'PBKDF2',
        salt: enc.encode('salt_'),
        iterations: 100000,
        hash: 'SHA-256',
      },
      keyMaterial,
      {
        name: 'AES-CBC',
        length: 256,
      },
      false,
      ['encrypt']
    );
  })();

  keyCache.set(password, promise);
  void promise.catch(() => keyCache.delete(password));
  return promise;
};

const bytesToBase64 = (bytes: Uint8Array) => {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }

  return btoa(binary);
};

const encryptString = async (plainText: string, password: string) => {
  const key = await getEncryptionKey(password);
  const ciphertext = await window.crypto.subtle.encrypt(
    { name: 'AES-CBC', iv: STORYBOOK_ENCRYPTION_IV },
    key,
    new TextEncoder().encode(plainText)
  );

  const encryptedBytes = new Uint8Array(STORYBOOK_ENCRYPTION_IV.length + ciphertext.byteLength);
  encryptedBytes.set(STORYBOOK_ENCRYPTION_IV, 0);
  encryptedBytes.set(new Uint8Array(ciphertext), STORYBOOK_ENCRYPTION_IV.length);
  return bytesToBase64(encryptedBytes);
};

const getEncryptedSecureChapter = async (fetchImpl: FetchLike, publicPath: string) => {
  const cached = encryptedChapterCache.get(publicPath);
  if (cached) {
    return cached;
  }

  const promise = (async () => {
    const sourcePath = mockedWtDRSecureChapterPaths.get(publicPath);
    if (!sourcePath) {
      throw new Error(`Unexpected Storybook secure chapter path: ${publicPath}`);
    }
    const sourceResponse = await fetchImpl(sourcePath);
    if (!sourceResponse.ok) {
      throw new Error(`Failed to load Storybook source chapter: ${publicPath}`);
    }

    return encryptString(await sourceResponse.text(), STORYBOOK_WTDR_PASSWORD);
  })();

  encryptedChapterCache.set(publicPath, promise);
  void promise.catch(() => encryptedChapterCache.delete(publicPath));
  return promise;
};

const appStorageKeys = [
  'SELECTED_BOOK',
  'PSSJ_SELECTED_CHAPTER',
  'WtDR_SELECTED_CHAPTER',
  'SoWB_SELECTED_CHAPTER',
  'config_isDarkMode',
  'config_selectedFont',
  'config_fontSize',
  'config_whiteTone',
  'gallery:last-visited-at',
  'patreon_token',
  'PENDING_PATREON_LOGIN',
  'forceRelogin_2025_07',
];

const ConfigurationTestControls = () => {
  const { isDarkMode, setIsDarkMode, fontSize, setFontSize } = useContext(ConfigurationContext);
  return (
    <div className="fixed bottom-2 right-2 z-[3000] flex gap-2">
      <button type="button" aria-label="Test toggle dark mode" onClick={() => setIsDarkMode((value) => !value)}>
        {isDarkMode ? 'Dark' : 'Light'}
      </button>
      <button type="button" aria-label="Test increase font size" onClick={() => setFontSize((value) => value + 1)}>
        Font {fontSize}
      </button>
    </div>
  );
};

const AccessTestControls = ({
  onToggleLogin,
  onToggleSupporter,
}: {
  onToggleLogin: () => void;
  onToggleSupporter: () => void;
}) => (
  <div className="fixed bottom-2 left-2 z-[3000] flex gap-2">
    <button type="button" onClick={onToggleLogin}>
      Test toggle login
    </button>
    <button type="button" onClick={onToggleSupporter}>
      Test toggle supporter
    </button>
  </div>
);

const normalizeHash = (initialHash: string) => {
  if (!initialHash) {
    return '#/';
  }

  return initialHash.startsWith('#') ? initialHash : `#${initialHash}`;
};

const resetAppStorage = () => {
  for (const key of appStorageKeys) {
    window.localStorage.removeItem(key);
  }
};

const installSecureChapterFetchMock = (fetchImpl: FetchLike): (() => void) => {
  window.fetch = async (input, init) => {
    const requestUrl =
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    const pathname = decodeURIComponent(new URL(requestUrl, window.location.href).pathname);
    if (mockedWtDRSecureChapterPaths.has(pathname)) {
      const body = await getEncryptedSecureChapter(fetchImpl, pathname);
      return new Response(body, {
        status: 200,
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
        },
      });
    }

    return fetchImpl(input, init);
  };

  return () => {
    window.fetch = fetchImpl;
  };
};

export const FullAppHarness = ({
  initialHash = '#/',
  isLoggedIn = false,
  isSupporter = false,
  userName = 'Storybook Reader',
  selectedBook,
  selectedChapter,
  simulateTouch = false,
  simulateIOS = false,
  showConfigurationTestControls = false,
  showAccessTestControls = false,
  storageState,
  commentsApiMockState,
}: FullAppHarnessProps) => {
  const [isReady, setIsReady] = useState(false);
  const [harnessLoggedIn, setHarnessLoggedIn] = useState(isLoggedIn);
  const [harnessSupporter, setHarnessSupporter] = useState(isSupporter);

  useLayoutEffect(() => {
    setHarnessLoggedIn(isLoggedIn);
    setHarnessSupporter(isSupporter);
  }, [isLoggedIn, isSupporter]);

  useLayoutEffect(() => {
    const previousHash = window.location.hash;
    const previousMaxTouchPoints = Object.getOwnPropertyDescriptor(window.navigator, 'maxTouchPoints');
    const previousUserAgent = Object.getOwnPropertyDescriptor(window.navigator, 'userAgent');
    const previousPlatform = Object.getOwnPropertyDescriptor(window.navigator, 'platform');
    if (simulateTouch || simulateIOS) {
      Object.defineProperty(window.navigator, 'maxTouchPoints', { configurable: true, value: 1 });
    }
    if (simulateIOS) {
      Object.defineProperty(window.navigator, 'maxTouchPoints', { configurable: true, value: 5 });
      Object.defineProperty(window.navigator, 'userAgent', { configurable: true, value: 'Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1' });
      Object.defineProperty(window.navigator, 'platform', { configurable: true, value: 'MacIntel' });
    }
    const restoreBookFixtureFetch = installBookFixtureFetchMock(window.fetch.bind(window));
    const restoreSecureChapterFetch = installSecureChapterFetchMock(window.fetch.bind(window));
    // Different mock datasets reuse the same chapter and signed-in reader.
    // Never reuse another story's cached thread promise for that identity.
    if (commentsApiMockState) commentLoadCache.clear();
    const restoreCommentsApiFetch = commentsApiMockState
      ? installCommentsApiMock(window.fetch.bind(window), commentsApiMockState)
      : undefined;

    resetAppStorage();
    if (selectedBook) {
      window.localStorage.setItem('SELECTED_BOOK', selectedBook);
    }
    if (selectedBook && selectedChapter) {
      window.localStorage.setItem(`${selectedBook}_SELECTED_CHAPTER`, selectedChapter);
    }
    if (storageState) {
      for (const [key, value] of Object.entries(storageState)) {
        window.localStorage.setItem(key, value);
      }
    }

    window.history.replaceState({}, document.title, `${window.location.pathname}${window.location.search}${normalizeHash(initialHash)}`);
    setIsReady(true);

    return () => {
      setIsReady(false);
      restoreCommentsApiFetch?.();
      if (commentsApiMockState) commentLoadCache.clear();
      restoreSecureChapterFetch();
      restoreBookFixtureFetch();
      resetAppStorage();
      if (previousMaxTouchPoints) {
        Object.defineProperty(window.navigator, 'maxTouchPoints', previousMaxTouchPoints);
      } else {
        Reflect.deleteProperty(window.navigator, 'maxTouchPoints');
      }
      if (previousUserAgent) {
        Object.defineProperty(window.navigator, 'userAgent', previousUserAgent);
      } else {
        Reflect.deleteProperty(window.navigator, 'userAgent');
      }
      if (previousPlatform) {
        Object.defineProperty(window.navigator, 'platform', previousPlatform);
      } else {
        Reflect.deleteProperty(window.navigator, 'platform');
      }
      window.history.replaceState({}, document.title, `${window.location.pathname}${window.location.search}${previousHash}`);
    };
  }, [commentsApiMockState, initialHash, selectedBook, selectedChapter, simulateIOS, simulateTouch, storageState]);

  if (!isReady) {
    return null;
  }

  return (
    <HashRouter>
      <MockPatreonProvider
        isLoggedIn={harnessLoggedIn}
        isSupporter={harnessSupporter}
        userName={userName}
        encryptionPasswordV2={{
          WtDR: STORYBOOK_WTDR_PASSWORD,
        }}
      >
        <LibraryProvider>
          <ConfigurationProvider>
        <InnerApp />
        {showConfigurationTestControls ? <ConfigurationTestControls /> : null}
        {showAccessTestControls ? (
          <AccessTestControls
            onToggleLogin={() => setHarnessLoggedIn((value) => !value)}
            onToggleSupporter={() => setHarnessSupporter((value) => !value)}
          />
        ) : null}
          </ConfigurationProvider>
        </LibraryProvider>
      </MockPatreonProvider>
    </HashRouter>
  );
};
