#!/usr/bin/env python3
"""统侨科工作台：静态站点 + 魔搭同源代理 + 每日魔粒自动签到。

/msapi/v1/*        转发魔搭推理接口（图片生成自定义头跨域、chat 服务端 token 兜底）
/msapi/balance     魔粒余额（服务端 Token，前端免填）
/msapi/checkin     每日签到：用一份魔搭网页登录 Cookie 触发「登录自动发魔粒」
                   魔粒是「带登录态访问站点自动发放」，官方没有独立领取按钮，
                   Bearer Token 不被视为登录态，所以这里只需要 Cookie，不需要账号密码。
"""
import os
import re
import sys
import json
import time
import threading
import datetime
import urllib.request
import urllib.error
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

UPSTREAM = "https://api-inference.modelscope.cn"
SITE = "https://www.modelscope.cn"
# 服务端 Token：仅从环境变量读取，绝不写进代码/提交仓库。
# 本地运行：MODELSCOPE_TOKEN=ms-xxx python3 server.py；云端部署在平台环境变量里配置。
ALLOW_HEADERS = (
    "Authorization", "Content-Type", "X-ModelScope-Async-Mode", "X-ModelScope-Task-Type",
)

# 最近一次请求带来的 Token（只在内存里，不落盘）。用户打开一次页面后，
# 后台自动签到/查询就用它，避免依赖服务端持久化配置。
_last_token = ""


def server_token():
    """服务端兜底 Token：环境变量 > 本地 data > 本次运行最近一次请求头带来的。"""
    t = os.environ.get("MODELSCOPE_TOKEN", "").strip()
    if t:
        return t
    return (load_state().get("token") or "").strip() or _last_token


def set_server_token(t):
    st = load_state()
    if t:
        st["token"] = t
    else:
        st.pop("token", None)
    save_state(st)


# ---------- 每日签到状态（只落本地 data/，不进仓库、不上云同步） ----------
BASE_DIR = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(BASE_DIR, "data")
STATE_PATH = os.path.join(DATA_DIR, "ms_state.json")
_ck_lock = threading.Lock()
_ck_running = False

UA = ("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36")


def _today():
    return datetime.datetime.now().strftime("%Y-%m-%d")


def load_state():
    try:
        with open(STATE_PATH, "r", encoding="utf-8") as f:
            return json.load(f)
    except Exception:
        return {}


def save_state(st):
    os.makedirs(DATA_DIR, exist_ok=True)
    tmp = STATE_PATH + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(st, f, ensure_ascii=False, indent=1)
    os.replace(tmp, STATE_PATH)


def _get(url, headers, timeout=25):
    req = urllib.request.Request(url, headers=headers)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, r.read().decode("utf-8", "replace")
    except urllib.error.HTTPError as e:
        return e.code, e.read().decode("utf-8", "replace")
    except Exception as e:
        return 0, str(e)


def query_balance(token):
    if not token:
        return None
    code, body = _get(SITE + "/openapi/v1/magicubes/balance",
                      {"Authorization": "Bearer " + token, "User-Agent": UA})
    if code != 200:
        return None
    try:
        d = json.loads(body).get("data") or {}
        if isinstance(d.get("available_balance"), int):
            return d
    except Exception:
        pass
    return None


def normalize_cookie(raw):
    """把用户粘贴的内容整理成合法 Cookie 头。

    支持的粘贴形态：
      1. 整串           cna=x; m_session_id=y   -> 原样使用
      2. 只有值         1f95874e-231e-...       -> 补成 m_session_id=值
      3. 带 Cookie: 前缀 Cookie: a=b; c=d       -> 去掉前缀
      4. 冒号写法       m_session_id:1f95...    -> 改成 =
      5. 多行复制                                 -> 合并成 ; 分隔
    """
    s = (raw or "").strip()
    if not s:
        return ""
    s = re.sub(r"(?i)^\s*cookie\s*:\s*", "", s)
    s = s.strip().strip('"').strip("'").strip()
    s = re.sub(r"[\r\n]+", "; ", s)
    if ";" not in s and "=" not in s and re.match(r"^[A-Za-z_][\w.-]*\s*:\s*\S+$", s):
        s = re.sub(r"\s*:\s*", "=", s, count=1)
    s = re.sub(r";[\s;]+", ";", s).strip().strip(";").strip()
    if not s:
        return ""
    if "=" not in s:
        # 只粘贴了值：魔搭登录态的核心 cookie 名就是 m_session_id
        return "m_session_id=" + s
    return s


def do_checkin(cookie, token):
    """带网页登录 Cookie 访问站点 + 签到接口，返回结果字典。"""
    cookie = normalize_cookie(cookie)
    if not cookie:
        return {"ok": False, "reason": "no_cookie", "msg": "还没配置魔搭登录 Cookie"}
    h = {"Cookie": cookie, "User-Agent": UA, "Referer": SITE + "/", "Accept": "application/json"}

    # 1) 先确认登录态（users/info 能读到用户信息即视为 Cookie 有效）
    code, body = _get(SITE + "/api/v1/users/info", h)
    logged = False
    who = ""
    if code == 200:
        try:
            d = json.loads(body)
            data = d.get("Data") or d.get("data") or {}
            if data or d.get("Success"):
                logged = True
                who = (data.get("user_name") or data.get("user_nickname")
                       or data.get("name") or "")
        except Exception:
            logged = False
    if not logged:
        snippet = " ".join((body or "").split())[:150]
        return {"ok": False, "reason": "cookie_invalid",
                "msg": "登录态无效（HTTP %s）%s" % (code, snippet)}

    before = query_balance(token)

    # 2) 触发每日登录发放
    code2, body2 = _get(SITE + "/api/v1/users/dailyLogin", h)
    got = False
    note = ""
    upstream = ""
    try:
        d2 = json.loads(body2)
        note = str(d2.get("Message") or "")
        upstream = str(d2.get("Code") or "")
        got = bool(d2.get("Success"))
        dd = d2.get("Data") or {}
        if isinstance(dd, dict) and dd.get("AlreadyReceived"):
            note = note or "今日已领过"
    except Exception:
        note = " ".join((body2 or "").split())[:120]

    time.sleep(2)
    after = query_balance(token)
    delta = None
    if before and after:
        delta = after.get("available_balance", 0) - before.get("available_balance", 0)

    ok = got or (delta is not None and delta > 0)
    msg = ""
    if not ok:
        if code2 != 200:
            msg = "登录态有效，但签到接口拒绝：HTTP %s｜%s" % (code2, note or upstream)
        else:
            msg = "登录态有效，签到接口未返回成功：%s" % (note or "未知原因")
    return {
        "ok": ok,
        "reason": "done" if ok else "checkin_rejected",
        "loginUser": who,
        "apiSuccess": got,
        "note": note,
        "upstreamCode": upstream,
        "msg": msg,
        "balanceBefore": before.get("available_balance") if before else None,
        "balanceAfter": after.get("available_balance") if after else None,
        "delta": delta,
        "at": datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "date": _today(),
    }


def run_checkin(cookie, token):
    """串行执行一次签到并写状态。"""
    global _ck_running
    with _ck_lock:
        if _ck_running:
            return {"ok": False, "reason": "busy", "msg": "签到正在执行"}
        _ck_running = True
    try:
        r = do_checkin(cookie, token)
        st = load_state()
        st["last"] = r
        if r.get("ok"):
            st["lastDoneDate"] = r.get("date") or _today()
        save_state(st)
        return r
    finally:
        with _ck_lock:
            _ck_running = False


def maybe_daily(cookie, token):
    """任意请求顺带触发：今天还没成功签到就跑一次（后台线程，不阻塞响应）。"""
    if not cookie or not token:
        return
    st = load_state()
    if st.get("lastDoneDate") == _today():
        return
    if _ck_running:
        return
    # 上次失败则 30 分钟内不重试，避免每次打开页面都打空接口
    last = st.get("last") or {}
    if last and not last.get("ok"):
        try:
            t0 = datetime.datetime.strptime(last.get("at", ""), "%Y-%m-%d %H:%M:%S")
            if (datetime.datetime.now() - t0).total_seconds() < 1800:
                return
        except Exception:
            pass
    threading.Thread(target=run_checkin, args=(cookie, token), daemon=True).start()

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
                or p.startswith("/v1/models")
                or p.startswith("/v1/chat/completions"))

    def _balance(self):
        """GET /msapi/balance —— 用服务端 Token 查魔粒余额，前端免填。"""
        tk = self._req_token()
        if not tk:
            return self._json(200, {"success": False, "reason": "no_server_token"})
        req = urllib.request.Request(
            SITE + "/openapi/v1/magicubes/balance",
            headers={"Authorization": "Bearer " + tk, "User-Agent": "tq-workbench"},
        )
        try:
            with urllib.request.urlopen(req, timeout=20) as resp:
                data = resp.read()
                self.send_response(200)
                self.send_header("Content-Type", "application/json; charset=utf-8")
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                self.wfile.write(data)
        except Exception as e:
            self._json(502, {"success": False, "error": str(e)})

    def _headers(self):
        h = {}
        for k in ALLOW_HEADERS:
            v = self.headers.get(k)
            if v:
                h[k] = v
        return h

    def _req_token(self):
        """本次请求用的 Token：前端 X-MS-Token 优先，其次服务端兜底。"""
        global _last_token
        h = (self.headers.get("X-MS-Token") or "").strip()
        if h:
            _last_token = h
            return h
        return server_token()

    def _cookie(self):
        st = load_state()
        return (normalize_cookie(os.environ.get("MODELSCOPE_COOKIE", ""))
                or st.get("cookie") or "")

    def _checkin_status(self):
        st = load_state()
        bal = query_balance(self._req_token())
        last = st.get("last") or {}
        return self._json(200, {
            "ok": True,
            "today": _today(),
            "doneToday": st.get("lastDoneDate") == _today(),
            "cookieSet": bool(self._cookie()),
            "balance": bal,
            "last": last,
        })

    def _checkin_run(self):
        length = int(self.headers.get("Content-Length") or 0)
        raw = self.rfile.read(length) if length else b""
        cookie = self._cookie()
        if raw:
            try:
                j = json.loads(raw.decode("utf-8"))
                if j.get("cookie"):
                    cookie = normalize_cookie(str(j["cookie"]))
                    st = load_state()
                    st["cookie"] = cookie
                    save_state(st)
            except Exception:
                pass
        r = run_checkin(cookie, self._req_token())
        return self._json(200, dict(r, balance=query_balance(self._req_token()), cookieSet=bool(cookie)))

    def _checkin_clear(self):
        st = load_state()
        st.pop("cookie", None)
        st.pop("lastDoneDate", None)
        st.pop("last", None)
        save_state(st)
        return self._json(200, {"ok": True, "msg": "已清除 Cookie 与签到记录"})

    def _proxy(self, method):
        target = self._target()
        if target is None:
            return self._json(404, {"error": "not found"})
        if method == "GET":
            _tok = self._req_token()  # 顺便记住本次请求的 Token，供后台签到用
            maybe_daily(self._cookie(), _tok or server_token())
        p = target.split("?", 1)[0]
        if p == "/health":
            return self._json(200, {"ok": True})
        if p == "/balance":
            return self._balance()
        if p == "/checkin":
            return self._checkin_status() if method == "GET" else self._checkin_run()
        if p == "/checkin/clear":
            return self._checkin_clear()
        if p == "/token":
            length = int(self.headers.get("Content-Length") or 0)
            raw = self.rfile.read(length) if length else b""
            try:
                t = str((json.loads(raw.decode("utf-8")) or {}).get("token") or "").strip()
            except Exception:
                t = ""
            set_server_token(t)
            return self._json(200, {"ok": True, "hasToken": bool(server_token()),
                                    "balance": query_balance(self._req_token())})
        if not self._allowed(target):
            return self._json(403, {"error": "proxy path not allowed"})
        length = int(self.headers.get("Content-Length") or 0)
        if length > 4 * 1024 * 1024:
            return self._json(413, {"error": "body too large"})
        body = self.rfile.read(length) if length else None
        headers = self._headers()
        # chat 代理：客户端未带 Token 时用服务端 Token 兜底（前端免填）
        _tk = self._req_token()
        if _tk and "Authorization" not in headers and target.split("?", 1)[0].startswith("/v1/chat/completions"):
            headers["Authorization"] = "Bearer " + _tk
        req = urllib.request.Request(UPSTREAM + target, data=body, headers=headers, method=method)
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
    # 进程一起来就补一次今天的签到（之前休眠/重启错过的情况）
    try:
        st0 = load_state()
        maybe_daily(normalize_cookie(os.environ.get("MODELSCOPE_COOKIE", "")) or st0.get("cookie") or "", server_token())
    except Exception:
        pass
    ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()
