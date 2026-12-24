# 财务账目已平账 + 鲸鲸默认记账 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 财务账目可标记已平账；鲸鲸记账时把已平账账目排除在默认扫描外，并在用户没说账目名时把费用记到最新新建、未平账、当前账号是成员的账目。（用户已取消「隐藏」功能。）

**Architecture:** `aa_events` 增加 `settled` 整型标志，新增 `PATCH /api/aa/events/<id>/state` 供账目发起人/管理员切换；财务页显示已平账徽标与切换按钮。鲸鲸侧 `aa.events.list` 默认排除已平账（可选 `include_settled`），`aa.expense.add` 的 `event_id` 改为可选并由服务端按 `created_at DESC, id DESC` 选默认账目；同步调整 `brain.py` 的提示词与工具 schema。

**Tech Stack:** Python 标准库 HTTP + SQLite + 原生 HTML/CSS/JS；unittest。

**Spec:** `docs/superpowers/specs/2026-12-24-finance-settle-default-bill-design.md`

## Global Constraints

- 只有 `can_manage`（管理员或 `owner_user_id` 等于当前账号）可切换 `settled`；其他成员 403，不渲染按钮。
- 已平账不校验余额、不改费用/转账计算、不锁定页面编辑、不影响列表可见性。
- 鲸鲸默认账目 = 当前账号是成员、`settled = 0`，按 `created_at DESC, id DESC` 的第一条；显式指定已平账账目一律拒绝。
- 不新增任何隐藏按钮 / 隐藏字段。

## Review Focus

- 多个未平账账目且旧账最近被改过 → 仍必须选最新**新建**的那个，不按 `updated_at`。
- 管理员/站长的用户身份是 `user_id = 0`（`owner`），默认账目仍必须要求其是该账目成员。
- 成员恰好是账目发起人但非管理员 → 可切换；普通成员看不到按钮且接口 403。
- 旧库升级后已有账目保留，`settled` 默认 0，`init_db()` 可重复执行。
- 已平账账目仍可查询、仍显示在财务页，但鲸鲸显式记账被拒。

---

### Task 1: 数据列、状态接口与列表字段

**Files:**
- Modify: `app.py`（`aa_events` 建表 + `init_db` 幂等 ALTER；`aa_event_payload`；`api_aa_events`；新增 `api_aa_event_state` 与 PATCH 路由）
- Create: `tests/test_finance_event_state.py`

**Interfaces:**
- `aa_event_payload(event_id, identity, include_expenses=True)` 返回字典新增 `"settled": bool`。
- `InventoryHandler.api_aa_event_state(event_id)`：读 JSON body，接受 `settled` 布尔字段；返回 `{"ok": True, "event": <aa_event_payload>}`；非管理者 403，无该账目 404，无 `settled` 字段 400；写活动日志；不改 `updated_at`。
- `GET /api/aa/events` 列表条目新增 `settled`、`created_at`；已平账账目仍返回。
- `PATCH /api/aa/events/<id>/state` 路由在 `do_PATCH` 中先于 `/api/aa/events/<id>` 匹配。

- [x] **Step 1: Write failing tests**（新库列存在；旧库迁移幂等；普通成员 403 且库值不变；发起人/管理员可切换；列表向成员返回 `settled`）
- [x] **Step 2: Run tests to watch them fail**
- [x] **Step 3: Implement**
- [x] **Step 4: Run tests green**

### Task 2: 鲸鲸列表过滤、默认账目与提示词

**Files:**
- Modify: `app.py`（`agent_tool_aa_events_list`、`agent_tool_aa_expense_add`）
- Modify: `errorjiang_agent/brain.py`（SYSTEM_PROMPT 第 13、14 条；`errorjiang_aa_events_list` 增加 `include_settled`；`errorjiang_aa_expense_add` 的 `event_id` 移出 required 并改描述）
- Test: `tests/test_finance_event_state.py`

**Interfaces:**
- `agent_tool_aa_events_list(identity, args)`：`args.get("include_settled")` 真值时包含已平账；否则 `IFNULL(e.settled, 0) = 0`；排序 `created_at DESC, id DESC`；结果项新增 `settled`、`created_at`。
- `agent_tool_aa_expense_add(identity, args)`：`event_id` 省略 / `None` / `""` 时选默认账目；显式 `event_id` 指向已平账账目返回 400 且不写库；无可用默认账目返回 400；成功响应不变。

- [x] **Step 1: Write failing tests**（默认选最新新建未平账且是成员的账目，旧账 `updated_at` 更新也不影响；跳过已平账；不选非成员账目；无可用账目 400；显式记已平账账目被拒且无新费用；显式未平账账目仍可记；`include_settled` 控制列表；brain schema/prompt 契约）
- [x] **Step 2: Run tests red**
- [x] **Step 3: Implement**
- [x] **Step 4: Run tests green**

### Task 3: 财务页已平账按钮与徽标

**Files:**
- Modify: `static/finance.html`（详情页状态行：`settledBadge`、`settleEventBtn`）
- Modify: `static/finance.js`（徽标显隐、按钮文案、`toggleEventSettled`）
- Modify: `static/finance.css`（徽标 / 按钮 / 列表徽标样式）
- Test: `tests/test_finance_event_state.py`（静态结构断言）

- [x] **Step 1: Static test first**
- [x] **Step 2: Implement frontend**
- [x] **Step 3: Run static tests + 本地起服务做浏览器验证**（桌面 1280×900 与移动 390×844，临时 DB；验证按钮文案切换、已平账徽标、成员无按钮；验证结束清理临时进程）

### Task 4: 全量测试、评审、提交、推送、部署

- [ ] `python -m unittest discover -s tests -v` 全量通过。
- [ ] 独立评审（subagent）看 diff；Critical/Important 修复并重跑全量。
- [ ] 提交、推送到 `origin/main`。
- [ ] 服务器：停 `errorjiang` → 新时间戳备份 DB → `git pull --ff-only` → 停服下 `runuser -u errorjiang -- python3 -c 'import app; app.init_db()'` → 启动/重启 `errorjiang` 与 `errorjiang-agent` → 健康检查 / 静态 hash 比对 / HEAD 一致 / `schema` 列存在 / 服务 active；不更新开发日志、不改 README/changelog/DEPLOYMENT_LOG。
