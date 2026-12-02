import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import app


class MessageVisibilityTests(unittest.TestCase):
    def setUp(self):
        self._temp = tempfile.TemporaryDirectory()
        self._db_patch = patch.object(
            app, "DB_PATH", Path(self._temp.name) / "inventory.db"
        )
        self._db_patch.start()
        app.RATE_LIMITS.clear()
        app.init_db()
        self.stamp = app.now_text()
        self.publisher_id = app.execute(
            """INSERT INTO users
                   (username, nickname, password_hash, status, role, created_at, updated_at)
               VALUES ('publisher', '发布者', 'hash', 'approved', 'member', ?, ?)""",
            (self.stamp, self.stamp),
        )
        self.other_id = app.execute(
            """INSERT INTO users
                   (username, nickname, password_hash, status, role, created_at, updated_at)
               VALUES ('reader', '读者', 'hash', 'approved', 'member', ?, ?)""",
            (self.stamp, self.stamp),
        )
        self.message_id = app.execute(
            """INSERT INTO site_messages
                   (nickname, content, user_id, status, created_at)
               VALUES ('发布者', '管理员隐藏后游客看不到', ?, 'approved', ?)""",
            (self.publisher_id, self.stamp),
        )
        self.reply_id = app.execute(
            """INSERT INTO site_messages
                   (nickname, content, parent_id, user_id, status, created_at)
               VALUES ('读者', '主楼隐藏后回复也要消失', ?, ?, 'approved', ?)""",
            (self.message_id, self.other_id, self.stamp),
        )
        self.image_id = app.execute(
            """INSERT INTO site_message_files
                   (message_id, file_name, file_path, file_size, mime_type,
                    purpose, status, uploaded_by, created_at)
               VALUES (?, 'photo.png', 'site_message_files/photo.png',
                       128, 'image/png', 'image', 'approved', ?, ?)""",
            (self.message_id, self.publisher_id, self.stamp),
        )

    def tearDown(self):
        self._db_patch.stop()
        self._temp.cleanup()

    def handler(self, role="guest", ip="198.51.100.10", guest_token="guest-token-1234567890"):
        handler = object.__new__(app.InventoryHandler)
        if role == "guest":
            identity = None
        elif role == "admin":
            identity = {
                "kind": "owner",
                "user_id": 0,
                "username": "管理员",
            }
        else:
            user_id = self.publisher_id if role == "publisher" else self.other_id
            identity = {
                "kind": "member",
                "user_id": user_id,
                "username": role,
            }
        handler.headers = {"User-Agent": "test", "Host": "example.test"}
        handler.cookies = lambda: {app.GUEST_COOKIE: guest_token} if guest_token else {}
        handler.client_ip = lambda: ip
        handler.session_identity = lambda: identity
        handler.is_admin = lambda: role == "admin"
        handler.log_activity = lambda *args, **kwargs: None
        responses = []
        handler.send_json = lambda status, payload, headers=None: responses.append(
            (status, payload)
        )
        handler.file_responses = []
        handler.send_data_file = (
            lambda *args, **kwargs: handler.file_responses.append((args, kwargs))
        )
        return handler, responses

    def set_hidden(self, hidden):
        handler, responses = self.handler("admin")
        handler.api_site_message_visibility(
            f"/api/site/messages/{self.message_id}",
            {"hidden": hidden},
        )
        self.assertEqual(responses[-1][1]["hidden"], hidden)
        return responses

    def messages_for(self, role):
        handler, responses = self.handler(role)
        handler.api_site_messages({})
        return responses[-1][1]

    def test_guest_loses_hidden_thread_while_signed_in_users_keep_it(self):
        self.set_hidden(True)
        guest_rows = self.messages_for("guest")
        self.assertNotIn(self.message_id, {row["id"] for row in guest_rows})

        for role in ("publisher", "member"):
            rows = self.messages_for(role)
            row = next(item for item in rows if item["id"] == self.message_id)
            self.assertFalse(row["hidden"])
            self.assertFalse(row["can_hide"])

        admin_rows = self.messages_for("admin")
        admin_row = next(
            item for item in admin_rows if item["id"] == self.message_id
        )
        self.assertTrue(admin_row["hidden"])
        self.assertTrue(admin_row["can_hide"])

        self.set_hidden(False)
        guest_rows = self.messages_for("guest")
        self.assertIn(self.message_id, {row["id"] for row in guest_rows})

    def test_only_admin_can_toggle_message_visibility(self):
        for role in ("guest", "member", "publisher"):
            handler, responses = self.handler(role)
            handler.api_site_message_visibility(
                f"/api/site/messages/{self.message_id}",
                {"hidden": True},
            )
            self.assertIn("error", responses[-1][1])

    def test_hidden_message_image_is_not_available_to_guests(self):
        self.set_hidden(True)
        guest, guest_responses = self.handler("guest")
        guest.api_site_message_file(
            f"/api/site/message-files/{self.image_id}"
        )
        self.assertIn("error", guest_responses[-1][1])
        self.assertFalse(guest.file_responses)

        publisher, publisher_responses = self.handler("publisher")
        publisher.api_site_message_file(
            f"/api/site/message-files/{self.image_id}"
        )
        self.assertFalse(publisher_responses)
        self.assertEqual(len(publisher.file_responses), 1)

    def test_guest_post_is_pending_and_owned_by_ip_and_cookie(self):
        handler, responses = self.handler("guest")
        with patch.object(app, "rate_allow", return_value=True), patch.object(
            handler, "message_attachments", return_value=([], "")
        ), patch.object(app, "notify_async"):
            handler.api_site_message_create({"content": "游客待审核留言"})

        self.assertEqual(responses[-1][0], 200)
        message_id = responses[-1][1]["id"]
        row = app.query_one(
            """SELECT user_id, ip, guest_token_hash, status
               FROM site_messages WHERE id = ?""",
            (message_id,),
        )
        self.assertIsNone(row["user_id"])
        self.assertEqual(row["ip"], "198.51.100.10")
        self.assertEqual(row["status"], "pending")
        self.assertEqual(
            row["guest_token_hash"],
            app.guest_token_hash("guest-token-1234567890"),
        )

        own_rows = self.messages_for("guest")
        self.assertIn(message_id, {row["id"] for row in own_rows})
        wrong_cookie, wrong_responses = self.handler(
            "guest", guest_token="different-guest-token-123"
        )
        wrong_cookie.api_site_messages({})
        wrong_ids = {row["id"] for row in wrong_responses[-1][1]}
        self.assertNotIn(message_id, wrong_ids)

        moved_ip, moved_responses = self.handler(
            "guest", ip="198.51.100.11"
        )
        moved_ip.api_site_messages({})
        moved_ids = {row["id"] for row in moved_responses[-1][1]}
        self.assertNotIn(message_id, moved_ids)

    def test_guest_attachment_requires_matching_guest_or_admin(self):
        guest_token = "guest-token-file-1234567890"
        message_id = app.execute(
            """INSERT INTO site_messages
                   (nickname, content, user_id, ip, guest_token_hash, status, created_at)
               VALUES ('游客', '仅附件', NULL, ?, ?, 'approved', ?)""",
            (
                "198.51.100.10",
                app.guest_token_hash(guest_token),
                self.stamp,
            ),
        )
        file_id = app.execute(
            """INSERT INTO site_message_files
                   (message_id, file_name, file_path, file_size, mime_type,
                    purpose, status, uploaded_by, created_at)
               VALUES (?, 'guest.zip', 'site_message_files/guest.zip',
                       128, 'application/zip', 'attachment', 'approved', NULL, ?)""",
            (message_id, self.stamp),
        )

        wrong, wrong_responses = self.handler(
            "guest", guest_token="other-guest-token-123456"
        )
        wrong.api_site_message_file(f"/api/site/message-files/{file_id}")
        self.assertIn("error", wrong_responses[-1][1])
        self.assertFalse(wrong.file_responses)

        owner, owner_responses = self.handler(
            "guest", guest_token=guest_token
        )
        owner.api_site_message_file(f"/api/site/message-files/{file_id}")
        self.assertFalse(owner_responses)
        self.assertEqual(len(owner.file_responses), 1)

        admin, admin_responses = self.handler("admin")
        admin.api_site_message_file(f"/api/site/message-files/{file_id}")
        self.assertFalse(admin_responses)
        self.assertEqual(len(admin.file_responses), 1)

        member, member_responses = self.handler("member")
        member.api_site_message_file(f"/api/site/message-files/{file_id}")
        self.assertIn("error", member_responses[-1][1])
        self.assertFalse(member.file_responses)

    def test_guest_quota_applies_per_ip_and_globally(self):
        app.app_meta_set(
            app.GUEST_MESSAGE_SETTINGS_KEY,
            '{"enabled": true, "per_ip_limit": 5, "global_limit": 9}',
        )
        for index in range(5):
            app.execute(
                """INSERT INTO site_messages
                       (nickname, content, user_id, ip, status, created_at)
                   VALUES ('游客', ?, NULL, '198.51.100.10', 'pending', ?)""",
                (f"同 IP {index}", app.now_text()),
            )
        for index in range(4):
            app.execute(
                """INSERT INTO site_messages
                       (nickname, content, user_id, ip, status, created_at)
                   VALUES ('游客', ?, NULL, '198.51.100.11', 'pending', ?)""",
                (f"其他 IP {index}", app.now_text()),
            )

        first = app.guest_message_quota("198.51.100.10")
        second = app.guest_message_quota("198.51.100.11")
        third = app.guest_message_quota("198.51.100.12")
        self.assertEqual(first["per_ip_used"], 5)
        self.assertEqual(first["global_used"], 9)
        self.assertEqual(first["remaining"], 0)
        self.assertEqual(second["remaining"], 0)
        self.assertEqual(third["remaining"], 0)

    def test_guest_settings_are_editable_from_workbench(self):
        parsed = app.normalize_guest_message_settings(
            {"enabled": False, "per_ip_limit": 3, "global_limit": 7}
        )
        self.assertEqual(
            parsed,
            {"enabled": False, "per_ip_limit": 3, "global_limit": 7},
        )
        with self.assertRaises(ValueError):
            app.normalize_guest_message_settings({"per_ip_limit": 1000})

        script = (app.STATIC_DIR / "workbench.js").read_text(encoding="utf-8")
        self.assertIn("guestMessageEnabled", script)
        self.assertIn("guestMessagePerIpLimit", script)
        self.assertIn("guestMessageGlobalLimit", script)
        self.assertIn("/api/admin/guest-message-settings", script)


if __name__ == "__main__":
    unittest.main()
