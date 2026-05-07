# Job Recruit Aggregator

职位聚合 + 投递进度管理自动化系统。

## 功能特性

- **全网职位抓取**：支持实习僧（已验证），BOSS直聘/智联招聘（需处理验证码）
- **数据导出**：结构化 Excel（平台/岗位/公司/城市/薪资/链接/状态）
- **投递管理**：内置进度看板（待投递/已投递/已回复/已拒绝）
- **智能筛选**：按城市/薪资/学历/关键词过滤
- **避坑机制**：支持配置黑名单公司/关键词

## 技术栈

- **浏览器自动化**：`agent-browser`（MCP Node.js SDK）
- **数据存储**：Excel + JSON 配置
- **平台**：Windows，Edge 浏览器

## 快速开始

### 1. 安装依赖

```bash
npm install @anthropic-ai/mcp`
```

### 2. 配置浏览器路径

编辑脚本中的 `executablePath`：
```javascript
executablePath: "C:\\Users\\Lenovo\\.workbuddy\\binaries\\node\\node-v18.19.0-win-x64\\agent-browser\\dist\\index.exe"
```

### 3. 配置筛选条件

编辑脚本中的 `filterConfig`：
```javascript
const filterConfig = {
  cities: ['南京', '苏州'],           // 目标城市
  minSalary: 150,                     // 最低日薪
  avoidKeywords: ['外包', '培训'],     // 避坑关键词
  preferKeywords: ['AI', '自动化']     // 加分关键词
};
```

### 4. 运行

```bash
node job_scraper.js
```

## 目录结构

```
job-recruit-aggregator/
├── job_scraper.js          # 主脚本
├── output/
│   ├── job_tracker.xlsx    # 职位追踪表
│   └── screenshots/        # 抓取截图
├── config/
│   └── filters.json        # 筛选配置
└── README.md
```

## 数据格式

| 字段 | 说明 |
|------|------|
| platform | 招聘平台 |
| title | 职位名称 |
| company | 公司名称 |
| city | 工作城市 |
| salary | 薪资 |
| link | 职位链接 |
| status | 投递状态 |
| tags | 标签 |
| created_at | 抓取时间 |

## 已验证平台

| 平台 | 状态 | 说明 |
|------|------|------|
| 实习僧 | ✅ 可用 | 直接抓取 |
| BOSS直聘 | ⚠️ 需验证 | 安全验证阻挡 |
| 智联招聘 | ⚠️ 需验证 | 滑动验证码 |

## License

MIT
