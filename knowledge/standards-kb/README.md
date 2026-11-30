# 标准知识库 · Standards Knowledge Base

把 12 份企业标准参考标准（国标 / 行标，共 340 页）做成的**可离线浏览、可全文搜索**的网页知识库。
基于 [VitePress](https://vitepress.dev/zh/) 构建，纯静态、无后端，双击即可在本机打开。

> 适用对象：不熟悉命令行的同事 —— 双击一个文件就能看，不需要安装 Office，也不需要联网查资料。

![知识库首页](docs/public/screenshot-home.png)

![标准总览](docs/public/screenshot-catalog.png)

## 快速开始

### Windows

1. 安装 [Node.js LTS](https://nodejs.org/zh-cn)（一次性，安装时一路“下一步”即可）。
2. **双击** `start.bat`。
3. 首次运行会自动安装依赖（1～3 分钟，需联网）；之后每次几秒就绪。
4. 浏览器自动打开，地址形如 `http://localhost:5173/`。
   **端口被占用时会自动改用 5174、5175……** 并在窗口里打印实际地址。

### macOS / Linux

```bash
./start.sh
```

> 关闭那个命令行窗口即停止服务，下次再双击/运行一次即可。

## 内容清单

| 分组 | 标准 | 页数 |
| --- | --- | --- |
| 环境试验 | GB/T 2423.1—2008 低温 · GB/T 2423.2—2008 高温 · GB/T 2423.3—2016 恒定湿热 · GB/T 2423.5—2019 冲击 · GB/T 2423.10—2019 振动（正弦） · GB/T 2423.102—2008 温度/低气压/振动综合 | 113 |
| 标准编制 | GB/T 1.1—2020 标准化工作导则 · GB/T 9969—2008 使用说明书总则 | 81 |
| 检验抽样 | GB/T 2828.1—2012 计数抽样检验 · GB/T 4208—2017 外壳防护等级（IP 代码） | 124 |
| 包装标志 | GB/T 191—2025 包装储运图形符号标志 | 15 |
| 行业标准 | MT/T 154.10—1996 煤矿用安全仪器仪表产品型号编制 | 7 |

每份标准都包含：标准号、分类标签、一句话摘要、按章节层级编排的正文、右侧大纲；
扫描件（8 份）额外保留了**逐页影印图像**，表格与图形符号可直接对照原文。

## 目录结构

```
.
├─ start.bat          Windows 一键启动（自动找端口 + 打开浏览器）
├─ start.sh                macOS / Linux 一键启动
├─ scripts/
│  └─ start.mjs            启动器：检查 Node、装依赖、找空闲端口、开浏览器
├─ docs/
│  ├─ index.md             首页
│  ├─ guide/index.md       使用说明
│  ├─ about.md             关于（来源、转换方式、使用边界）
│  ├─ standards/           12 份标准（每份一个文件夹，内含 images/）
│  └─ .vitepress/          站点配置、主题、搜索
├─ .github/workflows/
│  └─ deploy.yml           推送到 main 后自动发布到 GitHub Pages
└─ package.json
```

## 本地开发

```bash
npm install          # 安装依赖
npm run docs:dev     # 开发预览（默认 http://localhost:5173）
npm run docs:build   # 构建静态站点 → docs/.vitepress/dist/
npm run docs:preview # 预览构建产物
```

## 部署到 GitHub Pages

1. 新建仓库并推送本目录内容（`node_modules/`、`docs/.vitepress/dist/` 已在 `.gitignore` 中忽略）。
2. 仓库 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**。
3. 推送到 `main` 分支即触发 `.github/workflows/deploy.yml`：
   自动安装依赖、构建（自动写入 `KB_BASE=/仓库名/`）、发布。
4. 稍等 1～2 分钟，访问 `https://<用户名>.github.io/standards-kb/`。

> 本仓库已按 `standards-kb` 命名，`KB_BASE` 由工作流按仓库名自动写入，无需手动配置。

## 内容来源与免责声明

- 正文由标准 PDF 影印件自动转换：可编辑文本的 PDF 直接提取并修复字形编码；
  扫描件用 OCR（RapidOCR / PP-OCR 中文模型）识别，并保留逐页影印图像。
- **扫描件存在少量识别误差**（如「负责」→「负贵」、「《」→「≤」）。
  涉及数值、公差、判定数组、图形符号时，请以页面中的影印图为准。
- 标准可能被修订或废止，正式引用前请到 [国家标准全文公开系统](https://openstd.samr.gov.cn/) 核对现行版本。
- 标准文本著作权归发布机构所有，本知识库仅供内部技术参考，不得用于商业发行或对外销售。
