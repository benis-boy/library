import type { TestRunnerConfig } from '@storybook/test-runner';

const phone = { width: 390, height: 844 };
const desktop = { width: 1280, height: 720 };
const viewportOverrides: Record<string, { width: number; height: number }> = {
  'app-whole-app--touch-header-controls-match-at-375-x-812': { width: 375, height: 812 },
  'app-whole-app--touch-header-controls-match-at-390-x-844': phone,
  'app-whole-app--touch-navigator-starts-visible': phone,
};

const config: TestRunnerConfig = {
  async preVisit(page, context) {
    // New Reader Mode stories inherit portrait; unrelated stories reset to desktop.
    const fallback = context.id.startsWith('reader-mode--') ? phone : desktop;
    await page.setViewportSize(viewportOverrides[context.id] ?? fallback);
  },
};

export default config;
