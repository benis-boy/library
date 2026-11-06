const assert = require('node:assert/strict');
const { mkdtemp, rm } = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const validToken = () => ({
  access_token: 'fixture-access-token',
  refresh_token: 'fixture-refresh-token',
  expires_in: 3600,
  token_type: 'Bearer',
  patreonUserId: 'fixture-user-id',
  userInfo: { userName: 'Fixture User', supportsMe: true },
  signedUser: 'fixture-signed-user',
  encryption_password: 'fixture-password',
  encryption_passwordv2: { WtDR: 'fixture-book-password' },
});

test('accepts only a structurally valid local Patreon token', async () => {
  const { isLocalDevToken } = await import('../src/context/localDevAuth.mjs');

  assert.equal(isLocalDevToken(validToken()), true);
  assert.equal(isLocalDevToken(null), false);
  assert.equal(isLocalDevToken({ ...validToken(), patreonUserId: 42 }), false);
  assert.equal(isLocalDevToken({ ...validToken(), userInfo: { userName: 'Fixture' } }), false);
  assert.equal(isLocalDevToken({ ...validToken(), encryption_passwordv2: { UnknownBook: 'secret' } }), false);
});

test('development endpoint fails closed for absent or malformed optional credentials', async (context) => {
  const { localDevAuthPlugin } = await import('./localDevAuthPlugin.mjs');
  const root = await mkdtemp(path.join(os.tmpdir(), 'optional-local-auth-'));
  context.after(() => rm(root, { recursive: true, force: true }));

  const middleware = await mountLocalAuthMiddleware(localDevAuthPlugin(), root);
  const absent = await invoke(middleware);
  assert.equal(absent.statusCode, 404);
  assert.equal(absent.body, 'Local development login is unavailable.');

  const malformedMiddleware = await mountLocalAuthMiddleware(
    localDevAuthPlugin({ loadToken: async () => { throw new SyntaxError('sensitive parser detail'); } }), root
  );
  const malformed = await invoke(malformedMiddleware);
  assert.equal(malformed.statusCode, 404);
  assert.doesNotMatch(malformed.body, /sensitive parser detail|SyntaxError|admin\.secret/i);

  const unknownMiddleware = await mountLocalAuthMiddleware(
    localDevAuthPlugin({ loadToken: async () => ({ arbitrary: 'fixture' }) }), root
  );
  const unknown = await invoke(unknownMiddleware);
  assert.equal(unknown.statusCode, 404);
});

test('development endpoint serves validated token without caching and ignores other requests', async (context) => {
  const { localDevAuthPlugin } = await import('./localDevAuthPlugin.mjs');
  const root = await mkdtemp(path.join(os.tmpdir(), 'optional-local-auth-'));
  context.after(() => rm(root, { recursive: true, force: true }));

  const token = validToken();
  const middleware = await mountLocalAuthMiddleware(
    localDevAuthPlugin({ loadToken: async () => token }), root
  );

  let passedToNext = false;
  await middleware({ method: 'GET', url: '/unrelated', socket: { remoteAddress: '127.0.0.1' } }, {}, () => { passedToNext = true; });
  assert.equal(passedToNext, true);

  const remote = await invoke(middleware, '192.0.2.1');
  assert.equal(remote.statusCode, 404);

  const served = await invoke(middleware, '::ffff:127.0.0.1');
  assert.equal(served.statusCode, 200);
  assert.equal(served.headers['Cache-Control'], 'no-store');
  assert.deepEqual(JSON.parse(served.body), token);
  assert.equal(served.headers['Access-Control-Allow-Origin'], undefined);
});

test('development endpoint rejects hostile or malformed Host before loading credentials', async () => {
  const { localDevAuthPlugin } = await import('./localDevAuthPlugin.mjs');
  let loads = 0;
  const middleware = await mountLocalAuthMiddleware(localDevAuthPlugin({ loadToken: async () => {
    loads += 1;
    return validToken();
  } }), '/unused');
  for (const host of [undefined, '', 'attacker.example:5173', 'localhost.attacker.example',
    'localhost@attacker.example', 'localhost.', '[::1]:5173', '127.1:5173', '2130706433',
    '0x7f000001', 'localhost:0', 'localhost:65536', 'localhost:-1', 'localhost:abc',
    'localhost:', ' localhost:5173', 'localhost:5173\n', 'localhost:5173/', 'localhost:5173,attacker.example',
    ['localhost:5173', 'attacker.example']]) {
    const response = await invoke(middleware, '127.0.0.1', { host });
    assert.equal(response.statusCode, 404, `Host ${JSON.stringify(host)}`);
    assert.equal(response.headers['Cache-Control'], 'no-store');
    assert.equal(response.headers['Access-Control-Allow-Origin'], undefined);
    assert.equal(response.body, 'Local development login is unavailable.');
  }
  assert.equal(loads, 0);
});

test('development endpoint rejects hostile or malformed Origin and fetch metadata before loading credentials', async () => {
  const { localDevAuthPlugin } = await import('./localDevAuthPlugin.mjs');
  let loads = 0;
  const middleware = await mountLocalAuthMiddleware(localDevAuthPlugin({ loadToken: async () => {
    loads += 1;
    return validToken();
  } }), '/unused');
  const headers = [
    ...['null', '', 'http://attacker.example:5173', 'http://localhost.attacker.example:5173',
      'http://127.0.0.1:5173', 'http://localhost:5174', 'https://localhost:5173',
      'http://localhost:5173\n', 'http://localhost:5173/', 'http://localhost:5173/path', 'http://localhost:5173?query',
      'http://user@localhost:5173', 'http://localhost:5173#fragment',
      'http://localhost:5173 http://attacker.example', ['http://localhost:5173']
    ].map((origin) => ({ origin })),
    ...['cross-site', 'same-site', '', 'invalid', ['same-origin']]
      .map((value) => ({ 'sec-fetch-site': value })),
  ];
  for (const extra of headers) {
    const response = await invoke(middleware, '127.0.0.1', { host: 'localhost:5173', ...extra });
    assert.equal(response.statusCode, 404, JSON.stringify(extra));
    assert.equal(response.headers['Access-Control-Allow-Origin'], undefined);
    assert.equal(response.body, 'Local development login is unavailable.');
  }
  assert.equal(loads, 0);
});

test('development endpoint accepts only explicit local hosts and same-origin browser requests', async () => {
  const { localDevAuthPlugin } = await import('./localDevAuthPlugin.mjs');
  const token = validToken();
  let loads = 0;
  const middleware = await mountLocalAuthMiddleware(localDevAuthPlugin({ loadToken: async () => {
    loads += 1;
    return token;
  } }), '/unused');
  for (const host of ['localhost', 'localhost:5173', 'LOCALHOST:65535', '127.0.0.1', '127.0.0.1:5173']) {
    for (const extra of [{}, { 'sec-fetch-site': 'same-origin' }, { 'sec-fetch-site': 'none' },
      { origin: `http://${host}`, 'sec-fetch-site': 'same-origin' }]) {
      const response = await invoke(middleware, '::1', { host, ...extra });
      assert.equal(response.statusCode, 200, JSON.stringify({ host, ...extra }));
      assert.deepEqual(JSON.parse(response.body), token);
      assert.equal(response.headers['Cache-Control'], 'no-store');
      assert.equal(response.headers['Access-Control-Allow-Origin'], undefined);
    }
  }
  assert.equal(loads, 20);
});

test('Vite registers the credential reader only for development serving', async () => {
  const { loadConfigFromFile } = await import('vite');
  const configPath = path.resolve(__dirname, '../vite.config.ts');

  const development = await loadConfigFromFile({ command: 'serve', mode: 'development' }, configPath);
  const production = await loadConfigFromFile({ command: 'build', mode: 'production' }, configPath);

  assert.ok(development?.config.plugins.some((plugin) => plugin?.name === 'optional-local-dev-auth'));
  assert.ok(!production?.config.plugins.some((plugin) => plugin?.name === 'optional-local-dev-auth'));
  assert.equal(production?.config.base, '/library/');

  const ts = require('typescript');
  const config = ts.readConfigFile(path.resolve(__dirname, '../tsconfig.node.json'), ts.sys.readFile);
  assert.equal(config.error, undefined);
  const options = ts.convertCompilerOptionsFromJson(config.config.compilerOptions, path.resolve(__dirname, '..'));
  assert.deepEqual(options.errors, []);
  const resolution = ts.resolveModuleName('./scripts/localDevAuthPlugin.mjs', configPath, options.options, ts.sys);
  assert.equal(path.resolve(resolution.resolvedModule?.resolvedFileName ?? ''), path.resolve(__dirname, 'localDevAuthPlugin.d.mts'));
});

const mountLocalAuthMiddleware = async (plugin, root) => {
  let middleware;
  plugin.configResolved({ root });
  plugin.configureServer({
    middlewares: {
      use(handler) { middleware = handler; },
    },
  });
  assert.equal(typeof middleware, 'function');
  return middleware;
};

const invoke = (middleware, remoteAddress = '127.0.0.1', headers = { host: 'localhost:5173' }) => new Promise((resolve, reject) => {
  const response = {
    statusCode: 200,
    headers: {},
    body: '',
    setHeader(name, value) { this.headers[name] = value; },
    end(body = '') { this.body = body; resolve(this); },
  };
  middleware({ method: 'GET', url: '/__local-dev-auth', headers, socket: { remoteAddress } }, response, reject).catch(reject);
});
