// job_scraper.js - 实习僧职位抓取 + 筛选 + 导出 CSV
// 使用 Playwright 真实抓取，替代原伪代码版本

import { chromium } from 'playwright';
import fs from 'fs';
import path from 'path';

// ============== 配置 ==============
const CONFIG = {
  // 目标城市 + 关键词组合
  searches: [
    { keyword: 'Python', city: '南京' },
    { keyword: 'Python', city: '苏州' },
    { keyword: 'Python', city: '上海' },
    { keyword: 'AI', city: '南京' },
    { keyword: 'AI', city: '苏州' },
    { keyword: 'AI', city: '上海' },
  ],
  baseUrl: 'https://www.shixiseng.com/interns',
  outputPath: './output/job_tracker.csv',
  screenshotPath: './output/screenshots/',
};

const FILTER = {
  minSalary: 100,                      // 最低日薪（元/天）
  avoidKeywords: ['外包', '培训', '销售', '保险', '中介'],
  preferKeywords: ['AI', '自动化', '机器学习', '后端', '全栈', 'Python', '数据分析'],
};

const JOB_STATUS = {
  NEW: '待投递',
  APPLIED: '已投递',
  REPLIED: '已回复',
  REJECTED: '已拒绝',
};

// ============== 工具函数 ==============

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function parseSalary(salaryText) {
  // 解析薪资文本，返回数字（元/天）
  if (!salaryText) return 0;
  const match = salaryText.match(/(\d+)\s*-\s*(\d+)/);
  if (match) {
    return parseInt(match[1]);
  }
  return 0;
}

function scoreJob(job) {
  let score = 0;
  FILTER.preferKeywords.forEach(kw => {
    if (job.title.includes(kw) || job.tags.some(t => t.includes(kw))) {
      score += 10;
    }
  });
  if (job.salaryNum > 0) {
    score += Math.min(Math.floor(job.salaryNum / 10), 20);
  }
  // 城市加分（上海 > 苏州 > 南京）
  const cityScore = { '上海': 5, '苏州': 3, '南京': 1 };
  score += cityScore[job.city] || 0;
  return score;
}

function filterJob(job) {
  // 城市过滤
  if (!['南京', '苏州', '上海'].includes(job.city)) return false;
  // 避坑关键词
  const allText = job.title + job.company + job.tags.join('');
  if (FILTER.avoidKeywords.some(kw => allText.includes(kw))) return false;
  return true;
}

function exportToCSV(jobs, filepath) {
  const headers = ['平台', '职位', '公司', '城市', '薪资', '链接', '状态', '标签', '匹配分', '抓取时间'];
  const rows = jobs.map(j => [
    j.platform,
    j.title,
    j.company,
    j.city,
    j.salary,
    j.link,
    j.status,
    j.tags.join('|'),
    j.score,
    j.created_at,
  ]);

  const csv = [headers, ...rows]
    .map(row => row.map(cell => `"${String(cell).replace(/"/g, '""')}"`).join(','))
    .join('\n');

  const dir = path.dirname(filepath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }

  // BOM for Excel UTF-8
  fs.writeFileSync(filepath, '\uFEFF' + csv, 'utf8');
  console.log(`已导出 ${jobs.length} 条职位到 ${filepath}`);
}

// ============== 主抓取逻辑 ==============

async function scrapeShixiseng(page, keyword, city) {
  const url = `${CONFIG.baseUrl}?keyword=${encodeURIComponent(keyword)}&city=${encodeURIComponent(city)}`;
  console.log(`  抓取: ${keyword} @ ${city}`);

  try {
    await page.goto(url, { timeout: 30000, waitUntil: 'networkidle' });
    // 等待职位卡片加载（实习僧真实选择器）
    await page.waitForSelector('.intern-card', { timeout: 10000 }).catch(() => {});
    await sleep(2000);

    // 截图（可选）
    const screenshotDir = CONFIG.screenshotPath;
    if (!fs.existsSync(screenshotDir)) {
      fs.mkdirSync(screenshotDir, { recursive: true });
    }
    await page.screenshot({ path: `${screenshotDir}${keyword}_${city}.png` });

    // 解析职位列表
    const jobs = await page.evaluate(() => {
      const results = [];
      // 实习僧的职位卡片选择器（根据实际页面结构调整）
      const cards = document.querySelectorAll('.position-list li, .job-list li, .intern-item, [class*="job"], [class*="position"]');

      cards.forEach(card => {
        try {
          const titleEl = card.querySelector('a[href*="intern"], a[href*="job"], .job-name, .position-name');
          const companyEl = card.querySelector('.company-name, .ent-name');
          const salaryEl = card.querySelector('.salary, .pay');
          const cityEl = card.querySelector('.city, .location');
          const tagsEls = card.querySelectorAll('.tag, .label');

          if (titleEl) {
            results.push({
              title: titleEl.textContent.trim(),
              link: titleEl.href || '',
              company: companyEl ? companyEl.textContent.trim() : '',
              salary: salaryEl ? salaryEl.textContent.trim() : '',
              city: cityEl ? cityEl.textContent.trim() : '',
              tags: Array.from(tagsEls).map(t => t.textContent.trim()),
            });
          }
        } catch (e) {
          // 跳过解析失败的卡片
        }
      });

      // 如果上面没拿到，尝试更通用的解析
      if (results.length === 0) {
        const links = document.querySelectorAll('a');
        links.forEach(link => {
          const text = link.textContent.trim();
          if (text.length > 2 && text.length < 50 && link.href && link.href.includes('shixiseng')) {
            results.push({
              title: text,
              link: link.href,
              company: '',
              salary: '',
              city: '',
              tags: [],
            });
          }
        });
      }

      return results;
    });

    console.log(`  解析到 ${jobs.length} 个职位`);
    return jobs;
  } catch (e) {
    console.error(`  抓取失败 (${keyword}@${city}):`, e.message);
    return [];
  }
}

// ============== 主流程 ==============

async function main() {
  const browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-setuid-sandbox'],
  });

  const context = await browser.newContext({
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
    viewport: { width: 1280, height: 720 },
  });
  const page = await context.newPage();

  let allJobs = [];

  for (const search of CONFIG.searches) {
    const jobs = await scrapeShixiseng(page, search.keyword, search.city);
    allJobs = allJobs.concat(jobs);
    await sleep(1000); // 礼貌延迟
  }

  await browser.close();

  // 去重（按标题+公司）
  const seen = new Set();
  allJobs = allJobs.filter(j => {
    const key = `${j.title}|${j.company}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  // 补充字段
  allJobs = allJobs.map(j => {
    j.platform = '实习僧';
    j.salaryNum = parseSalary(j.salary);
    j.status = JOB_STATUS.NEW;
    j.created_at = new Date().toISOString().split('T')[0];
    j.score = scoreJob(j);
    return j;
  });

  // 过滤
  allJobs = allJobs.filter(filterJob);

  // 排序
  allJobs.sort((a, b) => b.score - a.score);

  console.log(`\n共抓取 ${allJobs.length} 个有效职位（去重后）`);
  allJobs.forEach((j, i) => {
    console.log(`  #${i + 1} [${j.score}分] ${j.title} @ ${j.company || '?'} (${j.city}) ${j.salary}`);
  });

  // 导出
  exportToCSV(allJobs, CONFIG.outputPath);

  return allJobs;
}

// 直接运行时执行
if (process.argv[1] && process.argv[1].endsWith('job_scraper.js')) {
  main().catch(console.error);
}

export { main, filterJob, scoreJob, exportToCSV };
