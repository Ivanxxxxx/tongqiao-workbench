#!/usr/bin/env python3
"""统侨科工作台：静态站点 + 魔搭图片生成同源代理。
仅转发 /msapi/v1/images/generations 与 /msapi/v1/tasks/{id}，
用于绕过浏览器对 X-ModelScope-* 自定义请求头的 CORS 限制。不保存任何 Token。
"""
import os
import sys
import json
import urllib.request
import urllib.error
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

UPSTREAM = "https://api-inference.modelscope.cn"
ALLOW_HEADERS = (
    "Authorization", "Content-Type", "X-ModelScope-Async-Mode", "X-ModelScope-Task-Type",
)

class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=os.path.dirname(os.path.abspath(__file__)), **kwargs)

    def _json(self, code, obj):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _target(self):
        path = self.path
        if not path.startswith("/msapi/"):
            return None
        return path[len("/msapi"):]  # 保留 /v1/...

    def _allowed(self, target):
        p = target.split("?", 1)[0]
        return (p.startswith("/v1/images/generations")
                or p.startswith("/v1/tasks/")
                or p.startswith("/v1/models"))

    def _headers(self):
        h = {}
        for k in ALLOW_HEADERS:
            v = self.headers.get(k)
            if v:
                h[k] = v
        return h

    def _proxy(self, method):
        target = self._target()
        if target is None:
            return self._json(404, {"error": "not found"})
        if target.split("?", 1)[0] == "/health":
            return self._json(200, {"ok": True})
        if not self._allowed(target):
            return self._json(403, {"error": "proxy path not allowed"})
        length = int(self.headers.get("Content-Length") or 0)
        if length > 4 * 1024 * 1024:
            return self._json(413, {"error": "body too large"})
        body = self.rfile.read(length) if length else None
        req = urllib.request.Request(UPSTREAM + target, data=body, headers=self._headers(), method=method)
        try:
            with urllib.request.urlopen(req, timeout=180) as resp:
                data = resp.read()
                self.send_response(resp.status)
                ct = resp.headers.get("Content-Type")
                if ct:
                    self.send_header("Content-Type", ct)
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
        except urllib.error.HTTPError as e:
            data = e.read()
            self.send_response(e.code)
            self.send_header("Content-Type", e.headers.get("Content-Type") or "application/json; charset=utf-8")
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        except Exception as e:
            self._json(502, {"error": str(e)})

    def do_GET(self):
        if self.path.startswith("/msapi/"):
            return self._proxy("GET")
        return super().do_GET()

    def do_POST(self):
        if self.path.startswith("/msapi/"):
            return self._proxy("POST")
        return super().do_POST()

    def log_message(self, fmt, *args):
        sys.stderr.write("%s - %s\n" % (self.address_string(), fmt % args))

if __name__ == "__main__":
    port = int(os.environ.get("PORT") or "3000")
    ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()
