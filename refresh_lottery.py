#!/usr/bin/env python3
"""抓取大乐透/双色球全年开奖数据，生成前端可直接 fetch 的 JSON。

用法：
  python3 refresh_lottery.py            # 抓今年（按系统年份）
  python3 refresh_lottery.py 2027       # 抓指定年份（新年重新收集数据）
  python3 refresh_lottery.py 2026 2027  # 同时保留两年

数据源：500.com 开奖历史页（datachart.500.com），免费公开、无需 key。
输出：workbench/lottery/{dlt,ssq}.json
  { "updated": "2026-12-15 16:xx", "years": { "2026": [ {issue,date,front[],back[]}, ... ] } }
"""
import sys, os, re, json, time, ssl, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'lottery')
CTX = ssl.create_default_context()
CTX.check_hostname = False
CTX.verify_mode = ssl.CERT_NONE

SOURCES = {
    'dlt': 'https://datachart.500.com/dlt/history/newinc/history.php?start={s}&end={e}',
    'ssq': 'https://datachart.500.com/ssq/history/newinc/history.php?start={s}&end={e}',
}
ISSUE_RE = re.compile(r'^\d{5}$')


def fetch_html(url):
    req = urllib.request.Request(url, headers={'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)'})
    with urllib.request.urlopen(req, timeout=30, context=CTX) as r:
        return r.read().decode('utf-8', 'ignore')


def parse_rows(html, year, kind):
    """解析开奖表格。行结构（td 去标签后）：
    dlt: [序号,期号,前1..前5,后1,后2,销售额,...]
    ssq: [序号,期号,红1..红6,蓝,销售额,...]
    """
    out = []
    for tr in re.findall(r'<tr[^>]*>(.*?)</tr>', html, re.S):
        tds = [re.sub(r'<[^>]+>', '', x).strip().replace('&nbsp;', '')
               for x in re.findall(r'<td[^>]*>(.*?)</td>', tr, re.S)]
        if len(tds) < 9 or not ISSUE_RE.match(tds[1]):
            continue
        issue = tds[1]
        if not issue.startswith(str(year)[2:]):
            continue
        try:
            if kind == 'dlt':
                front = sorted(int(x) for x in tds[2:7])
                back = sorted(int(x) for x in tds[7:9])
                if not all(1 <= n <= 35 for n in front): continue
                if not all(1 <= n <= 12 for n in back): continue
            else:
                front = sorted(int(x) for x in tds[2:8])
                back = [int(tds[8])]
                if not all(1 <= n <= 33 for n in front): continue
                if not (1 <= back[0] <= 16): continue
        except (ValueError, IndexError):
            continue
        # 日期列通常在 tds[-1] 或与销量相邻，尝试抓取 yyyy-mm-dd
        date = ''
        for cell in reversed(tds):
            m = re.search(r'(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})', cell)
            if m:
                date = '%s-%02d-%02d' % (m.group(1), int(m.group(2)), int(m.group(3)))
                break
        out.append({'issue': issue, 'date': date, 'front': front, 'back': back})
    # 按期号升序去重
    seen = {}
    for r in out:
        seen[r['issue']] = r
    return [seen[k] for k in sorted(seen)]


def fetch_year(kind, year):
    start, end = '%d001' % (year % 100), '%d200' % (year % 100)
    html = fetch_html(SOURCES[kind].format(s=start, e=end))
    return parse_rows(html, year, kind)


def load_all(kind):
    path = os.path.join(OUT, kind + '.json')
    if os.path.exists(path):
        try:
            with open(path, encoding='utf-8') as f:
                return json.load(f)
        except Exception:
            pass
    return {'updated': '', 'years': {}}


def main():
    years = [int(x) for x in sys.argv[1:]] or [time.localtime().tm_year]
    os.makedirs(OUT, exist_ok=True)
    stamp = time.strftime('%Y-%m-%d %H:%M')
    for kind in ('dlt', 'ssq'):
        data = load_all(kind)
        for year in years:
            rows = fetch_year(kind, year)
            if not rows:
                print('%s %d: 未抓到数据（可能尚未开奖）' % (kind, year))
                continue
            data['years'][str(year)] = rows
            print('%s %d: %d 期，最新 %s' % (kind, year, len(rows), rows[-1]['issue']))
        data['updated'] = stamp
        data['source'] = 'datachart.500.com'
        path = os.path.join(OUT, kind + '.json')
        with open(path, 'w', encoding='utf-8') as f:
            json.dump(data, f, ensure_ascii=False, separators=(',', ':'))
        print('  写入', path)


if __name__ == '__main__':
    main()
