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
import ssl
import sys
import json
import time
import threading
import datetime
import urllib.request
import urllib.error
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

UPSTREAM = "https://api-inference.modelscope.cn"
SITE = "https://modelscope.cn"
# 每日登录魔粒口径（与培训平台 ms_daily.py 一致，2026-11-23 实测）
DAILY_ACTIVE = 200      # 每日登录
ALIYUN_BIND = 50        # 绑定阿里云账号
DAILY_TOTAL = DAILY_ACTIVE + ALIYUN_BIND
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
    """北京时间的今天。云端沙箱可能是 UTC，必须显式取东八区，否则跨日会错一天。"""
    try:
        from datetime import datetime as _dt
        from zoneinfo import ZoneInfo
        return _dt.now(ZoneInfo("Asia/Shanghai")).strftime("%Y-%m-%d")
    except Exception:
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


def _fp(t):
    """Token 指纹（前 7 位+长度），只用于排障，不泄露完整令牌。"""
    t = (t or "").strip()
    return "%s…(%d)" % (t[:7], len(t)) if t else ""


def query_balance(token):
    if not token:
        return None
    code, body = _get(SITE + "/openapi/v1/magicubes/balance",
                      {"Authorization": "Bearer " + token, "User-Agent": UA})
    if code != 200:
        # Bearer 被拒时改用网页会话票再试一次（同一定额接口，实测两条路都通）
        code, body = _sess_get("/openapi/v1/magicubes/balance", token)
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


def _sess_get(path, token, accept="application/json", timeout=20):
    """把 ms- 令牌当网页会话票用：魔搭网页认的就是 Cookie: m_session_id=<令牌>。
    这是培训平台 ms_daily.py 实测通过的机制，不需要浏览器 Cookie。"""
    h = {"Cookie": "m_session_id=" + (token or "").strip(),
         "User-Agent": UA, "Referer": SITE + "/", "Accept": accept}
    return _get(SITE + path, h, timeout=timeout)


def today_earn(token):
    """当日（北京时间）EARN 明细，按 rule_key 分类；失败返回 error。"""
    recs, page = [], 1
    while page <= 10:
        code, body = _sess_get(
            "/openapi/v1/magicubes/transactions?page=%d&page_size=50" % page, token)
        if code != 200:
            return {"error": "账单接口 HTTP %s" % code, "total": 0,
                    "daily_active": 0, "aliyun": 0, "other": 0, "ymd": _today()}
        try:
            d = json.loads(body).get("data") or {}
        except Exception:
            break
        batch = d.get("records") or []
        recs += batch
        total = int(d.get("total") or 0)
        if not batch or len(recs) >= total:
            break
        page += 1
    ymd = _today()
    out = {"daily_active": 0, "aliyun": 0, "other": 0, "total": 0, "ymd": ymd}
    for r in recs:
        if (r.get("gmt_created") or "")[:10] != ymd:
            continue
        if (r.get("type") or "") != "EARN":
            continue
        amt = int(r.get("total_amount") or 0)
        k = r.get("rule_key") or ""
        if k == "daily_active":
            out["daily_active"] += amt
        elif k == "aliyun_bindlogin":
            out["aliyun"] += amt
        else:
            out["other"] += amt
    out["total"] = out["daily_active"] + out["aliyun"] + out["other"]
    return out


def _touch_page(path, token):
    """兜底：像真人一样把魔粒页打开一次（只取 HTML，不执行 JS）。失败一律忽略。"""
    try:
        req = urllib.request.Request(SITE + path, headers={
            "Cookie": "m_session_id=" + (token or ""),
            "User-Agent": UA, "Accept": "text/html,application/xhtml+xml"})
        with urllib.request.urlopen(req, timeout=15) as r:
            r.read(2048)
        return True
    except Exception:
        return False


def do_checkin(token, cookie=""):
    """每日登录一次（幂等）→ 核对当日到账 → 返回余额与明细。

    机制：GET /api/v1/users/login/info，带 Cookie: m_session_id=<ms-令牌>，
    平台据此判定「今天登录过」，发放 daily_active(200) + aliyun_bindlogin(50)。
    同一天重复调用不重复发、也不报错（幂等）。
    """
    token = (token or "").strip()
    if not token:
        return {"ok": False, "reason": "no_token",
                "msg": "签到需要魔搭 Token（ms- 开头），当前没拿到"}
    cookie = normalize_cookie(cookie)

    # ① 这一枪就是「今天的登录」
    code, body = _sess_get("/api/v1/users/login/info", token)
    if code in (401, 403):
        # 前端存的 Token 可能是旧的/不完整的：换服务端配置的那份再试一次
        alt = server_token()
        if alt and alt != token:
            c2, b2 = _sess_get("/api/v1/users/login/info", alt)
            if c2 == 200:
                token, code, body = alt, c2, b2
    if code != 200:
        msg = "魔搭登录接口 HTTP %s" % code
        if code in (401, 403):
            msg = "Token 失效或无权限（HTTP %s），请重新生成 Access Token" % code
        return {"ok": False, "reason": "token_invalid", "msg": msg,
                "upstreamCode": str(code), "tokenFp": _fp(token), "date": _today()}
    who = ""
    try:
        d0 = (json.loads(body) or {}).get("Data") or {}
        who = d0.get("NickName") or d0.get("Name") or d0.get("UserName") or ""
    except Exception:
        pass

    before = query_balance(token)
    earn = today_earn(token)
    earned = int(earn.get("total") or 0)

    # ② 只打登录接口没到账时，把魔粒页也真打开一次，再核对一遍
    if earned < DAILY_TOTAL and not earn.get("error"):
        _touch_page("/magicube/usage", token)
        time.sleep(1)
        earn2 = today_earn(token)
        if int(earn2.get("total") or 0) > earned:
            earn, earned = earn2, int(earn2.get("total") or 0)

    time.sleep(1)
    after = query_balance(token)
    delta = None
    if before and after:
        delta = after.get("available_balance", 0) - before.get("available_balance", 0)

    da = int(earn.get("daily_active") or 0)
    ok = da >= DAILY_ACTIVE
    msg = ""
    if not ok:
        if earn.get("error"):
            msg = "已登录，但账单查不到：%s" % earn["error"]
        else:
            msg = "已登录，但今日每日登录只到账 %d/%d 魔粒" % (da, DAILY_ACTIVE)
    return {
        "ok": ok,
        "reason": "done" if ok else "checkin_incomplete",
        "loginUser": who,
        "apiSuccess": ok,
        "note": "",
        "msg": msg,
        "tokenFp": _fp(token),
        "earn": earn,
        "earnToday": earned,
        "dailyActive": da,
        "aliyun": int(earn.get("aliyun") or 0),
        "other": int(earn.get("other") or 0),
        "cookieUsed": bool(cookie),
        "balanceBefore": before.get("available_balance") if before else None,
        "balanceAfter": after.get("available_balance") if after else None,
        "delta": delta,
        "at": datetime.datetime.now().strftime("%Y-%m-%d %H:%M:%S"),
        "date": _today(),
    }


def run_checkin(token, cookie=""):
    """串行执行一次签到并写状态。"""
    global _ck_running
    with _ck_lock:
        if _ck_running:
            return {"ok": False, "reason": "busy", "msg": "签到正在执行"}
        _ck_running = True
    try:
        r = do_checkin(token, cookie)
        st = load_state()
        st["last"] = r
        if r.get("ok"):
            st["lastDoneDate"] = r.get("date") or _today()
        save_state(st)
        return r
    finally:
        with _ck_lock:
            _ck_running = False


def maybe_daily(token, cookie=""):
    """任意请求顺带触发：今天还没成功签到就跑一次（后台线程，不阻塞响应）。"""
    if not token:
        return
    st = load_state()
    if st.get("lastDoneDate") == _today():
        return
    if _ck_running:
        return
    last = st.get("last") or {}
    if last and not last.get("ok"):
        try:
            t0 = datetime.datetime.strptime(last.get("at", ""), "%Y-%m-%d %H:%M:%S")
            if (datetime.datetime.now() - t0).total_seconds() < 1800:
                return
        except Exception:
            pass
    threading.Thread(target=run_checkin, args=(token, cookie), daemon=True).start()


# ---------- 彩票开奖数据抓取（供 /msapi/lottery/refresh 使用） ----------
_LOTTERY_SRC = {
    "dlt": "https://datachart.500.com/dlt/history/newinc/history.php?start={s}&end={e}",
    "ssq": "https://datachart.500.com/ssq/history/newinc/history.php?start={s}&end={e}",
}
_SSLCTX = ssl.create_default_context()
_SSLCTX.check_hostname = False
_SSLCTX.verify_mode = ssl.CERT_NONE


def refresh_lottery_data(kind, year):
    """抓 500.com 当年开奖数据，返回与 lottery/{kind}.json 同结构的数据对象。"""
    import re as _re
    if kind not in _LOTTERY_SRC:
        raise ValueError("未知彩种：" + str(kind))
    year = int(year)
    if not (2000 <= year <= 2100):
        raise ValueError("年份超出范围")
    url = _LOTTERY_SRC[kind].format(s="%d001" % (year % 100), e="%d200" % (year % 100))
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"})
    with urllib.request.urlopen(req, timeout=30, context=_SSLCTX) as resp:
        html = resp.read().decode("utf-8", "ignore")
    rows = {}
    for tr in _re.findall(r"<tr[^>]*>(.*?)</tr>", html, _re.S):
        tds = [_re.sub(r"<[^>]+>", "", x).strip().replace("&nbsp;", "")
               for x in _re.findall(r"<td[^>]*>(.*?)</td>", tr, _re.S)]
        if len(tds) < 9 or not _re.match(r"^\d{5}$", tds[1]):
            continue
        issue = tds[1]
        if not issue.startswith(str(year)[2:]):
            continue
        try:
            if kind == "dlt":
                front = sorted(int(x) for x in tds[2:7]); back = sorted(int(x) for x in tds[7:9])
                if not all(1 <= n <= 35 for n in front) or not all(1 <= n <= 12 for n in back):
                    continue
            else:
                front = sorted(int(x) for x in tds[2:8]); back = [int(tds[8])]
                if not all(1 <= n <= 33 for n in front) or not (1 <= back[0] <= 16):
                    continue
        except (ValueError, IndexError):
            continue
        date = ""
        for cell in reversed(tds):
            m = _re.search(r"(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})", cell)
            if m:
                date = "%s-%02d-%02d" % (m.group(1), int(m.group(2)), int(m.group(3)))
                break
        rows[issue] = {"issue": issue, "date": date, "front": front, "back": back}
    ordered = [rows[k] for k in sorted(rows)]
    if not ordered:
        raise ValueError("未抓到 %d 年 %s 开奖数据" % (year, kind))
    # 落盘，供静态版下次发布直接带上新数据
    try:
        path = os.path.join(os.path.dirname(os.path.abspath(__file__)), "lottery", kind + ".json")
        data = {"updated": datetime.datetime.now().strftime("%Y-%m-%d %H:%M"),
                "source": "datachart.500.com", "years": {}}
        if os.path.exists(path):
            with open(path, encoding="utf-8") as f:
                data = json.load(f)
        data.setdefault("years", {})[str(year)] = ordered
        data["updated"] = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")
        with open(path, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    except Exception as e:
        print("lottery save failed:", e)
    return {"updated": datetime.datetime.now().strftime("%Y-%m-%d %H:%M"),
            "source": "datachart.500.com", "years": {str(year): ordered}}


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
        """GET /msapi/balance —— 查魔粒余额；前端 Token 不灵时自动换服务端配置的那份。"""
        tk = self._req_token()
        b = query_balance(tk)
        alt = server_token()
        if b is None and alt and alt != tk:
            b = query_balance(alt)
        if b is None:
            return self._json(200, {"success": False, "reason": "balance_unavailable",
                                    "tokenFp": _fp(tk)})
        return self._json(200, {"success": True, "data": b, "tokenFp": _fp(tk)})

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
        tk = self._req_token()
        # 打开 AI 页就顺带补签（后台线程，不阻塞这个响应）
        maybe_daily(tk, self._cookie())
        bal = query_balance(tk)
        last = st.get("last") or {}
        return self._json(200, {
            "ok": True,
            "today": _today(),
            "doneToday": st.get("lastDoneDate") == _today(),
            "tokenSet": bool(tk),
            "tokenFp": _fp(tk),
            "cookieSet": bool(self._cookie()),   # 兼容老前端字段
            "dailyActive": int((last.get("dailyActive") or 0)),
            "earnToday": int((last.get("earnToday") or 0)),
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
        tk = self._req_token()
        r = run_checkin(tk, cookie)
        return self._json(200, dict(r, balance=query_balance(tk), tokenSet=bool(tk)))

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
            maybe_daily(_tok or server_token(), self._cookie())
        p = target.split("?", 1)[0]
        if p == "/health":
            return self._json(200, {"ok": True})
        if p == "/balance":
            return self._balance()
        if p == "/checkin":
            return self._checkin_status() if method == "GET" else self._checkin_run()
        if p == "/checkin/clear":
            return self._checkin_clear()
        if p == "/lottery/refresh":
            try:
                from urllib.parse import parse_qs
                q = parse_qs(target.split("?", 1)[1] if "?" in target else "")
                kind = (q.get("kind") or ["dlt"])[0]
                year = (q.get("year") or [datetime.datetime.now().year])[0]
                data = refresh_lottery_data(kind, year)
                rows = data["years"][str(year)]
                return self._json(200, {"ok": True, "count": len(rows), "data": data})
            except Exception as e:
                return self._json(502, {"ok": False, "error": str(e)})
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
        maybe_daily(server_token(), normalize_cookie(os.environ.get("MODELSCOPE_COOKIE", "")) or st0.get("cookie") or "")
    except Exception:
        pass
    ThreadingHTTPServer(("0.0.0.0", port), Handler).serve_forever()
