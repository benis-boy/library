"""Loopback-only control pages and production reader. No gesture injection."""

from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import re
import sys
from time import monotonic


# Read-only telemetry in the served test copy only. No touch listeners, DOM
# changes, history writes, commands, or chapter text sent to the host.
OBSERVER = b'''<script>
let previousProbeState;
setInterval(() => {
  const id = location.hash.split('/').pop();
  if (!['5834f88d', '3bc825ba'].includes(id)) return;
  const doc = document.querySelector('iframe[title="Embedded Content"]')?.contentDocument;
  const drawer = document.querySelector('[data-reader-control="navigator"]');
  const key = decodeURIComponent(doc?.documentElement.dataset.readerDocument || '');
  if (!drawer || !key || (doc.body?.innerText.length || 0) < 100) return;
  const chapter = id === '5834f88d' ? 1 : 2;
  if (!key.endsWith(id) && !key.includes('/0' + chapter + '_')) return;
  const state = chapter + '-' + (drawer.dataset.readerControlOpen === 'true' ? 'open' : 'closed');
  if (state === previousProbeState) return;
  previousProbeState = state;
  fetch('/observed/' + state, {cache:'no-store'});
}, 250);
</script>'''


class Preview(SimpleHTTPRequestHandler):
    def end_headers(self):
        self.send_header('Content-Security-Policy', "default-src 'self' 'unsafe-inline' data: blob:; connect-src 'self'; form-action 'none'; object-src 'none'")
        super().end_headers()

    def do_GET(self):
        path = self.path.split('?')[0]
        pages = {'/A': ('#007aff', '/B', 'Show orange page'),
                 '/B': ('#ff8200', '/library/#/reader/SoWB/5834f88d', 'Open reader'),
                 '/done': ('#00ff00', '/A', 'End of capture')}
        if path in pages:
            color, target, label = pages[path]
            # Simctl's variable-rate recorder can miss an entire static page
            # between two transitions. Keep a tiny heartbeat outside the sampled
            # band on the fixtures only. It never touches the reader or input.
            body = (f'<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1">'
                    '<style>@keyframes pulse{to{opacity:0}}body:after{content:"";position:fixed;'
                    'top:5px;right:5px;width:12px;height:12px;pointer-events:none;background:black;'
                    'animation:pulse 1s steps(5) infinite alternate}</style>'
                    f'<body style="background:{color};padding:18vh 10px;font:28px sans-serif">'
                    f'<a style="color:black" href="{target}">{label}</a></body>').encode()
            self.send_response(200)
            self.send_header('Content-Type', 'text/html')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        elif self.server.reader and re.fullmatch('/observed/[12]-(open|closed)', path):
            self.server.state = path.split('/')[-1]
            print(f'PROBE: {monotonic():.2f} chapter {path.split("/")[-1]}', flush=True)
            self.send_response(204)
            self.end_headers()
        elif self.server.reader and path == '/state':
            self.send_response(200)
            self.send_header('Cache-Control', 'no-store')
            self.end_headers()
            self.wfile.write(self.server.state.encode())
        elif path == '/library/' and self.server.reader:
            body = (Path(self.directory) / 'index.html').read_bytes().replace(b'</body>', OBSERVER + b'</body>')
            self.send_response(200)
            self.send_header('Content-Type', 'text/html')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
        elif path.startswith('/library/') and self.server.reader:
            self.path = self.path[len('/library'):]
            super().do_GET()
        else:
            self.send_error(404)


if __name__ == '__main__':
    root = str(Path('dist').resolve())
    # Each matrix job has its own VM. Bind exclusively or fail before XCTest.
    with ThreadingHTTPServer(('127.0.0.1', 48129), lambda *args: Preview(*args, directory=root)) as server:
        server.reader = sys.argv[1] == 'Reader'
        server.state = 'loading'
        Path(sys.argv[2]).write_text(f'http://127.0.0.1:{server.server_port}/A')
        server.serve_forever()
