import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { LOCAL_DEV_AUTH_PATH, isLocalDevToken } from '../src/context/localDevAuth.mjs';

const unavailableResponse = (response) => {
  response.statusCode = 404;
  response.setHeader('Cache-Control', 'no-store');
  response.end('Local development login is unavailable.');
};

const isLoopbackRequest = (request) => {
  const address = request.socket?.remoteAddress;
  return address === '::1' || address === '127.0.0.1' || address?.startsWith('::ffff:127.');
};

// This middleware precedes Vite's host/CORS checks. Do not rely on them to
// protect a loopback connection reached through DNS rebinding or another site.
const isLocalBrowserRequest = (request) => {
  const host = request.headers?.host;
  if (typeof host !== 'string' || host !== host.trim() || !/^(localhost|127\.0\.0\.1)(?::[0-9]{1,5})?$/i.test(host)) {
    return false;
  }
  const port = host.split(':')[1];
  if (port !== undefined && (Number(port) < 1 || Number(port) > 65535)) {
    return false;
  }

  const site = request.headers['sec-fetch-site'];
  if (site !== undefined && site !== 'same-origin' && site !== 'none') {
    return false;
  }

  const origin = request.headers.origin;
  if (origin !== undefined) {
    if (typeof origin !== 'string' || origin !== origin.trim() || !/^https?:\/\/(localhost|127\.0\.0\.1)(?::[0-9]{1,5})?$/i.test(origin)) {
      return false;
    }
    try {
      const protocol = request.socket?.encrypted ? 'https:' : 'http:';
      if (new URL(origin).origin !== new URL(`${protocol}//${host}`).origin) {
        return false;
      }
    } catch {
      return false;
    }
  }
  return true;
};

const readLocalDevToken = async (root) => {
  const contents = await readFile(resolve(root, 'admin.secret'), 'utf8');
  return JSON.parse(contents);
};

export const localDevAuthPlugin = ({ loadToken = readLocalDevToken } = {}) => {
  let root;

  return {
    name: 'optional-local-dev-auth',
    configResolved(config) {
      root = config.root;
    },
    configureServer(server) {
      server.middlewares.use(async (request, response, next) => {
        if (request.method !== 'GET' || request.url?.split('?')[0] !== LOCAL_DEV_AUTH_PATH) {
          next();
          return;
        }

        if (!isLoopbackRequest(request) || !isLocalBrowserRequest(request)) {
          unavailableResponse(response);
          return;
        }

        try {
          const token = await loadToken(root);
          if (!isLocalDevToken(token)) {
            unavailableResponse(response);
            return;
          }

          response.statusCode = 200;
          response.setHeader('Content-Type', 'application/json; charset=utf-8');
          response.setHeader('Cache-Control', 'no-store');
          response.end(JSON.stringify(token));
        } catch {
          // Deliberately hide file and parser errors; they can disclose local paths or credentials.
          unavailableResponse(response);
        }
      });
    },
  };
};
