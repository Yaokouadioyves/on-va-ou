"""Petit serveur local pour « On va où ? » : python serveur.py [port] [adresse]
Par défaut : http://localhost:8093/ (visible seulement depuis cet ordinateur)."""
import sys, os, http.server, functools

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8093
ADRESSE = sys.argv[2] if len(sys.argv) > 2 else '127.0.0.1'
ICI = os.path.dirname(os.path.abspath(__file__))

class Page(http.server.SimpleHTTPRequestHandler):
    # types fixés ici : sous Windows, le registre peut déclarer .js en texte brut, ce qui bloque l'appli
    extensions_map = {'': 'application/octet-stream', '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
                      '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json',
                      '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json', '.png': 'image/png'}
    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()
    def log_message(self, *a): pass

if __name__ == '__main__':
    srv = http.server.ThreadingHTTPServer((ADRESSE, PORT), functools.partial(Page, directory=ICI))
    print(f'On va ou ? -> http://localhost:{PORT}/   (Ctrl+C pour arreter)', flush=True)
    try: srv.serve_forever()
    except KeyboardInterrupt: pass
