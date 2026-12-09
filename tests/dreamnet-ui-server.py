from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from pathlib import Path
from time import sleep
from urllib.parse import urlsplit
class Handler(SimpleHTTPRequestHandler):
    def do_GET(self):
        if urlsplit(self.path).path=="/stream":
            jpeg=Path("/tmp/prisma-ui-jpeg.jpg").read_bytes()
            self.send_response(200)
            self.send_header("Content-Type","multipart/x-mixed-replace;boundary=prismapcamera")
            self.send_header("Access-Control-Allow-Origin","*")
            self.end_headers()
            part=b"\r\n--prismapcamera\r\nContent-Type: image/jpeg\r\nContent-Length: "+str(len(jpeg)).encode()+b"\r\n\r\n"+jpeg
            try:
                while True:
                    jpeg=Path("/tmp/prisma-ui-jpeg.jpg").read_bytes()
                    part=b"\r\n--prismapcamera\r\nContent-Type: image/jpeg\r\nContent-Length: "+str(len(jpeg)).encode()+b"\r\n\r\n"+jpeg
                    self.wfile.write(part);self.wfile.flush();sleep(.1)
            except (BrokenPipeError,ConnectionResetError): pass
            return
        super().do_GET()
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
