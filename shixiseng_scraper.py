"""shixiseng_scraper.py - 实习僧职位抓取 v6（正确语法版）
拦截反爬字体 → 解析 cmap → 解码 textContent → 导出 CSV"""
import time
import csv
import os
from datetime import datetime
from playwright.sync_api import sync_playwright
from fontTools.ttLib import TTFont

CONFIG = {
    'searches': [
        {'keyword': 'Python', 'city': '南京'},
        {'keyword': 'Python', 'city': '苏州'},
        {'keyword': 'Python', 'city': '上海'},
        {'keyword': 'AI', 'city': '南京'},
        {'keyword': 'AI', 'city': '苏州'},
        {'keyword': 'AI', 'city': '上海'},
        {'keyword': '机器人', 'city': '南京'},
        {'keyword': '机器人', 'city': '上海'},
    ],
    'output_path': './output/job_tracker.csv',
}

FILTER = {
    'avoid_keywords': ['外包', '培训', '销售', '保险', '中介'],
    'prefer_keywords': [
        'AI', '自动化', '机器学习', '后端', '全栈', 'Python',
        '数据分析', '机器人', '嵌入式', '算法', '深度学习',
        'CV', 'NLP', '具身', 'C++',
    ],
}


# ─── 字体解码映射 ─────────────────────────────────────────────
def build_decode_map(page):
    font_data = {}

    def on_response(response):
        if 'iconfonts/file' in response.url and response.status == 200:
            try:
                font_data[response.url] = response.body()
            except Exception:
                pass

    page.on('response', on_response)
    page.goto(
        'https://www.shixiseng.com/interns?keyword=Python&city=%E5%8D%97%E4%BA%AC',
        timeout=60000,
        wait_until='domcontentloaded',
    )
    page.wait_for_timeout(10000)

    if not font_data:
        print('  未拦截到反爬字体')
        return {}

    _, data = next(iter(font_data.items()))
    print('  已下载反爬字体: %d bytes' % len(data))

    tmp = './output/tmp_font.woff2'
    os.makedirs('./output', exist_ok=True)
    with open(tmp, 'wb') as f:
        f.write(data)

    font = TTFont(tmp)
    cmap = font.getBestCmap()

    decode_map = {}
    for cp, gn in cmap.items():
        if gn.startswith('uni'):
            try:
                real = int(gn[3:], 16)
                if 0x20 <= real <= 0xFFFF:
                    decode_map[cp] = chr(real)
            except Exception:
                continue

    os.remove(tmp)
    print('  映射表: %d 个字符' % len(decode_map))

    # 打印几个关键映射做验证
    for cp in sorted(decode_map.keys())[:8]:
        print('    U+%04X -> "%s"' % (cp, decode_map[cp]))
    return decode_map


def decode_text(text, dmap):
    if not dmap or not text:
        return text
    # 逐字符解码 + 过滤零宽字符
    result = []
    for c in text:
        decoded = dmap.get(ord(c), c)
        # 过滤零宽字符和不可见控制字符
        if ord(decoded) < 0x20 and decoded not in '\t\n':
            continue
        result.append(decoded)
    return ''.join(result)


# ─── 抓取 ─────────────────────────────────────────────────────
def scrape(page, keyword, city, dmap):
    url = 'https://www.shixiseng.com/interns?keyword=%s&city=%s' % (
        keyword, city)
    print('  抓取: %s @ %s' % (keyword, city))

    page.goto(url, timeout=60000, wait_until='domcontentloaded')
    page.wait_for_timeout(5000)
    page.evaluate('window.scrollTo(0, document.body.scrollHeight)')
    page.wait_for_timeout(2000)

    raw = page.evaluate("""() => {
        const out = [];
        document.querySelectorAll('.intern-wrap.intern-item').forEach(card => {
            const link = card.querySelector('.intern-detail__job a.title');
            if (!link) return;
            const day = card.querySelector('span.day');
            const cspan = card.querySelector('.tip span.city');
            const clink = card.querySelector('.intern-detail__company a.title');
            const size_sp = card.querySelector('.intern-detail__company .tip span.font');
            const labels = card.querySelectorAll('.intern-label');
            out.push({
                title   : link.textContent.trim(),
                link    : link.href,
                salary  : day ? day.textContent.trim() : '',
                city    : cspan ? cspan.textContent.trim() : '',
                company : clink ? clink.textContent.trim() : '',
                size    : size_sp ? size_sp.textContent.trim() : '',
                tags    : Array.from(labels).map(l => l.textContent.trim()),
                id      : card.getAttribute('data-intern-id') || '',
            });
        });
        return out;
    }""")

    for job in raw:
        job['title']  = decode_text(job.get('title', ''), dmap)
        job['salary'] = decode_text(job.get('salary', ''), dmap)
        job['size']   = decode_text(job.get('size', ''), dmap)
        job['tags']   = [decode_text(t, dmap) for t in job.get('tags', [])]
        if job.get('id'):
            job['link'] = 'https://www.shixiseng.com/intern/' + job['id']

    print('  解析到 %d 个职位' % len(raw))
    return raw


# ─── 评分/过滤/导出 ───────────────────────────────────────
import re

def parse_salary(text):
    if not text:
        return 0
    # 先去掉所有空白
    clean = re.sub(r'\s+', '', text)
    m = re.search(r'(\d+)\s*-\s*(\d+)', clean)
    if m:
        return int(m.group(1))
    m = re.search(r'(\d+)', clean)
    return int(m.group(1)) if m else 0


def score_job(job):
    s = 0
    blob = (job.get('title', '') + ' '.join(job.get('tags', []))).lower()
    for kw in FILTER['prefer_keywords']:
        if kw.lower() in blob:
            s += 10
    sal = parse_salary(job.get('salary', ''))
    if sal > 0:
        s += min(sal // 10, 20)
    city_score = {'上海': 5, '苏州': 3, '南京': 1}
    s += city_score.get(job.get('city', ''), 0)
    return s


def filter_job(job):
    if job.get('city', '') not in ['南京', '苏州', '上海']:
        return False
    blob = job.get('title', '') + job.get('company', '') + ' '.join(job.get('tags', []))
    for kw in FILTER['avoid_keywords']:
        if kw in blob:
            return False
    return True


def export_csv(jobs, path):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, 'w', encoding='utf-8-sig', newline='') as f:
        w = csv.writer(f)
        w.writerow(['平台', '职位', '公司', '行业', '城市', '薪资', '规模', '链接', '标签', '匹配分', '抓取时间'])
        for j in jobs:
            w.writerow([
                '实习僧',
                j.get('title', ''),
                j.get('company', ''),
                j.get('industry', ''),
                j.get('city', ''),
                j.get('salary', ''),
                j.get('size', ''),
                j.get('link', ''),
                '|'.join(j.get('tags', [])),
                j.get('score', 0),
                j.get('created_at', ''),
            ])
    print('\n已导出 %d 条到 %s' % (len(jobs), path))


# ─── main ─────────────────────────────────────────────────────
def main():
    print('=== 实习僧职位抓取 v6 ===')

    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, args=['--no-sandbox'])
        ctx = browser.new_context(
            user_agent='Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            viewport={'width': 1280, 'height': 720},
        )
        page = ctx.new_page()

        print('\n[1] 构建字体解码映射 ...')
        dmap = build_decode_map(page)
        if not dmap:
            print('失败：无法构建映射')
            browser.close()
            return

        print('\n[2] 抓取职位 ...')
        all_jobs = []
        for s in CONFIG['searches']:
            all_jobs.extend(scrape(page, s['keyword'], s['city'], dmap))
            time.sleep(1)

        browser.close()

    # 去重
    seen = set()
    unique = []
    for j in all_jobs:
        k = j.get('title', '') + '|' + j.get('company', '')
        if k not in seen:
            seen.add(k)
            unique.append(j)
    all_jobs = unique

    # 评分、过滤、排序
    today = datetime.now().strftime('%Y-%m-%d')
    for j in all_jobs:
        j['score'] = score_job(j)
        j['created_at'] = today
    all_jobs = [j for j in all_jobs if filter_job(j)]
    all_jobs.sort(key=lambda x: x['score'], reverse=True)

    # 打印结果
    print('\n' + '=' * 90)
    print('共 %d 个有效职位（去重+过滤后）' % len(all_jobs))
    print('=' * 90)
    for i, j in enumerate(all_jobs[:30]):
        title_str  = j.get('title', '')[:28].ljust(28)
        company_str = j.get('company', '?')[:15].ljust(15)
        print('  #%2d [%3d分] %s @ %s (%s) %s' % (
            i + 1,
            j.get('score', 0),
            title_str,
            company_str,
            j.get('city', ''),
            j.get('salary', ''),
        ))

    export_csv(all_jobs, CONFIG['output_path'])
    return all_jobs


if __name__ == '__main__':
    main()
