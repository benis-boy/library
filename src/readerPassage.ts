import type { ReaderPassage } from './storage/appStorage';

// Store a position within a paragraph, never chapter text. Use the midpoint
// so a taller header or a shorter landscape viewport won't obscure the anchor.
export function capturePassage(scroller: HTMLElement, frame: HTMLIFrameElement): ReaderPassage | undefined {
  const doc = frame.contentDocument;
  if (!doc || scroller.scrollTop <= 1) return;
  const y = scroller.getBoundingClientRect().top + scroller.clientHeight / 2 - frame.getBoundingClientRect().top;
  if (y < 0 || y >= frame.clientHeight) return;
  const paragraph = doc.elementFromPoint(frame.clientWidth / 2, y)?.closest('p[data-paragraph-index]');
  if (!paragraph) return;
  const rect = paragraph.getBoundingClientRect();
  if (!rect.height) return;
  const style = getComputedStyle(paragraph);
  return {
    index: Number(paragraph.getAttribute('data-paragraph-index')),
    fraction: Math.min(1, Math.max(0, (y - rect.top) / rect.height)),
    width: frame.clientWidth,
    font: `${style.fontSize} ${style.fontFamily}`,
  };
}

export function reflowTop(scroller: HTMLElement, frame: HTMLIFrameElement, passage: ReaderPassage) {
  const paragraph = frame.contentDocument?.querySelector(`p[data-paragraph-index="${passage.index}"]`);
  if (!paragraph) return;
  const style = getComputedStyle(paragraph);
  if (frame.clientWidth === passage.width && `${style.fontSize} ${style.fontFamily}` === passage.font) return;
  const rect = paragraph.getBoundingClientRect();
  return scroller.scrollTop + frame.getBoundingClientRect().top - scroller.getBoundingClientRect().top +
    rect.top + rect.height * passage.fraction - scroller.clientHeight / 2;
}
