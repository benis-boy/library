import type { SourceType } from '../constants';

export type StorybookChapterFixture = {
  chapterId: string;
  chapter: string;
  title: string;
  isSecured: boolean;
  contentVersion?: string;
  volume?: string;
  html: string;
};

const makeChapterHtml = (book: SourceType, chapterNumber: number, paragraphCount = 3) =>
  `<html><body>${Array.from(
    { length: paragraphCount },
    (_, index) => `<p>Synthetic ${book} chapter ${chapterNumber}, distinct paragraph ${index + 1}, supports reader and comment interaction checks.</p>`
  ).join('')}</body></html>`;

const makeChapter = (
  book: SourceType,
  chapterNumber: number,
  chapterId: string,
  isSecured = false,
  paragraphCount = 3,
  title = `Synthetic ${book} Chapter ${chapterNumber}`
): StorybookChapterFixture => ({
  chapterId,
  chapter: `${book}/${String(chapterNumber).padStart(2, '0')}-synthetic-chapter.html`,
  title,
  isSecured,
  contentVersion: 'storybook-fixture-v1',
  ...(book === 'PSSJ' ? { volume: 'Synthetic Volume' } : {}),
  html: makeChapterHtml(book, chapterNumber, paragraphCount),
});

export const storybookBookFixtures: Record<SourceType, StorybookChapterFixture[]> = {
  PSSJ: [
    makeChapter('PSSJ', 1, '41b0db3f', false, 13, '01 I choose you?'),
    makeChapter('PSSJ', 2, '6f78ef97', false, 3, '02 Watch out world, here I come!'),
  ],
  WtDR: [
    makeChapter('WtDR', 1, '0f785afd', false, 3, "01 Bloody Mary's Mansion"),
    makeChapter('WtDR', 2, '88683d56', false, 3, '02 The Terrible Terror Of Albury'),
    makeChapter('WtDR', 3, 'ad64c490', false, 3, '03 So Deadly And Dastardly'),
    makeChapter('WtDR', 4, '173d917e', true, 3, "04 Albury's Haunted House"),
  ],
  SoWB: [
    makeChapter('SoWB', 1, '5834f88d', false, 3, '01 Brand New Day in Hell'),
    makeChapter('SoWB', 2, '3bc825ba', false, 3, '02 Birmingham'),
  ],
};

export const getStorybookChapterManifest = (book: SourceType) => ({
  bookId: book,
  chapters: storybookBookFixtures[book].map((fixture) => ({
    chapterId: fixture.chapterId,
    chapter: fixture.chapter,
    title: fixture.title,
    isSecured: fixture.isSecured,
    contentVersion: fixture.contentVersion,
    ...(fixture.volume ? { volume: fixture.volume } : {}),
  })),
});

export const getStorybookChapterSourceUrl = (book: SourceType, chapterPath: string) => {
  const normalizedChapterPath = chapterPath.replace(/\\/g, '/');
  const expectedPrefix = `${book}/`;
  if (!normalizedChapterPath.startsWith(expectedPrefix)) {
    throw new Error(`Unexpected Storybook chapter path for ${book}: ${chapterPath}`);
  }

  return `/storybook-book-data/${normalizedChapterPath
    .split('/')
    .map((segment) => encodeURIComponent(segment))
    .join('/')}`;
};

export const getStorybookFixtureChapter = (book: SourceType, chapterPath: string) => {
  const normalizedChapterPath = chapterPath.replace(/\\/g, '/');
  return storybookBookFixtures[book].find((chapter) => chapter.chapter === normalizedChapterPath);
};

export const createStorybookNavigationHtml = (book: SourceType) => {
  const links = storybookBookFixtures[book]
    .map((chapter) => {
      const paidArgument = chapter.isSecured ? ', true' : '';
      const paidMarker = chapter.isSecured ? ' <span aria-label="Supporter chapter">$</span>' : '';
      return `<li><a href="#" onclick="loadContent('${chapter.chapterId}'${paidArgument}); return false;">${chapter.title}${paidMarker}</a></li>`;
    })
    .join('\n');

  return `<!doctype html><html><head><meta charset="utf-8"></head><body><ul>${links}</ul></body></html>`;
};
