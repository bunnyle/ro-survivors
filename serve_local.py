"""Serve the existing offline game on IPv4 loopback and open it in a browser."""

import argparse
import errno
import gzip
import re
import importlib.util
import json
from functools import lru_cache, partial
from io import BytesIO
from hashlib import sha256
from http.client import HTTPConnection, HTTPException
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import socket
import sys
from threading import Lock, Thread
import webbrowser
from urllib.parse import urlsplit


HOST = "127.0.0.1"
DEFAULT_PORT = 8765
GAME_ROOT = Path(__file__).resolve().parent / "ro-survivors-frontend-2026-12-02"
PRECACHE_SCRIPT = Path(__file__).resolve().parent / "scripts" / "precache.py"
HEALTH_PATH = "/__offline__/health"
SERVER_ID = ("ro-survivors-offline-v1:" + sha256(str(GAME_ROOT).encode("utf-8")).hexdigest()).encode("ascii")
CSP = (
    "default-src 'self'; "
    "connect-src 'self' data: https://supabase.xaidating.com wss://supabase.xaidating.com; "
    "script-src 'self' 'unsafe-inline' 'unsafe-eval' blob:; "
    "style-src 'self' 'unsafe-inline'; "
    "img-src 'self' data: blob:; "
    "font-src 'self' data:; "
    "media-src 'self' data: blob:; "
    "worker-src 'self' blob:; "
    "form-action 'self'; "
    "object-src 'none'; "
    "base-uri 'self'"
)


def load_precache():
    spec = importlib.util.spec_from_file_location("ro_precache", PRECACHE_SCRIPT)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class ServiceWorker:
    """sw.js with its cache versions filled in, regenerated only when a file it reads has changed."""

    def __init__(self, precache, root):
        self.precache = precache
        self.root = root
        self.lock = Lock()
        self.signature = None
        self.body = None

    def get(self):
        with self.lock:
            signature = self.precache.inputs_signature(self.root)
            if signature != self.signature:
                self.body = self.precache.render(self.root).encode("utf-8")
                self.signature = signature
            return self.body


class OfflineServer(ThreadingHTTPServer):
    request_queue_size = 128

    def handle_error(self, request, client_address):
        # Browsers can cancel queued asset requests during a reload.
        if not isinstance(sys.exc_info()[1], (BrokenPipeError, ConnectionResetError)):
            super().handle_error(request, client_address)


@lru_cache(maxsize=32)
def compressed_body(path, mtime_ns, size):
    # mtime and length invalidate the cached representation after edits.
    body = gzip.compress(path.read_bytes(), compresslevel=4, mtime=0)
    return body, '"' + sha256(body).hexdigest() + '"'


class OfflineHandler(SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def setup(self):
        self.request.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
        super().setup()

    def parse_request(self):
        if not super().parse_request():
            return False
        if self.headers.get("Host") != f"{HOST}:{self.server.server_port}":
            self.send_error(403)
            return False
        return True

    def end_headers(self):
        policy = CSP
        rooms_origin = getattr(self.server, "rooms_origin", None)
        if rooms_origin:
            policy = policy.replace("connect-src 'self'", f"connect-src 'self' {rooms_origin}", 1)
        party_url = getattr(self.server, "party_server_url", None)
        if party_url:
            parsed = urlsplit(party_url)
            origin = f"{parsed.scheme}://{parsed.netloc}"
            websocket = origin.replace("https://", "wss://", 1).replace("http://", "ws://", 1)
            policy = policy.replace("connect-src 'self'", f"connect-src 'self' {origin} {websocket}", 1)
        self.send_header("Content-Security-Policy", policy)
        self.send_header("Vary", "Accept-Encoding")
        self.send_header("X-DNS-Prefetch-Control", "off")
        self.send_header("Referrer-Policy", "no-referrer")
        super().end_headers()

    def send_head(self):
        # Compress static text only. Binary packs are already compressed and
        # dynamic endpoints have their own response headers in do_GET.
        path = Path(self.translate_path(self.path))
        if path.is_dir() and urlsplit(self.path).path.endswith("/"):
            path /= "index.html"
        if path.suffix in {".js", ".css", ".html", ".json"} and path.is_file():
            info = path.stat()
            accepts = self.headers.get("Accept-Encoding", "")
            if (1024 <= info.st_size <= 4 * 1024 * 1024 and
                    re.search(r"(?:^|,)\s*gzip\s*(?:,|$)", accepts, re.I)):
                body, etag = compressed_body(path, info.st_mtime_ns, info.st_size)
                if self.headers.get("If-None-Match") == etag:
                    self.send_response(304)
                    self.send_header("ETag", etag)
                    self.end_headers()
                    return None
                self.send_response(200)
                self.send_header("ETag", etag)
                self.send_header("Content-Type", self.guess_type(str(path)))
                self.send_header("Content-Encoding", "gzip")
                self.send_header("Content-Length", str(len(body)))
                self.send_header("Last-Modified", self.date_time_string(info.st_mtime))
                self.end_headers()
                return BytesIO(body)
        return super().send_head()

    def do_GET(self):
        if self.path.split("?", 1)[0] == "/sw.js":
            try:
                payload = self.server.service_worker.get()
            except (ValueError, OSError) as error:
                self.log_error("Cannot generate sw.js: %s", error)
                self.send_error(500)
                return
            self.send_response(200)
            self.send_header("Content-Type", "text/javascript; charset=utf-8")
            self.send_header("Content-Length", str(len(payload)))
            self.send_header("Cache-Control", "no-cache")
            self.end_headers()
            self.wfile.write(payload)
            return
        if self.path.split("?", 1)[0] == "/standalone-party-config.json" and getattr(self.server, "party_server_url", None):
            payload = json.dumps({"enabled": True, "serverUrl": self.server.party_server_url}).encode("utf-8")
            self.send_response(200)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.send_header("Cache-Control", "no-store")
            self.end_headers()
            self.wfile.write(payload)
            return
        if self.path != HEALTH_PATH:
            return super().do_GET()
        self.send_response(200)
        self.send_header("Content-Type", "text/plain")
        self.send_header("Content-Length", str(len(SERVER_ID)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(SERVER_ID)

    def log_request(self, code="-", size="-"):
        if str(code).startswith(("4", "5")):
            super().log_request(code, size)


def warm(service_worker):
    try:
        service_worker.get()
    except (ValueError, OSError) as error:
        print(f"無法產生 sw.js：{error}", file=sys.stderr, flush=True)


def is_running_here(port):
    connection = HTTPConnection(HOST, port, timeout=1)
    try:
        connection.request("GET", HEALTH_PATH)
        with connection.getresponse() as response:
            return response.status == 200 and response.read(len(SERVER_ID) + 1) == SERVER_ID
    except (OSError, HTTPException):
        return False
    finally:
        connection.close()


def main():
    parser = argparse.ArgumentParser(description="啟動 RO Survivors 本機單機版")
    parser.add_argument("--port", type=int, default=DEFAULT_PORT, help="本機連接埠，預設為 8765")
    parser.add_argument("--no-browser", action="store_true", help="只啟動伺服器")
    parser.add_argument("--rooms-url", help="允許指定的 loopback 聊天室服務供本機開發")
    parser.add_argument("--party-server", help="本機測試用的獨立組隊服務網址")
    args = parser.parse_args()
    if not 0 <= args.port <= 65535:
        parser.error("連接埠必須介於 0 和 65535 之間")
    rooms_origin = None
    if args.rooms_url:
        try:
            rooms = urlsplit(args.rooms_url)
            if rooms.scheme not in ("ws", "wss") or rooms.hostname not in ("127.0.0.1", "localhost") or rooms.username or rooms.password or not rooms.port:
                raise ValueError()
            rooms_origin = f"{rooms.scheme}://{rooms.hostname}:{rooms.port}"
        except ValueError:
            parser.error("--rooms-url 僅接受指定連接埠的 loopback WebSocket 網址")
    if args.party_server:
        parsed = urlsplit(args.party_server)
        try:
            valid_port = parsed.port is None or 1 <= parsed.port <= 65535
        except ValueError:
            valid_port = False
        if (not parsed.hostname or parsed.username or parsed.password or parsed.query or parsed.fragment
                or any(char in args.party_server for char in "'\"; \r\n\t") or not valid_port
                or not (parsed.scheme == "https" or parsed.scheme == "http" and parsed.hostname in ("127.0.0.1", "localhost"))):
            parser.error("組隊服務需使用 HTTPS，或本機迴圈位址的 HTTP 網址")
    required = ("index.html", "sw.js", "assets/manifest.json", "status.json")
    if any(not (GAME_ROOT / path).is_file() for path in required) or not PRECACHE_SCRIPT.is_file():
        parser.exit(1, "遊戲檔案不完整，請確認此 Git 專案已完整下載。\n")
    service_worker = ServiceWorker(load_precache(), GAME_ROOT)

    handler = partial(OfflineHandler, directory=str(GAME_ROOT))
    try:
        server = OfflineServer((HOST, args.port), handler)
        server.rooms_origin = rooms_origin
        server.party_server_url = args.party_server
        server.service_worker = service_worker
    except OSError as error:
        url = f"http://{HOST}:{args.port}/"
        if error.errno == errno.EADDRINUSE and is_running_here(args.port):
            print(f"單機版已在執行 {url}", flush=True)
            if not args.no_browser:
                webbrowser.open(url)
            return
        if error.errno == errno.EADDRINUSE:
            parser.exit(1, f"連接埠 {args.port} 已被占用。請用 --port 指定其他連接埠。\n")
        parser.exit(1, f"本機伺服器無法啟動（{error}）。\n")

    with server:
        url = f"http://{HOST}:{server.server_port}/"
        print(f"單機版已啟動 {url}", flush=True)
        print("按 Ctrl+C 停止伺服器。", flush=True)
        # Hashing the game files takes a few seconds; do it before the browser asks for sw.js.
        Thread(target=warm, args=(service_worker,), daemon=True).start()
        if not args.no_browser:
            Thread(target=webbrowser.open, args=(url,), daemon=True).start()
        try:
            server.serve_forever()
        except KeyboardInterrupt:
            pass


if __name__ == "__main__":
    main()
