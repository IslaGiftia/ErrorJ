import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import app


class DownloadHiddenTests(unittest.TestCase):
    def setUp(self):
        self._temp = tempfile.TemporaryDirectory()
        self._db_patch = patch.object(
            app, "DB_PATH", Path(self._temp.name) / "inventory.db"
        )
        self._db_patch.start()
        app.RATE_LIMITS.clear()
        app.init_db()
        stamp = app.now_text()
        self.stamp = stamp
        self.music_id = app.execute(
            """INSERT INTO site_music
                   (title, artist, source_type, source_id, hidden, created_at)
               VALUES ('可见歌曲', 'A', 'file', 'site_music_files/a.mp3', 0, ?)""",
            (stamp,),
        )
        self.hidden_music_id = app.execute(
            """INSERT INTO site_music
                   (title, artist, source_type, source_id, hidden, created_at)
               VALUES ('隐藏歌曲', 'B', 'file', 'site_music_files/b.mp3', 1, ?)""",
            (stamp,),
        )
        self.book_id = app.execute(
            """INSERT INTO books
                   (title, author, format, file_path, hidden, created_at, updated_at)
               VALUES ('可见书籍', 'A', 'epub', 'book_files/a.epub', 0, ?, ?)""",
            (stamp, stamp),
        )
        self.hidden_book_id = app.execute(
            """INSERT INTO books
                   (title, author, format, file_path, hidden, created_at, updated_at)
               VALUES ('隐藏书籍', 'B', 'epub', 'book_files/b.epub', 1, ?, ?)""",
            (stamp, stamp),
        )
        self.recommendation_id = app.execute(
            """INSERT INTO recommendations
                   (kind, title, url, hidden, pinned, sort_order, created_at, updated_at)
               VALUES ('site', '可见网页', 'https://example.com/a', 0, 0, 0, ?, ?)""",
            (stamp, stamp),
        )
        self.hidden_recommendation_id = app.execute(
            """INSERT INTO recommendations
                   (kind, title, url, hidden, pinned, sort_order, created_at, updated_at)
               VALUES ('site', '隐藏网页', 'https://example.com/b', 1, 0, 0, ?, ?)""",
            (stamp, stamp),
        )
        self.file_id = app.execute(
            """INSERT INTO workbench_assets
                   (category, title, file_path, original_name, size_bytes, is_public,
                    hidden, created_at, updated_at)
               VALUES ('document', '可见文件', 'workbench/document/a.bin', 'a.bin',
                       10, 1, 0, ?, ?)""",
            (stamp, stamp),
        )
        self.hidden_file_id = app.execute(
            """INSERT INTO workbench_assets
                   (category, title, file_path, original_name, size_bytes, is_public,
                    hidden, created_at, updated_at)
               VALUES ('document', '隐藏文件', 'workbench/document/b.bin', 'b.bin',
                       10, 1, 1, ?, ?)""",
            (stamp, stamp),
        )
        app.execute(
            """INSERT INTO users
                   (username, nickname, password_hash, status, role, created_at, updated_at)
               VALUES ('memberx', 'Member', 'hash', 'approved', 'member', ?, ?)""",
            (stamp, stamp),
        )
        self.member_id = int(
            app.query_one("SELECT id FROM users WHERE username = 'memberx'")["id"]
        )

    def tearDown(self):
        self._db_patch.stop()
        self._temp.cleanup()

    def handler(self, kind="owner"):
        handler = object.__new__(app.InventoryHandler)
        handler.headers = {"User-Agent": "test", "Host": "example.test"}
        handler.command = "PATCH"
        if kind == "guest":
            handler.session_identity = lambda: None
        else:
            handler.session_identity = lambda: {
                "kind": kind,
                "user_id": 0 if kind == "owner" else self.member_id,
                "username": kind,
                "nickname": kind,
            }
        handler.is_admin = lambda: kind in ("owner", "admin")
        handler.client_ip = lambda: "127.0.0.1"
        handler.log_activity = lambda *args, **kwargs: None
        handler.responses = []
        handler.send_json = lambda status, payload: handler.responses.append(
            (status, payload)
        )
        return handler

    def test_admin_sees_hidden_items_while_members_and_guests_do_not(self):
        for kind, sees_hidden in (("owner", True), ("member", False), ("guest", False)):
            handler = self.handler(kind)
            handler.api_site_music({})
            music = {row["id"]: row for row in handler.responses[-1][1]}
            self.assertIn(self.music_id, music)
            if sees_hidden:
                self.assertIn(self.hidden_music_id, music, kind)
                self.assertIs(music[self.hidden_music_id]["hidden"], True)
            else:
                self.assertNotIn(self.hidden_music_id, music, kind)

            handler.api_books({})
            books = {row["id"]: row for row in handler.responses[-1][1]}
            self.assertIn(self.book_id, books)
            if sees_hidden:
                self.assertIn(self.hidden_book_id, books, kind)
                self.assertIs(books[self.hidden_book_id]["hidden"], True)
            else:
                self.assertNotIn(self.hidden_book_id, books, kind)

            handler.api_recommendations({})
            recs = {row["id"]: row for row in handler.responses[-1][1]["items"]}
            self.assertIn(self.recommendation_id, recs)
            if sees_hidden:
                self.assertIn(self.hidden_recommendation_id, recs, kind)
                self.assertIs(recs[self.hidden_recommendation_id]["hidden"], True)
            else:
                self.assertNotIn(self.hidden_recommendation_id, recs, kind)

            handler.api_site_files()
            files = {row["id"]: row for row in handler.responses[-1][1]}
            self.assertIn(self.file_id, files)
            if sees_hidden:
                self.assertIn(self.hidden_file_id, files, kind)
                self.assertIs(files[self.hidden_file_id]["hidden"], True)
            else:
                self.assertNotIn(self.hidden_file_id, files, kind)

    def test_hidden_toggles_work_for_all_five_download_content_types(self):
        owner = self.handler("owner")
        cases = (
            (
                self.music_id,
                "api_site_music_item",
                lambda item_id: f"/api/site/music/{item_id}",
                "SELECT hidden FROM site_music WHERE id = ?",
            ),
            (
                self.book_id,
                "api_book_item",
                lambda item_id: f"/api/books/{item_id}",
                "SELECT hidden FROM books WHERE id = ?",
            ),
            (
                self.recommendation_id,
                "api_recommendation_item",
                lambda item_id: f"/api/recommendations/{item_id}",
                "SELECT hidden FROM recommendations WHERE id = ?",
            ),
            (
                self.file_id,
                "api_workbench_asset_item",
                lambda item_id: f"/api/workbench/assets/{item_id}",
                "SELECT hidden FROM workbench_assets WHERE id = ?",
            ),
        )
        for item_id, method_name, path_for, query_for in cases:
            hidden_payload = {"hidden": True}
            with patch.object(app, "get_payload", return_value=hidden_payload):
                getattr(owner, method_name)(path_for(item_id))
            self.assertEqual(owner.responses[-1][0], 200, method_name)
            self.assertTrue(owner.responses[-1][1]["hidden"])
            self.assertEqual(
                app.query_one(query_for, (item_id,))["hidden"], 1, method_name
            )

        member = self.handler("member")
        member.api_recommendations({})
        self.assertNotIn(
            self.hidden_recommendation_id,
            {row["id"] for row in member.responses[-1][1]["items"]},
        )
        member.api_site_music({})
        self.assertNotIn(
            self.music_id, {row["id"] for row in member.responses[-1][1]}
        )

    def test_hidden_content_is_removed_from_sidebar_and_unhide_restores_it(self):
        for action, target_type, target_id in (
            ("music_upload", "music", self.music_id),
            ("book_upload", "book", self.book_id),
            ("recommendation_create", "recommendation", self.recommendation_id),
        ):
            app.execute(
                """INSERT INTO activity_log
                       (created_at, actor_kind, action, target_type, target_id, summary)
                   VALUES (?, 'owner', ?, ?, ?, '更新')""",
                (self.stamp, action, target_type, target_id),
            )

        visible_sidebar = app.sidebar_activities()
        for target_id in (self.music_id, self.book_id, self.recommendation_id):
            self.assertIn(target_id, {item["target_id"] for item in visible_sidebar})

        app.execute("UPDATE site_music SET hidden = 1 WHERE id = ?", (self.music_id,))
        app.execute("UPDATE books SET hidden = 1 WHERE id = ?", (self.book_id,))
        app.execute(
            "UPDATE recommendations SET hidden = 1 WHERE id = ?",
            (self.recommendation_id,),
        )
        hidden_sidebar = app.sidebar_activities()
        for target_id in (self.music_id, self.book_id, self.recommendation_id):
            self.assertNotIn(target_id, {item["target_id"] for item in hidden_sidebar})

        app.execute("UPDATE site_music SET hidden = 0 WHERE id = ?", (self.music_id,))
        app.execute("UPDATE books SET hidden = 0 WHERE id = ?", (self.book_id,))
        app.execute(
            "UPDATE recommendations SET hidden = 0 WHERE id = ?",
            (self.recommendation_id,),
        )
        restored_sidebar = app.sidebar_activities()
        for target_id in (self.music_id, self.book_id, self.recommendation_id):
            self.assertIn(target_id, {item["target_id"] for item in restored_sidebar})

    def test_hidden_download_access_is_admin_only(self):
        member = self.handler("member")
        owner = self.handler("owner")

        self.assertIsNone(member.download_resource("music", self.hidden_music_id))
        self.assertIsNone(member.download_resource("book", self.hidden_book_id))
        self.assertIsNotNone(owner.download_resource("music", self.hidden_music_id))
        self.assertIsNotNone(owner.download_resource("book", self.hidden_book_id))
        self.assertIsNone(member.share_resource("music", self.hidden_music_id))
        self.assertIsNone(member.share_resource("book", self.hidden_book_id))
        self.assertIsNotNone(owner.share_resource("music", self.hidden_music_id))
        self.assertIsNotNone(owner.share_resource("book", self.hidden_book_id))

        stream = self.handler("member")
        stream.send_data_file = lambda *args, **kwargs: stream.responses.append(
            ("file", args)
        )
        stream.api_site_music_stream(self.hidden_music_id)
        self.assertEqual(stream.responses[-1][0], 404)

        owner_stream = self.handler("owner")
        owner_stream.send_data_file = lambda *args, **kwargs: owner_stream.responses.append(
            ("file", args)
        )
        owner_stream.api_site_music_stream(self.hidden_music_id)
        self.assertEqual(owner_stream.responses[-1][0], "file")

        download = self.handler("member")
        download.send_data_file = lambda *args, **kwargs: download.responses.append(
            ("file", args)
        )
        download.api_site_file_download(f"/api/site/files/{self.hidden_file_id}/download")
        self.assertEqual(download.responses[-1][0], 404)

    def test_download_tab_order_is_public_to_read_and_admin_only_to_change(self):
        self.assertEqual(app.required_permission("/api/downloads/tabs", "GET"), "")
        self.assertIsNone(app.required_permission("/api/downloads/tabs", "POST"))
        self.assertEqual(
            app.GUEST_API_RULES["/api/downloads/tabs"], "guest:page:downloads"
        )
        member = self.handler("member")
        member.api_download_tabs()
        self.assertEqual(
            member.responses[-1], (200, {"order": list(app.DOWNLOAD_TAB_KEYS)})
        )
        wanted = ["web", "music", "books", "resource", "files"]
        member.api_download_tabs_save({"order": wanted})
        self.assertEqual(member.responses[-1][0], 403)
        self.assertEqual(app.download_tab_order(), list(app.DOWNLOAD_TAB_KEYS))

        owner = self.handler("owner")
        owner.api_download_tabs_save({"order": wanted})
        self.assertEqual(owner.responses[-1][0], 200)
        self.assertEqual(app.download_tab_order(), wanted)
        owner.api_download_tabs()
        self.assertEqual(owner.responses[-1], (200, {"order": wanted}))

        owner.api_download_tabs_save({"order": ["music", "music"]})
        self.assertEqual(owner.responses[-1][0], 400)
        self.assertEqual(app.download_tab_order(), wanted)


class DownloadFrontendMarkupTests(unittest.TestCase):
    def test_messages_have_plain_text_copy_in_more_menu(self):
        script = (app.STATIC_DIR / "messages.js").read_text(encoding="utf-8")
        self.assertIn("function messagePlainText", script)
        self.assertIn("function copyText", script)
        self.assertIn("function copyMessage", script)
        self.assertIn('el("button", "mg-more-item", "复制")', script)
        self.assertIn("canDelete || canReport || canHide || canCopy", script)

    def test_music_rows_have_card_background(self):
        css = (app.STATIC_DIR / "music.css").read_text(encoding="utf-8")
        start = css.index(".mu-row {")
        block = css[start : css.index("}", start) + 1]
        self.assertIn("background: var(--mu-surface);", block)
        self.assertIn("border: 1px solid var(--mu-line);", block)

    def test_all_download_subpages_expose_admin_hidden_controls(self):
        music = (app.STATIC_DIR / "music.js").read_text(encoding="utf-8")
        books = (app.STATIC_DIR / "books.js").read_text(encoding="utf-8")
        files = (app.STATIC_DIR / "files.js").read_text(encoding="utf-8")
        recs = (app.STATIC_DIR / "recommendations.js").read_text(encoding="utf-8")
        self.assertIn("data-music-hide", music)
        self.assertIn("data-book-hide", books)
        self.assertIn("data-file-hide", files)
        self.assertIn("function toggleHiddenItem", recs)
        self.assertIn('"dl-hidden-badge rec-hidden-badge"', recs)
        for name in (
            "music.html",
            "books.html",
            "files.html",
            "recommendations.html",
        ):
            html = (app.STATIC_DIR / name).read_text(encoding="utf-8")
            self.assertIn("/static/site/download-hidden.css", html, name)
        shared = (app.STATIC_DIR / "site" / "download-hidden.css").read_text(
            encoding="utf-8"
        )
        self.assertIn(".dl-hidden-badge", shared)

    def test_download_tabs_support_admin_long_press_drag_with_persisted_order(self):
        script = (app.STATIC_DIR / "downloads.js").read_text(encoding="utf-8")
        css = (app.STATIC_DIR / "downloads.css").read_text(encoding="utf-8")
        self.assertIn("/api/downloads/tabs", script)
        self.assertIn("function bindTabSorting", script)
        self.assertIn("pointerdown", script)
        self.assertIn("420", script)
        self.assertIn("function saveTabOrder", script)
        self.assertIn("function applyTabOrder", script)
        self.assertIn("is-dragging", script)
        self.assertIn(".dl-tab.is-dragging", css)
        self.assertIn(".dl-tabs.is-sortable .dl-tab", css)

    def test_download_tabs_remember_last_active_subpage(self):
        script = (app.STATIC_DIR / "downloads.js").read_text(encoding="utf-8")
        self.assertIn('var ACTIVE_TAB_KEY = "errorDownloadsTab";', script)
        self.assertIn("function rememberedTab", script)
        self.assertIn("function rememberTab", script)
        self.assertIn("localStorage.getItem(ACTIVE_TAB_KEY)", script)
        self.assertIn("localStorage.setItem(ACTIVE_TAB_KEY, key)", script)
        self.assertIn("wanted || rememberedTab() || TAB_KEYS[0]", script)


if __name__ == "__main__":
    unittest.main()
