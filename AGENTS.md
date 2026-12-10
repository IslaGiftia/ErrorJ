# Error酱 / lx 工作区交接说明

本文件给新电脑上的 AI agent 和开发者使用。它描述 2026-12-10 从旧电脑
`PC-20260722FCCI` 的 `C:\lX.NeT` 迁移时的工作状态。

当前工作区位置：`D:\DSH-Work\ErrorJ`（下文提到的 `C:\lX.NeT` 是迁移来源，
只出现在历史说明和迁移包路径里）。

## 先读什么

1. 本文件。
2. `README.md` 的「快速开始」「数据与备份」「公网部署」章节。
3. `ERRORJIANG_MAINTENANCE.md`，涉及线上服务器、备份和恢复时必读。
4. 迁移包根目录的 `README-START-HERE.md`、`migration.json` 和
   `manifest.sha256`。如果工作区被单独移到其他位置，迁移包里的清单和脚本
   可能不在旁边。

## 项目事实

- 项目名：Error酱。
- 仓库：`git@github.com:IslaGiftia/ErrorJ.git`。
- 技术栈：Python 标准库 HTTP 服务、SQLite、原生 HTML/CSS/JavaScript。
- 主入口：`app.py`。
- 默认地址：`http://127.0.0.1:8000`。
- Windows 启动：双击 `run.bat` 或 `start-inventory.bat`。
- 兼容启动：`python app.py`。
- Python 要求：3.10 或更高版本。
- 可选依赖：`python -m pip install -r requirements.txt`。
- 测试：`python -m unittest discover -s tests -v`。
- 本次迁移前验证：上述测试实际运行 514 项，全部通过。
- 知识库站点：`knowledge/standards-kb` 是独立的 VitePress / pnpm 项目；
  依赖丢失或迁移后无法启动时，在该目录执行 `pnpm install`。

## 迁移快照

- 源路径：`C:\lX.NeT`。
- 快照时间：2026-12-10（Asia/Shanghai）。
- 工作区体积：约 1.12 GB，12,186 个文件。
- 当前分支：`main`。
- 迁移时的 HEAD：`8f2b3eb8cef70d18865a1dd3937ac25d55f9f43c`。
- 迁移时 `origin/main` 与本地 HEAD 相同；当时 GitHub HTTPS 访问失败，
  因此不能声称又额外联网核验了一次远程最新提交。
- 另一个本地分支：`codex/mobile-ui-audit`，提交 `eacfd56`。
- 工作区没有 stash。

快照时工作树不是干净的，以下 7 个文件有未提交修改，合计约新增 278 行、
删除 41 行：

- `README.md`
- `app.py`
- `static/messages.html`
- `static/messages.js`
- `static/references.html`
- `static/site/upload-limits.js`
- `tests/test_security.py`

不要执行 `git reset --hard`、`git checkout --` 或其他会丢弃这些本地改动
的操作。迁移包另有 `local-change.patch` 和 `GIT_STATUS.txt` 作为快照证据。
接手工作前先运行 `git status --short --branch` 并阅读 `git diff`。

## 嵌套仓库

`tmp/airi-inspect` 也包含一个 `.git`，但它不是 Error酱主仓库。快照时它的
工作树里大量已跟踪文件处于“已删除但未提交”状态，只保留了 `.git`。这是源
工作区的真实状态，收到整包复制时不要把它误认为迁移损坏，也不要为了清理
Error酱主仓库状态而恢复或删除它。

## exFAT 与符号链接

源工作区有 459 个重解析点：458 个位于 `knowledge/standards-kb/node_modules`
的 pnpm 符号链接目录，另有 1 个是
`tmp/finance-export/node_modules`，指向用户目录。exFAT 不支持这些链接，
因此复制时按 `/XJ` 跳过链接目录本身，但实体文件和 `.git` 均已复制。完整的
链接清单在迁移包的 `03-Checkpoints/symlinks.json`。

新电脑上不要手工修补 pnpm 链接。进入 `knowledge/standards-kb` 执行
`pnpm install` 重建即可；Error酱 Python 主站不依赖这些链接。

## 运行数据与安全

- `data/` 是整个本地运行数据，不属于普通 Git 跟踪内容，但已经随工作区完整
  复制。包括 SQLite 数据库、上传文件、缓存、`data/auth.json` 等。
- `data/auth.json` 含会话签名密钥和密码哈希；数据库及上传目录也可能包含
  私人内容。
- 不要在聊天、日志、提交、截图或公开仓库中打印这些文件的内容。
- 不要把 `data/`、`.env`、私钥、数据库备份或上传内容提交到 Git。
- U 盘是 exFAT，不是加密盘。交接完成后应妥善保管；如果 U 盘曾脱离控制，
  在新电脑上轮换站点管理员密码、会话密钥和服务器凭据。

## 新电脑恢复

1. 优先把迁移包中的完整工作区恢复到 `C:\lX.NeT`，保留 `.git` 和 `data/`。
   路径保持一致可以避免脚本、配置和交接说明中的绝对路径失效。
2. 在迁移包根目录运行 `Verify-Manifest.ps1`，确认复制完整。
3. 进入 `C:\lX.NeT`，运行 `git status --short --branch`，确认仍是上述 7 个
   本地修改，而不是整棵树被误判为删除。
4. 安装 Python 3.10+，按需执行
   `python -m pip install -r requirements.txt`。
5. 运行 `run.bat`，打开 `http://127.0.0.1:8000`。
6. 如需知识库，运行 `pnpm install` 后按
   `knowledge/standards-kb/README.md` 启动。
7. 如需部署或上传线上数据，先读 `ERRORJIANG_MAINTENANCE.md`，并让用户明确
   授权后再操作服务器。

## 工作约束

- 保持项目现有模式：Python 标准库、SQLite、原生前端，不引入构建步骤或新
  框架，除非用户明确要求。
- 修改前先检查 `git status`，保留已有本地改动。
- 与安全、上传、权限、访客可见性相关的改动优先补测试。
- 完成代码修改后至少运行相关 unittest；涉及前端时再启动本地站点做浏览器
  验证。
- 未经用户明确要求，不要提交、推送、部署或替换线上数据。
