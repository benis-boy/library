import type { TestRunnerConfig } from '@storybook/test-runner';

const portraitViewportsByStory: Record<string, { width: number; height: number }> = {
  'app-whole-app--touch-header-controls-match-at-375-x-812': { width: 375, height: 812 },
  'app-whole-app--touch-header-controls-match-at-390-x-844': { width: 390, height: 844 },
  'reader-mode--ordinary-reading-keeps-hidden-controls-hidden': { width: 390, height: 844 },
  'reader-mode--natural-reading-entry-hides-controls': { width: 390, height: 844 },
  'reader-mode--leaving-reading-restores-controls': { width: 390, height: 844 },
  'reader-mode--reveal-gestures-require-designated-origins': { width: 390, height: 844 },
  'reader-mode--released-or-canceled-gestures-leave-reading-usable': { width: 390, height: 844 },
  'reader-mode--navigator-cancellation-leaves-reading-usable': { width: 390, height: 844 },
  'reader-mode--released-gestures-leave-reading-usable': { width: 390, height: 844 },
  'reader-mode--next-chapter-lands-at-top-even-for-a-visited-chapter': { width: 390, height: 844 },
  'reader-mode--next-chapter-traverses-the-complete-story-with-controls-hidden': { width: 390, height: 844 },
  'app-whole-app--touch-navigator-starts-visible': { width: 390, height: 844 },
};
const defaultViewport = { width: 1280, height: 720 };

const config: TestRunnerConfig = {
  async preVisit(page, context) {
    await page.setViewportSize(portraitViewportsByStory[context.id] ?? defaultViewport);
  },
};

export default config;
