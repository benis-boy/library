import type { StorybookConfig } from '@storybook/react-vite';
import { mergeConfig } from 'vite';
import type { Connect, Plugin } from 'vite';
import { createStorybookNavigationHtml } from '../src/storybook/bookFixtures.ts';
import type { SourceType } from '../src/constants';

const serveSyntheticNavigation: Connect.NextHandleFunction = (request, response, next) => {
  const pathname = new URL(request.url || '/', 'http://storybook.local').pathname;
  const navigationMatch = pathname.match(/^\/navigation-data\/(PSSJ|WtDR|SoWB)_navigation\.html$/);
  if (!navigationMatch) {
    next();
    return;
  }

  response.setHeader('Content-Type', 'text/html; charset=utf-8');
  response.end(createStorybookNavigationHtml(navigationMatch[1] as SourceType));
};

const syntheticNavigationPlugin: Plugin = {
  name: 'storybook-synthetic-navigation',
  generateBundle() {
    for (const book of ['PSSJ', 'WtDR', 'SoWB'] as const) {
      this.emitFile({
        type: 'asset',
        fileName: `navigation-data/${book}_navigation.html`,
        source: createStorybookNavigationHtml(book),
      });
    }
  },
  configureServer(server) {
    server.middlewares.use(serveSyntheticNavigation);
  },
  configurePreviewServer(server) {
    server.middlewares.use(serveSyntheticNavigation);
  },
};

const config: StorybookConfig = {
  stories: ['../src/**/*.stories.@(ts|tsx)'],
  framework: {
    name: '@storybook/react-vite',
    options: {},
  },
  // Never copy production navigation over the emitted fixture navigation. Keep
  // reader content source-only too; the harness supplies its metadata and HTML.
  staticDirs: ['assets', 'homepage-preview.png', 'pfp.png']
    .map((entry) => ({ from: `../public/${entry}`, to: `/${entry}` })),
  viteFinal: async (config) => {
    return mergeConfig(config, {
      base: '/',
      publicDir: false,
      plugins: [syntheticNavigationPlugin],
    });
  },
};

export default config;
