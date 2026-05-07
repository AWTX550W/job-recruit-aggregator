/**
 * Job Recruit Aggregator - 职位聚合抓取器
 * 基于 agent-browser MCP 工具
 * 
 * 使用方法:
 * 1. npm install @anthropic-ai/mcp (如需要)
 * 2. 修改 executablePath 为本机路径
 * 3. node job_scraper.js
 */

import { McpHub } from "@anthropic-ai/mcp/hub.js";

// ============== 配置区 ==============
const CONFIG = {
  // 浏览器路径 - 修改为你的实际路径
  executablePath: "C:\\Users\\Lenovo\\.workbuddy\\binaries\\node\\node-v18.19.0-win-x64\\agent-browser\\dist\\index.exe",
  
  // 目标 URL
  urls: {
    shixiseng: "https://www.shixiseng.com/interns?keyword=Python&city=南京",
    // boss: "https://www.zhipin.com/web/gepp/job?query=Python&city=101190200",
  },
  
  // 截图保存路径
  screenshotPath: "./output/screenshots/"
};

// 筛选配置
const FILTER_CONFIG = {
  cities: ["南京", "苏州", "上海"],           // 目标城市
  minSalary: 100,                           // 最低日薪（元/天）
  avoidKeywords: ["外包", "培训", "销售"],   // 避坑关键词
  preferKeywords: ["AI", "自动化", "机器学习", "后端", "全栈"], // 加分关键词
};

// 职位状态枚举
const JOB_STATUS = {
  NEW: "待投递",
  APPLIED: "已投递",
  REPLIED: "已回复",
  REJECTED: "已拒绝",
};

// ============== 工具函数 ==============

/**
 * 解析职位列表（从 snapshot DOM）
 * 注意：薪资部分可能有图标字体乱码，建议配合截图使用
 */
function parseJobList(snapshotText) {
  const jobs = [];
  const lines = snapshotText.split("\n");
  
  // 职位条目通常在 link [ref=eXX] 后面
  // 格式: - link "职位名" [ref=eXX]
  //       - StaticText "薪资"
  //       - StaticText "城市 | 天/周 | 月"
  //       - link "公司名" [ref=eXX]
  
  let currentJob = null;
  
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    
    // 匹配职位链接
    const jobMatch = line.match(/^\s*-\s*link\s+"([^"]+)"\s*\[ref=e(\d+)\]$/);
    if (jobMatch && !line.includes("img")) {
      if (currentJob) {
        jobs.push(currentJob);
      }
      currentJob = {
        title: jobMatch[1].replace(/[^\u4e00-\u9fa5a-zA-Z0-9]/g, ""), // 清理乱码
        ref: jobMatch[2],
        platform: "实习僧",
        city: "",
        salary: "",
        company: "",
        industry: "",
        daysPerWeek: "",
        duration: "",
        tags: [],
        link: "",
        status: JOB_STATUS.NEW,
        score: 0,
        created_at: new Date().toISOString()
      };
    }
    
    // 匹配薪资
    if (currentJob && line.includes("StaticText") && line.match(/\d+\s*-\s*\d+/)) {
      const salaryMatch = line.match(/([\d\?]+)\s*-\s*([\d\?]+)\s*[\/元天]/);
      if (salaryMatch) {
        currentJob.salary = `${salaryMatch[1]}-${salaryMatch[2]}/天`;
      }
    }
    
    // 匹配城市信息
    if (currentJob && (line.includes("南京") || line.includes("苏州") || line.includes("上海"))) {
      const cityMatch = line.match(/(南京|苏州|上海|全国)/);
      if (cityMatch) {
        currentJob.city = cityMatch[1];
      }
    }
    
    // 匹配公司
    const companyMatch = line.match(/^\s*-\s*link\s+"([^"]+)"\s*\[ref=e(\d+)\]\s*$/);
    if (companyMatch && currentJob && !currentJob.company) {
      currentJob.company = companyMatch[1];
    }
  }
  
  if (currentJob) {
    jobs.push(currentJob);
  }
  
  return jobs;
}

/**
 * 过滤职位
 */
function filterJobs(jobs, config) {
  return jobs.filter(job => {
    // 城市过滤
    if (config.cities.length > 0 && !config.cities.includes(job.city)) {
      return false;
    }
    
    // 避坑关键词
    const avoid = config.avoidKeywords.some(kw => 
      job.title.includes(kw) || job.company.includes(kw)
    );
    if (avoid) return false;
    
    // 薪资过滤（如果有解析到）
    if (job.salary && job.salary.includes("?")) {
      // 有乱码，跳过薪资过滤
    }
    
    return true;
  });
}

/**
 * 计算职位匹配分数
 */
function scoreJob(job, config) {
  let score = 0;
  
  // 加分关键词
  config.preferKeywords.forEach(kw => {
    if (job.title.includes(kw)) score += 10;
  });
  
  // 薪资加分
  const salaryMatch = job.salary.match(/(\d+)/);
  if (salaryMatch) {
    score += Math.min(parseInt(salaryMatch[1]) / 10, 20);
  }
  
  job.score = Math.round(score);
  return job;
}

/**
 * 导出到 Excel（使用 openpyxl 或 xlsxwriter）
 * 或者导出为 CSV（无需额外依赖）
 */
function exportToCSV(jobs, filepath) {
  const headers = ["平台", "职位", "公司", "城市", "薪资", "链接", "状态", "标签", "匹配分", "抓取时间"];
  const rows = jobs.map(j => [
    j.platform,
    j.title,
    j.company,
    j.city,
    j.salary,
    j.link,
    j.status,
    j.tags.join(" | "),
    j.score,
    j.created_at
  ]);
  
  const csv = [headers, ...rows]
    .map(row => row.map(cell => `"${cell}"`).join(","))
    .join("\n");
  
  const fs = require("fs");
  fs.writeFileSync(filepath, "\uFEFF" + csv, "utf8"); // BOM for Excel
  console.log(`已导出 ${jobs.length} 条职位到 ${filepath}`);
}

// ============== 浏览器操作（通过 MCP）==============

/**
 * 初始化浏览器
 */
async function initBrowser() {
  console.log("初始化浏览器...");
  const hub = new McpHub();
  await hub.connect();
  return hub;
}

/**
 * 抓取实习僧职位
 */
async function scrapeShixiseng(hub) {
  console.log("抓取实习僧...");
  
  // 1. 打开页面
  await hub.browser.navigate(CONFIG.urls.shixiseng);
  await hub.browser.wait(3000);
  
  // 2. 截图
  await hub.browser.screenshot({
    path: `${CONFIG.screenshotPath}shixiseng_search.png`
  });
  
  // 3. 获取 DOM 快照
  const snapshot = await hub.browser.snapshot();
  console.log("DOM 快照已获取");
  
  // 4. 解析职位
  const jobs = parseJobList(snapshot);
  console.log(`解析到 ${jobs.length} 个职位`);
  
  // 5. 过滤和打分
  const filteredJobs = filterJobs(jobs, FILTER_CONFIG);
  const scoredJobs = filteredJobs.map(j => scoreJob(j, FILTER_CONFIG));
  
  // 6. 按分数排序
  scoredJobs.sort((a, b) => b.score - a.score);
  
  return scoredJobs;
}

// ============== 主流程 ==============

async function main() {
  try {
    // 确保输出目录存在
    const fs = require("fs");
    if (!fs.existsSync(CONFIG.screenshotPath)) {
      fs.mkdirSync(CONFIG.screenshotPath, { recursive: true });
    }
    
    // 初始化
    const hub = await initBrowser();
    
    // 抓取各平台
    let allJobs = [];
    
    // 实习僧
    try {
      const shixisengJobs = await scrapeShixiseng(hub);
      allJobs = allJobs.concat(shixisengJobs);
    } catch (e) {
      console.error("实习僧抓取失败:", e.message);
    }
    
    // 输出结果
    console.log(`\n共抓取 ${allJobs.length} 个有效职位`);
    
    // 导出
    exportToCSV(allJobs, "./output/job_tracker.csv");
    
    // 关闭
    await hub.disconnect();
    
  } catch (e) {
    console.error("错误:", e);
  }
}

// 如直接运行此脚本
if (typeof window === "undefined") {
  main().catch(console.error);
}

export { main, parseJobList, filterJobs, scoreJob, exportToCSV };
