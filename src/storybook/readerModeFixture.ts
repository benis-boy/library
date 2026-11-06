import sourceManifest from '../../public/navigation-data/WtDR_chapters.json';
import type { SourceType } from '../constants';
import { toThreadLocationKey } from '../comments/dataModel';
import type { MockCommentsApiState } from './commentsApiMock';

type SourceChapter = {
  chapterId?: string;
  chapter: string;
  title: string;
  isSecured: boolean;
  contentVersion?: string;
  volume?: string;
};

export type ReaderModeChapter = {
  chapterId: string;
  chapter: string;
  title: string;
  isSecured: false;
  contentVersion?: string;
  volume?: string;
  marker: string;
  html: string;
};

const bookId: SourceType = 'WtDR';
const sourceChapters = (sourceManifest as { chapters: SourceChapter[] }).chapters;

const createScrollableHtml = (marker: string) => {
  const paragraphs = Array.from({ length: 36 }, (_, index) => {
    const text = `Reader fixture ${marker}, paragraph ${index + 1}. This generated text is intentionally long enough to make chapter scrolling available in the portrait reader.`;
    return `<p>${text}</p>`;
  });

  return `<main><p data-reader-mode-chapter="${marker}">${marker}</p>${paragraphs.join('')}</main>`;
};

export const readerModeChapters: ReaderModeChapter[] = sourceChapters.map((source, index) => {
  const chapterId = source.chapterId?.trim();
  if (!chapterId) {
    throw new Error(`Reader-mode fixture requires a stable chapterId for ${source.title}`);
  }

  const chapter = source.chapter.replace(/\\/g, '/');
  const marker = `reader-mode-${index + 1}-${chapterId}`;
  return {
    chapterId,
    chapter,
    title: source.title,
    // Test chapters are deliberately unlocked; production metadata remains untouched.
    isSecured: false,
    ...(source.contentVersion ? { contentVersion: source.contentVersion } : {}),
    ...(source.volume ? { volume: source.volume } : {}),
    marker,
    html: createScrollableHtml(marker),
  };
});

export const readerModeMetadata = {
  bookId,
  chapters: readerModeChapters.map(({ chapterId, chapter, title, isSecured, contentVersion, volume }) => ({
    chapterId,
    chapter,
    title,
    isSecured,
    ...(contentVersion ? { contentVersion } : {}),
    ...(volume ? { volume } : {}),
  })),
};

// Real React-rendered comments provide space below Next without mutating its managed DOM.
export const readerModeComments: MockCommentsApiState = {
  notificationsBySignedUser: {},
  threadsByLocationKey: Object.fromEntries(readerModeChapters.map(({ chapterId, marker }) => {
    const locationId = { bookId, chapterId };
    const rootCommentId = `comment-${marker}`;
    return [toThreadLocationKey(locationId), [{
      locationId,
      rootCommentId,
      commentsById: {
        [rootCommentId]: {
          timestamp: 1,
          userName: 'Fixture reader',
          text: Array.from({ length: 12 }, () => `A generated reader comment for ${marker}.`).join(' '),
          imageUrl: null,
          replyIds: [],
        },
      },
    }]];
  })),
};

const getRequestPath = (input: RequestInfo | URL) => {
  const rawUrl = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  return decodeURIComponent(new URL(rawUrl, window.location.href).pathname).replace(/\\/g, '/');
};

export const installReaderModeFixture = (fetchImpl: typeof window.fetch) => {
  window.fetch = async (input, init) => {
    const path = getRequestPath(input);
    if (path.endsWith('/navigation-data/WtDR_chapters.json')) {
      return new Response(JSON.stringify(readerModeMetadata), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const bookDataIndex = path.lastIndexOf('/book-data/');
    if (bookDataIndex >= 0) {
      const normalizedChapterPath = path.slice(bookDataIndex + '/book-data/'.length);
      const chapter = readerModeChapters.find((entry) => `WtDR/${entry.chapter.slice('WtDR/'.length)}` === normalizedChapterPath);
      if (chapter) {
        return new Response(chapter.html, {
          status: 200,
          headers: { 'Content-Type': 'text/html; charset=utf-8' },
        });
      }
    }

    return fetchImpl(input, init);
  };

  return () => {
    window.fetch = fetchImpl;
  };
};
