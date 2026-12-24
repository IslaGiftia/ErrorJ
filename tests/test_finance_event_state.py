import sqlite3
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import app


def insert_user(username, nickname):
    stamp = app.now_text()
    return app.execute(
        """INSERT INTO users
               (username, nickname, password_hash, status, role,
                created_at, updated_at)
           VALUES (?, ?, 'hash', 'approved', 'member', ?, ?)""",
        (username, nickname, stamp, stamp),
    )


def grant_aa(user_id):
    app.execute(
        """INSERT INTO user_permissions
               (user_id, permission, granted_by, granted_at)
           VALUES (?, ?, 'test', ?)""",
        (user_id, app.AA_PERMISSION, app.now_text()),
    )


class FinanceEventStateTests(unittest.TestCase):
    def setUp(self):
        self._temp = tempfile.TemporaryDirectory()
        self._db_patch = patch.object(
            app, "DB_PATH", Path(self._temp.name) / "inventory.db"
        )
        self._db_patch.start()
        app.RATE_LIMITS.clear()
        app.init_db()
        self.owner_id = insert_user("owner1", "发起人")
        self.member_id = insert_user("member1", "成员甲")
        self.other_id = insert_user("member2", "成员乙")
        grant_aa(self.owner_id)
        grant_aa(self.member_id)

    def tearDown(self):
        self._db_patch.stop()
        self._temp.cleanup()

    def identity(self, user_id):
        return {
            "kind": "member",
            "user_id": user_id,
            "username": f"member{user_id}",
            "nickname": f"成员{user_id}",
        }

    def admin_identity(self):
        return {
            "kind": "owner",
            "user_id": 0,
            "username": "管理员",
            "nickname": "管理员",
            "role": "owner",
        }

    def create_event(
        self,
        title,
        *,
        owner_user_id,
        member_ids,
        created_at="2026-06-01 10:00:00",
        updated_at=None,
        settled=0,
    ):
        event_id = app.execute(
            """INSERT INTO aa_events
                   (title, owner_user_id, created_at, updated_at)
               VALUES (?, ?, ?, ?)""",
            (title, owner_user_id, created_at, updated_at or created_at),
        )
        for user_id in member_ids:
            app.execute(
                """INSERT INTO aa_members (event_id, user_id, joined_at)
                   VALUES (?, ?, ?)""",
                (event_id, user_id, created_at),
            )
        if settled:
            app.execute(
                "UPDATE aa_events SET settled = ? WHERE id = ?",
                (settled, event_id),
            )
        return event_id

    def make_handler(self, identity):
        handler = object.__new__(app.InventoryHandler)
        handler.command = "GET"
        handler.headers = {"User-Agent": "test", "Host": "example.test"}
        handler.client_address = ("127.0.0.1", 12345)
        handler.session_identity = lambda: identity
        handler.is_admin = lambda: bool(
            identity and identity.get("kind") in ("admin", "owner")
        )
        handler.client_ip = lambda: "127.0.0.1"
        handler.client_port = lambda: 12345
        handler.responses = []
        handler.send_json = lambda status, payload: handler.responses.append(
            (status, payload)
        )
        handler.log_activity = lambda *args, **kwargs: None
        return handler

    def test_old_aa_events_table_gains_settled_flag_idempotently(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "legacy.db"
            conn = sqlite3.connect(path)
            conn.execute(
                """CREATE TABLE aa_events (
                       id INTEGER PRIMARY KEY AUTOINCREMENT,
                       title TEXT NOT NULL,
                       owner_user_id INTEGER NOT NULL DEFAULT 0,
                       qr_path TEXT,
                       qr_name TEXT,
                       created_at TEXT NOT NULL,
                       updated_at TEXT NOT NULL
                   )"""
            )
            conn.execute(
                """INSERT INTO aa_events
                       (title, owner_user_id, created_at, updated_at)
                   VALUES ('旧账', 0, '2026-01-01 00:00:00', '2026-01-01 00:00:00')"""
            )
            conn.commit()
            conn.close()
            with patch.object(app, "DB_PATH", path):
                app.init_db()
                app.init_db()
                columns = {
                    row["name"]
                    for row in app.query("PRAGMA table_info(aa_events)")
                }
                self.assertIn("settled", columns)
                row = app.query_one("SELECT * FROM aa_events WHERE id = 1")
                self.assertEqual(row["title"], "旧账")
                self.assertEqual(int(row["settled"]), 0)

    def test_only_owner_or_admin_can_toggle_event_state(self):
        event_id = self.create_event(
            "圣诞西安行",
            owner_user_id=self.owner_id,
            member_ids=[self.owner_id, self.member_id],
        )
        plain_member = self.make_handler(self.identity(self.member_id))
        with patch.object(app, "get_payload", return_value={"settled": True}):
            plain_member.api_aa_event_state(event_id)
        self.assertEqual(plain_member.responses[-1][0], 403)
        self.assertEqual(
            int(
                app.query_one(
                    "SELECT settled FROM aa_events WHERE id = ?", (event_id,)
                )["settled"]
            ),
            0,
        )

        owner = self.make_handler(self.identity(self.owner_id))
        with patch.object(app, "get_payload", return_value={"settled": True}):
            owner.api_aa_event_state(event_id)
        self.assertEqual(owner.responses[-1][0], 200)
        self.assertTrue(owner.responses[-1][1]["event"]["settled"])
        row = app.query_one("SELECT settled FROM aa_events WHERE id = ?", (event_id,))
        self.assertEqual(int(row["settled"]), 1)

        admin = self.make_handler(self.admin_identity())
        with patch.object(app, "get_payload", return_value={"settled": False}):
            admin.api_aa_event_state(event_id)
        self.assertEqual(admin.responses[-1][0], 200)
        self.assertFalse(admin.responses[-1][1]["event"]["settled"])
        row = app.query_one("SELECT settled FROM aa_events WHERE id = ?", (event_id,))
        self.assertEqual(int(row["settled"]), 0)

    def test_event_state_rejects_empty_payload_and_unknown_event(self):
        event_id = self.create_event(
            "圣诞西安行",
            owner_user_id=self.owner_id,
            member_ids=[self.owner_id, self.member_id],
        )
        owner = self.make_handler(self.identity(self.owner_id))
        with patch.object(app, "get_payload", return_value={}):
            owner.api_aa_event_state(event_id)
        self.assertEqual(owner.responses[-1][0], 400)
        with patch.object(app, "get_payload", return_value={"settled": True}):
            owner.api_aa_event_state(999999)
        self.assertEqual(owner.responses[-1][0], 404)

    def test_event_list_exposes_settled_flag_to_members(self):
        visible_id = self.create_event(
            "进行中",
            owner_user_id=self.owner_id,
            member_ids=[self.owner_id, self.member_id],
            created_at="2026-06-02 10:00:00",
        )
        other_id = self.create_event(
            "旧账",
            owner_user_id=self.owner_id,
            member_ids=[self.owner_id, self.member_id],
            created_at="2026-06-01 10:00:00",
        )
        settled_id = self.create_event(
            "已结清",
            owner_user_id=self.owner_id,
            member_ids=[self.owner_id, self.member_id],
            created_at="2026-06-03 10:00:00",
            settled=1,
        )

        member = self.make_handler(self.identity(self.member_id))
        member.api_aa_events()
        status, payload = member.responses[-1]
        self.assertEqual(status, 200)
        by_id = {item["id"]: item for item in payload["events"]}
        self.assertIn(visible_id, by_id)
        self.assertIn(settled_id, by_id)
        self.assertIn(other_id, by_id)
        self.assertTrue(by_id[settled_id]["settled"])
        self.assertFalse(by_id[visible_id]["settled"])

        owner = self.make_handler(self.identity(self.owner_id))
        owner.api_aa_events()
        by_id = {item["id"]: item for item in owner.responses[-1][1]["events"]}
        self.assertIn(other_id, by_id)
        self.assertFalse(by_id[other_id]["settled"])

        admin = self.make_handler(self.admin_identity())
        admin.api_aa_events()
        by_id = {item["id"]: item for item in admin.responses[-1][1]["events"]}
        self.assertIn(other_id, by_id)
        self.assertTrue(by_id[settled_id]["settled"])

        outsider = self.make_handler(self.identity(self.other_id))
        outsider.api_aa_events()
        ids = {item["id"] for item in outsider.responses[-1][1]["events"]}
        self.assertEqual(ids, set())

    def test_agent_events_list_excludes_settled_unless_include_settled(self):
        active_id = self.create_event(
            "进行中",
            owner_user_id=self.owner_id,
            member_ids=[self.owner_id, self.member_id],
            created_at="2026-11-01 10:00:00",
        )
        settled_id = self.create_event(
            "已结清",
            owner_user_id=self.owner_id,
            member_ids=[self.owner_id, self.member_id],
            created_at="2026-12-01 10:00:00",
            settled=1,
        )
        identity = self.identity(self.member_id)
        handler = self.make_handler(identity)
        handler.agent_tool_aa_events_list(identity, {})
        status, payload = handler.responses[-1]
        self.assertEqual(status, 200)
        self.assertEqual([item["id"] for item in payload["events"]], [active_id])
        self.assertFalse(payload["events"][0]["settled"])

        handler.agent_tool_aa_events_list(identity, {"include_settled": True})
        status, payload = handler.responses[-1]
        self.assertEqual(status, 200)
        self.assertEqual(
            [item["id"] for item in payload["events"]], [settled_id, active_id]
        )
        self.assertTrue(payload["events"][0]["settled"])
        self.assertTrue(payload["events"][0]["created_at"])

    def test_agent_expense_without_event_id_uses_newest_created_unsettled_bill(self):
        old_id = self.create_event(
            "旧账",
            owner_user_id=self.owner_id,
            member_ids=[self.owner_id, self.member_id],
            created_at="2026-06-01 10:00:00",
            updated_at="2026-12-20 10:00:00",
        )
        newest_id = self.create_event(
            "圣诞西安行",
            owner_user_id=self.owner_id,
            member_ids=[self.owner_id, self.member_id],
            created_at="2026-11-01 10:00:00",
            updated_at="2026-11-01 10:00:00",
        )
        self.create_event(
            "已结清",
            owner_user_id=self.owner_id,
            member_ids=[self.owner_id, self.member_id],
            created_at="2026-12-01 10:00:00",
            settled=1,
        )
        self.create_event(
            "别人的账",
            owner_user_id=self.other_id,
            member_ids=[self.other_id],
            created_at="2026-12-02 10:00:00",
        )
        identity = self.identity(self.member_id)
        handler = self.make_handler(identity)
        handler.agent_tool_aa_expense_add(
            identity, {"amount_cents": 27100, "note": "订酒店"}
        )
        status, payload = handler.responses[-1]
        self.assertEqual(status, 200)
        self.assertEqual(payload["event"]["id"], newest_id)
        rows = app.query("SELECT * FROM aa_expenses ORDER BY id")
        self.assertEqual(
            [
                (
                    row["event_id"],
                    row["user_id"],
                    row["amount_cents"],
                    row["note"],
                )
                for row in rows
            ],
            [(newest_id, self.member_id, 27100, "订酒店")],
        )
        self.assertNotEqual(newest_id, old_id)

    def test_agent_expense_explicit_settled_event_is_rejected(self):
        settled_id = self.create_event(
            "圣诞西安行",
            owner_user_id=self.owner_id,
            member_ids=[self.owner_id, self.member_id],
            created_at="2026-11-01 10:00:00",
            settled=1,
        )
        identity = self.identity(self.member_id)
        handler = self.make_handler(identity)
        handler.agent_tool_aa_expense_add(
            identity,
            {"event_id": settled_id, "amount_cents": 100, "note": "不该记上"},
        )
        status, payload = handler.responses[-1]
        self.assertEqual(status, 400)
        self.assertIn("平账", payload["error"])
        self.assertEqual(
            app.query_one("SELECT COUNT(*) AS n FROM aa_expenses")["n"], 0
        )

        open_id = self.create_event(
            "新账",
            owner_user_id=self.owner_id,
            member_ids=[self.owner_id, self.member_id],
            created_at="2026-12-01 10:00:00",
        )
        handler.agent_tool_aa_expense_add(
            identity,
            {"event_id": open_id, "amount_cents": 500, "note": "晚饭"},
        )
        status, payload = handler.responses[-1]
        self.assertEqual(status, 200)
        self.assertEqual(payload["event"]["id"], open_id)

    def test_agent_expense_without_any_eligible_event_returns_hint(self):
        self.create_event(
            "已结清",
            owner_user_id=self.owner_id,
            member_ids=[self.owner_id, self.member_id],
            created_at="2026-12-01 10:00:00",
            settled=1,
        )
        identity = self.identity(self.member_id)
        handler = self.make_handler(identity)
        handler.agent_tool_aa_expense_add(
            identity, {"amount_cents": 100, "note": "订酒店"}
        )
        status, payload = handler.responses[-1]
        self.assertEqual(status, 400)
        self.assertIn("新建", payload["error"])
        self.assertEqual(
            app.query_one("SELECT COUNT(*) AS n FROM aa_expenses")["n"], 0
        )

    def test_whale_tool_schema_and_prompt_describe_default_bill(self):
        from errorjiang_agent.brain import SYSTEM_PROMPT, TOOLS

        schemas = {item["function"]["name"]: item["function"] for item in TOOLS}
        events_list = schemas["errorjiang_aa_events_list"]["parameters"]
        self.assertIn("include_settled", events_list["properties"])
        expense = schemas["errorjiang_aa_expense_add"]["parameters"]
        self.assertNotIn("event_id", expense.get("required", []))
        self.assertIn("省略", expense["properties"]["event_id"]["description"])
        self.assertIn("不要追问账目", SYSTEM_PROMPT)
        self.assertIn("省略 event_id", SYSTEM_PROMPT)
        self.assertIn("include_settled=true", SYSTEM_PROMPT)
        self.assertIn("平摊", SYSTEM_PROMPT)

    def test_finance_page_exposes_event_state_controls(self):
        html = (app.STATIC_DIR / "finance.html").read_text(encoding="utf-8")
        script = (app.STATIC_DIR / "finance.js").read_text(encoding="utf-8")
        css = (app.STATIC_DIR / "finance.css").read_text(encoding="utf-8")
        for element_id in ("settledBadge", "settleEventBtn"):
            self.assertIn(f'id="{element_id}"', html)
        self.assertIn('"/state"', script)
        self.assertIn("toggleEventSettled", script)
        self.assertIn("fin-event-flag", css)
        self.assertIn("fin-status-badge", css)
        self.assertNotIn("hiddenBadge", html)
        self.assertNotIn("hiddenEventsToggle", html)

    def test_event_meta_keeps_its_hint_style_after_status_row(self):
        css = (app.STATIC_DIR / "finance.css").read_text(encoding="utf-8")
        html = (app.STATIC_DIR / "finance.html").read_text(encoding="utf-8")
        self.assertIn('id="eventMeta"', html)
        # 状态行插到 meta 段落之后，旧规则的 :last-child 不再命中。
        self.assertIn(".fin-event-head #eventMeta {", css)
        self.assertNotIn(".fin-event-head > p:last-child", css)
