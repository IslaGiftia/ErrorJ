import tempfile
import unittest
from datetime import datetime, timedelta
from pathlib import Path
from unittest.mock import patch

import app


class MomentVisibilityTests(unittest.TestCase):
    def setUp(self):
        self._temp = tempfile.TemporaryDirectory()
        self._db_patch = patch.object(
            app, "DB_PATH", Path(self._temp.name) / "inventory.db"
        )
        self._db_patch.start()
        app.RATE_LIMITS.clear()
        app.init_db()
        self.stamp = app.now_text()
        self.moment_id = app.execute(
            """INSERT INTO moments (content, kind, created_at)
               VALUES (?, 'post', ?)""",
            ("只让管理员看到的动态", self.stamp),
        )
        app.execute(
            """INSERT INTO activity_log
                   (created_at, actor_kind, action, target_type, target_id, summary)
               VALUES (?, 'owner', 'moment_create', 'moment', ?, ?)""",
            (self.stamp, self.moment_id, "发布动态"),
        )
        self.member_id = app.execute(
            """INSERT INTO users
                   (username, nickname, password_hash, status, role, created_at, updated_at)
               VALUES ('member1', '成员一', 'hash', 'approved', 'member', ?, ?)""",
            (self.stamp, self.stamp),
        )
        app.execute(
            """INSERT INTO user_notifications
                   (user_id, kind, module, target_id, actor, text, created_at)
               VALUES (?, 'moment_new', 'moments', ?, '管理员', '更新了动态', ?)""",
            (self.member_id, self.moment_id, self.stamp),
        )

    def tearDown(self):
        self._db_patch.stop()
        self._temp.cleanup()

    def handler(self, kind="owner"):
        handler = object.__new__(app.InventoryHandler)
        handler.headers = {"User-Agent": "test", "Host": "example.test"}
        handler.command = "PATCH"
        handler.session_identity = lambda: {
            "kind": kind,
            "user_id": 0 if kind == "owner" else self.member_id,
            "username": kind,
            "nickname": kind,
        }
        handler.is_admin = lambda: kind in ("owner", "admin")
        handler.client_ip = lambda: "127.0.0.1"
        handler.log_activity = lambda *args, **kwargs: None
        responses = []
        handler.send_json = lambda status, payload: responses.append(
            (status, payload)
        )
        return handler, responses

    def get_moments(self, handler):
        responses = []
        handler.send_json = lambda status, payload: responses.append(
            (status, payload)
        )
        handler.api_moments({})
        return responses[-1][1]

    def guest_handler(self):
        handler = object.__new__(app.InventoryHandler)
        handler.session_identity = lambda: None
        handler.is_admin = lambda: False
        return handler

    def set_hidden(self, hidden):
        handler, responses = self.handler()
        with patch.object(app, "get_payload", return_value={"hidden": hidden}):
            handler.api_moment_item(f"/api/moments/{self.moment_id}")
        self.assertEqual(responses[-1][1]["hidden"], hidden)
        return handler

    def test_hidden_moment_is_admin_only_and_reappears_when_shown(self):
        owner, _ = self.handler()
        member, _ = self.handler("member")
        self.assertIn(
            self.moment_id,
            {row["id"] for row in self.get_moments(owner)},
        )

        self.set_hidden(True)
        self.assertNotIn(
            self.moment_id,
            {row["id"] for row in self.get_moments(member)},
        )
        owner_rows = self.get_moments(owner)
        hidden_row = next(row for row in owner_rows if row["id"] == self.moment_id)
        self.assertTrue(hidden_row["hidden"])
        self.assertNotIn(
            self.moment_id,
            {row["id"] for row in self.get_moments(self.guest_handler())},
        )
        self.assertFalse(
            any(
                item["target_id"] == self.moment_id
                for item in app.sidebar_activities()
                if item.get("action") == "moment_create"
            )
        )
        self.assertIsNotNone(
            app.query_one(
                """SELECT seen_at FROM user_notifications
                   WHERE module = 'moments' AND target_id = ?""",
                (self.moment_id,),
            )["seen_at"]
        )

        self.set_hidden(False)
        self.assertIn(
            self.moment_id,
            {row["id"] for row in self.get_moments(member)},
        )
        self.assertTrue(
            any(
                item["target_id"] == self.moment_id
                for item in app.sidebar_activities()
                if item.get("action") == "moment_create"
            )
        )

    def test_link_only_moment_is_shown_in_sidebar_update_log(self):
        link_moment_id = app.execute(
            """INSERT INTO moments (content, kind, created_at)
               VALUES ('', 'post', ?)""",
            (self.stamp,),
        )
        app.execute(
            """INSERT INTO moment_links
                   (moment_id, url, title, description, site_name, domain, fetched_at)
               VALUES (?, ?, ?, '', '', '', ?)""",
            (
                link_moment_id,
                "https://example.com/article",
                "只有链接卡标题的动态",
                self.stamp,
            ),
        )
        app.execute(
            """INSERT INTO activity_log
                   (created_at, actor_kind, action, target_type, target_id, summary)
               VALUES (?, 'owner', 'moment_create', 'moment', ?, ?)""",
            (self.stamp, link_moment_id, "发布动态：链接：只有链接卡标题的动态"),
        )
        items = app.sidebar_activities()
        row = next(
            item
            for item in items
            if item.get("action") == "moment_create"
            and item.get("target_id") == link_moment_id
        )
        self.assertEqual(row["label"], "更新动态")
        self.assertEqual(row["target"], "只有链接卡标题的动态")
        self.assertEqual(row["url"], f"/moments?focus={link_moment_id}")
        content_row = next(
            item
            for item in items
            if item.get("action") == "moment_create"
            and item.get("target_id") == self.moment_id
        )
        self.assertEqual(content_row["target"], "只让管理员看到的动态")

    def test_hidden_moment_rejects_member_like_and_image_access(self):
        app.execute("UPDATE moments SET hidden = 1 WHERE id = ?", (self.moment_id,))
        app.execute(
            """INSERT INTO moment_files
                   (moment_id, file_name, file_path, created_at)
               VALUES (?, 'hidden.png', 'moment_images/hidden.png', ?)""",
            (self.moment_id, self.stamp),
        )
        member, responses = self.handler("member")
        member.api_site_like_toggle(
            {"target_type": "moment", "target_id": self.moment_id}
        )
        self.assertIn("error", responses[-1][1])

        handler = object.__new__(app.InventoryHandler)
        self.assertFalse(
            handler.data_file_allowed(
                "moment_images/hidden.png",
                {"kind": "member", "user_id": self.member_id},
            )
        )
        self.assertTrue(
            handler.data_file_allowed(
                "moment_images/hidden.png",
                {"kind": "owner", "user_id": 0},
            )
        )

    def test_update_log_cannot_be_hidden(self):
        log_id = app.execute(
            """INSERT INTO moments (content, kind, created_at)
               VALUES ('【更新日志】测试', 'log', ?)""",
            (self.stamp,),
        )
        handler, responses = self.handler()
        with patch.object(app, "get_payload", return_value={"hidden": True}):
            handler.api_moment_item(f"/api/moments/{log_id}")
        self.assertIn("error", responses[-1][1])

    def test_guest_only_gets_log_title_while_signed_in_users_get_full_log(self):
        content = (
            "【更新日志】2026-12-13　日志标题\n"
            "\n"
            "· 第一条日志详情\n"
            "· 第二条日志详情"
        )
        log_id = app.execute(
            """INSERT INTO moments (content, kind, created_at)
               VALUES (?, 'log', ?)""",
            (content, self.stamp),
        )

        guest = self.guest_handler()
        guest_rows = []
        guest.send_json = lambda status, payload: guest_rows.append(
            (status, payload)
        )
        guest.api_moments({})
        guest_row = next(
            row for row in guest_rows[-1][1] if row["id"] == log_id
        )
        self.assertEqual(
            guest_row["content"], "【更新日志】2026-12-13　日志标题"
        )
        self.assertNotIn("第一条日志详情", guest_row["content"])

        member, _ = self.handler("member")
        member_row = next(
            row for row in self.get_moments(member) if row["id"] == log_id
        )
        self.assertEqual(member_row["content"], content)

    def test_guest_moments_api_only_returns_logs(self):
        post_id = app.execute(
            "INSERT INTO moments (content, kind, created_at) VALUES (?, 'post', ?)",
            ("游客看不到的动态", self.stamp),
        )
        log_id = app.execute(
            "INSERT INTO moments (content, kind, created_at) VALUES (?, 'log', ?)",
            ("【更新日志】2026-12-13　公开日志", self.stamp),
        )

        guest = self.guest_handler()
        guest_rows = []
        guest.send_json = lambda status, payload: guest_rows.append(
            (status, payload)
        )
        guest.api_moments({})
        guest_ids = {int(row["id"]) for row in guest_rows[-1][1]}
        self.assertNotIn(post_id, guest_ids)
        self.assertIn(log_id, guest_ids)

        member, _ = self.handler("member")
        member_ids = {
            int(row["id"]) for row in self.get_moments(member)
        }
        self.assertIn(post_id, member_ids)
        self.assertIn(log_id, member_ids)

    def test_guest_sidebar_activity_targets_are_masked(self):
        music_id = app.execute(
            """INSERT INTO site_music
                   (title, artist, source_type, source_id, sort_order, created_at)
               VALUES (?, ?, 'url', ?, 0, ?)""",
            ("游客看不到的歌名", "歌手", "https://example.com/masked.mp3", self.stamp),
        )
        activity_id = app.execute(
            """INSERT INTO activity_log
                   (created_at, actor_kind, user_id, action, summary,
                    target_type, target_id)
               VALUES (?, 'owner', 0, 'music_upload', ?, 'music', ?)""",
            (self.stamp, "上传歌曲：游客看不到的歌名", music_id),
        )

        real = next(
            item
            for item in app.sidebar_activities()
            if item["id"] == activity_id
        )
        self.assertEqual(real["target"], "游客看不到的歌名")

        masked = next(
            item
            for item in app.sidebar_activities(masked=True)
            if item["id"] == activity_id
        )
        self.assertEqual(masked["target"], "*****")
        self.assertEqual(masked["url"], "")
        self.assertEqual(masked["href"], "")
        self.assertEqual(masked["target_id"], 0)

        handler = object.__new__(app.InventoryHandler)
        handler.headers = {"User-Agent": "test"}
        handler.session_identity = lambda: None
        responses = []
        handler.send_json = lambda status, payload: responses.append(
            (status, payload)
        )
        handler.api_site_sidebar()
        payload = responses[-1][1]
        row = next(
            item for item in payload["activities"] if item["id"] == activity_id
        )
        self.assertEqual(row["target"], "*****")

    def old_post(self, content="不在展示时间内的动态", days=10):
        stamp = (datetime.now() - timedelta(days=days)).strftime(
            "%Y-%m-%d %H:%M:%S"
        )
        return app.execute(
            "INSERT INTO moments (content, kind, created_at) VALUES (?, 'post', ?)",
            (content, stamp),
        )

    def test_moment_display_range_is_admin_only_setting(self):
        owner, owner_responses = self.handler("owner")
        owner.api_moment_settings()
        self.assertEqual(owner_responses[-1], (200, {"range": "all"}))
        self.assertEqual(self.set_display_range("owner", "7d"), (200, {"ok": True, "range": "7d"}))
        self.assertEqual(app.moment_display_range(), "7d")
        owner.api_moment_settings()
        self.assertEqual(owner_responses[-1], (200, {"range": "7d"}))

        member, responses = self.handler("member")
        member.api_moment_settings()
        self.assertEqual(responses[-1][0], 403)
        member.api_moment_settings_save({"range": "3d"})
        self.assertEqual(responses[-1][0], 403)
        self.assertEqual(app.moment_display_range(), "7d")
        # 只读范围用于渲染「-仅展示最近一周的动态-」结尾提示，普通账户和游客都可读取
        member.api_moment_display_range()
        self.assertEqual(responses[-1], (200, {"range": "7d"}))
        guest = self.guest_handler()
        guest_responses = []
        guest.send_json = lambda status, payload: guest_responses.append(
            (status, payload)
        )
        guest.api_moment_display_range()
        self.assertEqual(guest_responses[-1], (200, {"range": "7d"}))

        owner.api_moment_settings_save({"range": "not-a-range"})
        self.assertEqual(owner_responses[-1][0], 400)
        self.assertEqual(app.moment_display_range(), "7d")

    def set_display_range(self, kind, value):
        handler, responses = self.handler(kind)
        handler.api_moment_settings_save({"range": value})
        return responses[-1]

    def test_display_range_hides_posts_for_members_but_marks_them_for_admin(self):
        old_id = self.old_post()
        log_id = app.execute(
            "INSERT INTO moments (content, kind, created_at) VALUES (?, 'log', ?)",
            ("【更新日志】2026-12-13　旧日志", app.now_text()),
        )
        self.set_display_range("owner", "7d")

        member_ids = {
            int(row["id"]) for row in self.get_moments(self.handler("member")[0])
        }
        self.assertIn(self.moment_id, member_ids)
        self.assertNotIn(old_id, member_ids)
        # 开发日志不套展示时间范围
        self.assertIn(log_id, member_ids)

        guest = self.guest_handler()
        guest_rows = []
        guest.send_json = lambda status, payload: guest_rows.append(
            (status, payload)
        )
        guest.api_moments({})
        guest_ids = {int(row["id"]) for row in guest_rows[-1][1]}
        self.assertNotIn(old_id, guest_ids)
        self.assertIn(log_id, guest_ids)

        owner_rows = {
            int(row["id"]): row for row in self.get_moments(self.handler("owner")[0])
        }
        # 不对管理员自己隐藏：旧动态仍在列表里，只标记为不在展示时间内
        self.assertIn(old_id, owner_rows)
        self.assertTrue(owner_rows[old_id]["display_hidden"])
        self.assertFalse(owner_rows[old_id]["hidden"])
        self.assertFalse(owner_rows[self.moment_id]["display_hidden"])
        self.assertFalse(owner_rows[log_id]["display_hidden"])

        # 管理员手动隐藏仍是独立的 hidden 状态，不和展示时间标记混淆
        app.execute("UPDATE moments SET hidden = 1 WHERE id = ?", (old_id,))
        owner_rows = {
            int(row["id"]): row for row in self.get_moments(self.handler("owner")[0])
        }
        self.assertTrue(owner_rows[old_id]["hidden"])
        self.assertTrue(owner_rows[old_id]["display_hidden"])

        app.execute("UPDATE moments SET hidden = 0 WHERE id = ?", (old_id,))
        self.set_display_range("owner", "all")
        self.assertIn(
            old_id,
            {int(row["id"]) for row in self.get_moments(self.handler("member")[0])},
        )

    def test_display_range_blocks_member_interactions_and_images(self):
        old_id = self.old_post()
        app.execute(
            """INSERT INTO moment_files
                   (moment_id, file_name, file_path, created_at)
               VALUES (?, 'old.png', 'moment_images/old-range.png', ?)""",
            (old_id, app.now_text()),
        )
        self.set_display_range("owner", "7d")

        member, responses = self.handler("member")
        member.api_site_like_toggle(
            {"target_type": "moment", "target_id": old_id}
        )
        self.assertEqual(responses[-1][0], 404)
        member.api_moment_comment_create(old_id, {"content": "能看到吗"})
        self.assertEqual(responses[-1][0], 404)
        self.assertIsNone(
            app.query_one(
                "SELECT id FROM moment_comments WHERE moment_id = ?", (old_id,)
            )
        )

        handler = object.__new__(app.InventoryHandler)
        self.assertFalse(
            handler.data_file_allowed(
                "moment_images/old-range.png",
                {"kind": "member", "user_id": self.member_id},
            )
        )
        self.assertTrue(
            handler.data_file_allowed(
                "moment_images/old-range.png",
                {"kind": "owner", "user_id": 0},
            )
        )

    def test_display_range_hides_old_moment_from_member_sidebar(self):
        old_id = self.old_post(content="侧栏里也不该出现的老动态")
        self.set_display_range("owner", "7d")
        app.execute(
            """INSERT INTO activity_log
                   (created_at, actor_kind, action, target_type, target_id, summary)
               VALUES (?, 'owner', 'moment_create', 'moment', ?, ?)""",
            (app.now_text(), old_id, "发布动态"),
        )

        member_items = app.sidebar_activities()
        self.assertNotIn(old_id, {item["target_id"] for item in member_items})
        admin_items = app.sidebar_activities(include_range_hidden=True)
        self.assertIn(old_id, {item["target_id"] for item in admin_items})


if __name__ == "__main__":
    unittest.main()
