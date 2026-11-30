---
title: 关于本知识库
description: 内容来源、转换方法、技术栈与使用边界。
---

# 关于本知识库

## 内容来源

本知识库的全部正文来自 `企标参考标准/` 目录下的 12 份标准 PDF 影印件，
经转换工具生成 Markdown 后，再由 VitePress 组织成网页。

| 项目 | 数量 |
| --- | --- |
| 标准数量 | 12 份（11 份国家标准 + 1 份煤炭行业标准） |
| 总页数 | 340 页 |
| 图片 | 311 张（扫描件逐页图像 + 插图） |

## 转换方法

| 情况 | 处理方式 |
| --- | --- |
| PDF 自带可用的文字层 | 直接提取，并按字体、字号、缩进还原章节层级与段落 |
| 文字层编码损坏（字母变成 `犐犆犛` 之类的生僻字、数字为全角） | 用字形号逐字回填修复，再做全角/半角归一 |
| 纯扫描件 | 逐页渲染后做中文 OCR（RapidOCR / PP-OCR），并把每页图像一并保留 |

实现见仓库外的 `tools/pdf2md.py`（PyMuPDF + RapidOCR），知识库内容由 `tools/build_kb.py` 生成。

## 技术栈

- [VitePress](https://vitepress.dev/zh/) 1.6 —— 静态站点生成，自带本地全文搜索
- 无需数据库、无需后端，纯静态页面，可直接部署到 GitHub Pages

## 使用边界（请务必阅读）

1. **识别误差**：扫描件的文字来自 OCR，个别字符可能有误（例如「负责」被识别成「负贵」）。
   涉及数值、公差、判定数组、图形符号时，请以页面中的影印图为准。
2. **表格**：扫描件中的表格被线性化为文字，跨页表格未合并；GB/T 2828.1 的抽样主表、
   GB/T 4208 的 IP 代码表请直接看页面图像。
3. **版本时效**：标准可能被修订或废止，引用前请到国家标准全文公开系统
   （<https://openstd.samr.gov.cn/>）核对现行有效版本。
4. **版权**：标准文本的著作权归发布机构所有。本知识库仅用于内部技术参考与检索，
   不得用于商业发行或对外销售。

## 目录结构

```
标准知识库/
├─ start.bat        Windows 一键启动
├─ start.sh              macOS / Linux 一键启动
├─ scripts/start.mjs     端口检测 + 启动 + 自动打开浏览器
├─ docs/                知识库内容
│  ├─ index.md          首页
│  ├─ guide/            使用说明
│  ├─ standards/        12 份标准（每份一个文件夹，内含 images/）
│  └─ .vitepress/       站点配置与主题
└─ package.json
```

## 维护

- 重新生成标准内容：`python tools/build_kb.py`（在仓库上一级目录执行）
- 本地预览：`npm run docs:dev`
- 构建静态站点：`npm run docs:build`，产物在 `docs/.vitepress/dist/`
- 部署：推送到 GitHub 后，`.github/workflows/deploy.yml` 会自动构建并发布到 GitHub Pages
