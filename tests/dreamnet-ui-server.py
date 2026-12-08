from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from urllib.parse import urlsplit
class Handler(SimpleHTTPRequestHandler):
    def translate_path(self, path):
        p=urlsplit(path).path
        if p.startswith('/lab/models/bbc1049/'):
            return str(Path('main/web') / p.rsplit('/',1)[-1])
        if p=='/prisma-psycho-cam':
            return 'browser/lab/dream.html'
        if p=='/lab/ui/dreamnet.mjs':
            return str(Path('main/web/dreamnet.mjs'))
        if p.startswith('/lab/ui/'):
            return str(Path('browser/lab') / (p[len('/lab/ui/'):] or 'index.html'))
        return super().translate_path(path)
    def end_headers(self):
        self.send_header('Cache-Control','no-store')
        super().end_headers()
ThreadingHTTPServer(('127.0.0.1',8767), Handler).serve_forever()
