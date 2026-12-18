"""Record native Safari transitions, not synthetic DOM swipes. Run via record.sh."""

import json
import os
from pathlib import Path
import signal
import subprocess
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from time import monotonic, sleep
from urllib.error import HTTPError, URLError
from urllib.request import ProxyHandler, Request, build_opener


LOCAL = build_opener(ProxyHandler({}))


class Preview(SimpleHTTPRequestHandler):
    def end_headers(self):
        # Apply to the app and its frames. Do not contact hosted services.
        self.send_header('Content-Security-Policy', "default-src 'self' 'unsafe-inline' data: blob:; connect-src 'self'; form-action 'none'; object-src 'none'")
        super().end_headers()

    def do_GET(self):
        path = self.path.split('?')[0]
        if path in ('/A', '/B'):
            color, target = ('lightblue', '/B') if path == '/A' else ('orange', '/library/#/reader/SoWB/5834f88d')
            body = (f'<meta name="viewport" content="width=device-width,initial-scale=1">'
                    f'<body style="background:{color};font:40px sans-serif">Control {path[1]}'
                    f'<br><a href="{target}">Continue</a></body>').encode()
            self.send_response(200)
            self.send_header('Content-Type', 'text/html')
            self.end_headers()
            self.wfile.write(body)
        elif path.startswith('/library/'):
            self.path = self.path[len('/library'):]
            super().do_GET()
        else:
            self.send_error(404)


def request(path, data=None, method=None, timeout=150):
    payload = json.dumps(data).encode() if data is not None else None
    req = Request('http://127.0.0.1:4723' + path, payload, {'Content-Type': 'application/json'}, method=method)
    try:
        with LOCAL.open(req, timeout=timeout) as result:
            return json.load(result)['value']
    except HTTPError as error:
        raise RuntimeError(f'{path}: {error.read().decode()[:1200]}') from error


def wait_for_appium(server, startup_log):
    deadline = monotonic() + 90
    last = 'no response'
    for _ in range(90):
        if server.poll() is not None or monotonic() >= deadline:
            break
        try:
            status = request('/status', timeout=2)
            if status.get('ready') is True and server.poll() is None:
                print('::notice title=Appium::Ready on loopback; creating Safari session', flush=True)
                return
            last = 'server not ready'
        except (URLError, TimeoutError, RuntimeError, ValueError) as error:
            last = str(error)
        sleep(1)
    tail = startup_log.read_text(errors='replace')[-650:]
    raise RuntimeError(f'Appium startup failed (exit={server.poll()}, status={last}): {tail}')


# Selenium's script atom treats objects with a numeric `length` as arrays.
# Send a JSON string so the state survives that conversion even on the empty control pages.
STATE = '''
const doc = document.querySelector('iframe[title="Embedded Content"]')?.contentDocument;
const drawer = document.querySelector('[data-reader-control="navigator"]');
const scroller = document.querySelector('.app-scroll-container');
return JSON.stringify({
  page: location.hash || location.pathname,
  chapter: doc?.documentElement.dataset.readerDocument || '',
  length: doc?.body?.innerText.trim().length || 0,
  restoring: !!scroller?.hasAttribute('data-reader-restore-until'),
  top: scroller?.scrollTop ?? null,
  drawer: drawer?.dataset.readerControlOpen === 'true',
  overscroll: getComputedStyle(document.documentElement).overscrollBehaviorX || 'unsupported'
});'''


def gesture(width, height, direction, inset=False, reverse=False):
    # Coordinates are native screen points, not CSS viewport coordinates.
    x = round(width * 0.42) if inset else 1
    distance = round(width * (0.31 if inset or reverse else 0.80))
    def move(pos, duration):
        return dict(type='pointerMove', duration=duration, origin='viewport',
                    x=pos if direction == 'right' else width - pos, y=height // 2)
    actions = [move(x, 0), dict(type='pointerDown', button=0), move(x + distance, 420)]
    if reverse:
        actions.extend([dict(type='pause', duration=350), move(x, 280)])
    actions.append(dict(type='pointerUp', button=0))
    return {'actions': [dict(type='pointer', id='finger', parameters={'pointerType': 'touch'}, actions=actions)]}


def observe(session, evidence, udid):
    def js(script):
        return request(session + '/execute/sync', {'script': script, 'args': []})

    def read_state():
        return json.loads(js(STATE))

    start = monotonic()
    def log(label, **fields):
        line = json.dumps(dict(seconds=round(monotonic() - start, 2), label=label, **fields))
        print(line, flush=True)
        with (evidence / 'timeline.jsonl').open('a') as output:
            print(line, file=output)

    def ready(page, drawer=None, previous_length=None):
        for _ in range(40):
            state = read_state()
            if state['page'] == page and (drawer is None or (
                    state['drawer'] == drawer and state['chapter'] and state['length'] > 30
                    and state['length'] != previous_length and not state['restoring'])):
                sleep(0.5)
                return state
            sleep(0.25)
        raise RuntimeError(f'Expected {page}, drawer={drawer}; observed {state}')

    def swipe(label, direction, **options):
        before = read_state()
        context = request(session + '/context')
        if not context.startswith('WEBVIEW'):
            raise RuntimeError(f'Expected Safari web context, got {context}')
        request(session + '/context', {'name': 'NATIVE_APP'})
        try:
            rect = request(session + '/window/rect')
            data = gesture(rect['width'], rect['height'], direction, **options)
            log(label, before=before, **data)
            request(session + '/actions', data)
            sleep(1.2)
            subprocess.run(['xcrun', 'simctl', 'io', udid, 'screenshot', str(evidence / (label + '.png'))], check=True, timeout=15)
        finally:
            request(session + '/context', {'name': context})
        after = read_state()
        log(label, after=after)
        print(f"::notice title={label}::{before['page']} drawer={before['drawer']} -> {after['page']} drawer={after['drawer']}", flush=True)
        return after

    ready('/A')
    js('document.querySelector("a").click()')
    ready('/B')
    swipe('01-control-preview', 'right', reverse=True)
    ready('/B')
    swipe('02-control-back', 'right')
    ready('/A')
    swipe('03-control-forward', 'left')
    ready('/B')
    log('Native history control passed; review video for partial transition')
    js('document.querySelector("a").click()')
    first, second = '#/reader/SoWB/5834f88d', '#/reader/SoWB/3bc825ba'
    initial = ready(first, False)
    toggle = 'document.querySelector("#toggleNav").click()'
    close = 'document.querySelector(\'[aria-label="Close chapter navigator"]\').click()'
    js(toggle)
    ready(first, True)
    js('''document.querySelector('iframe[title="External HTML"]').contentDocument.querySelectorAll('a')[1].click()''')
    ready(second, False, initial['length'])
    swipe('04-reader-inset-open', 'right', inset=True)
    if read_state()['drawer']:
        swipe('05-reader-inset-close', 'left', inset=True)
    if read_state()['drawer']:
        js(close)
    ready(second, False)
    swipe('06-reader-preview-back', 'right', reverse=True)
    if read_state()['drawer']:
        js(close)
    ready(second, False)
    result = swipe('07-reader-back', 'right')
    if result['page'] == second:
        if result['drawer']:
            js(close)
            ready(second, False)
        log('Setup only: traverse existing Back entry to make Forward available')
        js('history.back()')
    ready(first, False)
    js(toggle)
    ready(first, True)
    swipe('08-reader-preview-forward', 'left', reverse=True)
    if not read_state()['drawer']:
        js(toggle)
    ready(first, True)
    swipe('09-reader-forward', 'left')
    log('Capture complete; visual review required', final=read_state())


def main():
    evidence = Path(os.environ['EVIDENCE'])
    udid = os.environ['UDID']
    dist = Path(os.environ['ROOT']) / 'dist'
    with ThreadingHTTPServer(('127.0.0.1', 0), lambda *args: Preview(*args, directory=str(dist))) as http:
        Thread(target=http.serve_forever, daemon=True).start()
        caps = {'platformName': 'iOS', 'browserName': 'Safari', 'appium:automationName': 'XCUITest',
                'appium:udid': udid, 'appium:deviceName': 'iPhone 16', 'appium:newCommandTimeout': 90,
                'appium:isHeadless': True, 'appium:simulatorStartupTimeout': 300_000,
                'appium:wdaLaunchTimeout': 120_000, 'appium:wdaStartupRetries': 1,
                'appium:showXcodeLog': True,
                'appium:safariInitialUrl': f'http://127.0.0.1:{http.server_port}/A'}
        # Session creation includes cold boot and building/starting WebDriverAgent.
        try:
            session = '/session/' + request('/session', {'capabilities': {'alwaysMatch': caps}}, timeout=600)['sessionId']
        except Exception as error:
            log = Path(os.environ['RUNNER_TEMP']) / 'appium.log'
            tail = log.read_text(errors='replace')[-1300:]
            print('::error title=Session startup::' + ' '.join(tail.split()).replace('%', '%25'), flush=True)
            raise RuntimeError(f'Safari session creation failed: {error}') from error
        print('::notice title=Safari::Session established', flush=True)
        try:
            movie = evidence / 'safari.mp4'
            video = subprocess.Popen(['xcrun', 'simctl', 'io', udid, 'recordVideo', '--codec=h264', str(movie)])
            try:
                observe(session, evidence, udid)
            finally:
                video.send_signal(signal.SIGINT)
                try:
                    video.wait(timeout=20)
                except subprocess.TimeoutExpired:
                    video.kill()
                    video.wait()
                    raise
            if not movie.is_file() or movie.stat().st_size < 1024:
                raise RuntimeError('Missing simulator video')
        finally:
            http.shutdown()
            request(session, method='DELETE')


def run():
    temp = Path(os.environ['RUNNER_TEMP'])
    binary = temp / 'driver/node_modules/.bin/appium'
    log = temp / 'appium.log'
    with log.open('w') as output:
        server = subprocess.Popen([str(binary), '--address', '127.0.0.1', '--port', '4723'],
                                  stdout=output, stderr=subprocess.STDOUT)
        try:
            wait_for_appium(server, log)
            main()
        finally:
            server.terminate()
            try:
                server.wait(timeout=10)
            except subprocess.TimeoutExpired:
                server.kill()
                server.wait()


if __name__ == '__main__':
    try:
        run()
    except Exception as error:
        message = ' '.join(str(error).split())[:900].replace('%', '%25')
        print(f'::error title=Safari probe::{message}', flush=True)
        raise
