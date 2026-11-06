import type { Plugin } from 'vite';

export interface LocalDevAuthPluginOptions {
  loadToken?: (root: string) => unknown | Promise<unknown>;
}

export function localDevAuthPlugin(options?: LocalDevAuthPluginOptions): Plugin;
