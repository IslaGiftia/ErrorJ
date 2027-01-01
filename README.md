# Error酱

一个自托管的个人工作与学习站点：元件库存、书签、笔记、财务、足迹地图、留言、动态、下载和标准知识库，都在同一个站里。

最开始它只是想做电子元件库存管理，后来慢慢长成了现在这个站。数据全部保存在自己的机器上（`data/` 目录），不依赖第三方服务；手机浏览器可以直接用，也可以放到云服务器上通过 Nginx 反代公网访问。

源码仓库：<https://github.com/IslaGiftia/ErrorJ>

## 功能

- **仓库**：电子元件库存、项目 BOM、出入库与低库存提醒
- **书签**：目录树 + 卡片视图，站点图标抓取
- **笔记**：Markdown 笔记，Word / PDF 导入，HTML 导出
- **财务**：账目、按笔分摊、自动生成转账方案与收款码
- **地图**：足迹标记、分类与 GeoJSON 导入
- **留言 / 动态**：游客可看可发（先审后发），点赞、举报、正文链接识别、动态外链预览卡片（微信验证码页自动改用元数据兜底），以及设备型号营销名展示
- **下载**：歌曲、书籍、文件、网页、站内分享五个子页
- **起始页**：桌面首页左上角入口，Bing 每日一图（最近 8 张可换一张，也可切换或上传本地壁纸）、时钟、多引擎搜索和按账号保存的快捷入口；无权限的站内模块会提示权限不足
- **文档**：VitePress 企业标准知识库，匿名可读
- **工作台**：资料、固件、维修、照片墙、提示词、账号权限、审核与日志
- **界面与导航**：仓库、书签、笔记、工作台共用应用栏与模块切换；笔记阅读区提供内容缩略图与独立滚动滑块
- **鲸鲸**：接在聊天软件里的 AI 助手（可选，见 `errorjiang_agent/`）

## 技术栈

Python 3.10+ 标准库 HTTP 服务 + SQLite + 原生 HTML / CSS / JavaScript，没有前端框架，也没有构建步骤。可选依赖（Word / PDF 转换、HEIC 图片）见 `requirements.txt`。

## 快速开始

```bash
python app.py        # 或双击 run.bat
```

打开 <http://127.0.0.1:8000>，首次启动会在 `data/` 下自动建库。

- 测试：`python -m unittest discover -s tests -v`
- 监听地址 / 端口：`INVENTORY_HOST`、`INVENTORY_PORT`
- 管理员密码：环境变量 `INVENTORY_PASSWORD`，或用 `tools/set_password.py` 设置
- Docker：仓库里带 `docker-compose.yml`，可选

## 数据与备份

运行数据全部在 `data/`（SQLite 数据库、上传文件、`auth.json`），已加入 `.gitignore`，不要提交。备份直接复制整个 `data/` 目录；本地定时备份用 `backup.ps1`，服务器上的备份与恢复见 `ERRORJIANG_MAINTENANCE.md`。

## 公网部署

Nginx 反代到 `127.0.0.1:8000`，systemd 单元与网关配置在 `deploy/`，完整步骤（HTTPS、备份、恢复、上传本地数据）见 `ERRORJIANG_MAINTENANCE.md`。

## 目录结构

```text
app.py             主程序（HTTP 服务 + 路由 + SQLite）
static/            前端页面与脚本
tests/             unittest
deploy/            Nginx 与 systemd 配置
tools/             运维与导入脚本
knowledge/         标准知识库（VitePress）
data/              运行时数据（不提交）
```

## 相关文档

- `DEPLOYMENT_LOG.md`：部署与变更记录
- `ERRORJIANG_MAINTENANCE.md`：服务器维护手册
- `AGENTS.md`：给 AI agent 的工作区说明

## 字体与致谢

本应用使用了 vivo Sans 字体（vivo Sans 官方字体包，Version 1.05），字体文件与许可协议位于 `static/fonts/vivo-sans/`。图标使用了 lucide 与 morphicons（MIT）。私人云音乐 Web 播放页集成了开源客户端 [Aonsoku](https://github.com/victoralvesf/aonsoku)（MIT），许可协议见 `apps/player/LICENSE.txt`。

个人项目，源码公开仅供参考。
