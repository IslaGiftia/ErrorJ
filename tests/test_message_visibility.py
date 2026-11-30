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

    def handler(self, role="guest"):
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
        handler.session_identity = lambda: identity
        handler.is_admin = lambda: role == "admin"
        handler.log_activity = lambda *args, **kwargs: None
        responses = []
        handler.send_json = lambda status, payload: responses.append(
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


if __name__ == "__main__":
    unittest.main()
