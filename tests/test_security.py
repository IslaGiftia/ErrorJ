import base64
import io
import json
import os
import re
import socket
import sqlite3
import tempfile
import time
import unittest
import wave
from pathlib import Path
from unittest.mock import patch

import app


class MessageDeletePermissionTests(unittest.TestCase):
    def test_required_permission_allows_signed_in_message_delete(self):
        # 删除的细分权限（管理员可删任意 / 普通账号只能删自己的）在处理器里判，
        # 权限映射层对登录账号放行；游客仍会被 guard 拦下。
        self.assertEqual(
            app.required_permission("/api/site/messages/12", "DELETE"), ""
        )

    def test_message_delete_handler_rejects_other_users_message(self):
        handler = object.__new__(app.InventoryHandler)
        handler.is_admin = lambda: False
        handler.session_identity = lambda: {
            "kind": "member",
            "user_id": 7,
            "username": "tester",
        }

        with patch.object(
            app,
            "query_one",
            return_value={"id": 12, "content": "别人的留言", "user_id": 9},
        ):
            with patch.object(app, "api_error") as api_error:
                handler.api_site_message_delete("/api/site/messages/12")

        api_error.assert_called_once_with(handler, 403, "只能删除自己的留言。")

    def test_message_delete_handler_allows_own_message(self):
        handler = object.__new__(app.InventoryHandler)
        handler.is_admin = lambda: False
        handler.session_identity = lambda: {
            "kind": "member",
            "user_id": 7,
            "username": "tester",
        }
        handler.log_activity = lambda *args, **kwargs: None
        handler.notification_actor_name = lambda identity: "tester"
        sent = []
        handler.send_json = lambda status, payload: sent.append((status, payload))

        with patch.object(
            app,
            "query_one",
            return_value={"id": 12, "content": "自己的留言", "user_id": 7},
        ), patch.object(app, "query", return_value=[]), patch.object(
            app, "execute"
        ) as execute, patch.object(
            app, "notify_async"
        ), patch.object(
            app, "remove_data_file"
        ), patch.object(
            app, "api_error"
        ) as api_error:
            handler.api_site_message_delete("/api/site/messages/12")

        api_error.assert_not_called()
        self.assertEqual(sent, [(200, {"ok": True})])
        delete_calls = [
            call
            for call in execute.call_args_list
            if call.args and call.args[0] == "DELETE FROM site_messages WHERE id = ?"
        ]
        self.assertEqual(len(delete_calls), 1)
        self.assertEqual(delete_calls[0].args[1], (12,))

    def test_workbench_is_admin_only(self):
        self.assertIsNone(app.required_permission("/workbench", "GET"))
        self.assertIsNone(app.required_permission("/api/workbench/assets", "GET"))
        self.assertIsNone(app.required_permission("/api/prompts", "GET"))
        handler = object.__new__(app.InventoryHandler)
        self.assertFalse(
            handler.data_file_allowed(
                "workbench/firmware/test.bin",
                {"kind": "member", "user_id": 1},
            )
        )
        self.assertTrue(
            handler.data_file_allowed(
                "workbench/firmware/test.bin",
                {"kind": "admin", "user_id": 1},
            )
        )

    def test_download_endpoints_are_open_to_members(self):
        self.assertEqual(app.required_permission("/api/site/music/1/download", "GET"), "")
        self.assertEqual(app.required_permission("/api/books/1/download", "GET"), "")

    def test_download_request_flow_is_gone(self):
        """下载申请 / 审批整体下线：接口、处理器与通知事件都不再存在。"""
        self.assertFalse(hasattr(app.InventoryHandler, "api_download_request_create"))
        self.assertFalse(hasattr(app.InventoryHandler, "api_admin_download_requests"))
        self.assertFalse(hasattr(app.InventoryHandler, "api_admin_download_request_action"))
        self.assertFalse(hasattr(app.InventoryHandler, "download_state"))
        self.assertNotIn(
            "download_request", {item["key"] for item in app.NOTIFY_EVENTS}
        )


class RemovedPagesAndAtmosphereTests(unittest.TestCase):
    def test_references_and_standalone_reporting_pages_are_removed(self):
        for name in ("references.html", "references.js", "reporting.html"):
            self.assertFalse((app.STATIC_DIR / name).exists(), name)
        self.assertNotIn("/references", app.GUEST_PAGE_RULES)
        self.assertNotIn("/api/references", app.GUEST_API_RULES)
        self.assertNotIn("/references", app.SITE_MEMBER_PAGES)
        self.assertNotIn("/api/references", app.SITE_MEMBER_APIS)
        self.assertNotIn("/reporting", app.ALWAYS_PUBLIC_PAGES)
        self.assertNotIn("guest:page:references", app.GUEST_PAGE_PERMISSION_KEYS)
        # 单条内容举报接口与工作台举报处理保留
        self.assertIn("/api/site/reports", app.ALWAYS_PUBLIC_APIS)
        self.assertEqual(app.required_permission("/api/site/reports", "POST"), "")

    def test_all_synced_pages_enable_ds_atmosphere_and_embed_transparency(self):
        synced = (
            "index.html",
            "bookmarks.html",
            "workbench.html",
            "finance.html",
            "agent.html",
            "login.html",
            "register.html",
            "books.html",
            "music.html",
            "files.html",
            "recommendations.html",
        )
        for name in synced:
            html = (app.STATIC_DIR / name).read_text(encoding="utf-8")
            self.assertIn("/static/site/atmosphere.css", html, name)
            self.assertIn("has-ds-atmosphere", html, name)
        for notes_name in ("notes.html", "note-read.html"):
            notes_html = (app.STATIC_DIR / notes_name).read_text(encoding="utf-8")
            self.assertNotIn("has-ds-atmosphere", notes_html, notes_name)
        atmo_css = (app.STATIC_DIR / "site" / "atmosphere.css").read_text(
            encoding="utf-8"
        )
        self.assertIn("body.has-ds-atmosphere .wb-nav", atmo_css)
        self.assertIn("body.has-ds-atmosphere .mo-filter-btn", atmo_css)
        self.assertIn("body.has-ds-atmosphere .dl-tab", atmo_css)
        files_css = (app.STATIC_DIR / "files.css").read_text(encoding="utf-8")
        self.assertIn("color-scheme: light;", files_css)
        self.assertIn("color-scheme: dark;", files_css)
        self.assertIn("html.is-embed body {\n  background: transparent;", files_css)
        embed_css = (app.STATIC_DIR / "site" / "embed.css").read_text(encoding="utf-8")
        self.assertIn("html.is-embed .fl-item", embed_css)
        site_js = (app.STATIC_DIR / "site" / "site.js").read_text(encoding="utf-8")
        self.assertIn("homePreviewDocsSurface", site_js)


class AAExpensePermissionTests(unittest.TestCase):
    def test_aa_permission_is_grantable_but_not_a_member_default(self):
        self.assertIn(app.AA_PERMISSION, app.GRANTABLE_PERMISSIONS)
        self.assertNotIn(app.AA_PERMISSION, app.MEMBER_ROLE_PERMISSIONS)
        self.assertNotIn(app.AA_PERMISSION, app.GUEST_PAGE_PERMISSION_KEYS)

    def test_aa_page_and_api_require_the_same_permission(self):
        self.assertEqual(app.required_permission("/aa", "GET"), app.AA_PERMISSION)
        self.assertEqual(app.required_permission("/finance", "GET"), app.AA_PERMISSION)
        self.assertEqual(
            app.required_permission("/api/aa/events", "GET"), app.AA_PERMISSION
        )
        self.assertEqual(
            app.required_permission("/api/aa/events/9/expenses", "POST"),
            app.AA_PERMISSION,
        )

    def test_guest_cannot_read_aa_qr_files(self):
        handler = object.__new__(app.InventoryHandler)
        self.assertFalse(handler.data_file_allowed("aa_qr/receipt.png", None))
        with patch.object(app, "user_has_permission", return_value=False):
            self.assertFalse(
                handler.data_file_allowed(
                    "aa_qr/receipt.png", {"kind": "member", "user_id": 7}
                )
            )
        with patch.object(app, "user_has_permission", return_value=True):
            self.assertTrue(
                handler.data_file_allowed(
                    "aa_qr/receipt.png", {"kind": "member", "user_id": 7}
                )
            )
        self.assertTrue(
            handler.data_file_allowed(
                "aa_qr/receipt.png", {"kind": "admin", "user_id": 8}
            )
        )

    def test_equal_split_uses_integer_cents_and_balances_to_zero(self):
        members = [
            {"user_id": 1, "name": "A"},
            {"user_id": 2, "name": "B"},
            {"user_id": 3, "name": "C"},
        ]
        expenses = [
            {"user_id": 1, "amount_cents": 10001},
        ]
        result = app.aa_settlement(members, expenses)
        self.assertEqual(result["total_cents"], 10001)
        self.assertEqual(
            [item["share_cents"] for item in result["members"]],
            [3334, 3334, 3333],
        )
        self.assertEqual(sum(item["balance_cents"] for item in result["members"]), 0)
        self.assertEqual(
            result["transfers"],
            [
                {
                    "from_user_id": 2,
                    "from_name": "B",
                    "to_user_id": 1,
                    "to_name": "A",
                    "amount_cents": 3334,
                },
                {
                    "from_user_id": 3,
                    "from_name": "C",
                    "to_user_id": 1,
                    "to_name": "A",
                    "amount_cents": 3333,
                },
            ],
        )

    def test_custom_split_only_assigns_cost_to_selected_members(self):
        members = [
            {"user_id": 1, "name": "A"},
            {"user_id": 2, "name": "B"},
            {"user_id": 3, "name": "C"},
        ]
        expenses = [
            {
                "user_id": 1,
                "amount_cents": 9000,
                "split_user_ids": [1, 2],
            },
            {
                "user_id": 3,
                "amount_cents": 3000,
                "split_user_ids": [2, 3],
            },
        ]
        result = app.aa_settlement(members, expenses)
        shares = {item["user_id"]: item["share_cents"] for item in result["members"]}
        self.assertEqual(shares, {1: 4500, 2: 6000, 3: 1500})
        self.assertEqual(
            [(item["from_user_id"], item["to_user_id"], item["amount_cents"]) for item in result["transfers"]],
            [(2, 1, 4500), (2, 3, 1500)],
        )

    def test_mixed_split_sizes_produce_correct_member_balance(self):
        members = [
            {"user_id": 1, "name": "A"},
            {"user_id": 2, "name": "B"},
            {"user_id": 3, "name": "C"},
        ]
        expenses = [
            {"user_id": 1, "amount_cents": 6000, "split_user_ids": [1, 2]},
            {"user_id": 2, "amount_cents": 3000, "split_user_ids": [1, 2, 3]},
            {"user_id": 3, "amount_cents": 1000, "split_user_ids": [3]},
        ]
        result = app.aa_settlement(members, expenses)
        balances = {
            item["user_id"]: (item["paid_cents"], item["share_cents"], item["balance_cents"])
            for item in result["members"]
        }
        self.assertEqual(
            balances,
            {
                1: (6000, 4000, 2000),
                2: (3000, 4000, -1000),
                3: (1000, 2000, -1000),
            },
        )

    def test_aa_tables_are_created_with_explicit_permission(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            with patch.object(app, "DB_PATH", Path(temp_dir) / "inventory.db"):
                app.init_db()
                app.invalidate_guest_permission_cache()
                tables = {
                    row["name"]
                    for row in app.query(
                        "SELECT name FROM sqlite_master WHERE type = 'table'"
                    )
                }
                self.assertTrue(
                    {
                        "aa_events",
                        "aa_members",
                        "aa_expenses",
                        "aa_expense_splits",
                        "aa_receipts",
                    }
                    <= tables
                )
                self.assertFalse(app.guest_has_permission(app.AA_PERMISSION))


class AdminOnlyModulePermissionTests(unittest.TestCase):
    def setUp(self):
        self._temp = tempfile.TemporaryDirectory()
        self._db_patch = patch.object(
            app, "DB_PATH", Path(self._temp.name) / "inventory.db"
        )
        self._db_patch.start()
        app.init_db()
        self.stamp = app.now_text()

    def tearDown(self):
        self._db_patch.stop()
        self._temp.cleanup()

    def new_user(self, username, role="member"):
        return app.execute(
            """INSERT INTO users
                   (username, nickname, password_hash, status, role, created_at, updated_at)
               VALUES (?, ?, 'hash', 'approved', ?, ?, ?)""",
            (username, username, role, self.stamp, self.stamp),
        )

    def test_inventory_and_bookmarks_routes_are_admin_only(self):
        for path in (
            "/inventory",
            "/bookmarks",
            "/api/parts",
            "/api/parts/1/image",
            "/api/categories",
            "/api/locations",
            "/api/projects",
            "/api/inventory",
            "/api/movements",
            "/api/wishlist",
            "/api/warehouse/types",
            "/api/bom/reports",
            "/api/dashboard",
            "/api/import/lcsc",
            "/api/bookmarks",
            "/api/bookmarks/1/favicon",
            "/api/bookmark-folders",
            "/api/bookmarks/firefox/profiles",
            "/api/bookmarks/check-links",
        ):
            self.assertIsNone(app.required_permission(path, "GET"), path)
            self.assertIsNone(app.required_permission(path, "POST"), path)
        # 笔记权限体系保持原样，仍按权限点控制
        self.assertEqual(app.required_permission("/api/notes", "GET"), "notes:view")

    def test_inventory_and_bookmarks_permissions_cannot_be_granted_to_members(self):
        for key in (
            "inventory:view",
            "inventory:write",
            "bookmarks:view",
            "bookmarks:write",
        ):
            self.assertNotIn(key, app.GRANTABLE_PERMISSIONS)
            self.assertNotIn(key, app.MEMBER_ROLE_PERMISSIONS)

    def test_inventory_and_bookmark_data_files_are_admin_only(self):
        handler = object.__new__(app.InventoryHandler)
        with patch.object(app, "user_has_permission", return_value=True):
            for relative in (
                "part_images/part.png",
                "bom_reports/report.xlsx",
            ):
                self.assertFalse(
                    handler.data_file_allowed(
                        relative, {"kind": "member", "user_id": 7}
                    ),
                    relative,
                )
                self.assertTrue(
                    handler.data_file_allowed(
                        relative, {"kind": "admin", "user_id": 8}
                    ),
                    relative,
                )

    def test_existing_inventory_and_bookmark_grants_are_revoked_for_members(self):
        member_id = self.new_user("memberx")
        admin_id = self.new_user("adminx")
        legacy_admin_id = self.new_user("legacyadminx", "admin")
        for role, permission in (
            ("member", "inventory:view"),
            ("member", "inventory:write"),
            ("member", "bookmarks:view"),
            ("member", "bookmarks:write"),
        ):
            app.execute(
                """INSERT INTO role_permissions
                       (role, permission, granted_by, granted_at)
                   VALUES (?, ?, 'test', ?)""",
                (role, permission, self.stamp),
            )
        for user_id, permission, mode in (
            (member_id, "inventory:view", "allow"),
            (member_id, "bookmarks:view", "allow"),
            (admin_id, "system:admin", "allow"),
            (admin_id, "inventory:view", "allow"),
            (legacy_admin_id, "bookmarks:view", "allow"),
        ):
            app.execute(
                """INSERT INTO user_permissions
                       (user_id, permission, granted_by, granted_at, mode)
                   VALUES (?, ?, 'test', ?, ?)""",
                (user_id, permission, self.stamp, mode),
            )
        app.execute(
            "DELETE FROM app_meta WHERE key = 'member_inventory_bookmarks_revoked_v1'"
        )
        app.init_db()

        member_role = app.role_permission_set(app.ROLE_MEMBER)
        self.assertFalse(
            {key for key in member_role if key.startswith(("inventory:", "bookmarks:"))}
        )
        member_overrides = app.user_permission_overrides(member_id)
        self.assertNotIn("inventory:view", member_overrides)
        self.assertNotIn("bookmarks:view", member_overrides)
        self.assertIn("inventory:view", app.user_permission_overrides(admin_id))
        self.assertIn("bookmarks:view", app.user_permission_overrides(legacy_admin_id))


class UsernameMaskTests(unittest.TestCase):
    def test_guest_username_mask_keeps_only_last_character(self):
        self.assertEqual(app.mask_username("牛大能"), "**能")
        self.assertEqual(app.mask_username("A"), "A")

    def test_message_display_name_uses_full_username_for_signed_in_user(self):
        handler = object.__new__(app.InventoryHandler)
        row = {"user_id": 7, "nickname": "旧昵称"}
        authors = {7: {"username": "牛大能", "nickname": "牛牛"}}
        self.assertEqual(
            handler.message_display_name(row, authors, False),
            "**能",
        )
        self.assertEqual(
            handler.message_display_name(row, authors, True),
            "牛大能",
        )


class DownloadWorkflowTests(unittest.TestCase):
    def test_member_downloads_directly_without_approval(self):
        """下载不再需要申请与审批：登录账号直接拿文件，也不再写申请记录。"""
        with tempfile.TemporaryDirectory() as temp_dir:
            with patch.object(app, "DB_PATH", Path(temp_dir) / "inventory.db"):
                app.init_db()
                stamp = app.now_text()
                user_id = app.execute(
                    """INSERT INTO users
                           (username, nickname, password_hash, status, role,
                            created_at, updated_at)
                       VALUES (?, ?, ?, 'approved', 'member', ?, ?)""",
                    ("member1", "普通用户", "hash", stamp, stamp),
                )
                book_id = app.execute(
                    """INSERT INTO books
                           (title, author, format, file_path, file_size, sort_order,
                            created_at, updated_at)
                       VALUES (?, ?, 'txt', ?, 1, 0, ?, ?)""",
                    ("测试书", "作者", "book_files/test.txt", stamp, stamp),
                )
                music_id = app.execute(
                    """INSERT INTO site_music
                           (title, source_type, source_id, sort_order, created_at)
                       VALUES (?, 'file', ?, 0, ?)""",
                    ("测试歌曲", "site_music_files/tone.mp3", stamp),
                )
                member = {
                    "kind": "member",
                    "user_id": user_id,
                    "username": "member1",
                    "nickname": "普通用户",
                }
                handler = object.__new__(app.InventoryHandler)
                handler.session_identity = lambda: member
                handler.is_admin = lambda: False
                responses = []
                handler.send_json = lambda status, payload: responses.append((status, payload))
                handler.log_activity = lambda *args, **kwargs: None
                sent = []
                handler.send_data_file = lambda *args, **kwargs: sent.append(args)

                handler.api_book_download(book_id)
                handler.api_site_music_download(music_id)

                # 没有任何 401 / 403，两个文件都直接送出
                self.assertEqual(responses, [])
                self.assertEqual(
                    [Path(str(call[0])).name for call in sent],
                    ["test.txt", "tone.mp3"],
                )
                # 也不再写申请记录
                self.assertEqual(
                    app.query_one("SELECT COUNT(*) AS n FROM download_requests")["n"], 0
                )

                # 游客仍然拿不到文件（登录要求没被一起放开）
                guest = object.__new__(app.InventoryHandler)
                guest.session_identity = lambda: None
                guest.is_admin = lambda: False
                guest_responses = []
                guest.send_json = lambda status, payload: guest_responses.append(
                    (status, payload)
                )
                guest.send_data_file = lambda *args, **kwargs: None
                guest.api_book_download(book_id)
                self.assertEqual(guest_responses[-1][0], 401)


class MusicDurationTests(unittest.TestCase):
    def test_missing_duration_is_backfilled_from_local_audio(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            root = Path(temp_dir)
            with patch.object(app, "DB_PATH", root / "inventory.db"), patch.object(
                app, "DATA_DIR", root
            ):
                app.init_db()
                audio_dir = root / "site_music_files"
                audio_dir.mkdir(parents=True, exist_ok=True)
                audio_path = audio_dir / "tone.wav"
                with wave.open(str(audio_path), "wb") as handle:
                    handle.setnchannels(1)
                    handle.setsampwidth(1)
                    handle.setframerate(8000)
                    handle.writeframes(b"\x80" * 8000)
                stamp = app.now_text()
                item_id = app.execute(
                    """INSERT INTO site_music
                           (title, source_type, source_id, sort_order, created_at)
                       VALUES (?, 'file', ?, 0, ?)""",
                    ("测试音频", "site_music_files/tone.wav", stamp),
                )
                app.MUSIC_DURATION_BACKFILLED.clear()
                row = app.query_one("SELECT * FROM site_music WHERE id = ?", (item_id,))
                duration = app.ensure_music_duration(row)
                self.assertAlmostEqual(duration, 1.0, places=2)
                stored = app.query_one(
                    "SELECT duration FROM site_music WHERE id = ?", (item_id,)
                )
                self.assertAlmostEqual(stored["duration"], 1.0, places=2)


class DeviceProfileTests(unittest.TestCase):
    def test_pc_uses_browser_name(self):
        firefox = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0"
        edge = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0"
        chrome = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36"
        qq = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36 QQBrowser/10.8"
        self.assertEqual(app.device_info_label(firefox), "来自 Firefox")
        self.assertEqual(app.device_info_label(edge), "来自 Edge")
        self.assertEqual(app.device_info_label(chrome), "来自 Chrome")
        self.assertEqual(app.device_info_label(qq), "来自 QQ浏览器")

    def test_mobile_prefers_model_and_ios_falls_back(self):
        android = "Mozilla/5.0 (Linux; Android 14; Pixel 8 Pro Build/AP1A) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36"
        iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1"
        self.assertEqual(
            app.device_info_label(android, "Xiaomi 14"),
            "来自 Xiaomi 14",
        )
        self.assertEqual(app.device_info_label(iphone), "来自 iPhone")

    def test_unknown_browser_falls_back_to_platform(self):
        agent = "CustomClient/1.0 (Windows NT 10.0; Win64; x64)"
        self.assertEqual(app.device_info_label(agent), "来自 Windows")


class ClientIpTests(unittest.TestCase):
    def setUp(self):
        self.handler = object.__new__(app.InventoryHandler)
        self.handler.client_address = ("127.0.0.1", 12345)

    def test_real_ip_header_wins_over_spoofed_forwarded_for(self):
        self.handler.headers = {
            "X-Real-IP": "203.0.113.9",
            "X-Forwarded-For": "198.51.100.7, 203.0.113.9",
        }
        with patch.object(app, "TRUST_PROXY", True):
            self.assertEqual(self.handler.client_ip(), "203.0.113.9")

    def test_forwarded_for_falls_back_to_right_most_valid_address(self):
        self.handler.headers = {
            "X-Forwarded-For": "198.51.100.7, not-an-ip, 203.0.113.10",
        }
        with patch.object(app, "TRUST_PROXY", True):
            self.assertEqual(self.handler.client_ip(), "203.0.113.10")


class DataFilePathTests(unittest.TestCase):
    def test_traversal_is_rejected_before_permission_checks(self):
        self.assertEqual(app.normalized_data_relative("moment_images/../auth.json"), "")
        self.assertEqual(app.normalized_data_relative("moment_images\\..\\auth.json"), "")

    def test_data_file_permissions_reject_traversal(self):
        handler = object.__new__(app.InventoryHandler)
        self.assertFalse(
            handler.data_file_allowed("moment_images/../part_images/1.jpg", None)
        )


class HomeActivityTests(unittest.TestCase):
    def test_activity_api_is_public(self):
        self.assertIn("/api/site/activity", app.ALWAYS_PUBLIC_APIS)

    def test_notification_unread_api_is_public(self):
        self.assertIn("/api/site/notifications/unread", app.ALWAYS_PUBLIC_APIS)

    def test_knowledge_docs_are_public_to_guests(self):
        handler = object.__new__(app.InventoryHandler)
        for path in (
            "/docs",
            "/docs/",
            "/docs/standards",
            "/docs/standards/",
            "/docs/standards/guide/",
            "/docs/standards/assets/style.css",
        ):
            self.assertTrue(handler.base_public_allowed(path, "GET"), path)
        self.assertFalse(
            handler.base_public_allowed("/docs/standards/", "POST")
        )

    def test_landing_thumbnails_follow_inventory_and_bookmark_view_permissions(self):
        script = (app.STATIC_DIR / "site" / "site.js").read_text(
            encoding="utf-8"
        )
        self.assertIn(
            'var canInventory = canViewModule("inventory");', script
        )
        self.assertIn(
            'var canBookmarks = canViewModule("bookmarks");', script
        )
        self.assertIn(
            "if (!canInventory && !canBookmarks && !canOwnerModules) return;",
            script,
        )
        self.assertIn(
            'if (moduleName === "inventory" || moduleName === "bookmarks") return false;',
            script,
        )

    def test_public_activity_uses_generic_content_labels(self):
        self.assertEqual(app.PUBLIC_ACTIVITY_LABELS["message_create"], "发表了留言")
        self.assertEqual(app.PUBLIC_ACTIVITY_LABELS["book_upload"], "上架了一本电子书")
        self.assertEqual(app.PUBLIC_ACTIVITY_LABELS["map_place_create"], "新增了一个足迹")

    def test_game_module_is_gone(self):
        """游戏模块整体下线：页面、接口、权限点与公开动态事件都不再存在。"""
        self.assertFalse((app.STATIC_DIR / "games").exists())
        self.assertFalse((app.STATIC_DIR / "site" / "game-activity.js").exists())
        self.assertFalse(hasattr(app.InventoryHandler, "api_site_game_play"))
        self.assertNotIn("/api/site/game-play", app.ALWAYS_PUBLIC_APIS)
        self.assertNotIn("game_play", app.PUBLIC_ACTIVITY_LABELS)
        self.assertNotIn("game", app.REPORT_TARGET_TYPES)
        keys = {item["key"] for item in app.GUEST_PAGE_PERMISSIONS}
        self.assertNotIn("guest:page:games", keys)

    def test_recommend_page_collects_four_subpages(self):
        """「下载」页把歌曲 / 书籍 / 网页 / 站内资源四个子页并进一个页面，首页只留一个入口。"""
        home = (app.STATIC_DIR / "site" / "site.html").read_text(encoding="utf-8")
        self.assertIn('href="/downloads?tab=books"', home)
        self.assertIn('id="downloadsEntry"', home)
        self.assertIn('id="downloadsMobilePending"', home)
        self.assertIn("下载", home)
        for gone in ('href="/music"', 'href="/books"', 'href="/recommendations"'):
            self.assertNotIn(gone, home)
        self.assertNotIn("游戏", home)

        page = (app.STATIC_DIR / "downloads.html").read_text(encoding="utf-8")
        for key in ("music", "books", "web", "resource"):
            self.assertIn('data-tab="%s"' % key, page)
            self.assertIn('data-panel="%s"' % key, page)
        # 四个子页面一开始就全部加载好，切换只翻转显隐
        for src in (
            "/music?embed=1",
            "/books?embed=1",
            "/recommendations?embed=1&view=web",
            "/recommendations?embed=1&view=resource",
        ):
            self.assertIn(src, page)
        self.assertIn('id="dlAction"', page)

        self.assertEqual(app.GUEST_PAGE_RULES.get("/downloads"), "guest:page:downloads")
        labels = {item["key"]: item["label"] for item in app.GUEST_PAGE_PERMISSIONS}
        self.assertEqual(labels["guest:page:downloads"], "下载")
        for name in ("music.html", "books.html", "recommendations.html"):
            text = (app.STATIC_DIR / name).read_text(encoding="utf-8")
            self.assertIn("/static/site/embed.css", text)
            self.assertIn("/static/site/embed.js", text)

    def test_legacy_subpages_redirect_into_recommend_page(self):
        """歌曲 / 书籍的独立地址只剩 iframe 落点这一个用途，直接打开就送回下载页。"""
        to_urls = app.legacy_subpage_redirect
        self.assertEqual(to_urls("/books", {}), "/downloads?tab=books")
        self.assertEqual(to_urls("/music", {}), "/downloads?tab=music")
        # 侧栏更新日志带过来的 focus 定位参数要一起带走
        self.assertEqual(
            to_urls("/books", {"focus": ["3"]}), "/downloads?tab=books&focus=3"
        )
        # iframe 内嵌（?embed=1）照常出页面，不能跳走
        for path in ("/books", "/music"):
            self.assertEqual(to_urls(path, {"embed": ["1"]}), "")
        # 其它地址一概不管
        for path in ("/downloads", "/recommendations", "/", "/inventory"):
            self.assertEqual(to_urls(path, {}), "")

    def test_recommend_module_has_no_report_entry(self):
        """举报入口从推荐模块整体退场，只保留单条内容卡片上的举报。"""
        for name in ("books.html", "music.html", "recommendations.html"):
            text = (app.STATIC_DIR / name).read_text(encoding="utf-8")
            self.assertNotIn('href="/reporting"', text)
        embed = (app.STATIC_DIR / "site" / "embed.css").read_text(encoding="utf-8")
        self.assertNotIn('a[href="/reporting"]', embed)

    def test_messages_permission_label_is_renamed(self):
        labels = {item["key"]: item["label"] for item in app.GUEST_PAGE_PERMISSIONS}
        self.assertEqual(labels["guest:page:messages"], "留言")

    def test_module_permission_labels_match_home_entries(self):
        labels = {item["key"]: item["label"] for item in app.GUEST_PAGE_PERMISSIONS}
        self.assertEqual(labels["guest:page:moments"], "动态")
        self.assertEqual(labels["guest:page:recommendations"], "内容")

        groups = {group["key"]: group["label"] for group in app.PERMISSION_GROUPS}
        self.assertEqual(groups["bookmarks"], "书签")
        self.assertEqual(groups["notes"], "笔记")


class IpRegionTests(unittest.TestCase):
    class FakeResponse:
        def __init__(self, payload):
            self.payload = payload

        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc, tb):
            return False

        def read(self):
            return json.dumps(self.payload, ensure_ascii=False).encode("utf-8")

    def test_overseas_ip_falls_back_to_country(self):
        response = self.FakeResponse(
            {
                "success": True,
                "country": "美国",
                "region": "加利福尼亚州",
            }
        )
        with patch.object(app, "urlopen", return_value=response):
            self.assertEqual(app.ipwhois_ip_region("8.8.8.8"), "美国")

    def test_china_ip_falls_back_to_province(self):
        response = self.FakeResponse(
            {
                "success": True,
                "country": "中国",
                "region": "广东省",
            }
        )
        with patch.object(app, "urlopen", return_value=response):
            self.assertEqual(app.ipwhois_ip_region("1.2.3.4"), "广东")


class MessageAttachmentTests(unittest.TestCase):
    def setUp(self):
        self.handler = object.__new__(app.InventoryHandler)

    def test_jpeg_content_with_png_name_is_normalized(self):
        raw = b"\xff\xd8\xff\xe0" + b"\x00" * 24
        payload = {
            "files": [
                {
                    "name": "camera.png",
                    "data_base64": base64.b64encode(raw).decode("ascii"),
                }
            ]
        }

        prepared, error = self.handler.message_attachments(payload)

        self.assertEqual(error, "")
        self.assertEqual(len(prepared), 1)
        display_name, content, mime_type, stored_name, purpose = prepared[0]
        self.assertEqual(display_name, "camera.png")
        self.assertEqual(content, raw)
        self.assertEqual(mime_type, "image/jpeg")
        self.assertEqual(stored_name, "camera.jpg")
        self.assertEqual(purpose, "image")

    def test_invalid_image_content_is_rejected(self):
        payload = {
            "files": [
                {
                    "name": "fake.png",
                    "data_base64": base64.b64encode(b"not an image").decode("ascii"),
                }
            ]
        }

        prepared, error = self.handler.message_attachments(payload)

        self.assertIsNone(prepared)
        self.assertIn("图片内容无法识别", error)

    def test_workbench_file_formats_are_allowed_as_private_attachments(self):
        self.assertTrue(app.WORKBENCH_EXTENSIONS <= app.MESSAGE_FILE_EXTENSIONS)
        payload = {
            "files": [
                {
                    "name": "firmware.bin",
                    "kind": "attachment",
                    "data_base64": base64.b64encode(b"\x00\x01firmware").decode(
                        "ascii"
                    ),
                }
            ]
        }

        prepared, error = self.handler.message_attachments(payload)

        self.assertEqual(error, "")
        self.assertEqual(prepared[0][0], "firmware.bin")
        self.assertEqual(prepared[0][4], "attachment")

    def test_image_extension_sent_as_attachment_stays_private(self):
        payload = {
            "files": [
                {
                    "name": "package.png",
                    "kind": "attachment",
                    "data_base64": base64.b64encode(b"private payload").decode(
                        "ascii"
                    ),
                }
            ]
        }

        prepared, error = self.handler.message_attachments(payload)

        self.assertEqual(error, "")
        self.assertEqual(prepared[0][4], "attachment")

    def test_wav_and_common_media_formats_are_allowed_as_attachments(self):
        for extension in (".wav", ".mp3", ".flac", ".mp4", ".mkv", ".docx", ".pptx"):
            self.assertIn(extension, app.MESSAGE_FILE_EXTENSIONS)
        payload = {
            "files": [
                {
                    "name": "recording.wav",
                    "kind": "attachment",
                    "data_base64": base64.b64encode(b"RIFF\x00\x00\x00\x00WAVE").decode(
                        "ascii"
                    ),
                }
            ]
        }

        prepared, error = self.handler.message_attachments(payload)

        self.assertEqual(error, "")
        self.assertEqual(prepared[0][0], "recording.wav")
        self.assertEqual(prepared[0][4], "attachment")

    def test_upload_limits_expose_backend_extension_whitelist(self):
        responses = []
        self.handler.send_json = lambda status, payload: responses.append(
            (status, payload)
        )

        self.handler.api_site_upload_limits()

        allowed = responses[-1][1]["allowed_extensions"]["message_file"]
        self.assertIn(".wav", allowed)
        self.assertIn(".docx", allowed)
        self.assertIn(".mp4", allowed)
        self.assertEqual(set(allowed), app.MESSAGE_FILE_EXTENSIONS)

    def test_message_uploader_uses_expanded_audio_capable_picker(self):
        script = (app.STATIC_DIR / "messages.js").read_text(encoding="utf-8")
        html = (app.STATIC_DIR / "messages.html").read_text(encoding="utf-8")
        self.assertIn('".wav"', script)
        self.assertIn('allowed("message_file")', script)
        self.assertIn("audio/*", html)


class MessageAttachmentVisibilityTests(unittest.TestCase):
    def setUp(self):
        self._temp = tempfile.TemporaryDirectory()
        self._db_patch = patch.object(
            app, "DB_PATH", Path(self._temp.name) / "inventory.db"
        )
        self._db_patch.start()
        app.init_db()
        stamp = app.now_text()
        self.owner_id = app.execute(
            """INSERT INTO users
                   (username, nickname, password_hash, status, role,
                    created_at, updated_at)
               VALUES (?, ?, 'hash', 'approved', 'member', ?, ?)""",
            ("uploader", "上传者", stamp, stamp),
        )
        self.other_id = app.execute(
            """INSERT INTO users
                   (username, nickname, password_hash, status, role,
                    created_at, updated_at)
               VALUES (?, ?, 'hash', 'approved', 'member', ?, ?)""",
            ("other", "其他人", stamp, stamp),
        )
        self.message_id = app.execute(
            """INSERT INTO site_messages
                   (nickname, content, user_id, status, created_at)
               VALUES ('上传者', '带文件和配图', ?, 'approved', ?)""",
            (self.owner_id, stamp),
        )
        self.attachment_id = app.execute(
            """INSERT INTO site_message_files
                   (message_id, file_name, file_path, file_size, mime_type,
                    purpose, status, uploaded_by, created_at)
               VALUES (?, 'archive.zip', 'site_message_files/archive.zip',
                       128, 'application/zip', 'attachment', 'approved', ?, ?)""",
            (self.message_id, self.owner_id, stamp),
        )
        self.image_id = app.execute(
            """INSERT INTO site_message_files
                   (message_id, file_name, file_path, file_size, mime_type,
                    purpose, status, uploaded_by, created_at)
               VALUES (?, 'photo.png', 'site_message_files/photo.png',
                       256, 'image/png', 'image', 'approved', ?, ?)""",
            (self.message_id, self.owner_id, stamp),
        )

    def tearDown(self):
        self._db_patch.stop()
        self._temp.cleanup()

    def handler(self, user_id=None, admin=False):
        handler = object.__new__(app.InventoryHandler)
        identity = (
            None
            if user_id is None
            else {"kind": "member", "user_id": user_id, "username": "member"}
        )
        handler.session_identity = lambda: identity
        handler.is_admin = lambda: admin
        handler.responses = []
        handler.send_json = lambda status, payload: handler.responses.append(
            (status, payload)
        )
        handler.file_responses = []
        handler.send_data_file = (
            lambda *args, **kwargs: handler.file_responses.append((args, kwargs))
        )
        return handler

    def test_public_users_receive_published_attachments_without_download(self):
        uploader_files = self.handler(self.owner_id).site_message_files_map(
            [self.message_id]
        )[self.message_id]
        other_files = self.handler(self.other_id).site_message_files_map(
            [self.message_id]
        )[self.message_id]
        guest_files = self.handler().site_message_files_map([self.message_id])[
            self.message_id
        ]
        admin_files = self.handler(admin=True).site_message_files_map(
            [self.message_id]
        )[self.message_id]

        self.assertEqual({item["purpose"] for item in uploader_files}, {"attachment", "image"})
        self.assertEqual({item["purpose"] for item in other_files}, {"attachment", "image"})
        self.assertEqual({item["purpose"] for item in guest_files}, {"attachment", "image"})
        self.assertEqual({item["purpose"] for item in admin_files}, {"attachment", "image"})
        for files in (other_files, guest_files):
            attachment = next(
                item for item in files if item["purpose"] == "attachment"
            )
            self.assertFalse(attachment["can_save"])
            self.assertTrue(attachment["download_restricted"])
            self.assertEqual(attachment["url"], "")
        for files in (uploader_files, admin_files):
            attachment = next(
                item for item in files if item["purpose"] == "attachment"
            )
            self.assertTrue(attachment["can_save"])
            self.assertFalse(attachment["download_restricted"])

    def test_private_attachment_download_is_limited_to_uploader_and_admin(self):
        path = f"/api/site/message-files/{self.attachment_id}"
        for handler in (
            self.handler(self.other_id),
            self.handler(),
        ):
            handler.api_site_message_file(path)
            self.assertEqual(handler.responses[-1][0], 403)
            self.assertFalse(handler.file_responses)

        admin = self.handler(admin=True)
        admin.api_site_message_file(path)
        self.assertEqual(admin.responses, [])
        self.assertEqual(admin.file_responses[0][1]["download_name"], "archive.zip")
        self.assertTrue(admin.file_responses[0][1]["allow_range"])

        uploader = self.handler(self.owner_id)
        uploader.api_site_message_file(path)
        self.assertEqual(uploader.responses, [])
        self.assertEqual(
            uploader.file_responses[0][1]["download_name"], "archive.zip"
        )

    def test_public_image_download_remains_available(self):
        guest = self.handler()
        guest.api_site_message_file(
            f"/api/site/message-files/{self.image_id}"
        )
        self.assertEqual(guest.responses, [])
        self.assertNotIn("download_name", guest.file_responses[0][1])
        self.assertTrue(guest.file_responses[0][1]["allow_range"])

    @patch.object(app, "rate_allow", return_value=True)
    @patch.object(app, "notify_async", return_value=False)
    def test_message_create_persists_attachment_and_image_purpose(
        self, _notify, _rate
    ):
        handler = self.handler(self.owner_id)
        handler.session_identity = lambda: {
            "kind": "member",
            "user_id": self.owner_id,
            "username": "uploader",
            "nickname": "上传者",
        }
        handler.client_ip = lambda: "127.0.0.1"
        handler.message_daily_used = lambda _user_id: 0
        handler.message_limit_for_user = lambda _user_id: 9
        handler.log_activity = lambda *args, **kwargs: None
        counter = {"value": 0}

        def save(raw, name, folder, max_bytes):
            counter["value"] += 1
            return f"{folder}/{counter['value']}_{name}"

        handler.save_data_file = save
        png = base64.b64decode(
            "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/p9sAAAAASUVORK5CYII="
        )
        handler.api_site_message_create(
            {
                "content": "混合上传",
                "files": [
                    {
                        "name": "firmware.bin",
                        "kind": "attachment",
                        "data_base64": base64.b64encode(b"\x00\x01").decode("ascii"),
                    },
                    {
                        "name": "tiny.png",
                        "kind": "image",
                        "data_base64": base64.b64encode(png).decode("ascii"),
                    },
                ],
            }
        )
        self.assertEqual(handler.responses[-1][0], 200)
        rows = app.query(
            """SELECT f.purpose
               FROM site_message_files f
               JOIN site_messages m ON m.id = f.message_id
               WHERE m.content = '混合上传'
               ORDER BY f.id"""
        )
        self.assertEqual([row["purpose"] for row in rows], ["attachment", "image"])


class ContentShareTests(unittest.TestCase):
    def setUp(self):
        self._temp = tempfile.TemporaryDirectory()
        self._db_patch = patch.object(
            app, "DB_PATH", Path(self._temp.name) / "inventory.db"
        )
        self._db_patch.start()
        app.RATE_LIMITS.clear()
        app.init_db()
        stamp = app.now_text()
        self.member_id = app.execute(
            """INSERT INTO users
                   (username, nickname, password_hash, status, role,
                    created_at, updated_at)
               VALUES (?, ?, ?, 'approved', 'member', ?, ?)""",
            ("reader1", "读者", "hash", stamp, stamp),
        )
        self.note_id = app.execute(
            """INSERT INTO learning_notes (title, content, created_at, updated_at)
               VALUES (?, ?, ?, ?)""",
            ("电源笔记", "# 标题\n\n正文内容", stamp, stamp),
        )
        self.book_id = app.execute(
            """INSERT INTO books
                   (title, author, format, file_path, sort_order, created_at, updated_at)
               VALUES (?, ?, 'txt', ?, 0, ?, ?)""",
            ("测试书", "作者", "book_files/test.txt", stamp, stamp),
        )
        self.music_id = app.execute(
            """INSERT INTO site_music
                   (title, artist, source_type, source_id, sort_order, created_at)
               VALUES (?, ?, 'url', ?, 0, ?)""",
            ("测试歌", "歌手", "https://example.com/a.mp3", stamp),
        )

    def tearDown(self):
        self._db_patch.stop()
        self._temp.cleanup()

    def make_handler(self, user_id, kind="owner", username="owner"):
        handler = object.__new__(app.InventoryHandler)
        handler.session_identity = lambda: {
            "kind": kind,
            "user_id": user_id,
            "username": username,
            "nickname": username,
        }
        handler.is_admin = lambda: kind in ("owner", "admin")
        handler.client_ip = lambda: "127.0.0.1"
        responses = []
        handler.send_json = lambda status, payload: responses.append(
            (status, payload)
        )
        handler.log_activity = lambda *args, **kwargs: None
        return handler, responses

    def test_share_content_rejects_non_admin(self):
        handler, responses = self.make_handler(
            self.member_id, kind="member", username="reader1"
        )
        handler.api_admin_share_content(
            {"target": "moment", "resource_type": "note", "resource_id": self.note_id}
        )
        self.assertIn("error", responses[-1][1])
        self.assertEqual(
            app.query_one("SELECT COUNT(*) AS n FROM moment_shares")["n"], 0
        )

    def test_share_note_to_moment_creates_card(self):
        handler, responses = self.make_handler(0)
        handler.api_admin_share_content(
            {
                "target": "moment",
                "resource_type": "note",
                "resource_id": self.note_id,
                "content": "分享一篇笔记",
            }
        )
        moment_id = responses[-1][1]["moment_id"]
        self.assertTrue(moment_id > 0)
        share_row = app.query_one(
            "SELECT resource_type, resource_id FROM moment_shares WHERE moment_id = ?",
            (moment_id,),
        )
        self.assertEqual(share_row["resource_type"], "note")
        self.assertEqual(int(share_row["resource_id"]), self.note_id)

        moments = query_handler_moments(
            self.make_handler(self.member_id, kind="member", username="reader1")[0]
        )
        card = [item for item in moments if int(item["id"]) == moment_id][0]["share"]
        self.assertTrue(card["available"])
        self.assertEqual(card["title"], "电源笔记")
        self.assertEqual(card["url"], f"/notes/read?id={self.note_id}")

        notifications = app.query(
            "SELECT user_id FROM user_notifications WHERE kind = 'moment_new'"
        )
        self.assertEqual([int(row["user_id"]) for row in notifications], [self.member_id])

    def test_share_music_to_recommendation(self):
        handler, responses = self.make_handler(0)
        handler.api_admin_share_content(
            {
                "target": "recommendation",
                "resource_type": "music",
                "resource_id": self.music_id,
            }
        )
        recommendation_id = responses[-1][1]["recommendation_id"]
        row = app.query_one(
            "SELECT kind, title, resource_type, resource_id FROM recommendations WHERE id = ?",
            (recommendation_id,),
        )
        self.assertEqual(row["kind"], "resource")
        self.assertEqual(row["resource_type"], "music")
        self.assertEqual(int(row["resource_id"]), self.music_id)
        self.assertEqual(row["title"], "测试歌")

    def test_shared_note_requires_share(self):
        member_handler, member_responses = self.make_handler(
            self.member_id, kind="member", username="reader1"
        )
        try:
            member_handler.api_shared_note(self.note_id)
        except Exception as exc:  # pragma: no cover - api_error 不会抛异常
            self.fail(f"不应该抛异常：{exc}")
        self.assertIn("error", member_responses[-1][1])

        admin_handler, admin_responses = self.make_handler(0)
        admin_handler.api_admin_share_content(
            {"target": "moment", "resource_type": "note", "resource_id": self.note_id}
        )
        member_handler.api_shared_note(self.note_id)
        self.assertEqual(member_responses[-1][1]["title"], "电源笔记")

    def test_shared_book_resource_offers_download_not_reader(self):
        """书籍阅读器已整体下线：站内分享的电子书卡片指向下载，而不是阅读页。"""
        self.assertFalse((app.STATIC_DIR / "reader.html").exists())
        handler, responses = self.make_handler(0)
        handler.api_admin_share_content(
            {
                "target": "recommendation",
                "resource_type": "book",
                "resource_id": self.book_id,
            }
        )
        self.assertEqual(responses[-1][0], 200)
        handler.api_recommendations({})
        items = responses[-1][1]["items"]
        card = [item for item in items if item["kind"] == "resource"][0]
        self.assertEqual(
            card["resource"]["page_url"], f"/api/books/{self.book_id}/download"
        )

    def test_deleted_resource_marks_card_missing(self):
        handler, responses = self.make_handler(0)
        handler.api_admin_share_content(
            {
                "target": "moment",
                "resource_type": "note",
                "resource_id": self.note_id,
            }
        )
        moment_id = responses[-1][1]["moment_id"]
        app.execute("DELETE FROM learning_notes WHERE id = ?", (self.note_id,))
        moments = query_handler_moments(
            self.make_handler(self.member_id, kind="member", username="reader1")[0]
        )
        card = [item for item in moments if int(item["id"]) == moment_id][0]["share"]
        self.assertFalse(card["available"])


def query_handler_moments(handler):
    responses = []
    original = handler.send_json
    handler.send_json = lambda status, payload: responses.append((status, payload))
    try:
        handler.api_moments({})
    finally:
        handler.send_json = original
    return responses[-1][1]


class SiteFilesTests(unittest.TestCase):
    """「下载 → 文件」：只列公开的工作台文件，游客能看列表、下载要登录。"""

    def setUp(self):
        self._temp = tempfile.TemporaryDirectory()
        self._db_patch = patch.object(
            app, "DB_PATH", Path(self._temp.name) / "inventory.db"
        )
        self._db_patch.start()
        app.RATE_LIMITS.clear()
        app.init_db()
        stamp = app.now_text()
        self.public_id = app.execute(
            """INSERT INTO workbench_assets
                   (category, title, file_path, original_name, mime_type, size_bytes,
                    sha256, is_public, created_at, updated_at)
               VALUES ('other', '工具安装包', 'workbench/other/tool.apk', 'tool.apk',
                       'application/octet-stream', 1024, 'x', 1, ?, ?)""",
            (stamp, stamp),
        )
        self.private_id = app.execute(
            """INSERT INTO workbench_assets
                   (category, title, file_path, original_name, mime_type, size_bytes,
                    sha256, is_public, created_at, updated_at)
               VALUES ('firmware', '内部固件', 'workbench/firmware/fw.hex', 'fw.hex',
                       'text/plain', 512, 'y', 0, ?, ?)""",
            (stamp, stamp),
        )

    def tearDown(self):
        self._db_patch.stop()
        self._temp.cleanup()

    def make_handler(self, identity):
        handler = object.__new__(app.InventoryHandler)
        handler.session_identity = lambda: identity
        responses = []
        handler.send_json = lambda status, payload: responses.append((status, payload))
        handler.log_activity = lambda *args, **kwargs: None
        return handler, responses

    def test_workbench_accepts_apk_and_exe(self):
        self.assertIn(".apk", app.WORKBENCH_EXTENSIONS)
        self.assertIn(".exe", app.WORKBENCH_EXTENSIONS)
        self.assertEqual(
            app.InventoryHandler.workbench_category_for_name("setup.exe"), "other"
        )
        self.assertEqual(
            app.InventoryHandler.workbench_category_for_name("app.apk"), "other"
        )

    def test_files_page_is_a_guest_page(self):
        self.assertIn("guest:page:files", app.GUEST_PAGE_PERMISSION_KEYS)
        labels = {item["key"]: item["label"] for item in app.GUEST_PAGE_PERMISSIONS}
        self.assertEqual(labels["guest:page:files"], "文件")
        self.assertEqual(app.GUEST_PAGE_RULES.get("/files"), "guest:page:files")
        self.assertEqual(
            app.guest_page_permission_for_path("/api/site/files"), "guest:page:files"
        )
        self.assertEqual(
            app.guest_page_permission_for_path("/api/site/files/3/download"),
            "guest:page:files",
        )

    def test_files_tab_sits_between_books_and_web(self):
        page = (app.STATIC_DIR / "downloads.html").read_text(encoding="utf-8")
        self.assertIn('data-tab="files"', page)
        self.assertIn('data-panel="files"', page)
        self.assertIn("/files?embed=1", page)
        self.assertLess(
            page.index('data-tab="books"'), page.index('data-tab="files"')
        )
        self.assertLess(page.index('data-tab="files"'), page.index('data-tab="web"'))
        # 深链接 ?tab=files 要能切过去，不能悄悄落回第一个标签
        script = (app.STATIC_DIR / "downloads.js").read_text(encoding="utf-8")
        self.assertIn('key === "files"', script)

    def test_files_page_has_upload_entry(self):
        page = (app.STATIC_DIR / "files.html").read_text(encoding="utf-8")
        self.assertIn('id="fileUploadBtn"', page)
        self.assertIn('id="uploadModal"', page)
        # 其它子页都没有搜索框，这一页也不该多一个
        self.assertNotIn('type="search"', page)
        script = (app.STATIC_DIR / "files.js").read_text(encoding="utf-8")
        self.assertIn("ErrorRecommendTab", script)
        self.assertIn("is_public: true", script)
        self.assertIn("ErrorShare.open", script)

    def test_files_page_only_renders_share_for_admins(self):
        script = (app.STATIC_DIR / "files.js").read_text(encoding="utf-8")
        self.assertIn(
            "state.canShare = Boolean(status.owner || status.admin)", script
        )
        self.assertIn("var shareAction = state.canShare", script)
        self.assertIn("if (!state.canShare) return;", script)

    def test_public_asset_can_be_shared(self):
        handler, responses = self.make_handler(
            {"kind": "owner", "user_id": 0, "username": "owner", "nickname": "站长"}
        )
        handler.api_admin_share_content(
            {
                "target": "recommendation",
                "resource_type": "workbench_asset",
                "resource_id": self.public_id,
            }
        )
        self.assertEqual(responses[-1][0], 200)
        row = app.query_one(
            "SELECT kind, resource_type FROM recommendations WHERE id = ?",
            (responses[-1][1]["recommendation_id"],),
        )
        self.assertEqual(row["kind"], "resource")
        self.assertEqual(row["resource_type"], "workbench_asset")
        info = app.shared_resource_info("workbench_asset", self.public_id)
        self.assertEqual(info["label"], "文件")
        self.assertTrue(info["available"])

    def test_member_cannot_share_public_file(self):
        handler, responses = self.make_handler(
            {"kind": "member", "user_id": 7, "username": "reader", "nickname": "读者"}
        )
        handler.api_admin_share_content(
            {
                "target": "moment",
                "resource_type": "workbench_asset",
                "resource_id": self.public_id,
            }
        )
        self.assertEqual(responses[-1][0], 403)
        self.assertEqual(
            app.query_one("SELECT COUNT(*) AS n FROM moment_shares")["n"], 0
        )

    def test_member_cannot_create_share_link_for_public_file(self):
        handler, responses = self.make_handler(
            {"kind": "member", "user_id": 7, "username": "reader", "nickname": "读者"}
        )
        handler.api_admin_share_link_create(
            {
                "resource_type": "workbench_asset",
                "resource_id": self.public_id,
                "expires_hours": 24,
            }
        )
        self.assertEqual(responses[-1][0], 403)
        self.assertEqual(
            app.query_one("SELECT COUNT(*) AS n FROM share_links")["n"], 0
        )

    def test_private_asset_share_is_rejected(self):
        handler, responses = self.make_handler(
            {"kind": "owner", "user_id": 0, "username": "owner", "nickname": "站长"}
        )
        handler.api_admin_share_content(
            {
                "target": "moment",
                "resource_type": "workbench_asset",
                "resource_id": self.private_id,
            }
        )
        self.assertEqual(responses[-1][0], 400)
        self.assertIn("公开到下载页", responses[-1][1]["error"])

    def test_public_file_list_hides_private_files(self):
        handler, responses = self.make_handler(None)
        handler.api_site_files()
        status, items = responses[-1]
        self.assertEqual(status, 200)
        self.assertEqual([item["id"] for item in items], [self.public_id])
        self.assertTrue(items[0]["requires_login"])
        self.assertEqual(items[0]["extension"], ".apk")
        # 公开页只下发必要字段，内部路径 / 备注 / 关联对象不能漏出去
        for leaked in ("file_path", "notes", "project_name", "sha256"):
            self.assertNotIn(leaked, items[0])

    def test_guest_cannot_download_public_file(self):
        handler, responses = self.make_handler(None)
        handler.api_site_file_download(f"/api/site/files/{self.public_id}/download")
        self.assertEqual(responses[-1][0], 401)
        self.assertIn("请登录后操作", responses[-1][1]["error"])

    def test_private_file_download_is_not_found(self):
        handler, responses = self.make_handler(
            {"kind": "member", "user_id": 7, "username": "reader", "nickname": "读者"}
        )
        handler.api_site_file_download(f"/api/site/files/{self.private_id}/download")
        self.assertEqual(responses[-1][0], 404)


class SidebarUserCardLimitTests(unittest.TestCase):
    """左下「注册账户」卡片最多 9 行，超出的账号不再下发。"""

    def setUp(self):
        self._temp = tempfile.TemporaryDirectory()
        self._db_patch = patch.object(
            app, "DB_PATH", Path(self._temp.name) / "inventory.db"
        )
        self._db_patch.start()
        app.RATE_LIMITS.clear()
        app.init_db()
        stamp = app.now_text()
        for index in range(12):
            app.execute(
                """INSERT INTO users
                       (username, nickname, password_hash, status, role,
                        created_at, updated_at)
                   VALUES (?, ?, 'hash', 'approved', 'member', ?, ?)""",
                (f"user{index:02d}", f"用户{index:02d}", stamp, stamp),
            )

    def tearDown(self):
        self._db_patch.stop()
        self._temp.cleanup()

    def test_card_shows_at_most_nine_users(self):
        self.assertEqual(app.SIDEBAR_USER_CARD_LIMIT, 9)
        users = app.sidebar_users(masked=True)
        self.assertEqual(len(users["items"]), 9)
        # 前端还有一道自己的上限，两处必须一致，否则接口给了 9 行、页面只画 5 行
        script = (app.STATIC_DIR / "site" / "sidebar.js").read_text(encoding="utf-8")
        self.assertIn("var USER_LIMIT = 9;", script)


class InteractionTests(unittest.TestCase):
    def setUp(self):
        self._temp = tempfile.TemporaryDirectory()
        self._db_patch = patch.object(
            app, "DB_PATH", Path(self._temp.name) / "inventory.db"
        )
        self._db_patch.start()
        app.RATE_LIMITS.clear()
        app.init_db()
        stamp = app.now_text()
        self.author_id = app.execute(
            """INSERT INTO users
                   (username, nickname, password_hash, status, role,
                    created_at, updated_at)
               VALUES (?, ?, ?, 'approved', 'member', ?, ?)""",
            ("author1", "作者甲", "hash", stamp, stamp),
        )
        self.other_id = app.execute(
            """INSERT INTO users
                   (username, nickname, password_hash, status, role,
                    created_at, updated_at)
               VALUES (?, ?, ?, 'approved', 'member', ?, ?)""",
            ("other1", "作者乙", "hash", stamp, stamp),
        )
        self.message_id = app.execute(
            """INSERT INTO site_messages
                   (nickname, content, user_id, created_at)
               VALUES (?, ?, ?, ?)""",
            ("作者甲", "测试留言", self.author_id, stamp),
        )

    def tearDown(self):
        self._db_patch.stop()
        self._temp.cleanup()

    def make_handler(self, user_id, kind="member", username="author1"):
        handler = object.__new__(app.InventoryHandler)
        handler.headers = {"User-Agent": "test", "Host": "example.test"}
        handler.session_identity = lambda: {
            "kind": kind,
            "user_id": user_id,
            "username": username,
            "nickname": username,
        }
        handler.is_admin = lambda: kind in ("owner", "admin")
        handler.client_ip = lambda: "127.0.0.1"
        responses = []
        handler.send_json = lambda status, payload: responses.append(
            (status, payload)
        )
        handler.log_activity = lambda *args, **kwargs: None
        return handler, responses

    def test_like_toggle_counts_and_notifies_author(self):
        handler, responses = self.make_handler(self.other_id, username="other1")
        handler.api_site_like_toggle(
            {"target_type": "message", "target_id": self.message_id}
        )
        self.assertEqual(responses[-1][1], {"liked": True, "count": 1})
        notifications = app.query(
            "SELECT kind, module FROM user_notifications WHERE user_id = ?",
            (self.author_id,),
        )
        self.assertEqual(len(notifications), 1)
        self.assertEqual(notifications[0]["kind"], "message_like")
        self.assertEqual(notifications[0]["module"], "messages")

        handler.api_site_like_toggle(
            {"target_type": "message", "target_id": self.message_id}
        )
        self.assertEqual(responses[-1][1], {"liked": False, "count": 0})
        self.assertEqual(
            app.query_one(
                "SELECT COUNT(*) AS n FROM content_likes WHERE target_id = ?",
                (self.message_id,),
            )["n"],
            0,
        )

    def test_self_like_does_not_notify(self):
        handler, responses = self.make_handler(self.author_id, username="author1")
        handler.api_site_like_toggle(
            {"target_type": "message", "target_id": self.message_id}
        )
        self.assertTrue(responses[-1][1]["liked"])
        self.assertEqual(
            app.query_one(
                "SELECT COUNT(*) AS n FROM user_notifications WHERE user_id = ?",
                (self.author_id,),
            )["n"],
            0,
        )

    def test_moment_tags_are_removed_from_user_posts_but_kept_for_logs(self):
        handler = object.__new__(app.InventoryHandler)
        content, tags = handler.moment_payload(
            {"content": "普通动态", "tags": "自定义,测试"}
        )
        self.assertEqual(content, "普通动态")
        self.assertIsNone(tags)
        long_content, tags = handler.moment_payload(
            {"content": "长" * 5000}
        )
        self.assertEqual(len(long_content), 5000)
        self.assertIsNone(tags)
        content, tags = handler.moment_payload(
            {"content": "日志正文"},
            {"content": "旧日志", "kind": "log", "tags": "更新日志"},
        )
        self.assertEqual(content, "日志正文")
        self.assertEqual(tags, "更新日志")

    def test_message_and_moment_editors_hide_helper_copy_and_tags(self):
        messages_html = (app.STATIC_DIR / "messages.html").read_text(
            encoding="utf-8"
        )
        moments_html = (app.STATIC_DIR / "moments.html").read_text(
            encoding="utf-8"
        )
        moments_js = (app.STATIC_DIR / "moments.js").read_text(
            encoding="utf-8"
        )
        self.assertIn('id="messageUploadHint" hidden', messages_html)
        self.assertIn('id="attachHint" hidden', messages_html)
        self.assertNotIn(
            'placeholder="想说的话，也可以直接把截图粘贴进来…"',
            messages_html,
        )
        self.assertIn('aria-label="留言内容"', messages_html)
        self.assertNotIn("momentTags", moments_html + moments_js)
        self.assertNotIn("mo-tag-input", moments_html + moments_js)
        self.assertNotIn(
            'placeholder="今天在折腾什么？记录一句，或者直接粘贴截图…"',
            moments_html,
        )
        self.assertIn('aria-label="动态内容"', moments_html)

    def test_composers_use_compact_bilibili_style_toolbar_and_visibility_toggles(self):
        moments_html = (app.STATIC_DIR / "moments.html").read_text(
            encoding="utf-8"
        )
        messages_html = (app.STATIC_DIR / "messages.html").read_text(
            encoding="utf-8"
        )
        moments_js = (app.STATIC_DIR / "moments.js").read_text(
            encoding="utf-8"
        )
        messages_js = (app.STATIC_DIR / "messages.js").read_text(
            encoding="utf-8"
        )
        moments_css = (app.STATIC_DIR / "moments.css").read_text(
            encoding="utf-8"
        )
        messages_css = (app.STATIC_DIR / "messages.css").read_text(
            encoding="utf-8"
        )
        for html in (moments_html, messages_html):
            self.assertIn('placeholder="键道万古如长夜，键来！"', html)
            self.assertIn("hidden>0</span>", html)
        self.assertNotIn('maxlength="2000"', moments_html)
        for html in (moments_html, messages_html):
            self.assertIn('aria-haspopup="listbox"', html)
        self.assertIn('id="momentCharCount"', moments_html)
        self.assertIn('id="messageCharCount"', messages_html)
        self.assertNotIn("momentSettingsPanel", moments_html)
        self.assertNotIn("messageSettingsPanel", messages_html)
        self.assertNotIn("momentDeviceInput", moments_html)
        self.assertNotIn("msgDeviceInput", messages_html)
        self.assertNotIn("messageQuota", messages_html)
        self.assertIn('id="momentShowRegionBtn"', moments_html)
        self.assertIn('id="momentShowDeviceBtn"', moments_html)
        self.assertIn('id="msgShowRegionBtn"', messages_html)
        self.assertIn('id="msgShowDeviceBtn"', messages_html)
        for html in (moments_html, messages_html):
            self.assertIn('data-lucide="map-pin"', html)
            self.assertIn('data-lucide="monitor"', html)
            self.assertNotIn('<i data-lucide="send"></i><span>发布', html)
        self.assertIn("momentContentInput.addEventListener", moments_js)
        self.assertIn("messageContentInput.addEventListener", messages_js)
        self.assertIn("document.activeElement", moments_js)
        self.assertIn("document.activeElement", messages_js)
        self.assertIn("updateMomentSubmitAppearance", moments_js)
        self.assertIn("updateMessageSubmitAppearance", messages_js)
        self.assertIn('"blur", updateMomentCharCount', moments_js)
        self.assertIn('"blur", updateMessageCharCount', messages_js)
        self.assertIn("bindVisibilityToggle", moments_js)
        self.assertIn("bindVisibilityToggle", messages_js)
        self.assertIn(".mo-compose-icon", moments_css)
        self.assertIn(".mg-compose-icon", messages_css)
        self.assertIn('.mo-compose-icon[aria-pressed="true"]', moments_css)
        self.assertIn('.mg-compose-icon[aria-pressed="true"]', messages_css)
        self.assertIn("min-height: 186px", moments_css)
        self.assertIn("min-height: 186px", messages_css)
        self.assertIn("min-height: 132px", moments_css)
        self.assertIn("min-height: 132px", messages_css)
        self.assertIn(".mo-btn.mo-compose-publish", moments_css)
        self.assertIn("margin-left: 0", moments_css)
        self.assertIn("flex: 0 0 68px", moments_css)
        self.assertIn("flex: 0 0 68px", messages_css)
        self.assertIn("background: transparent", moments_css)
        self.assertIn("background: transparent", messages_css)
        self.assertIn("background: var(--mo-surface)", moments_css)
        self.assertIn("background: var(--mg-surface)", messages_css)
        self.assertIn("body .mo-composer #momentContent:focus-visible", moments_css)
        self.assertIn(
            "body #messageComposerPanel #msgContent:focus-visible", messages_css
        )
        self.assertIn("outline: none !important", moments_css)
        self.assertIn("outline: none !important", messages_css)
        self.assertIn("scrollbar-width: none", moments_css)
        self.assertIn("scrollbar-width: none", messages_css)
        self.assertIn(".mo-char-count[hidden]", moments_css)
        self.assertIn(".mg-char-count[hidden]", messages_css)
        self.assertIn(
            ".mo-char-count[hidden] + .mo-compose-publish", moments_css
        )
        self.assertIn(".mg-char-count[hidden] + .mg-send-btn", messages_css)
        self.assertIn(".mo-compose-publish.is-inactive", moments_css)
        self.assertIn(".mg-send-btn.is-inactive", messages_css)
        self.assertIn("flex-basis: 60px", moments_css)
        self.assertIn("flex-basis: 60px", messages_css)
        self.assertIn("min-height: 58px", moments_css)
        self.assertIn("min-height: 58px", messages_css)
        progress_css = (app.STATIC_DIR / "site" / "progress.css").read_text(
            encoding="utf-8"
        )
        self.assertIn("max-width: 100%", progress_css)
        button_effects_css = (
            app.STATIC_DIR / "site" / "button-effects.css"
        ).read_text(encoding="utf-8")
        self.assertIn(":not(.pg-fill)", button_effects_css)

    def test_homepage_intro_copy(self):
        site_html = (app.STATIC_DIR / "site" / "site.html").read_text(
            encoding="utf-8"
        )
        self.assertIn(
            "Error酱是一个持续学习和迭代的平台，参考了很多项目，当然，Error酱也是开源的。",
            site_html,
        )

    def test_message_and_moment_only_keep_like_interaction(self):
        moments_js = (app.STATIC_DIR / "moments.js").read_text(encoding="utf-8")
        moments_css = (app.STATIC_DIR / "moments.css").read_text(
            encoding="utf-8"
        )
        messages_js = (app.STATIC_DIR / "messages.js").read_text(encoding="utf-8")
        messages_css = (app.STATIC_DIR / "messages.css").read_text(
            encoding="utf-8"
        )
        moments_html = (app.STATIC_DIR / "moments.html").read_text(
            encoding="utf-8"
        )
        messages_html = (app.STATIC_DIR / "messages.html").read_text(
            encoding="utf-8"
        )
        self.assertIn("buildLikeControl", messages_js)
        self.assertIn("buildMomentLike", moments_js)
        self.assertNotIn("comment", moments_js.lower())
        self.assertNotIn("reply", messages_js.lower())
        self.assertNotIn(".mo-comment-form", moments_css)
        self.assertNotIn(".mg-reply-form", messages_css)
        self.assertNotIn('data-mo-filter="commented"', moments_html)
        self.assertNotIn('data-mg-filter="replied"', messages_html)
        self.assertIn(".mo-item-social", moments_css)
        self.assertIn(".mg-item-social", messages_css)
        self.assertIn('el("div", "mo-item-social")', moments_js)
        self.assertIn('el("div", "mg-item-social")', messages_js)
        self.assertIn("bottom: calc(100% + 6px)", moments_css)

    def test_moment_time_range_filter_sits_right_of_the_filter_dropdown(self):
        moments_html = (app.STATIC_DIR / "moments.html").read_text(encoding="utf-8")
        moments_js = (app.STATIC_DIR / "moments.js").read_text(encoding="utf-8")
        moments_css = (app.STATIC_DIR / "moments.css").read_text(encoding="utf-8")

        # 时间范围按钮排在「全部动态」筛选按钮右边，和它同一套下拉结构
        self.assertLess(
            moments_html.index('id="momentFilterWrap"'),
            moments_html.index('id="momentRangeWrap"'),
        )
        self.assertIn('id="momentRangeBtn"', moments_html)
        self.assertIn('aria-controls="momentRangeMenu"', moments_html)
        self.assertIn('id="momentRangeLabel">全部时间<', moments_html)
        for value, label in (
            ("3d", "最近三天"),
            ("7d", "最近一周"),
            ("30d", "最近一月"),
            ("90d", "最近三月"),
            ("365d", "最近一年"),
        ):
            self.assertIn('data-mo-range="%s"' % value, moments_html)
            self.assertIn(label, moments_html)

        # 「全部动态」「全部时间」只对管理员显示；展示时间范围保存到服务端，
        # 由后端统一决定普通账户 / 游客能看到哪些动态，管理员自己仍看到全部。
        self.assertIn(
            "if (filterWrap) filterWrap.hidden = !canManageMoments || isLog;",
            moments_js,
        )
        self.assertIn(
            "if (rangeWrap) rangeWrap.hidden = !canManageMoments || isLog;",
            moments_js,
        )
        self.assertIn("function loadMomentDisplayRange", moments_js)
        self.assertIn("function saveMomentRange", moments_js)
        self.assertIn('api("/api/moments/settings"', moments_js)
        self.assertIn('api("/api/moments/display-range"', moments_js)
        self.assertIn('"-仅展示"', moments_js)
        self.assertIn("MOMENT_RANGE_LABELS[currentMomentRange]", moments_js)
        self.assertIn('!canManageMoments && currentMomentRange !== "all"', moments_js)
        self.assertIn('"的动态-"', moments_js)
        self.assertIn("function momentRangeHintText", moments_js)
        self.assertIn('el("div", "mo-range-hint", rangeHint)', moments_js)
        self.assertIn("display_hidden", moments_js)
        self.assertIn("moment_is_time_hidden", (app.BASE_DIR / "app.py").read_text(encoding="utf-8"))
        self.assertNotIn("function momentMatchesRange", moments_js)
        self.assertNotIn("function momentRangeStart", moments_js)
        self.assertNotIn('url.searchParams.set("range"', moments_js)
        self.assertIn("function initMomentRange", moments_js)
        self.assertIn('currentMomentKind !== "log"', moments_js)
        # 第二个下拉右对齐，窄屏不会贴出屏幕
        self.assertIn("#momentRangeWrap .mo-filter-menu", moments_css)

    def test_moment_log_stream_uses_card_background_like_posts(self):
        css = (app.STATIC_DIR / "moments.css").read_text(encoding="utf-8")
        start = css.index(".mo-log-month-group {")
        block = css[start : css.index("}", start) + 1]
        self.assertIn("background: var(--mo-surface);", block)
        self.assertIn("border: 1px solid var(--mo-border);", block)
        self.assertIn("border-radius: var(--radius);", block)
        self.assertIn("box-shadow: var(--mo-shadow);", block)
        self.assertNotIn("无卡片无阴影", css)

    def test_moment_range_footer_hint_has_no_card_background(self):
        css = (app.STATIC_DIR / "moments.css").read_text(encoding="utf-8")
        start = css.index(".mo-range-hint {")
        block = css[start : css.index("}", start) + 1]
        self.assertIn("background: transparent;", block)
        self.assertIn("border: 0;", block)
        self.assertIn("box-shadow: none;", block)
        self.assertNotIn("var(--mo-surface)", block)

    def test_moment_time_range_is_server_side_and_sidebar_keeps_admin_view(self):
        moments_js = (app.STATIC_DIR / "moments.js").read_text(encoding="utf-8")
        sidebar_js = (app.STATIC_DIR / "site" / "sidebar.js").read_text(
            encoding="utf-8"
        )
        source = (app.BASE_DIR / "app.py").read_text(encoding="utf-8")

        # 时间范围不再由前端按 ?range= 局部筛选；右侧更新日志卡也不跟旧筛选联动，
        # 普通账号侧栏与主列表一样按服务端展示时间过滤，管理员侧栏仍看到全部。
        self.assertNotIn("window.ErrorMomentRange", moments_js + sidebar_js)
        self.assertNotIn('"moment-range-change"', moments_js + sidebar_js)
        for removed in ("LOG_RANGE_DAYS", "logRangeStart", "logMatchesRange"):
            self.assertNotIn(removed, sidebar_js)
        self.assertIn(
            "sidebar_activities(include_range_hidden=is_admin)", source
        )
        self.assertIn("def moment_is_time_hidden", source)
        # 卡片固定展示最新 11 条，切范围时不重建、不跳动
        self.assertIn("var LOG_LIMIT = 11;", sidebar_js)
        self.assertIn("items = items.slice(0, LOG_LIMIT);", sidebar_js)
        self.assertIn("最近还没有更新。", sidebar_js)

    def test_moment_dev_log_details_are_open_to_signed_in_users(self):
        script = (app.STATIC_DIR / "moments.js").read_text(encoding="utf-8")
        start = script.index("function buildLogMonthBody")
        end = script.index("function applyLogMonth")
        body = script[start:end]
        # 日志明细给所有登录账号（普通账户 / 管理员）渲染；游客只剩那一行标题
        self.assertIn("if (canInteract) {", body)
        self.assertNotIn("if (canManageMoments) {", body)
        self.assertNotIn("仅管理员可展开日志详情", body)
        self.assertIn("请登录后操作", body)

    def test_moment_kind_switch_shows_text_on_desktop_and_icons_on_mobile(self):
        html = (app.STATIC_DIR / "moments.html").read_text(encoding="utf-8")
        css = (app.STATIC_DIR / "moments.css").read_text(encoding="utf-8")
        script = (app.STATIC_DIR / "moments.js").read_text(encoding="utf-8")

        # PC：栏位按钮是「图标 + 文字」，不再是只靠 data-tip 的纯图标按钮
        self.assertIn('class="mo-kind-label">我的动态<', html)
        self.assertIn('class="mo-kind-label">开发日志<', html)
        self.assertNotIn('class="mo-filter-btn mo-kind-btn mo-tip', html)
        self.assertNotIn('data-tip="我的动态"', html)
        self.assertNotIn('data-tip="开发日志"', html)

        # 移动端：隐藏文字，按钮收回成和筛选按钮同高的方形图标按钮
        mobile_start = css.index("@media (max-width: 640px)")
        mobile_end = css.index("\n}", mobile_start)
        mobile = css[mobile_start:mobile_end]
        self.assertIn(".mo-kind-label {", mobile)
        self.assertIn("display: none;", mobile)
        self.assertIn(".mo-kind-btn {", mobile)
        self.assertIn("width: var(--mo-dock-btn-h);", mobile)

        # 默认栏位由登录状态决定：管理员 / 普通账户「我的动态」，游客「开发日志」
        self.assertIn('setMomentKind("post", { updateUrl: false });', script)
        self.assertIn('setMomentKind("log"', script)
        self.assertIn("explicitMomentKind", script)
        self.assertNotIn('setMomentKind(canManageMoments ? "post" : "log"', script)

    def test_guest_moments_hide_kind_switch_and_my_moments_api(self):
        script = (app.STATIC_DIR / "moments.js").read_text(encoding="utf-8")
        source = (app.BASE_DIR / "app.py").read_text(encoding="utf-8")

        # 游客：整个悬浮操作区不显示，两个栏位按钮的占位一起释放
        self.assertIn("if (dock) dock.hidden = !canInteract;", script)
        self.assertIn("if (kindSwitch) kindSwitch.hidden = !canInteract;", script)
        # 即使地址栏带了 ?kind=post，游客也会被强制拉回开发日志
        self.assertIn('setMomentKind("log", { updateUrl: false });', script)
        # 接口层同步收紧：游客拿到的动态只有 log 行
        self.assertIn("IFNULL(kind, 'post') = 'log'", source)
        # 游客侧栏更新日志只给动作名称，目标名称打码
        self.assertIn("sidebar_activities(masked=True)", source)

    def test_desktop_sidebar_gap_is_compact(self):
        css = (app.STATIC_DIR / "site" / "sidebar.css").read_text(encoding="utf-8")
        self.assertIn("--sb-gap: 6px;", css)
        desktop_start = css.index("@media (min-width: 1280px)")
        desktop_end = css.index("}", css.index(".sb-side {", desktop_start))
        desktop_rule = css[desktop_start:desktop_end]
        self.assertIn("--mg-page-pad: 4px;", desktop_rule)
        self.assertIn("--mo-page-pad: 4px;", desktop_rule)

    def test_message_uploads_split_private_attachments_and_public_images(self):
        messages_html = (app.STATIC_DIR / "messages.html").read_text(
            encoding="utf-8"
        )
        messages_js = (app.STATIC_DIR / "messages.js").read_text(
            encoding="utf-8"
        )
        upload_limits_js = (
            app.STATIC_DIR / "site" / "upload-limits.js"
        ).read_text(encoding="utf-8")
        self.assertIn('id="imageInput"', messages_html)
        self.assertIn('id="pickImageBtn"', messages_html)
        self.assertIn('data-lucide="image-plus"', messages_html)
        self.assertIn(".bin", messages_html)
        self.assertIn(".zip", messages_html)
        self.assertIn("pendingAttachments", messages_js)
        self.assertIn("pendingImages", messages_js)
        self.assertIn('kind: "attachment"', messages_js)
        self.assertIn('kind: "image"', messages_js)
        self.assertIn("500 * 1024 * 1024", messages_js)
        self.assertIn("message_image", upload_limits_js)

    def test_finance_module_uses_finance_name_across_visible_entry_points(self):
        permission_group = next(
            group for group in app.PERMISSION_GROUPS if group["key"] == "aa"
        )
        self.assertEqual(permission_group["label"], "财务")
        self.assertIn("财务", permission_group["items"][0]["label"])
        home = (app.STATIC_DIR / "site" / "site.html").read_text(
            encoding="utf-8"
        )
        page = (app.STATIC_DIR / "finance.html").read_text(encoding="utf-8")
        script = (app.STATIC_DIR / "finance.js").read_text(encoding="utf-8")
        self.assertIn(">财务</span>", home)
        self.assertIn("<title>财务</title>", page)
        self.assertIn('aria-label="财务操作"', page)
        self.assertIn('document.title = "财务"', script)
        self.assertNotIn("计算器", home + page + script)

    def test_message_reply_creation_is_disabled(self):
        """留言只允许独立发布，parent_id 回复提交会被拒绝。"""
        stamp = app.now_text()
        root_id = app.execute(
            """INSERT INTO site_messages
                   (nickname, content, user_id, status, created_at)
               VALUES (?, ?, ?, 'approved', ?)""",
            ("作者甲", "顶层留言", self.author_id, stamp),
        )

        reply_handler, reply_responses = self.make_handler(
            self.other_id, username="other1"
        )
        with patch.object(app, "rate_allow", return_value=True), patch.object(
            app, "notify_async"
        ) as pushed:
            reply_handler.api_site_message_create(
                {"content": "回复顶层留言", "parent_id": root_id}
            )
        self.assertEqual(reply_responses[-1][0], 400)
        self.assertIn("回复功能已关闭", reply_responses[-1][1]["error"])
        pushed.assert_not_called()
        self.assertEqual(
            app.query_one(
                "SELECT COUNT(*) AS n FROM site_messages WHERE parent_id = ?",
                (root_id,),
            )["n"],
            0,
        )

    def test_top_level_message_still_pushes_webhook(self):
        """没有敏感词的顶层留言直接公开，并推送新留言通知。"""
        handler, responses = self.make_handler(self.author_id, username="author1")
        with patch.object(app, "rate_allow", return_value=True), patch.object(
            app, "notify_async"
        ) as pushed:
            handler.api_site_message_create({"content": "新留言"})
        self.assertEqual(responses[-1][0], 200)
        self.assertFalse(responses[-1][1]["pending_review"])
        self.assertEqual(pushed.call_count, 1)
        self.assertEqual(pushed.call_args[0][0], "message")
        self.assertIn("新的留言", pushed.call_args[0][1])
        row = app.query_one(
            "SELECT status FROM site_messages WHERE id = ?",
            (responses[-1][1]["id"],),
        )
        self.assertEqual(row["status"], "approved")

    def test_sensitive_top_level_message_waits_for_review_and_only_pushes_pending(self):
        handler, responses = self.make_handler(self.author_id, username="author1")
        with patch.object(app, "rate_allow", return_value=True), patch.object(
            app, "notify_async"
        ) as pushed, patch.object(app, "maybe_alert_sensitive") as sensitive_alert:
            handler.api_site_message_create({"content": "这里有赌博广告"})
        self.assertEqual(responses[-1][0], 200)
        self.assertTrue(responses[-1][1]["pending_review"])
        message_id = responses[-1][1]["id"]
        self.assertEqual(pushed.call_count, 1)
        self.assertEqual(pushed.call_args[0][0], "attachment")
        self.assertIn("待审核", pushed.call_args[0][1])
        self.assertNotIn("赌博广告", pushed.call_args[0][2])
        sensitive_alert.assert_not_called()

        other, other_responses = self.make_handler(
            self.other_id,
            username="other1",
        )
        other.api_site_messages({})
        self.assertNotIn(
            message_id,
            [row["id"] for row in other_responses[-1][1]],
        )

        handler.api_site_messages({})
        own = [row for row in responses[-1][1] if row["id"] == message_id]
        self.assertEqual(len(own), 1)
        self.assertTrue(own[0]["pending_review"])

        admin, admin_responses = self.make_handler(0, kind="owner", username="管理员")
        admin.api_site_messages({})
        self.assertIn(
            message_id,
            [row["id"] for row in admin_responses[-1][1]],
        )

    def test_sensitive_attachment_name_waits_for_review_instead_of_rejecting(self):
        handler, responses = self.make_handler(self.author_id, username="author1")
        encoded = base64.b64encode("普通附件内容".encode("utf-8")).decode("ascii")
        with patch.object(app, "rate_allow", return_value=True), patch.object(
            app, "notify_async"
        ) as pushed:
            handler.api_site_message_create(
                {
                    "files": [
                        {
                            "name": "赌博.txt",
                            "data_base64": encoded,
                        }
                    ]
                }
            )
        self.assertEqual(responses[-1][0], 200)
        self.assertTrue(responses[-1][1]["pending_review"])
        self.assertEqual(pushed.call_args[0][0], "attachment")

    def test_sensitive_text_attachment_content_waits_for_review(self):
        handler, responses = self.make_handler(self.author_id, username="author1")
        encoded = base64.b64encode("这条附件里含赌博内容".encode("utf-8")).decode(
            "ascii"
        )
        with patch.object(app, "rate_allow", return_value=True), patch.object(
            app, "notify_async"
        ) as pushed:
            handler.api_site_message_create(
                {
                    "files": [
                        {
                            "name": "note.txt",
                            "data_base64": encoded,
                        }
                    ]
                }
            )
        self.assertEqual(responses[-1][0], 200)
        self.assertTrue(responses[-1][1]["pending_review"])
        self.assertEqual(pushed.call_args[0][0], "attachment")

    def test_deleting_message_does_not_push_webhook(self):
        """删除留言不推 Webhook（和「删除标记不推送」同一条规则），只留内容事件。"""
        handler, responses = self.make_handler(self.author_id, username="author1")
        handler.command = "DELETE"
        with patch.object(app, "notify_async") as pushed:
            handler.api_site_message_delete(f"/api/site/messages/{self.message_id}")
        self.assertEqual(responses[-1][0], 200)
        pushed.assert_not_called()
        self.assertIsNone(
            app.query_one(
                "SELECT id FROM site_messages WHERE id = ?", (self.message_id,)
            )
        )

    def test_moment_comment_routes_are_removed(self):
        source = (app.BASE_DIR / "app.py").read_text(encoding="utf-8")
        self.assertNotIn("self.api_moment_comment_create(", source)
        self.assertNotIn("self.api_moment_comment_delete(", source)
        self.assertNotIn('{"key": "moment_comment"', source)

    def test_sidebar_log_hides_entries_whose_target_is_gone(self):
        """更新日志：内容被删掉的条目整条不显示，让位给更早的记录。"""
        stamp = app.now_text()
        app.execute(
            """INSERT INTO activity_log
                   (created_at, actor_kind, user_id, action, summary, target_type, target_id)
               VALUES (?, 'owner', 0, 'music_upload', ?, 'music', ?)""",
            (stamp, "上传歌曲：已经被删掉的歌", 999999),
        )
        items = app.sidebar_activities()
        self.assertEqual([item for item in items if item["action"] == "music_upload"], [])

        # 目标还在的时候照常带名称
        music_id = app.execute(
            """INSERT INTO site_music
                   (title, artist, source_type, source_id, sort_order, created_at)
               VALUES (?, ?, 'url', ?, 0, ?)""",
            ("还在的歌", "歌手", "https://example.com/x.mp3", stamp),
        )
        app.execute(
            """INSERT INTO activity_log
                   (created_at, actor_kind, user_id, action, summary, target_type, target_id)
               VALUES (?, 'owner', 0, 'music_upload', ?, 'music', ?)""",
            (stamp, "上传歌曲：还在的歌", music_id),
        )
        items = app.sidebar_activities()
        row = [item for item in items if item["target"] == "还在的歌"]
        self.assertEqual(len(row), 1)

    def test_sidebar_log_urls_point_back_to_the_recommend_page(self):
        """更新日志里歌曲 / 书籍 / 网页 / 站内资源都指回推荐页，不再指向独立子页。

        站长要求删掉「点日志新开标签页打开那四个独立模块」这套逻辑，所以接口算出来的
        地址必须落在 /downloads 上；前端也据此在留言 / 动态页只提示「请在推荐页查看」。
        """
        stamp = app.now_text()
        music_id = app.execute(
            """INSERT INTO site_music
                   (title, artist, source_type, source_id, sort_order, created_at)
               VALUES (?, ?, 'url', ?, 0, ?)""",
            ("指回推荐页的歌", "歌手", "https://example.com/z.mp3", stamp),
        )
        app.execute(
            """INSERT INTO activity_log
                   (created_at, actor_kind, user_id, action, summary, target_type, target_id)
               VALUES (?, 'owner', 0, 'music_upload', ?, 'music', ?)""",
            (stamp, "上传歌曲：指回推荐页的歌", music_id),
        )
        items = app.sidebar_activities()
        row = [item for item in items if item["target"] == "指回推荐页的歌"]
        self.assertEqual(len(row), 1)
        self.assertEqual(row[0]["tab"], "music")
        self.assertEqual(row[0]["href"], "/downloads?tab=music")
        self.assertEqual(row[0]["url"], f"/downloads?tab=music&focus={music_id}")

    def test_sidebar_log_includes_map_places_created_by_all_users(self):
        stamp = app.now_text()
        place_id = app.execute(
            """INSERT INTO map_places
                   (name, lat, lng, created_by, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?)""",
            ("普通账号标记", 34.34, 108.94, self.author_id, stamp, stamp),
        )
        app.execute(
            """INSERT INTO activity_log
                   (created_at, actor_kind, user_id, action, summary,
                    target_type, target_id)
               VALUES (?, 'member', ?, 'map_place_create', ?,
                       'map_place', ?)""",
            (stamp, self.author_id, "新增标记「普通账号标记」", place_id),
        )
        music_id = app.execute(
            """INSERT INTO site_music
                   (title, artist, source_type, source_id, sort_order, created_at)
               VALUES (?, ?, 'url', ?, 0, ?)""",
            ("普通账号上传的歌", "歌手", "https://example.com/member.mp3", stamp),
        )
        app.execute(
            """INSERT INTO activity_log
                   (created_at, actor_kind, user_id, action, summary,
                    target_type, target_id)
               VALUES (?, 'member', ?, 'music_upload', ?,
                       'music', ?)""",
            (stamp, self.author_id, "上传歌曲：普通账号上传的歌", music_id),
        )

        items = app.sidebar_activities()
        self.assertTrue(
            any(
                item["action"] == "map_place_create"
                and item["target"] == "普通账号标记"
                for item in items
            )
        )
        self.assertFalse(
            any(item["target"] == "普通账号上传的歌" for item in items)
        )

    def test_sidebar_user_card_prefers_recent_activity_over_password_login(self):
        """左下「注册账户」显示最近活跃，而不是只看输密码那一刻的登录时间。

        `users.last_login_at` 只在真的输密码登录时写，靠记住的会话继续浏览不会更新，所以
        一直挂着的账号会显示成很多天前登录；接口另外回一次 `access_log` 里最新的页面访问，
        没有访问记录（访问日志没开 / 记录已被清理）时留空，前端退回原来的「…前登录」。
        """
        login_stamp = "2026-01-01 08:00:00"
        view_stamp = "2026-10-14 09:05:00"
        app.execute(
            "UPDATE users SET last_login_at = ? WHERE id = ?",
            (login_stamp, self.author_id),
        )
        app.execute(
            """INSERT INTO access_log
                   (created_at, actor_kind, path, status, user_id, actor_name)
               VALUES (?, 'member', '/messages', 200, ?, '作者甲')""",
            (view_stamp, self.author_id),
        )
        # 「注册 N 天 · X 前活跃」只有管理员看得到
        admin_view = app.sidebar_users(self.author_id, viewer_is_admin=True)
        rows = {item["id"]: item for item in admin_view["items"]}
        self.assertEqual(rows[self.author_id]["last_login_at"], login_stamp)
        self.assertEqual(rows[self.author_id]["last_view_at"], view_stamp)
        self.assertEqual(rows[self.other_id]["last_view_at"], "")
        # 普通账号视角不下发这几个字段（连自己那行也没有）
        member_view = app.sidebar_users(self.author_id)
        for item in member_view["items"]:
            self.assertNotIn("last_view_at", item)
            self.assertNotIn("last_login_at", item)
            self.assertNotIn("registered_days", item)

    def test_status_invisible_suffix_and_owner_custom_text(self):
        """状态：只有「隐身」会被记住；它和自定义文案都只在人还在活跃窗口内时才显示。"""
        self.assertEqual(app.owner_status()["label"], "离线")
        self.assertEqual(app.owner_status()["tone"], "offline")

        # 站长可以写自定义文案
        owner, owner_responses = self.make_handler(0, kind="owner", username="管理员")
        owner.api_site_user_status_save({"mode": "auto", "suffix": "", "text": "摸鱼中"})
        self.assertEqual(owner_responses[-1][0], 200)
        self.assertEqual(app.owner_status()["text"], "摸鱼中")
        # 没有访问记录 = 人不在：文案也不显示，就是「离线」
        self.assertEqual(app.owner_status()["label"], "离线")

        # 有访问记录 -> 在线，文案才显示出来
        app.execute(
            """INSERT INTO access_log
                   (created_at, actor_kind, path, status, user_id, actor_name)
               VALUES (?, 'owner', '/messages', 200, 0, '管理员')""",
            (app.now_text(),),
        )
        self.assertEqual(app.owner_status()["label"], "摸鱼中")
        self.assertEqual(app.owner_status()["tone"], "online")

        # 选当前设备后缀，胶囊里就只显示设备名
        owner.api_site_user_status_save(
            {"mode": "auto", "suffix": "Win", "text": ""}
        )
        self.assertEqual(app.owner_status()["label"], "Win")
        self.assertEqual(app.owner_status()["tone"], "online")

        # 隐身盖住在线（人在活跃窗口内才成立）
        owner.api_site_user_status_save({"mode": "invisible", "suffix": ""})
        self.assertEqual(app.owner_status()["label"], "隐身")
        self.assertEqual(app.owner_status()["tone"], "invisible")

        # 点「在线」只是取消隐身；没有后缀就只显示「在线」
        owner.api_site_user_status_save({"mode": "auto", "suffix": "", "text": ""})
        self.assertEqual(app.owner_status()["label"], "在线")

        # 隐身但到点没操作 = 真的离线，不会一直挂着隐身
        owner.api_site_user_status_save({"mode": "invisible", "suffix": ""})
        stale = (app.datetime.now() - app.timedelta(minutes=30)).strftime(
            "%Y-%m-%d %H:%M:%S"
        )
        self.assertEqual(app.member_status(0, stale)["label"], "离线")
        self.assertEqual(app.member_status(0, stale)["tone"], "offline")
        # 重新登录后回到默认的「在线」
        app.reset_status_on_login(0)
        self.assertEqual(app.user_status_row(0)["mode"], "auto")
        self.assertEqual(app.member_status(0, app.now_text())["label"], "在线")

    def test_status_suffix_only_for_the_detected_device_and_expires_to_offline(self):
        """后缀只认当前设备那一项；「在线」不是手动固定，过了活跃窗口就自动变「离线」。"""
        self.assertEqual(
            app.device_suffix("Windows desktop", "Mozilla/5.0 (Windows NT 10.0)"), "Win"
        )
        self.assertEqual(app.device_suffix("macOS desktop", ""), "Mac")
        self.assertEqual(
            app.device_suffix("", "Mozilla/5.0 (X11; Linux x86_64) Firefox/120"), "Linux"
        )
        # 安卓 UA 里带 linux、iOS UA 里带 mac os x，都要认对
        self.assertEqual(
            app.device_suffix("", "Mozilla/5.0 (Linux; Android 14; Pixel 7) Mobile Safari"),
            "Android",
        )
        self.assertEqual(
            app.device_suffix("", "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)"),
            "iOS",
        )
        self.assertEqual(app.device_suffix("", "curl/8.0"), "")

        # 后缀只接受设备名（大小写不敏感），旧的 WIFI / 5G 认不出就当没选
        self.assertEqual(app.user_status_save(self.author_id, "auto", "win")["suffix"], "Win")
        self.assertEqual(app.user_status_save(self.author_id, "auto", "WIFI")["suffix"], "")
        self.assertEqual(app.user_status_save(self.author_id, "auto", "5G")["suffix"], "")
        app.user_status_save(self.author_id, "auto", "Win")

        # 窗口内活跃 -> 胶囊里显示设备名
        self.assertEqual(
            app.member_status(self.author_id, app.now_text())["label"], "Win"
        )
        # 超过窗口没有活跃 -> 自动变离线，不需要本人再点一次
        stale = (app.datetime.now() - app.timedelta(minutes=30)).strftime(
            "%Y-%m-%d %H:%M:%S"
        )
        self.assertEqual(app.member_status(self.author_id, stale)["label"], "离线")

    def test_member_status_is_self_only_and_guests_see_masked_users(self):
        """普通账号只能改自己的状态、写不了自定义文案；游客看到的是脱敏列表且没有状态。"""
        # 先在站内有访问记录（人确实在线），隐身才成立
        app.execute(
            """INSERT INTO access_log
                   (created_at, actor_kind, path, status, user_id, actor_name)
               VALUES (?, 'member', '/messages', 200, ?, '作者甲')""",
            (app.now_text(), self.author_id),
        )
        member, responses = self.make_handler(self.author_id, username="author1")
        member.api_site_user_status_save(
            {"mode": "invisible", "suffix": "Android", "text": "偷偷摸鱼"}
        )
        self.assertEqual(responses[-1][0], 200)
        self.assertEqual(responses[-1][1]["presence"]["label"], "隐身")
        # 普通账号没有自定义权限，提交的文案被忽略
        self.assertEqual(app.user_status_row(self.author_id)["text"], "")

        users = app.sidebar_users(self.author_id)
        rows = {item["id"]: item for item in users["items"]}
        self.assertTrue(rows[self.author_id]["self"])
        self.assertFalse(rows[self.other_id]["self"])
        self.assertEqual(rows[self.author_id]["presence"]["label"], "隐身")
        self.assertEqual(rows[self.other_id]["presence"]["label"], "离线")

        # 隐身给本人和管理员看，普通账号看到的一律是「离线」，接口里也翻不出隐身
        others = app.sidebar_users(self.other_id)
        other_rows = {item["id"]: item for item in others["items"]}
        invisible_row = other_rows[self.author_id]["presence"]
        self.assertEqual(invisible_row["label"], "离线")
        self.assertEqual(invisible_row["tone"], "offline")
        self.assertEqual(invisible_row["mode"], "auto")
        # 管理员看得到别人真实的橘色「隐身」
        admin_rows = {
            item["id"]: item
            for item in app.sidebar_users(viewer_is_admin=True)["items"]
        }
        self.assertEqual(admin_rows[self.author_id]["presence"]["label"], "隐身")
        self.assertEqual(admin_rows[self.author_id]["presence"]["tone"], "invisible")
        # 站长设隐身时（且在活跃窗口内），访客看到的 Error酱 也是「离线」，
        # 站长自己看才是「隐身」；站长离开活跃窗口后对谁都是「离线」
        app.execute(
            """INSERT INTO access_log
                   (created_at, actor_kind, path, status, user_id, actor_name)
               VALUES (?, 'owner', '/messages', 200, 0, '管理员')""",
            (app.now_text(),),
        )
        app.user_status_save(0, "invisible", "", None)
        self.assertEqual(app.owner_status_for(True)["label"], "隐身")
        self.assertEqual(app.owner_status_for(False)["label"], "离线")
        app.execute("DELETE FROM access_log WHERE actor_kind = 'owner'")
        self.assertEqual(app.owner_status_for(True)["label"], "离线")
        app.user_status_save(0, "auto", "", None)

        # 游客：用户名脱敏、只给脱敏名字，不下发任何人的状态、也不给注册 / 活跃时间
        guests = app.sidebar_users(masked=True)
        self.assertEqual(guests["scope"], "masked")
        self.assertTrue(guests["items"])
        for item in guests["items"]:
            self.assertTrue(item["masked"])
            self.assertNotIn("presence", item)
            self.assertNotIn("registered_days", item)
            self.assertNotIn("last_view_at", item)
            self.assertTrue(item["name"].startswith("*"))

        # 未通过审核的账号不进这张卡
        stamp = app.now_text()
        pending_id = app.execute(
            """INSERT INTO users
                   (username, nickname, password_hash, status, role, created_at, updated_at)
               VALUES (?, ?, ?, 'pending', 'member', ?, ?)""",
            ("pending9", "待审核的", "hash", stamp, stamp),
        )
        after = app.sidebar_users(masked=True)
        self.assertNotIn(pending_id, [item.get("id") for item in after["items"]])
        admin_after = app.sidebar_users(viewer_is_admin=True)
        self.assertNotIn(pending_id, [item["id"] for item in admin_after["items"]])

        # 游客不能设置状态
        guest = object.__new__(app.InventoryHandler)
        guest.session_identity = lambda: None
        guest_responses = []
        guest.send_json = lambda status, payload: guest_responses.append((status, payload))
        guest.api_site_user_status_save({"mode": "auto"})
        self.assertEqual(guest_responses[-1][0], 401)

    def test_new_moment_notifies_members_only(self):
        stamp = app.now_text()
        app.execute(
            """INSERT INTO users
                   (username, nickname, password_hash, status, role,
                    created_at, updated_at)
               VALUES (?, ?, ?, 'pending', 'member', ?, ?)""",
            ("pending1", "待审", "hash", stamp, stamp),
        )
        handler, responses = self.make_handler(0, kind="owner", username="owner")
        handler.api_moment_create({"content": "今天的动态", "images": []})
        moment_id = responses[-1][1]["id"]
        app.execute(
            """INSERT INTO activity_log
                   (created_at, actor_kind, user_id, action, target_type,
                    target_id, summary)
               VALUES (?, 'owner', 0, 'moment_create', 'moment', ?, ?)""",
            (app.now_text(), moment_id, "发布动态：今天的动态"),
        )
        rows = app.query(
            """SELECT user_id, kind, module FROM user_notifications
               WHERE kind = 'moment_new' ORDER BY user_id"""
        )
        self.assertEqual(
            sorted(int(row["user_id"]) for row in rows),
            sorted([self.author_id, self.other_id]),
        )
        self.assertTrue(all(row["module"] == "moments" for row in rows))

        member_handler, member_responses = self.make_handler(
            self.author_id, username="author1"
        )
        member_handler.api_site_activity()
        items = member_responses[-1][1]["items"]
        expected = app.PUBLIC_ACTIVITY_LABELS["moment_create"]
        matching = [item for item in items if item.get("text") == expected]
        self.assertEqual(len(matching), 1)
        self.assertTrue(matching[0]["alert"])
        self.assertFalse(any(item.get("id") == "notify-moments" for item in items))

        owner_handler, owner_responses = self.make_handler(
            0, kind="owner", username="owner"
        )
        owner_handler.api_site_activity()
        owner_items = owner_responses[-1][1]["items"]
        self.assertFalse(
            any(
                item.get("text") == "更新了动态"
                for item in owner_items
                if item.get("alert")
            )
        )
        self.assertTrue(
            any(
                item.get("text") == "更新了一条动态" and not item.get("alert")
                for item in owner_items
            )
        )

        app.mark_notifications_seen(self.author_id, "moments")
        member_handler.api_site_activity()
        items = member_responses[-1][1]["items"]
        self.assertFalse(
            any(
                item.get("text") == "更新了动态"
                for item in items
                if item.get("alert")
            )
        )
        self.assertTrue(moment_id > 0)

    def test_comment_like_target_is_rejected(self):
        stamp = app.now_text()
        moment_id = app.execute(
            "INSERT INTO moments (content, created_at) VALUES (?, ?)",
            ("动态内容", stamp),
        )
        comment_id = app.execute(
            """INSERT INTO moment_comments
                   (moment_id, parent_id, user_id, actor, content, created_at)
               VALUES (?, NULL, ?, ?, ?, ?)""",
            (moment_id, self.author_id, "作者甲", "我的评论", stamp),
        )
        handler, responses = self.make_handler(self.other_id, username="other1")
        handler.api_site_like_toggle(
            {"target_type": "comment", "target_id": comment_id}
        )
        self.assertEqual(responses[-1][0], 400)
        self.assertIn("点赞对象不正确", responses[-1][1]["error"])
        notifications = app.query(
            """SELECT kind, module, target_id, text FROM user_notifications
               WHERE user_id = ? AND kind = 'comment_like'""",
            (self.author_id,),
        )
        self.assertEqual(notifications, [])
        self.assertGreater(moment_id, 0)

    def test_moment_payload_omits_comment_data_and_guest_posts(self):
        """动态接口不再下发评论内容；游客接口也不再返回「我的动态」。"""
        stamp = app.now_text()
        post_id = app.execute(
            "INSERT INTO moments (content, created_at) VALUES (?, ?)",
            ("动态内容", stamp),
        )
        log_id = app.execute(
            """INSERT INTO moments (content, kind, created_at)
               VALUES (?, 'log', ?)""",
            ("【更新日志】2026-12-13　日志标题\n\n· 日志正文", stamp),
        )
        comment_id = app.execute(
            """INSERT INTO moment_comments
                   (moment_id, parent_id, user_id, actor, content, created_at)
               VALUES (?, NULL, ?, ?, ?, ?)""",
            (log_id, self.other_id, "评论乙", "给游客看的评论", stamp),
        )
        app.execute(
            """INSERT INTO moment_comments
                   (moment_id, parent_id, user_id, actor, content, created_at)
               VALUES (?, ?, ?, ?, ?, ?)""",
            (log_id, comment_id, self.author_id, "作者甲", "给游客看的回复", stamp),
        )
        handler, _ = self.make_handler(self.other_id, username="other1")
        handler.api_site_like_toggle(
            {"target_type": "moment", "target_id": log_id}
        )
        guest = object.__new__(app.InventoryHandler)
        guest.session_identity = lambda: None
        guest.is_admin = lambda: False
        responses = []
        guest.send_json = lambda status, payload: responses.append((status, payload))
        guest.api_moments({})
        payload = responses[-1][1]
        self.assertIsInstance(payload, list)
        ids = {int(row["id"]) for row in payload}
        self.assertNotIn(post_id, ids)
        target = [row for row in payload if int(row["id"]) == log_id][0]
        # 游客只拿得到日志标题行，正文条目不下发
        self.assertEqual(target["content"], "【更新日志】2026-12-13　日志标题")
        # 点赞者名字只保留最后一个字
        self.assertEqual(target["like_users"], [app.mask_username("other1")])
        self.assertNotIn("comments", target)
        self.assertNotIn("comment_count", target)
        self.assertFalse(target["liked_by_me"])
        self.assertNotIn("评论乙", json.dumps(payload, ensure_ascii=False))
        self.assertNotIn("作者甲", json.dumps(payload, ensure_ascii=False))

    def test_moment_like_lists_usernames(self):
        stamp = app.now_text()
        moment_id = app.execute(
            "INSERT INTO moments (content, created_at) VALUES (?, ?)",
            ("动态内容", stamp),
        )
        handler, _ = self.make_handler(self.other_id, username="other1")
        handler.api_site_like_toggle({"target_type": "moment", "target_id": moment_id})
        viewer_handler, viewer_responses = self.make_handler(
            self.author_id, username="author1"
        )
        viewer_handler.api_moments({})
        moments = viewer_responses[-1][1]
        target = [row for row in moments if int(row["id"]) == moment_id][0]
        self.assertEqual(target["like_count"], 1)
        self.assertEqual(target["like_users"], ["other1"])

    def test_comment_notifications_are_hidden_from_unread_badges(self):
        stamp = app.now_text()
        moment_id = app.execute(
            "INSERT INTO moments (content, created_at) VALUES (?, ?)",
            ("动态内容", stamp),
        )
        app.add_user_notification(
            0, "moment_comment", "moments", moment_id, "普通用户", "评论了你的动态"
        )
        app.add_user_notification(
            0, "comment_reply", "moments", moment_id, "普通用户", "回复了你的评论"
        )
        app.add_user_notification(
            0, "comment_like", "moments", moment_id, "普通用户", "点赞了你的评论"
        )
        owner_handler, owner_responses = self.make_handler(0, kind="owner")
        owner_handler.api_site_moments_unread()
        payload = owner_responses[-1][1]
        self.assertEqual(payload["unread"], 0)
        self.assertEqual(payload["targets"], [])

    def test_disabled_reply_notifications_are_excluded(self):
        app.add_user_notification(
            self.author_id,
            "message_reply",
            "messages",
            self.message_id,
            "other1",
            "回复了你的留言",
        )
        handler, responses = self.make_handler(
            self.author_id, username="author1"
        )
        handler.api_site_messages_unread()
        self.assertEqual(responses[-1][1]["unread"], 0)
        self.assertEqual(responses[-1][1]["targets"], [])

    def test_member_message_badge_reports_unread_likes(self):
        handler, responses = self.make_handler(self.other_id, username="other1")
        handler.api_site_like_toggle(
            {"target_type": "message", "target_id": self.message_id}
        )
        member_handler, member_responses = self.make_handler(
            self.author_id, username="author1"
        )
        member_handler.api_site_messages_unread()
        self.assertEqual(member_responses[-1][1]["unread"], 1)
        app.mark_notifications_seen(self.author_id, "messages")
        member_handler.api_site_messages_unread()
        self.assertEqual(member_responses[-1][1]["unread"], 0)

    def test_message_list_reports_like_usernames(self):
        handler, _ = self.make_handler(self.other_id, username="other1")
        handler.api_site_like_toggle(
            {"target_type": "message", "target_id": self.message_id}
        )
        admin_handler, admin_responses = self.make_handler(0, kind="owner")
        admin_handler.api_site_messages({})
        roots = admin_responses[-1][1]
        target = [row for row in roots if int(row["id"]) == self.message_id][0]
        self.assertEqual(target["like_users"], ["other1"])
        self.assertEqual(target["like_count"], 1)

    def test_message_payload_omits_replies(self):
        """留言接口只下发独立留言，历史回复不再返回。"""
        handler, _ = self.make_handler(self.other_id, username="other1")
        handler.api_site_like_toggle(
            {"target_type": "message", "target_id": self.message_id}
        )
        app.execute(
            """INSERT INTO site_messages
                   (nickname, content, parent_id, user_id, status, created_at)
               VALUES (?, ?, ?, ?, 'approved', ?)""",
            (
                "作者甲",
                "给游客看的历史回复",
                self.message_id,
                self.author_id,
                app.now_text(),
            ),
        )
        guest = object.__new__(app.InventoryHandler)
        guest.session_identity = lambda: None
        guest.is_admin = lambda: False
        responses = []
        guest.send_json = lambda status, payload: responses.append((status, payload))
        guest.api_site_messages({})
        roots = responses[-1][1]
        target = [row for row in roots if int(row["id"]) == self.message_id][0]
        self.assertEqual(target["content"], "测试留言")
        self.assertEqual(target["nickname"], app.mask_username("author1"))
        self.assertEqual(target["like_users"], [app.mask_username("other1")])
        self.assertEqual(target["replies"], [])
        self.assertNotIn("给游客看的历史回复", json.dumps(roots, ensure_ascii=False))
        # 脱敏后的名字不能再从响应里还原出原文
        self.assertNotIn("author1", json.dumps(roots, ensure_ascii=False))

    def test_comment_notification_kinds_are_not_rendered_as_alerts(self):
        self.assertNotIn(
            "moment_comment",
            {item["key"] for item in app.NOTIFY_EVENTS},
        )
        self.assertNotIn("message_reply", app.NOTIFICATION_ACTIVITY_ACTIONS)
        self.assertNotIn("comment", app.LIKE_TARGET_TYPES)
        self.assertEqual(
            app.notification_alert_text(
                "moments", {"kind": "comment_reply", "count": 1}
            ),
            "更新了动态",
        )

    def test_unread_targets_clear_per_card(self):
        handler, _ = self.make_handler(self.other_id, username="other1")
        handler.api_site_like_toggle(
            {"target_type": "message", "target_id": self.message_id}
        )
        member_handler, member_responses = self.make_handler(
            self.author_id, username="author1"
        )
        member_handler.api_site_messages_unread()
        self.assertEqual(member_responses[-1][1]["targets"], [self.message_id])
        member_handler.api_site_notifications_seen(
            {"module": "messages", "target_id": self.message_id}
        )
        member_handler.api_site_messages_unread()
        self.assertEqual(member_responses[-1][1]["targets"], [])
        self.assertEqual(member_responses[-1][1]["unread"], 0)

    def test_comment_notifications_do_not_create_unread_badges(self):
        stamp = app.now_text()
        moment_id = app.execute(
            "INSERT INTO moments (content, created_at) VALUES (?, ?)",
            ("动态内容", stamp),
        )
        app.add_user_notification(
            0, "moment_comment", "moments", moment_id, "普通用户", "评论了你的动态"
        )
        app.add_user_notification(
            0, "comment_reply", "moments", moment_id, "普通用户", "回复了你的评论"
        )
        owner_handler, owner_responses = self.make_handler(0, kind="owner")
        owner_handler.api_site_moments_unread()
        self.assertEqual(owner_responses[-1][1]["targets"], [])
        self.assertEqual(owner_responses[-1][1]["unread"], 0)

    def test_map_interaction_feature_is_offline(self):
        """标记点的点赞 / 打卡整体下线：接口与互动字段都不再存在。"""
        self.assertFalse(hasattr(app.InventoryHandler, "api_map_place_interact"))
        self.assertNotIn(
            "map_interaction", {item["key"] for item in app.NOTIFY_EVENTS}
        )

    def test_map_api_hides_interaction_state(self):
        """历史互动行与未读提醒留在库里，但接口不再下发互动字段。"""
        stamp = app.now_text()
        place_id = app.execute(
            """INSERT INTO map_places
                   (name, lat, lng, created_by, created_at, updated_at)
               VALUES (?, ?, ?, 0, ?, ?)""",
            ("打卡点", 34.34, 108.94, stamp, stamp),
        )
        app.execute(
            """INSERT INTO map_place_interactions (place_id, user_id, kind, created_at)
               VALUES (?, ?, 'checkin', ?)""",
            (place_id, self.author_id, stamp),
        )
        app.add_user_notification(
            0, "place_checkin", "map", place_id, "作者甲", "作者甲 打卡了你的标记点"
        )
        handler, responses = self.make_handler(0, kind="owner", username="owner")
        handler.api_map()
        payload = responses[-1][1]
        target = [
            row for row in payload["places"] if int(row["id"]) == place_id
        ][0]
        for field in ("like_count", "checkin_count", "liked", "checked_in"):
            self.assertNotIn(field, target)
        self.assertTrue(target["fresh"])
        self.assertEqual(payload["notify_targets"], [place_id])

        owner_handler, owner_responses = self.make_handler(0, kind="owner")
        owner_handler.api_map_mark_seen({"notify_targets": [place_id]})
        owner_handler.api_site_activity()
        items = owner_responses[-1][1]["items"]
        self.assertFalse(
            any(item.get("id") == "notify-map" for item in items)
        )

    def test_admin_map_place_create_skips_webhook(self):
        """站长在足迹页新增标记不推 Webhook；普通账号（默认有 map:write）新增照旧推。"""
        payload = {
            "name": "站长加的标记",
            "lat": 34.34,
            "lng": 108.94,
            "address": "测试路 1 号",
        }
        calls = []
        owner, owner_responses = self.make_handler(0, kind="owner", username="owner")
        member, member_responses = self.make_handler(self.author_id, username="author1")
        with patch.object(app, "notify_async", lambda *args, **kwargs: calls.append(args)):
            owner.api_map_place_create(dict(payload))
            self.assertEqual(owner_responses[-1][0], 201)
            self.assertEqual(calls, [])

            member.api_map_place_create(dict(payload, name="普通账号加的标记"))
            self.assertEqual(member_responses[-1][0], 201)
            self.assertEqual(len(calls), 1)
            self.assertEqual(calls[0][0], "place")

    def test_deleting_place_cleans_interactions_and_notifications(self):
        stamp = app.now_text()
        place_id = app.execute(
            """INSERT INTO map_places
                   (name, lat, lng, created_by, created_at, updated_at)
               VALUES (?, ?, ?, 0, ?, ?)""",
            ("待删除标记", 34.34, 108.94, stamp, stamp),
        )
        app.execute(
            """INSERT INTO map_place_interactions (place_id, user_id, kind, created_at)
               VALUES (?, ?, 'like', ?)""",
            (place_id, self.author_id, stamp),
        )
        app.add_user_notification(
            0, "place_like", "map", place_id, "作者甲", "作者甲 点赞了你的标记点"
        )
        handler, responses = self.make_handler(0, kind="owner", username="owner")
        handler.command = "DELETE"
        handler.api_map_place_item(f"/api/map/places/{place_id}")
        self.assertTrue(responses[-1][1]["ok"])
        self.assertEqual(
            app.query_one(
                "SELECT COUNT(*) AS n FROM map_place_interactions WHERE place_id = ?",
                (place_id,),
            )["n"],
            0,
        )
        self.assertEqual(
            app.query_one(
                """SELECT COUNT(*) AS n FROM user_notifications
                   WHERE module = 'map' AND target_id = ?""",
                (place_id,),
            )["n"],
            0,
        )

    def test_message_filters_ignore_likes_on_historical_replies(self):
        stamp = app.now_text()
        reply_id = app.execute(
            """INSERT INTO site_messages
                   (nickname, content, parent_id, user_id, created_at)
               VALUES (?, ?, ?, ?, ?)""",
            ("作者乙", "一条回复", self.message_id, self.other_id, stamp),
        )
        app.execute(
            """INSERT INTO content_likes (target_type, target_id, user_id, created_at)
               VALUES ('message', ?, ?, ?)""",
            (reply_id, self.author_id, stamp),
        )
        handler, responses = self.make_handler(self.author_id, username="author1")
        handler.api_site_messages({})
        root = [
            row for row in responses[-1][1] if int(row["id"]) == self.message_id
        ][0]
        self.assertTrue(root["mine"])
        self.assertFalse(root["liked_by_me"])
        self.assertEqual(root["replies"], [])

        other_handler, other_responses = self.make_handler(
            self.other_id, username="other1"
        )
        other_handler.api_site_messages({})
        other_root = [
            row
            for row in other_responses[-1][1]
            if int(row["id"]) == self.message_id
        ][0]
        self.assertFalse(other_root["mine"])
        self.assertFalse(other_root["liked_by_me"])
        self.assertEqual(other_root["replies"], [])

    def test_moment_filters_ignore_likes_on_historical_comments(self):
        stamp = app.now_text()
        moment_id = app.execute(
            "INSERT INTO moments (content, created_at) VALUES (?, ?)",
            ("筛选测试动态", stamp),
        )
        comment_id = app.execute(
            """INSERT INTO moment_comments
                   (moment_id, parent_id, user_id, actor, content, created_at)
               VALUES (?, NULL, ?, ?, ?, ?)""",
            (moment_id, self.other_id, "作者乙", "评论一下", stamp),
        )
        app.execute(
            """INSERT INTO content_likes (target_type, target_id, user_id, created_at)
               VALUES ('comment', ?, ?, ?)""",
            (comment_id, self.author_id, stamp),
        )
        handler, responses = self.make_handler(self.author_id, username="author1")
        handler.api_moments({})
        row = [item for item in responses[-1][1] if int(item["id"]) == moment_id][0]
        self.assertFalse(row["liked_by_me"])
        self.assertNotIn("comments", row)
        self.assertNotIn("commented_by_me", row)

    def test_moment_notification_reuses_public_activity_row(self):
        stamp = app.now_text()
        moment_id = app.execute(
            "INSERT INTO moments (content, created_at) VALUES (?, ?)",
            ("通知去重测试", stamp),
        )
        app.write_activity(
            {"kind": "owner", "user_id": 0, "username": "管理员"},
            "moment_create",
            "发布动态：通知去重测试",
            target_type="moment",
            target_id=moment_id,
        )
        app.add_user_notification(
            self.author_id,
            "moment_new",
            "moments",
            moment_id,
            "管理员",
            "更新了动态",
        )
        handler, responses = self.make_handler(self.author_id, username="author1")
        handler.api_site_activity()
        items = responses[-1][1]["items"]
        matching = [item for item in items if item.get("text") == "更新了一条动态"]
        self.assertEqual(len(matching), 1)
        self.assertTrue(matching[0]["alert"])
        self.assertEqual(
            len([item for item in items if item.get("alert")]),
            1,
        )

        app.mark_notifications_seen(self.author_id, "moments")
        handler.api_site_activity()
        items = responses[-1][1]["items"]
        matching = [item for item in items if item.get("text") == "更新了一条动态"]
        self.assertEqual(len(matching), 1)
        self.assertFalse(matching[0]["alert"])
        self.assertFalse(any(item.get("alert") for item in items))

    def test_message_reply_rejection_creates_no_activity_or_notification(self):
        handler, responses = self.make_handler(self.other_id, username="other1")
        handler.api_site_message_create(
            {"content": "回复内容", "parent_id": self.message_id, "files": []}
        )
        self.assertEqual(responses[-1][0], 400)
        self.assertEqual(
            app.query_one(
                """SELECT COUNT(*) AS n FROM user_notifications
                   WHERE kind = 'message_reply'"""
            )["n"],
            0,
        )
        self.assertEqual(
            app.query_one(
                """SELECT COUNT(*) AS n FROM activity_log
                   WHERE action = 'message_reply'"""
            )["n"],
            0,
        )

    def test_message_like_does_not_mark_public_message_row(self):
        app.write_activity(
            {"kind": "member", "user_id": self.author_id, "username": "author1"},
            "message_create",
            "发布留言：测试留言",
            target_type="message",
            target_id=self.message_id,
        )
        handler, _ = self.make_handler(self.other_id, username="other1")
        handler.api_site_like_toggle(
            {"target_type": "message", "target_id": self.message_id}
        )
        member_handler, member_responses = self.make_handler(
            self.author_id, username="author1"
        )
        member_handler.api_site_activity()
        items = member_responses[-1][1]["items"]
        public_rows = [
            item
            for item in items
            if item.get("text") == app.PUBLIC_ACTIVITY_LABELS["message_create"]
        ]
        self.assertEqual(len(public_rows), 1)
        self.assertFalse(public_rows[0]["alert"])
        alerts = [item for item in items if item.get("id") == "notify-messages"]
        self.assertEqual(len(alerts), 1)
        self.assertTrue(alerts[0]["alert"])

    def test_new_content_notifies_members_and_clears_summary(self):
        handler, responses = self.make_handler(0, kind="owner", username="owner")
        handler.api_site_music_upload(
            {
                "title": "测试歌曲",
                "artist": "测试歌手",
                "file_name": "test.mp3",
                "data_base64": base64.b64encode(b"ID3" + b"\x00" * 64).decode(
                    "ascii"
                ),
            }
        )
        music_id = responses[-1][1]["id"]
        handler.api_book_upload(
            {
                "title": "测试书籍",
                "author": "测试作者",
                "file_name": "test.txt",
                "data_base64": base64.b64encode(b"test book content").decode(
                    "ascii"
                ),
            }
        )
        book_id = responses[-1][1]["id"]
        handler.api_recommendation_create(
            {"kind": "movie", "title": "测试推荐"}
        )
        recommendation_id = responses[-1][1]["id"]

        rows = app.query(
            """SELECT user_id, kind, module, target_id
               FROM user_notifications
               WHERE kind IN ('music_new', 'book_new', 'recommendation_new')
               ORDER BY user_id, kind"""
        )
        self.assertEqual(len(rows), 6)
        self.assertEqual(
            {
                (
                    int(row["user_id"]),
                    str(row["kind"]),
                    str(row["module"]),
                    int(row["target_id"]),
                )
                for row in rows
            },
            {
                (self.author_id, "music_new", "music", music_id),
                (self.other_id, "music_new", "music", music_id),
                (self.author_id, "book_new", "books", book_id),
                (self.other_id, "book_new", "books", book_id),
                (
                    self.author_id,
                    "recommendation_new",
                    "recommendations",
                    recommendation_id,
                ),
                (
                    self.other_id,
                    "recommendation_new",
                    "recommendations",
                    recommendation_id,
                ),
            },
        )

        member_handler, member_responses = self.make_handler(
            self.author_id, username="author1"
        )
        member_handler.api_site_notification_summary()
        summary = member_responses[-1][1]
        self.assertEqual(summary["music"], 1)
        self.assertEqual(summary["books"], 1)
        self.assertEqual(summary["recommendations"], 1)

        member_handler.api_site_notification_unread({"module": ["music"]})
        self.assertEqual(member_responses[-1][1]["targets"], [music_id])
        member_handler.api_site_notification_unread({"module": ["books"]})
        self.assertEqual(member_responses[-1][1]["targets"], [book_id])
        member_handler.api_site_notification_unread(
            {"module": ["recommendations"]}
        )
        self.assertEqual(
            member_responses[-1][1]["targets"], [recommendation_id]
        )

        member_handler.api_site_notifications_seen({"module": "music"})
        member_handler.api_site_notification_summary()
        summary = member_responses[-1][1]
        self.assertEqual(summary["music"], 0)
        self.assertEqual(summary["books"], 1)
        self.assertEqual(summary["recommendations"], 1)

    def test_deleted_message_clears_notification(self):
        handler, _ = self.make_handler(self.other_id, username="other1")
        handler.api_site_like_toggle(
            {"target_type": "message", "target_id": self.message_id}
        )
        app.execute("DELETE FROM site_messages WHERE id = ?", (self.message_id,))
        member_handler, member_responses = self.make_handler(
            self.author_id, username="author1"
        )
        member_handler.api_site_messages_unread()
        payload = member_responses[-1][1]
        self.assertEqual(payload["targets"], [])
        self.assertEqual(payload["unread"], 0)


class HomeActivityAlertTests(unittest.TestCase):
    def test_pending_registration_is_reported_to_admin(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            with patch.object(app, "DB_PATH", Path(temp_dir) / "inventory.db"):
                app.init_db()
                stamp = app.now_text()
                app.execute(
                    """INSERT INTO users
                           (username, nickname, password_hash, status, role,
                            created_at, updated_at)
                       VALUES (?, ?, ?, 'pending', 'member', ?, ?)""",
                    ("newbie", "新用户", "hash", stamp, stamp),
                )
                handler = object.__new__(app.InventoryHandler)
                handler.session_identity = lambda: {"kind": "owner", "user_id": 0}
                handler.is_admin = lambda: True
                responses = []
                handler.send_json = lambda status, payload: responses.append(
                    (status, payload)
                )
                handler.api_site_activity()
                items = responses[0][1]["items"]
                alerts = [item for item in items if item.get("alert")]
                self.assertTrue(
                    any("待审核注册申请" in str(item.get("text")) for item in alerts)
                )

    def test_guest_activity_has_no_admin_alerts(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            with patch.object(app, "DB_PATH", Path(temp_dir) / "inventory.db"):
                app.init_db()
                handler = object.__new__(app.InventoryHandler)
                handler.session_identity = lambda: None
                handler.is_admin = lambda: False
                responses = []
                handler.send_json = lambda status, payload: responses.append(
                    (status, payload)
                )
                handler.api_site_activity()
                items = responses[0][1]["items"]
                self.assertFalse(any(item.get("alert") for item in items))

    def test_guest_activity_is_not_returned(self):
        """游客看不到首页左下角动态区：接口直接返回空，不泄露任何动态。"""
        with tempfile.TemporaryDirectory() as temp_dir:
            with patch.object(app, "DB_PATH", Path(temp_dir) / "inventory.db"):
                app.init_db()
                app.write_activity(
                    {"kind": "owner", "user_id": 0, "username": "管理员"},
                    "moment_create",
                    "发布动态：不应公开的正文",
                    target_type="moment",
                    target_id=1,
                )
                handler = object.__new__(app.InventoryHandler)
                handler.session_identity = lambda: None
                handler.is_admin = lambda: False
                responses = []
                handler.send_json = lambda status, payload: responses.append(
                    (status, payload)
                )
                handler.api_site_activity()
                payload = responses[0][1]
                self.assertEqual(payload["items"], [])
                self.assertFalse(payload["signed_in"])
                self.assertFalse(payload["admin"])

    def test_member_activity_reports_signed_in(self):
        """登录账号的接口带上身份标记，前端据此决定默认只看未读提醒。"""
        with tempfile.TemporaryDirectory() as temp_dir:
            with patch.object(app, "DB_PATH", Path(temp_dir) / "inventory.db"):
                app.init_db()
                handler = object.__new__(app.InventoryHandler)
                handler.session_identity = lambda: {
                    "kind": "member",
                    "user_id": 1,
                    "username": "member1",
                    "nickname": "member1",
                }
                handler.is_admin = lambda: False
                responses = []
                handler.send_json = lambda status, payload: responses.append(
                    (status, payload)
                )
                handler.api_site_activity()
                payload = responses[-1][1]
                self.assertTrue(payload["signed_in"])
                self.assertFalse(payload["admin"])

    def test_map_alert_survives_log_truncation(self):
        """公开动态超过 60 条时，历史遗留的地图提醒也必须返回给本人。"""
        with tempfile.TemporaryDirectory() as temp_dir:
            with patch.object(app, "DB_PATH", Path(temp_dir) / "inventory.db"):
                app.init_db()
                for _ in range(70):
                    app.write_activity(
                        {"kind": "owner", "user_id": 0, "username": "管理员"},
                        "music_upload",
                        "上传了一首歌",
                        target_type="music",
                    )
                app.add_user_notification(
                    2, "place_like", "map", 999, "牛大能", "牛大能 点赞了你的标记点"
                )
                handler = object.__new__(app.InventoryHandler)
                handler.session_identity = lambda: {
                    "kind": "member",
                    "user_id": 2,
                    "username": "member2",
                    "nickname": "member2",
                }
                handler.is_admin = lambda: False
                responses = []
                handler.send_json = lambda status, payload: responses.append(
                    (status, payload)
                )
                handler.api_site_activity()
                payload = responses[-1][1]
                self.assertLessEqual(len(payload["items"]), 60)
                alerts = [item for item in payload["items"] if item.get("alert")]
                self.assertTrue(any(item.get("id") == "notify-map" for item in alerts))
                matching = [
                    item
                    for item in alerts
                    if item.get("text") == "牛大能 点赞了你的标记点"
                ]
                self.assertEqual(len(matching), 1)

    def test_admin_alert_survives_log_truncation(self):
        """管理员的待办提醒同样不能被日志截断。"""
        with tempfile.TemporaryDirectory() as temp_dir:
            with patch.object(app, "DB_PATH", Path(temp_dir) / "inventory.db"):
                app.init_db()
                for _ in range(70):
                    app.write_activity(
                        {"kind": "owner", "user_id": 0, "username": "管理员"},
                        "music_upload",
                        "上传了一首歌",
                        target_type="music",
                    )
                stamp = app.now_text()
                app.execute(
                    """INSERT INTO users
                           (username, nickname, password_hash, status, role,
                            created_at, updated_at)
                       VALUES (?, ?, ?, 'pending', 'member', ?, ?)""",
                    ("pending9", "待审", "hash", stamp, stamp),
                )
                handler = object.__new__(app.InventoryHandler)
                handler.session_identity = lambda: {
                    "kind": "owner",
                    "user_id": 0,
                    "username": "owner",
                    "nickname": "owner",
                }
                handler.is_admin = lambda: True
                responses = []
                handler.send_json = lambda status, payload: responses.append(
                    (status, payload)
                )
                handler.api_site_activity()
                payload = responses[-1][1]
                self.assertLessEqual(len(payload["items"]), 60)
                self.assertTrue(
                    any(
                        item.get("id") == "pending-user-alert"
                        for item in payload["items"]
                    )
                )


class UploadLimitTests(unittest.TestCase):
    def test_defaults_cover_every_schema_key(self):
        defaults = app.upload_limit_defaults()
        self.assertEqual(
            set(defaults),
            {item["key"] for item in app.UPLOAD_LIMIT_SCHEMA},
        )
        self.assertEqual(
            defaults["message_file"]["max_count"], app.MESSAGE_FILE_MAX_COUNT
        )
        self.assertEqual(
            defaults["message_file"]["max_file_bytes"], app.MESSAGE_FILE_MAX_BYTES
        )
        self.assertEqual(
            defaults["message_file"]["max_total_bytes"],
            app.MESSAGE_FILE_TOTAL_MAX_BYTES,
        )
        self.assertEqual(
            defaults["message_image"]["max_count"], app.MESSAGE_IMAGE_MAX_COUNT
        )
        self.assertEqual(
            defaults["message_image"]["max_file_bytes"],
            app.MESSAGE_IMAGE_MAX_BYTES,
        )
        self.assertEqual(
            defaults["message_image"]["max_total_bytes"],
            app.MESSAGE_IMAGE_TOTAL_MAX_BYTES,
        )
        self.assertEqual(
            defaults["moment_image"]["max_total_bytes"],
            app.MOMENT_IMAGE_TOTAL_MAX_BYTES,
        )
        self.assertEqual(app.MESSAGE_FILE_MAX_BYTES, 500 * 1024 * 1024)
        self.assertEqual(app.UPLOAD_LIMIT_HARD_MAX_BYTES, 500 * 1024 * 1024)

    def test_normalize_rejects_values_beyond_hard_limits(self):
        with self.assertRaises(ValueError):
            app.normalize_upload_limit_payload(
                {
                    "limits": {
                        "message_file": {
                            "max_file_bytes": app.UPLOAD_LIMIT_HARD_MAX_BYTES + 1
                        }
                    }
                }
            )
        with self.assertRaises(ValueError):
            app.normalize_upload_limit_payload(
                {
                    "limits": {
                        "moment_image": {
                            "max_count": app.UPLOAD_LIMIT_HARD_MAX_COUNT + 1
                        }
                    }
                }
            )

    def test_normalize_rejects_total_smaller_than_single_file(self):
        with self.assertRaises(ValueError):
            app.normalize_upload_limit_payload(
                {
                    "limits": {
                        "message_file": {
                            "max_file_bytes": 5 * 1024 * 1024,
                            "max_total_bytes": 1024,
                        }
                    }
                }
            )

    def test_normalize_keeps_defaults_for_missing_keys(self):
        normalized = app.normalize_upload_limit_payload(
            {"limits": {"music_file": {"max_file_bytes": 12 * 1024 * 1024}}}
        )
        self.assertEqual(
            normalized["music_file"]["max_file_bytes"], 12 * 1024 * 1024
        )
        self.assertEqual(
            normalized["book_file"]["max_file_bytes"], app.BOOK_MAX_BYTES
        )

    def test_saved_limits_round_trip_and_clamp(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            with patch.object(app, "DB_PATH", Path(temp_dir) / "inventory.db"):
                app.init_db()
                app.app_meta_set(
                    app.UPLOAD_LIMIT_META_KEY,
                    json.dumps(
                        {
                            "message_file": {
                                "max_count": 8,
                                "max_file_bytes": 12 * 1024 * 1024,
                                "max_total_bytes": 40 * 1024 * 1024,
                            },
                            "music_file": {
                                "max_file_bytes": app.UPLOAD_LIMIT_HARD_MAX_BYTES
                                + 5 * 1024 * 1024
                            },
                        }
                    ),
                )
                limits = app.upload_limits()
                self.assertEqual(limits["message_file"]["max_count"], 8)
                self.assertEqual(
                    limits["message_file"]["max_file_bytes"], 12 * 1024 * 1024
                )
                self.assertEqual(
                    limits["message_file"]["max_total_bytes"], 40 * 1024 * 1024
                )
                self.assertEqual(
                    limits["music_file"]["max_file_bytes"],
                    app.UPLOAD_LIMIT_HARD_MAX_BYTES,
                )
                self.assertEqual(
                    limits["book_file"]["max_file_bytes"], app.BOOK_MAX_BYTES
                )

    def test_message_attachment_count_follows_saved_limit(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            with patch.object(app, "DB_PATH", Path(temp_dir) / "inventory.db"):
                app.init_db()
                app.app_meta_set(
                    app.UPLOAD_LIMIT_META_KEY,
                    json.dumps(
                        {
                            "message_file": {
                                "max_count": 1,
                                "max_file_bytes": 1024,
                                "max_total_bytes": 1024,
                            }
                        }
                    ),
                )
                handler = object.__new__(app.InventoryHandler)
                payload = {
                    "files": [
                        {
                            "name": "a.txt",
                            "data_base64": base64.b64encode(b"hi").decode("ascii"),
                        },
                        {
                            "name": "b.txt",
                            "data_base64": base64.b64encode(b"ho").decode("ascii"),
                        },
                    ]
                }
                prepared, error = handler.message_attachments(payload)
                self.assertIsNone(prepared)
                self.assertIn("1", error)

    def test_upload_limits_endpoints_permissions(self):
        self.assertIn("/api/site/upload-limits", app.ALWAYS_PUBLIC_APIS)
        self.assertIsNone(
            app.required_permission("/api/admin/upload-limits", "GET")
        )
        self.assertIsNone(
            app.required_permission("/api/admin/upload-limits", "POST")
        )

    def test_upload_limit_labels_cover_small_sizes(self):
        self.assertEqual(app.format_upload_limit_bytes(512 * 1024), "512KB")
        self.assertEqual(app.format_upload_limit_bytes(2 * 1024 * 1024), "2MB")
        self.assertEqual(
            app.format_upload_limit_bytes(int(2.5 * 1024 * 1024)), "2.5MB"
        )


class ComplianceWorkflowTests(unittest.TestCase):
    def test_map_zoom_cap_and_merchant_preference(self):
        map_script = (app.STATIC_DIR / "map.js").read_text(encoding="utf-8")
        map_html = (app.STATIC_DIR / "map.html").read_text(encoding="utf-8")

        self.assertIn('localStorage.getItem(POI_STORAGE_KEY) === "1"', map_script)
        self.assertIn('localStorage.setItem(POI_STORAGE_KEY, state.poiEnabled ? "1" : "0")', map_script)
        self.assertIn('aria-pressed="false"', map_html)
        self.assertIn("zoomCap: 20", map_script)
        self.assertIn("maxZoom: 20", map_script)
        self.assertIn("maxNativeZoom: 18", map_script)

    def test_shared_sidebars_and_workbench_nav_keep_consistent_padding(self):
        sidebar_css = (app.STATIC_DIR / "site" / "sidebar.css").read_text(
            encoding="utf-8"
        )
        workbench_css = (app.STATIC_DIR / "workbench.css").read_text(
            encoding="utf-8"
        )
        workbench_html = (app.STATIC_DIR / "workbench.html").read_text(
            encoding="utf-8"
        )

        self.assertIn("--sb-pad: 12px;", sidebar_css)
        self.assertIn("padding: 11px var(--sb-pad);", sidebar_css)
        self.assertIn("padding: 10px var(--sb-pad);", sidebar_css)
        self.assertIn("padding: 0 var(--sb-pad);", sidebar_css)
        self.assertIn("padding: 8px var(--sb-pad);", sidebar_css)
        self.assertIn("min-height: 40px;", sidebar_css)
        self.assertIn("button.sb-presence::after", sidebar_css)
        self.assertIn("inset: -6px -4px;", sidebar_css)
        self.assertIn("height: var(--control-height);", workbench_css)

        nav = workbench_html.split('<nav class="wb-nav">', 1)[1].split(
            "</nav>",
            1,
        )[0]
        self.assertEqual(nav.count('aria-label="'), 10)
        self.assertEqual(nav.count('title="'), 10)

    def test_recommended_legacy_icons_use_lucide(self):
        note_html = (app.STATIC_DIR / "note-read.html").read_text(encoding="utf-8")
        note_script = (app.STATIC_DIR / "note-read.js").read_text(encoding="utf-8")
        bookmarks_html = (app.STATIC_DIR / "bookmarks.html").read_text(encoding="utf-8")
        bookmarks_script = (app.STATIC_DIR / "bookmarks.js").read_text(encoding="utf-8")
        bookmarks_css = (app.STATIC_DIR / "bookmarks.css").read_text(encoding="utf-8")
        moments_script = (app.STATIC_DIR / "moments.js").read_text(encoding="utf-8")

        self.assertIn('data-lucide="menu"', note_html)
        self.assertIn('/static/vendor/lucide.min.js', note_html)
        self.assertIn("lucide.createIcons()", note_script)

        self.assertIn('data-lucide="layout-grid"', bookmarks_html)
        self.assertIn('data-lucide="list"', bookmarks_html)
        self.assertIn('data-lucide="loader-circle"', bookmarks_script)
        self.assertIn('data-lucide="check"', bookmarks_script)
        self.assertIn('data-lucide="x"', bookmarks_script)
        self.assertNotIn("◌", bookmarks_script)
        self.assertNotIn("✓", bookmarks_script)
        self.assertNotIn("✕", bookmarks_script)
        self.assertNotIn('content: "▦"', bookmarks_css)
        self.assertNotIn('content: "☷"', bookmarks_css)

        self.assertIn('return "book-open"', moments_script)
        self.assertIn('return "music"', moments_script)
        self.assertIn('return "notebook-pen"', moments_script)
        self.assertNotIn("📖", moments_script)
        self.assertNotIn("📝", moments_script)

    def setUp(self):
        self._temp = tempfile.TemporaryDirectory()
        self._db_patch = patch.object(
            app, "DB_PATH", Path(self._temp.name) / "inventory.db"
        )
        self._db_patch.start()
        app.RATE_LIMITS.clear()
        app.init_db()
        stamp = app.now_text()
        self.member_id = app.execute(
            """INSERT INTO users
                   (username, nickname, password_hash, status, role,
                    created_at, updated_at)
               VALUES (?, ?, ?, 'approved', 'member', ?, ?)""",
            ("member1", "用户甲", "hash", stamp, stamp),
        )
        self.other_id = app.execute(
            """INSERT INTO users
                   (username, nickname, password_hash, status, role,
                    created_at, updated_at)
               VALUES (?, ?, ?, 'approved', 'member', ?, ?)""",
            ("member2", "用户乙", "hash", stamp, stamp),
        )
        self.message_id = app.execute(
            """INSERT INTO site_messages
                   (nickname, content, user_id, status, created_at)
               VALUES (?, ?, ?, 'pending', ?)""",
            ("用户甲", "待审核留言", self.member_id, stamp),
        )
        self.moment_id = app.execute(
            "INSERT INTO moments (content, created_at) VALUES (?, ?)",
            ("动态内容", stamp),
        )
        self.music_id = app.execute(
            """INSERT INTO site_music
                   (title, artist, source_type, source_id, sort_order, created_at)
               VALUES (?, ?, 'url', ?, 0, ?)""",
            ("测试歌曲", "歌手", "https://example.com/test.mp3", stamp),
        )
        self.book_id = app.execute(
            """INSERT INTO books
                   (title, author, format, file_path, sort_order, created_at, updated_at)
               VALUES (?, ?, 'txt', ?, 0, ?, ?)""",
            ("测试书", "作者", "book_files/test.txt", stamp, stamp),
        )
        self.recommendation_id = app.execute(
            """INSERT INTO recommendations
                   (kind, title, url, created_at, updated_at)
               VALUES ('site', ?, ?, ?, ?)""",
            ("测试推荐", "https://example.com/tool", stamp, stamp),
        )

    def tearDown(self):
        self._db_patch.stop()
        self._temp.cleanup()

    def make_handler(self, identity, admin=False, method="GET"):
        handler = object.__new__(app.InventoryHandler)
        handler.command = method
        handler.headers = {"User-Agent": "test", "Host": "example.test"}
        handler.client_address = ("127.0.0.1", 12345)
        handler.session_identity = lambda: identity
        handler.is_admin = lambda: admin
        handler.client_ip = lambda: "127.0.0.1"
        handler.client_port = lambda: 12345
        handler.target_endpoint = lambda: ("example.test", 443)
        handler.client_platform = lambda: "test"
        handler.responses = []
        handler.send_json = lambda status, payload: handler.responses.append(
            (status, payload)
        )
        handler.log_activity = lambda *args, **kwargs: None
        return handler

    def member(self, user_id):
        return {
            "kind": "member",
            "user_id": user_id,
            "username": f"member{user_id}",
            "nickname": f"用户{user_id}",
        }

    def test_message_review_controls_visibility_and_keeps_publish_time(self):
        author = self.make_handler(self.member(self.member_id))
        author.api_site_messages({})
        author_rows = author.responses[-1][1]
        self.assertEqual(len(author_rows), 1)
        published_at = author_rows[0]["created_at"]
        self.assertTrue(author_rows[0]["pending_review"])

        other = self.make_handler(self.member(self.other_id))
        other.api_site_messages({})
        self.assertEqual(other.responses[-1][1], [])

        guest = self.make_handler(None)
        guest.api_site_messages({})
        # 待审的留言对游客也一样不显示
        self.assertEqual(guest.responses[-1][1], [])

        admin = self.make_handler(
            {"kind": "owner", "user_id": 0, "nickname": "管理员"},
            admin=True,
            method="POST",
        )
        admin.api_admin_review_action(
            f"/api/admin/review/{self.message_id}", {"action": "approve"}
        )
        self.assertEqual(admin.responses[-1][1]["status"], "approved")
        other.api_site_messages({})
        visible = other.responses[-1][1]
        self.assertEqual(visible[0]["id"], self.message_id)
        self.assertEqual(visible[0]["created_at"], published_at)
        self.assertFalse(visible[0]["pending_review"])
        self.assertNotIn("reviewed_at", visible[0])

    def test_guest_content_endpoints_hide_actionable_data(self):
        guest = self.make_handler(None)
        guest.api_site_music({})
        music = guest.responses[-1][1][0]
        self.assertEqual(music["url"], "")
        self.assertTrue(music["requires_login"])

        guest.api_books({})
        book = guest.responses[-1][1][0]
        self.assertNotIn("file_url", book)
        self.assertTrue(book["requires_login"])

        guest.api_recommendations({})
        recommendation = guest.responses[-1][1]["items"][0]
        # 网页 / 工具对游客开放点击访问，所以地址照常返回
        self.assertEqual(recommendation["url"], "https://example.com/tool")
        self.assertTrue(recommendation["requires_login"])

        guest.api_moments({})
        moments = guest.responses[-1][1]
        # 「我的动态」不对游客开放：游客接口只回开发日志，post 行整条不返回
        self.assertIsInstance(moments, list)
        self.assertNotIn(self.moment_id, {int(row["id"]) for row in moments})
        self.assertFalse(
            [row for row in moments if (row.get("kind") or "post") == "post"]
        )

        guest.api_site_music_stream(self.music_id)
        self.assertEqual(guest.responses[-1][0], 401)
        self.assertFalse(guest.guest_request_allowed("/games/2048", "GET", None))

    def test_reports_are_open_to_guests_for_every_public_content_type(self):
        """留言 / 动态 / 歌曲 / 书籍 / 推荐内容的举报都对游客开放，不再要求登录。"""
        approved_message_id = app.execute(
            """INSERT INTO site_messages
                   (nickname, content, status, created_at)
               VALUES ('游客', '公开留言', 'approved', ?)""",
            (app.now_text(),),
        )
        guest = self.make_handler(None, method="POST")
        with patch.object(app, "notify_async", return_value=False):
            for target_type, target_key, reason in (
                ("book", self.book_id, "侵权或隐私"),
                ("recommendation", self.recommendation_id, "诈骗广告"),
                ("music", self.music_id, "侵权或隐私"),
                ("moment", self.moment_id, "违法违规"),
                ("message", approved_message_id, "违法违规"),
            ):
                guest.api_site_report_create(
                    {
                        "target_type": target_type,
                        "target_key": str(target_key),
                        "reason": reason,
                    }
                )
        statuses = [guest.responses[-offset][0] for offset in range(5, 0, -1)]
        self.assertEqual(statuses, [200] * 5)
        self.assertEqual(
            app.query_one("SELECT COUNT(*) AS n FROM content_reports")["n"], 5
        )
        # 待审留言依然不能举报：这是「对象不合法」，和登不登录无关
        guest.api_site_report_create(
            {
                "target_type": "message",
                "target_key": str(self.message_id),
                "reason": "违法违规",
            }
        )
        self.assertEqual(guest.responses[-1][0], 400)

    def test_log_retention_default_is_six_months(self):
        self.assertEqual(app.LOG_RETENTION_DAYS, 180)

    def test_device_info_label(self):
        """移动端优先型号/系统，PC 端优先浏览器名称，再回退系统。"""
        windows = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/124.0.0.0"
        android = "Mozilla/5.0 (Linux; Android 14; Pixel 7) Mobile Safari/537.36"
        iphone = "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Mobile/15E148"
        ipad_new = (
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 "
            "(KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
        )
        mac = (
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 "
            "(KHTML, like Gecko) Version/18.0 Safari/605.1.15"
        )
        linux = "Mozilla/5.0 (X11; Linux x86_64; rv:142.0) Gecko/20100101 Firefox/142.0"
        chromeos = (
            "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 "
            "(KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36"
        )
        # 鸿蒙 4.x 及以下的 UA 里同时带 Android，必须优先判成鸿蒙
        harmony4 = (
            "Mozilla/5.0 (Linux; Android 12; HarmonyOS; ALN-AL80; HMSCore 6.12.0.302) "
            "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/99.0.4844.88 "
            "HuaweiBrowser/14.0.5.302 Mobile Safari/537.36"
        )
        open_harmony = (
            "Mozilla/5.0 (Phone; OpenHarmony 5.0) AppleWebKit/537.36 (KHTML, like Gecko) "
            "Chrome/114.0.0.0 Safari/537.36 ArkWeb/4.1.6.1 Mobile"
        )
        self.assertEqual(app.device_info_label(windows), "来自 Chrome")
        self.assertEqual(app.device_info_label(android), "来自 Pixel 7")
        self.assertEqual(app.device_info_label(iphone), "来自 iPhone")
        self.assertEqual(app.device_info_label(ipad_new), "来自 iPhone")
        self.assertEqual(app.device_info_label(mac), "来自 Safari")
        self.assertEqual(app.device_info_label(linux), "来自 Firefox")
        self.assertEqual(app.device_info_label(chromeos), "来自 Chrome")
        self.assertEqual(app.device_info_label(harmony4), "来自 ALN-AL80")
        self.assertEqual(app.device_info_label(open_harmony), "来自 鸿蒙")
        self.assertEqual(app.device_info_label("harmonyos"), "来自 鸿蒙")
        self.assertEqual(app.device_info_label(""), "来自 Web")

    @patch.object(app, "rate_allow", return_value=True)
    def test_message_device_info_is_always_auto(self, _rate):
        """
        留言的设备平台：默认不公开（落空串），勾了 show_device 才按 UA 自动识别；
        任何账号传入的 device_info 都会被忽略。
        """
        auto = self.make_handler(self.member(self.member_id), method="POST")
        with patch.object(app, "notify_async", return_value=False):
            # 没勾「设备平台」→ 不公开，落空串
            auto.api_site_message_create({"content": "会员未公开", "files": []})
            # 勾了「设备平台」→ 按 UA 自动识别（测试里的 UA 是 test → 来自 Web）
            auto.api_site_message_create(
                {"content": "会员留言", "files": [], "show_device": True}
            )
        self.assertEqual(
            app.query_one(
                "SELECT device_info FROM site_messages WHERE content = ?",
                ("会员未公开",),
            )["device_info"],
            "",
        )
        row = app.query_one(
            "SELECT device_info FROM site_messages WHERE content = ?", ("会员留言",)
        )
        self.assertEqual(row["device_info"], "来自 Web")

        forged = self.make_handler(self.member(self.other_id), method="POST")
        with patch.object(app, "notify_async", return_value=False):
            forged.api_site_message_create(
                {
                    "content": "伪造设备",
                    "files": [],
                    "show_device": True,
                    "device_info": "iQOO 12 Pro",
                }
            )
        row = app.query_one(
            "SELECT device_info FROM site_messages WHERE content = ?", ("伪造设备",)
        )
        self.assertEqual(row["device_info"], "来自 Web")

        admin_identity = {"kind": "owner", "user_id": 0, "nickname": "管理员"}
        admin = self.make_handler(admin_identity, admin=True, method="POST")
        with patch.object(app, "notify_async", return_value=False):
            admin.api_site_message_create(
                {
                    "content": "管理员留言",
                    "files": [],
                    "show_device": True,
                    "device_info": "iQOO 12 Pro",
                }
            )
            # 自定义名称已经下线 → 一律使用自动识别
            admin.api_site_message_create(
                {
                    "content": "管理员留空",
                    "files": [],
                    "show_device": True,
                    "device_info": "   ",
                }
            )
            # 没勾「设备平台」：自定义名称也不公开
            admin.api_site_message_create(
                {
                    "content": "管理员未公开",
                    "files": [],
                    "device_info": "iQOO 12 Pro",
                }
            )
        self.assertEqual(
            app.query_one(
                "SELECT device_info FROM site_messages WHERE content = ?",
                ("管理员留言",),
            )["device_info"],
            "来自 Web",
        )
        self.assertEqual(
            app.query_one(
                "SELECT device_info FROM site_messages WHERE content = ?",
                ("管理员留空",),
            )["device_info"],
            "来自 Web",
        )
        self.assertEqual(
            app.query_one(
                "SELECT device_info FROM site_messages WHERE content = ?",
                ("管理员未公开",),
            )["device_info"],
            "",
        )

        # 列表接口把设备信息一起下发给前端
        board = self.make_handler(admin_identity, admin=True)
        board.api_site_messages({})
        rows = board.responses[-1][1]
        target = [row for row in rows if row["content"] == "管理员留言"][0]
        self.assertEqual(target["device_info"], "来自 Web")
        auto_row = [row for row in rows if row["content"] == "伪造设备"][0]
        self.assertEqual(auto_row["device_info"], "来自 Web")

    @patch.object(app, "rate_allow", return_value=True)
    def test_custom_device_name_permission_is_removed(self, _rate):
        """设备平台只保留自动识别，账号权限里不再提供自定义名称能力。"""
        self.assertNotIn("site:device_name", app.PERMISSION_LABELS)
        self.assertNotIn("site:device_name", app.GRANTABLE_PERMISSIONS)
        self.assertNotIn("site:device_name", app.MEMBER_ROLE_PERMISSIONS)

    def test_moment_device_info_is_auto_and_survives_other_edits(self):
        """
        动态的设备平台：默认不公开；public 开关只控制自动识别结果是否公开；
        不带 show_device 的编辑（例如置顶）不会覆盖原值。
        """
        admin_identity = {"kind": "owner", "user_id": 0, "nickname": "管理员"}
        member = self.make_handler(self.member(self.member_id), method="POST")
        with patch.object(app, "notify_async", return_value=False):
            member.api_moment_create(
                {
                    "content": "会员动态",
                    "images": [],
                    "show_device": True,
                    "device_info": "iQOO 12 Pro",
                }
            )
            member.api_moment_create({"content": "会员未公开", "images": []})
        self.assertEqual(
            app.query_one(
                "SELECT device_info FROM moments WHERE content = ?", ("会员动态",)
            )["device_info"],
            "来自 Web",
        )
        self.assertEqual(
            app.query_one(
                "SELECT device_info FROM moments WHERE content = ?", ("会员未公开",)
            )["device_info"],
            "",
        )

        admin = self.make_handler(admin_identity, admin=True, method="POST")
        with patch.object(app, "notify_async", return_value=False):
            admin.api_moment_create(
                {
                    "content": "管理员动态",
                    "images": [],
                    "show_device": True,
                    "device_info": "iQOO 12 Pro",
                }
            )
        moment_id = int(
            app.query_one(
                "SELECT id FROM moments WHERE content = ?", ("管理员动态",)
            )["id"]
        )
        self.assertEqual(
            app.query_one(
                "SELECT device_info FROM moments WHERE id = ?", (moment_id,)
            )["device_info"],
            "来自 Web",
        )

        def patch_moment(payload):
            editor = self.make_handler(admin_identity, admin=True, method="PATCH")
            with patch.object(app, "get_payload", return_value=payload):
                editor.api_moment_item(f"/api/moments/{moment_id}")
            self.assertEqual(editor.responses[-1][0], 200)

        # 只改置顶：payload 里没有 show_device，原设备信息保持不变
        patch_moment({"content": "管理员动态", "pinned": True})
        self.assertEqual(
            app.query_one(
                "SELECT device_info FROM moments WHERE id = ?", (moment_id,)
            )["device_info"],
            "来自 Web",
        )
        # 客户端仍传 device_info 也会被忽略，重新按 UA 自动识别
        patch_moment({"content": "管理员动态", "show_device": True, "device_info": ""})
        self.assertEqual(
            app.query_one(
                "SELECT device_info FROM moments WHERE id = ?", (moment_id,)
            )["device_info"],
            "来自 Web",
        )
        # 关掉「设备平台」→ 不再公开（落空串）
        patch_moment({"content": "管理员动态", "show_device": False})
        self.assertEqual(
            app.query_one(
                "SELECT device_info FROM moments WHERE id = ?", (moment_id,)
            )["device_info"],
            "",
        )

        board = self.make_handler(self.member(self.member_id))
        board.api_moments({})
        rows = board.responses[-1][1]
        target = [row for row in rows if int(row["id"]) == moment_id][0]
        self.assertEqual(target["device_info"], "")

    def test_recommendation_badges_split_between_web_and_resource(self):
        """推荐提醒按内容拆开：站内分享只算「站内」那一栏，点开一栏只清一栏。"""
        stamp = app.now_text()
        resource_recommendation_id = app.execute(
            """INSERT INTO recommendations
                   (kind, title, resource_type, resource_id, created_at, updated_at)
               VALUES ('resource', '分享的笔记', 'note', 1, ?, ?)""",
            (stamp, stamp),
        )
        app.add_user_notification(
            self.member_id,
            "recommendation_new",
            "recommendations",
            self.recommendation_id,
            "管理员",
            "新增了一条内容",
        )
        app.add_user_notification(
            self.member_id,
            "recommendation_new",
            "recommendations",
            resource_recommendation_id,
            "管理员",
            "新增了一条内容",
        )
        handler = self.make_handler(self.member(self.member_id))
        summary = handler.notification_summary()
        # 总数保持不变（首页「推荐」入口用的是它），另外两栏各算各的
        self.assertEqual(summary["recommendations"], 2)
        self.assertEqual(summary["recommendation_web"], 1)
        self.assertEqual(summary["recommendation_resource"], 1)

        # 点开「站内」：只清站内那一半，网页的角标留着
        handler.api_site_notifications_seen(
            {"module": "recommendations", "scope": "resource"}
        )
        self.assertEqual(handler.responses[-1][0], 200)
        summary = handler.notification_summary()
        self.assertEqual(summary["recommendation_resource"], 0)
        self.assertEqual(summary["recommendation_web"], 1)
        self.assertEqual(summary["recommendations"], 1)

        # 点开「网页」：清掉另一半
        handler.api_site_notifications_seen(
            {"module": "recommendations", "scope": "web"}
        )
        summary = handler.notification_summary()
        self.assertEqual(summary["recommendation_web"], 0)
        self.assertEqual(summary["recommendations"], 0)
        self.assertEqual(
            app.query_one(
                """SELECT COUNT(*) AS n FROM user_notifications
                   WHERE user_id = ? AND seen_at IS NULL""",
                (self.member_id,),
            )["n"],
            0,
        )

    def test_back_to_top_is_loaded_on_content_pages(self):
        pages = (
            "messages.html",
            "moments.html",
            "music.html",
            "books.html",
            "recommendations.html",
        )
        for page in pages:
            text = (app.STATIC_DIR / page).read_text(encoding="utf-8")
            self.assertIn("/static/site/back-to-top.js", text)
        script = (app.STATIC_DIR / "site" / "back-to-top.js").read_text(
            encoding="utf-8"
        )
        self.assertIn("errorjumpvisibilitychange", script)
        self.assertIn(".site-back-top[hidden]", script)
        # 各页的全局 [hidden]{display:none !important} 会让按钮在隐藏时真的
        # display:none，Chrome 对 display:none 的元素不跑过渡，淡入淡出就没了
        self.assertIn("display:inline-flex!important", script)

    def test_fresh_notifications_use_visible_three_pulse_read_timing(self):
        pages = (
            "messages.html",
            "moments.html",
            "music.html",
            "books.html",
            "recommendations.html",
        )
        for page in pages:
            text = (app.STATIC_DIR / page).read_text(encoding="utf-8")
            self.assertIn("/static/site/fresh-visibility.js", text)
            self.assertNotIn("/static/site/notify-seen.js", text)
        script = (app.STATIC_DIR / "site" / "fresh-visibility.js").read_text(
            encoding="utf-8"
        )
        self.assertIn("READ_PULSES = 3", script)
        self.assertIn("PULSE_MS = 1200", script)
        self.assertIn("entry.onVisible(entry.node)", script)
        self.assertIn("errorj-recommend-visibility", script)
        for module, removed_replay in (
            ("messages", "replayReplyBlink"),
            ("moments", "replayCommentBlink"),
        ):
            page_script = (app.STATIC_DIR / (module + ".js")).read_text(
                encoding="utf-8"
            )
            self.assertNotIn('addEventListener("touchstart", clear', page_script)
            self.assertNotIn('addEventListener("mouseenter", clear', page_script)
            self.assertNotIn(removed_replay, page_script)
            self.assertIn("ErrorFreshVisibility.watch", page_script)
        for stylesheet in ("messages.css", "moments.css"):
            css = (app.STATIC_DIR / stylesheet).read_text(encoding="utf-8")
            self.assertIn("1.2s ease-in-out 3", css)
            self.assertNotIn("1s ease-in-out 3", css)
        fresh_cards = (app.STATIC_DIR / "site" / "fresh-cards.js").read_text(
            encoding="utf-8"
        )
        focus_target = (
            app.STATIC_DIR / "site" / "focus-target.js"
        ).read_text(encoding="utf-8")
        for script in (fresh_cards, focus_target):
            self.assertNotIn('addEventListener("mouseenter"', script)
            self.assertNotIn('addEventListener("click"', script)
        fresh_css = (
            app.STATIC_DIR / "site" / "fresh-cards.css"
        ).read_text(encoding="utf-8")
        self.assertIn("1.2s ease-in-out 3", fresh_css)
        map_css = (app.STATIC_DIR / "map.css").read_text(encoding="utf-8")
        self.assertIn("mpPinPulse 1.2s ease-in-out 3", map_css)

    def test_button_effect_layers_do_not_capture_label_text(self):
        script = (app.STATIC_DIR / "site" / "button-effects.js").read_text(
            encoding="utf-8"
        )
        self.assertIn('layer = document.createElement("i")', script)
        self.assertIn('ripple = document.createElement("i")', script)
        css = (app.STATIC_DIR / "site" / "button-effects.css").read_text(
            encoding="utf-8"
        )
        self.assertIn(
            ".fx-liquid-host > :not(.fx-liquid-layer):not(.fx-state-mark)",
            css,
        )
        page = (app.STATIC_DIR / "bookmarks.html").read_text(encoding="utf-8")
        self.assertIn('id="checkLinksLabel"', page)

    def test_report_modal_has_explicit_hidden_rule(self):
        css = (app.STATIC_DIR / "site" / "report.css").read_text(encoding="utf-8")
        self.assertIn(".er-report-overlay[hidden]", css)

    def test_global_modals_use_short_entry_motion(self):
        css = (app.STATIC_DIR / "styles.css").read_text(encoding="utf-8")
        self.assertIn(
            ".modal-overlay:not([hidden]) .modal",
            css,
        )
        self.assertIn(
            "animation: modal-panel-in var(--dur-base) var(--ease-out-strong)",
            css,
        )
        self.assertIn("transform: translateY(4px) scale(0.97)", css)
        self.assertIn("@media (prefers-reduced-motion: reduce)", css)
        self.assertIn("modal-overlay-fade-in var(--dur-fast) ease", css)

    def test_routed_pages_do_not_use_native_dialogs(self):
        files = (
            "messages.js",
            "moments.js",
            "prompts.js",
            "recommendations.js",
            "workbench.js",
            "start.js",
            "site/report.js",
            "site/share.js",
        )
        native = ("window.alert(", "window.confirm(", "window.prompt(")
        for relative in files:
            text = (app.STATIC_DIR / relative).read_text(encoding="utf-8")
            for marker in native:
                self.assertNotIn(marker, text, relative)

    def test_error_dialog_is_loaded_on_interactive_pages(self):
        files = (
            "messages.html",
            "moments.html",
            "music.html",
            "books.html",
            "notes.html",
            "recommendations.html",
            "workbench.html",
        )
        for relative in files:
            text = (app.STATIC_DIR / relative).read_text(encoding="utf-8")
            self.assertIn("/static/site/dialog.js", text, relative)

    def test_home_footer_only_keeps_icp_record(self):
        html = (app.STATIC_DIR / "site" / "site.html").read_text(encoding="utf-8")
        self.assertIn("陕ICP备2026028018号-1", html)
        self.assertIn('id="homeReportLink"', html)
        self.assertIn('href="mailto:2873523107@qq.com"', html)
        self.assertNotIn("时光流转，愿你与珍爱之人，能够再次重逢。", html)
        self.assertNotIn("网页字体为 vivo Sans", html)
        css = (app.STATIC_DIR / "site" / "showcase.css").read_text(encoding="utf-8")
        self.assertIn(".home-footer {", css)
        start = css.index(".home-footer {")
        end = css.index("}", start)
        footer_rule = css[start:end]
        self.assertNotIn("position: fixed", footer_rule)
        self.assertIn("position: relative", footer_rule)
        self.assertIn(".home-footer-inner {", css)
        inner_start = css.index(".home-footer-inner {")
        inner_end = css.index("}", inner_start)
        inner_rule = css[inner_start:inner_end]
        self.assertIn("justify-content: center", inner_rule)

    def test_back_to_top_outline_progress_frosted_glass_and_home_footer_top_glow(self):
        fonts_css = (app.STATIC_DIR / "fonts.css").read_text(encoding="utf-8")
        self.assertIn("--back-top-surface: rgba(255, 255, 255, 0.80);", fonts_css)
        self.assertIn("--back-top-surface: rgba(22, 26, 34, 0.72);", fonts_css)
        self.assertIn("--back-top-progress: #0969da;", fonts_css)
        self.assertIn("--back-top-progress: #58a6ff;", fonts_css)
        self.assertIn("backdrop-filter: blur(12px) saturate(1.3);", fonts_css)
        self.assertIn(".site-back-top svg:not(.site-back-top-ring)", fonts_css)
        self.assertIn(".site-back-top > .site-back-top-ring", fonts_css)
        self.assertIn(".site-back-top.is-pending > .site-back-top-ring", fonts_css)

        back_top_js = (app.STATIC_DIR / "site" / "back-to-top.js").read_text(
            encoding="utf-8"
        )
        self.assertIn("site-back-top-ring", back_top_js)
        self.assertIn("site-back-top-progress", back_top_js)
        self.assertIn("buildRoundedRectPath", back_top_js)
        self.assertIn("updateProgressRing", back_top_js)
        self.assertIn("scheduleSync", back_top_js)

        home_html = (app.STATIC_DIR / "site" / "site.html").read_text(encoding="utf-8")
        self.assertIn('id="homeBackTopBtn"', home_html)
        self.assertIn("home-footer-actions", home_html)
        self.assertNotIn("/static/site/back-to-top.js", home_html)
        self.assertLess(
            home_html.index('id="homeReportLink"'),
            home_html.index('id="homeBackTopBtn"'),
        )

        showcase_css = (app.STATIC_DIR / "site" / "showcase.css").read_text(
            encoding="utf-8"
        )
        self.assertIn(".home-footer-top-btn.is-at-bottom", showcase_css)
        self.assertIn("homeFooterTopGlowLight", showcase_css)
        self.assertIn("homeFooterTopGlowDark", showcase_css)
        self.assertIn("homeFooterTopShimmer", showcase_css)

        site_js = (app.STATIC_DIR / "site" / "site.js").read_text(encoding="utf-8")
        self.assertIn('document.getElementById("homeBackTopBtn")', site_js)
        self.assertIn('classList.toggle("is-at-bottom", atBottom)', site_js)
        self.assertIn("window.scrollTo({ top: 0, behavior:", site_js)

    def test_public_security_filing_link_and_icon_on_home_and_start(self):
        home = (app.STATIC_DIR / "site" / "site.html").read_text(encoding="utf-8")
        start = (app.STATIC_DIR / "start.html").read_text(encoding="utf-8")
        url = "https://beian.mps.gov.cn/#/query/webSearch?code=61048102000236"
        for html in (home, start):
            self.assertIn(url, html)
            self.assertIn("陕公网安备61048102000236号", html)
            self.assertIn('rel="noreferrer" target="_blank"', html)
            self.assertIn("/static/site/gongan-beian.png", html)
        self.assertIn('id="spFooterClose"', start)
        self.assertNotIn('id="spFooterClose"', home)

        icon = app.STATIC_DIR / "site" / "gongan-beian.png"
        self.assertTrue(icon.is_file())
        self.assertTrue(icon.read_bytes().startswith(b"\x89PNG\r\n\x1a\n"))

        site_css = (app.STATIC_DIR / "site" / "site.css").read_text(encoding="utf-8")
        record_rule = site_css[
            site_css.index(".landing-record {") : site_css.index("}", site_css.index(".landing-record {"))
        ]
        self.assertIn("display: flex", record_rule)
        self.assertIn("flex-wrap: wrap", record_rule)
        self.assertIn(
            "bottom: max(10px, env(safe-area-inset-bottom, 0px));", site_css
        )
        self.assertIn("bottom: max(14px, env(safe-area-inset-bottom, 0px));", site_css)
        self.assertIn(".landing-record-police img", site_css)
        start_css = (app.STATIC_DIR / "start.css").read_text(encoding="utf-8")
        self.assertIn(".ls-footer-police img", start_css)
        self.assertIn("flex-wrap: wrap", start_css)

    def test_notification_summary_includes_all_admin_queues(self):
        stamp = app.now_text()
        app.execute(
            """INSERT INTO users
                   (username, nickname, password_hash, status, role, created_at, updated_at)
               VALUES ('pending1', '待审用户', 'hash', 'pending', 'member', ?, ?)""",
            (stamp, stamp),
        )
        app.execute(
            """INSERT INTO site_messages
                   (nickname, content, user_id, status, created_at)
               VALUES ('用户甲', '第二条待审留言', ?, 'pending', ?)""",
            (self.member_id, stamp),
        )
        app.execute(
            """INSERT INTO content_reports
                   (target_type, target_key, target_title, reason, status, created_at)
               VALUES ('recommendation', '1', '测试推荐', '违法违规', 'pending', ?)""",
            (stamp,),
        )
        handler = self.make_handler(
            {"kind": "owner", "user_id": 0, "nickname": "管理员"}, admin=True
        )
        summary = handler.notification_summary()
        self.assertTrue(summary["admin"])
        self.assertEqual(summary["pending_users"], 1)
        self.assertEqual(summary["pending_reviews"], 2)
        self.assertEqual(summary["pending_reports"], 1)
        self.assertEqual(summary["workbench"], 4)

    def test_notification_summary_tracks_member_interactions(self):
        app.add_user_notification(
            self.member_id, "message_reply", "messages", self.message_id, "用户乙", "回复了你"
        )
        app.add_user_notification(
            self.member_id, "moment_comment", "moments", self.moment_id, "用户乙", "评论了你的动态"
        )
        app.add_user_notification(
            self.member_id, "message_like", "messages", self.message_id, "用户乙", "点赞了你的留言"
        )
        app.add_user_notification(
            self.member_id, "moment_new", "moments", self.moment_id, "管理员", "更新了动态"
        )
        handler = self.make_handler(self.member(self.member_id))
        summary = handler.notification_summary()
        self.assertFalse(summary["admin"])
        self.assertEqual(summary["messages"], 1)
        self.assertEqual(summary["moments"], 1)
        self.assertEqual(summary["workbench"], 0)

    def test_ip_region_visibility_defaults_to_private(self):
        handler = self.make_handler(self.member(self.member_id), method="POST")
        with patch.object(app, "notify_async", return_value=False):
            handler.api_site_message_create(
                {"content": "属地默认测试", "files": []}
            )
        row = app.query_one(
            "SELECT show_region FROM site_messages WHERE content = ?",
            ("属地默认测试",),
        )
        self.assertEqual(int(row["show_region"]), 0)

        with patch.object(app, "notify_async", return_value=False):
            handler.api_site_message_create(
                {"content": "属地主动公开测试", "files": [], "show_region": True}
            )
        row = app.query_one(
            "SELECT show_region FROM site_messages WHERE content = ?",
            ("属地主动公开测试",),
        )
        self.assertEqual(int(row["show_region"]), 1)

    def test_ip_region_checkboxes_default_unchecked(self):
        messages_html = (app.STATIC_DIR / "messages.html").read_text(encoding="utf-8")
        moments_html = (app.STATIC_DIR / "moments.html").read_text(encoding="utf-8")
        self.assertNotIn('id="msgShowRegion" checked', messages_html)
        self.assertNotIn('id="momentShowRegion" checked', moments_html)
        for filename in ("messages.js", "moments.js"):
            text = (app.STATIC_DIR / filename).read_text(encoding="utf-8")
            self.assertNotIn("errorShowRegion", text)

    def test_changelog_importer_uses_full_timestamp(self):
        script = (app.BASE_DIR / "tools" / "import_changelog_moments.py").read_text(
            encoding="utf-8"
        )
        self.assertIn("key = stamp", script)
        self.assertNotIn("stamp[11:13]", script)
        self.assertIn("force_dates", script)
        self.assertIn("DELETE FROM moments", script)

    def test_public_changelog_copy_is_rewritten_without_long_private_address(self):
        conn = sqlite3.connect(":memory:")
        conn.execute(
            "CREATE TABLE moments (kind TEXT, created_at TEXT, content TEXT)"
        )
        conn.executemany(
            "INSERT INTO moments(kind, created_at, content) VALUES ('log', ?, ?)",
            (
                (
                    "2026-11-17 00:06:23",
                    "【更新日志】旧内容\n\n人格提示词的长度上限从 7000 字提高到 24000 字。",
                ),
                (
                    "2026-11-17 00:11:00",
                    "【更新日志】旧内容\n\n手动群黑话候选、审核、存储和命中注入已下线。"
                    "“爸爸”是管理员允许的称呼。",
                ),
            ),
        )
        app.migrate_public_changelog_copy(conn)
        rows = conn.execute(
            "SELECT content FROM moments ORDER BY created_at"
        ).fetchall()
        conn.close()
        self.assertEqual(len(rows), 2)
        self.assertTrue(all("爸爸" not in row[0] for row in rows))
        self.assertNotIn("7000 字", rows[0][0])

    def test_moments_mobile_layout_has_no_comment_controls(self):
        css = (app.STATIC_DIR / "moments.css").read_text(encoding="utf-8")
        script = (app.STATIC_DIR / "moments.js").read_text(encoding="utf-8")
        self.assertIn(".mo-compose-toolbar", css)
        self.assertNotIn(".mo-comment-submit", css)
        self.assertNotIn("CommentForm", script)
        self.assertIn("scrollIntoView", script)

    def test_relative_time_is_shared_with_exact_time_tooltip(self):
        relative = (app.STATIC_DIR / "site" / "relative-time.js").read_text(
            encoding="utf-8"
        )
        self.assertIn("var MAX_DAYS = 999999;", relative)
        self.assertIn(
            'tooltip.className = "error-relative-time-tooltip";',
            relative,
        )
        self.assertIn('node.dataset.exactTime = exact;', relative)
        self.assertIn("function formatCalendar(value)", relative)
        self.assertIn('if (dayDiff === 1) return "昨天";', relative)
        self.assertIn('if (dayDiff === 2) return "前天";', relative)
        sidebar_css = (app.STATIC_DIR / "site" / "sidebar.css").read_text(
            encoding="utf-8"
        )
        self.assertIn(".error-relative-time-tooltip", sidebar_css)
        self.assertIn(':root[data-theme="dark"] .error-relative-time-tooltip', sidebar_css)
        self.assertNotIn("text-decoration: underline", sidebar_css)
        self.assertIn("cursor: help;", sidebar_css)
        for filename in ("moments.js", "messages.js"):
            script = (app.STATIC_DIR / filename).read_text(encoding="utf-8")
            self.assertIn("window.ErrorRelativeTime", script)
            self.assertIn("formatCalendar", script)
            self.assertIn("timeNode(", script)
            html = (app.STATIC_DIR / filename.replace(".js", ".html")).read_text(
                encoding="utf-8"
            )
            self.assertLess(
                html.index("/static/site/relative-time.js"),
                html.index("/static/" + filename),
            )
            self.assertLess(
                html.index("/static/site/device-info.js"),
                html.index("/static/" + filename),
            )
        sidebar = (app.STATIC_DIR / "site" / "sidebar.js").read_text(
            encoding="utf-8"
        )
        self.assertIn("attachActivityTime", sidebar)
        self.assertIn("window.ErrorRelativeTime.attach", sidebar)


class RegistrationLimitTests(unittest.TestCase):
    def test_rate_allow_survives_large_key_space(self):
        """大量不同 key 出现时不能把别人的限速计数一起清掉。"""
        saved = {key: list(value) for key, value in app.RATE_LIMITS.items()}
        try:
            app.RATE_LIMITS.clear()
            now = time.time()
            for index in range(6000):
                app.RATE_LIMITS[f"bulk:{index}"] = [now]
            results = [app.rate_allow("register", "203.0.113.77", 3, 3600) for _ in range(4)]
        finally:
            app.RATE_LIMITS.clear()
            app.RATE_LIMITS.update(saved)
        self.assertEqual(results, [True, True, True, False])

    def test_registration_block_reason_reports_daily_limit(self):
        with patch.object(
            app, "query_one", return_value={"n": app.REGISTRATION_LIMIT_PER_WINDOW}
        ):
            reason = app.registration_block_reason("203.0.113.9")
        self.assertIn("24 小时", reason)

    def test_registration_block_reason_reports_pending_request(self):
        with patch.object(app, "query_one", side_effect=[{"n": 0}, {"n": 1}]):
            reason = app.registration_block_reason("203.0.113.9")
        self.assertIn("等待审核", reason)

    def test_registration_block_reason_allows_when_clean(self):
        with patch.object(app, "query_one", return_value={"n": 0}):
            self.assertEqual("", app.registration_block_reason("203.0.113.9"))

    def test_register_handler_returns_429_when_quota_reached(self):
        handler = object.__new__(app.InventoryHandler)
        handler.client_ip = lambda: "203.0.113.9"
        message = "同一个网络 24 小时内最多提交 3 次注册申请，请明天再试。"
        with patch.object(app, "rate_allow", return_value=True), patch.object(
            app, "registration_block_reason", return_value=message
        ), patch.object(app.InventoryHandler, "log_activity"), patch.object(
            app, "api_error"
        ) as api_error:
            handler.api_register({"username": "someone", "password": "abcdefgh"})
        api_error.assert_called_once_with(handler, 429, message)


class AdminSessionIpBindingTests(unittest.TestCase):
    """管理员会话绑定登录来源 IP：换网络就要求重新登录。"""

    def _handler(self, ip):
        handler = object.__new__(app.InventoryHandler)
        handler.client_ip = lambda: ip
        handler.cookies = lambda: {app.AUTH_COOKIE: "token"}
        return handler

    def _session(self, sid, kind, user_id, ip):
        return {
            "sid": sid,
            "kind": kind,
            "user_id": user_id,
            "expires_at": time.time() + 600,
            "ip": ip,
        }

    def test_owner_session_dropped_when_source_ip_changes(self):
        handler = self._handler("10.9.9.9")
        with patch.dict(app.AUTH_STATE, {"enabled": True}), patch.object(
            app,
            "verify_session_token",
            return_value={"kind": "owner", "user_id": 0, "sid": "s1"},
        ), patch.object(
            app, "session_row", return_value=self._session("s1", "owner", 0, "1.2.3.4")
        ), patch.object(app, "delete_session") as delete_session, patch.object(
            app.InventoryHandler, "log_activity"
        ):
            self.assertIsNone(handler.session_identity())
        delete_session.assert_called_once_with("s1")

    def test_owner_session_kept_when_source_ip_matches(self):
        handler = self._handler("1.2.3.4")
        with patch.dict(app.AUTH_STATE, {"enabled": True}), patch.object(
            app,
            "verify_session_token",
            return_value={"kind": "owner", "user_id": 0, "sid": "s1"},
        ), patch.object(
            app, "session_row", return_value=self._session("s1", "owner", 0, "1.2.3.4")
        ), patch.object(app, "delete_session") as delete_session:
            identity = handler.session_identity()
        self.assertEqual(identity["kind"], "owner")
        delete_session.assert_not_called()

    def test_owner_session_without_recorded_ip_still_works(self):
        handler = self._handler("10.9.9.9")
        with patch.dict(app.AUTH_STATE, {"enabled": True}), patch.object(
            app,
            "verify_session_token",
            return_value={"kind": "owner", "user_id": 0, "sid": "s1"},
        ), patch.object(
            app, "session_row", return_value=self._session("s1", "owner", 0, None)
        ), patch.object(app, "delete_session") as delete_session:
            identity = handler.session_identity()
        self.assertEqual(identity["kind"], "owner")
        delete_session.assert_not_called()

    def test_member_user_with_admin_permission_is_ip_bound(self):
        handler = self._handler("10.9.9.9")
        with patch.dict(app.AUTH_STATE, {"enabled": True}), patch.object(
            app,
            "verify_session_token",
            return_value={"kind": "member", "user_id": 7, "sid": "s2"},
        ), patch.object(
            app, "session_row", return_value=self._session("s2", "member", 7, "1.2.3.4")
        ), patch.object(
            app,
            "query_one",
            return_value={"id": 7, "username": "helper", "nickname": None, "status": "approved"},
        ), patch.object(
            app, "user_has_permission", return_value=True
        ), patch.object(app, "delete_session") as delete_session, patch.object(
            app.InventoryHandler, "log_activity"
        ):
            self.assertIsNone(handler.session_identity())
        delete_session.assert_called_once_with("s2")

    def test_plain_member_session_is_not_ip_bound(self):
        handler = self._handler("10.9.9.9")
        with patch.dict(app.AUTH_STATE, {"enabled": True}), patch.object(
            app,
            "verify_session_token",
            return_value={"kind": "member", "user_id": 8, "sid": "s3"},
        ), patch.object(
            app, "session_row", return_value=self._session("s3", "member", 8, "1.2.3.4")
        ), patch.object(
            app,
            "query_one",
            return_value={"id": 8, "username": "guest1", "nickname": None, "status": "approved"},
        ), patch.object(
            app, "user_has_permission", return_value=False
        ), patch.object(app, "delete_session") as delete_session:
            identity = handler.session_identity()
        self.assertEqual(identity["kind"], "member")
        delete_session.assert_not_called()


class AuthSecretStorageTests(unittest.TestCase):
    """会话签名密钥要能稳定持久化，否则每次重启都会把所有人踢下线。"""

    def test_secret_is_generated_and_saved_to_database(self):
        saved = []
        with patch.object(app, "query_one", return_value=None), patch.object(
            app, "execute", side_effect=lambda sql, params=(): saved.append(params)
        ):
            secret = app.stored_auth_secret()
        self.assertEqual(len(secret), 64)
        self.assertEqual(saved, [(app.AUTH_SECRET_KEY, secret)])

    def test_saved_secret_is_reused(self):
        with patch.object(app, "query_one", return_value={"value": "saved-secret"}), patch.object(
            app, "execute"
        ) as execute:
            self.assertEqual(app.stored_auth_secret(), "saved-secret")
        execute.assert_not_called()

    def test_authoritative_secret_is_mirrored_into_database(self):
        saved = []
        with patch.object(app, "query_one", return_value={"value": "old"}), patch.object(
            app, "execute", side_effect=lambda sql, params=(): saved.append(params)
        ):
            secret = app.stored_auth_secret("from-file")
        self.assertEqual(secret, "from-file")
        self.assertEqual(saved, [(app.AUTH_SECRET_KEY, "from-file")])

    def test_database_failure_still_returns_usable_secret(self):
        with patch.object(app, "query_one", side_effect=app.sqlite3.Error("boom")):
            self.assertEqual(len(app.stored_auth_secret("env-secret")), len("env-secret"))


class AdminPasswordChangeTests(unittest.TestCase):
    """站内改管理员密码：写进 auth.json、立即生效、只允许站长操作。"""

    def _handler(self):
        handler = object.__new__(app.InventoryHandler)
        handler.client_ip = lambda: "111.19.28.219"
        handler.cookies = lambda: {}
        return handler

    def test_save_auth_password_writes_hash_and_updates_memory(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "auth.json"
            with patch.object(app, "AUTH_PATH", path), patch.dict(
                app.AUTH_STATE, {"enabled": False, "password_hash": "", "secret": ""}
            ):
                app.save_auth_password("brand-new-pass")
                saved = json.loads(path.read_text(encoding="utf-8"))
                self.assertTrue(
                    app.verify_password_hash("brand-new-pass", saved["password_hash"])
                )
                self.assertTrue(app.AUTH_STATE["enabled"])
                self.assertEqual(app.AUTH_STATE["password_hash"], saved["password_hash"])
                self.assertEqual(len(saved.get("secret") or ""), 64)

    def test_auth_json_password_wins_over_env_password(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "auth.json"
            path.write_text(
                json.dumps(
                    {"password_hash": app.hash_password("from-file"), "secret": "x" * 64},
                    ensure_ascii=False,
                ),
                encoding="utf-8",
            )
            with patch.object(app, "AUTH_PATH", path), patch.dict(
                app.AUTH_STATE, {}, clear=True
            ), patch.dict(os.environ, {"INVENTORY_PASSWORD": "from-env"}, clear=False), patch.object(
                app, "stored_auth_secret", side_effect=lambda existing="": existing or "x" * 64
            ):
                state = dict(app.load_auth_state())
        self.assertTrue(app.verify_password_hash("from-file", state["password_hash"]))
        self.assertFalse(app.verify_password_hash("from-env", state["password_hash"]))

    def test_env_password_is_used_when_auth_json_has_no_hash(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / "auth.json"
            path.write_text(json.dumps({"secret": "x" * 64}), encoding="utf-8")
            with patch.object(app, "AUTH_PATH", path), patch.dict(
                app.AUTH_STATE, {}, clear=True
            ), patch.dict(os.environ, {"INVENTORY_PASSWORD": "bootstrap-pass"}, clear=False), patch.object(
                app, "stored_auth_secret", side_effect=lambda existing="": existing or "x" * 64
            ):
                state = dict(app.load_auth_state())
        self.assertTrue(app.verify_password_hash("bootstrap-pass", state["password_hash"]))

    def test_password_change_rejects_non_owner(self):
        handler = self._handler()
        with patch.object(handler, "is_owner", return_value=False), patch.object(
            app, "api_error"
        ) as api_error:
            handler.api_admin_password({"current_password": "a", "new_password": "bbbbbbbb"})
        api_error.assert_called_once_with(handler, 403, "只有站长账号可以修改管理员登录密码。")

    def test_password_change_rejects_wrong_current_password(self):
        handler = self._handler()
        with patch.object(handler, "is_owner", return_value=True), patch.object(
            app, "verify_password", return_value=False
        ), patch.object(app, "save_auth_password") as save, patch.object(
            app.InventoryHandler, "log_activity"
        ), patch.object(app, "api_error") as api_error:
            handler.api_admin_password({"current_password": "bad", "new_password": "bbbbbbbb"})
        api_error.assert_called_once_with(handler, 401, "当前密码不正确。")
        save.assert_not_called()

    def test_password_change_rejects_short_password(self):
        handler = self._handler()
        with patch.object(handler, "is_owner", return_value=True), patch.object(
            app, "verify_password", return_value=True
        ), patch.object(app, "save_auth_password") as save, patch.object(
            app, "api_error"
        ) as api_error:
            handler.api_admin_password({"current_password": "old", "new_password": "1234567"})
        api_error.assert_called_once_with(handler, 400, "新密码长度需为 8-128 位。")
        save.assert_not_called()

    def test_password_change_saves_and_kicks_other_owner_sessions(self):
        handler = self._handler()
        with patch.object(handler, "is_owner", return_value=True), patch.object(
            app, "verify_password", return_value=True
        ), patch.object(app, "save_auth_password") as save, patch.object(
            app,
            "verify_session_token",
            return_value={"sid": "keep-me", "kind": "owner", "user_id": 0},
        ), patch.object(app, "execute") as execute, patch.object(
            app, "write_audit"
        ), patch.object(app.InventoryHandler, "log_activity"), patch.object(
            app.InventoryHandler, "send_json"
        ) as send_json:
            handler.api_admin_password(
                {"current_password": "old", "new_password": "brand-new-pass"}
            )
        save.assert_called_once_with("brand-new-pass")
        execute.assert_called_once_with(
            "DELETE FROM sessions WHERE kind = 'owner' AND sid <> ?", ("keep-me",)
        )
        send_json.assert_called_once_with(200, {"ok": True})


class FiniteNumberTests(unittest.TestCase):
    """库存类数量必须先过 finite_number，NaN / 无穷大不能当成合法数字。"""

    def test_rejects_nan_and_infinity(self):
        for bad in ("nan", "NaN", "inf", "-inf", "Infinity", "-Infinity"):
            with self.assertRaises(ValueError, msg=bad):
                app.finite_number(bad)

    def test_rejects_non_numeric_text(self):
        with self.assertRaises(ValueError):
            app.finite_number("abc")

    def test_keeps_normal_values(self):
        self.assertEqual(app.finite_number("3.5"), 3.5)
        self.assertEqual(app.finite_number(7), 7.0)
        self.assertEqual(app.finite_number(None), 0.0)
        self.assertEqual(app.finite_number(""), 0.0)


class AuthFailClosedTests(unittest.TestCase):
    """密码文件存在但读不出来时，绝不能静默降级成整站免密。"""

    def setUp(self):
        self._auth_path = app.AUTH_PATH
        self._state = dict(app.AUTH_STATE)

    def tearDown(self):
        app.AUTH_PATH = self._auth_path
        app.AUTH_STATE.clear()
        app.AUTH_STATE.update(self._state)

    def test_broken_auth_file_is_flagged(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            path = Path(temp_dir) / "auth.json"
            path.write_text("{ this is not json", encoding="utf-8")
            app.AUTH_PATH = path
            with patch.dict(os.environ, {"INVENTORY_PASSWORD": ""}, clear=False):
                state = app.load_auth_state()
        self.assertFalse(state["enabled"])
        self.assertTrue(state.get("config_broken"))

    def test_missing_auth_file_stays_local_mode(self):
        # 文件根本不存在 = 没设过访问密码，是正常的本地模式，不该被当成损坏
        with tempfile.TemporaryDirectory() as temp_dir:
            app.AUTH_PATH = Path(temp_dir) / "auth.json"
            with patch.dict(os.environ, {"INVENTORY_PASSWORD": ""}, clear=False):
                state = app.load_auth_state()
        self.assertFalse(state["enabled"])
        self.assertFalse(state.get("config_broken"))


class BookDeleteRouteTests(unittest.TestCase):
    """do_DELETE 曾经漏了 /api/books/<id>，前端删书永远 404。"""

    def test_delete_request_reaches_book_handler_and_removes_row(self):
        with tempfile.TemporaryDirectory() as temp_dir:
            with patch.object(app, "DB_PATH", Path(temp_dir) / "inventory.db"):
                app.init_db()
                stamp = app.now_text()
                book_id = app.execute(
                    """INSERT INTO books
                           (title, author, format, file_path, file_size, sort_order,
                            created_at, updated_at)
                       VALUES (?, ?, 'txt', ?, 1, 0, ?, ?)""",
                    ("待删的书", "作者", "book_files/not-there.txt", stamp, stamp),
                )
                handler = object.__new__(app.InventoryHandler)
                handler.path = f"/api/books/{book_id}"
                handler.command = "DELETE"
                handler.guard_request = lambda path, method: True
                responses = []
                handler.send_json = lambda status, payload: responses.append(
                    (status, payload)
                )
                handler.log_activity = lambda *args, **kwargs: None

                handler.do_DELETE()

                self.assertEqual(responses[-1], (200, {"ok": True}))
                self.assertIsNone(
                    app.query_one("SELECT id FROM books WHERE id = ?", (book_id,))
                )

    def test_unknown_delete_path_still_404s(self):
        handler = object.__new__(app.InventoryHandler)
        handler.path = "/api/books/not-a-number"
        handler.command = "DELETE"
        handler.guard_request = lambda path, method: True
        responses = []
        handler.send_json = lambda status, payload: responses.append((status, payload))
        handler.do_DELETE()
        self.assertEqual(responses[-1][0], 404)


class StockQuantityGuardTests(unittest.TestCase):
    """出入库：非数字 / NaN 走 400，库存不足也走 400（不再是 500 + 内部信息）。"""

    def setUp(self):
        self._tmp = tempfile.TemporaryDirectory()
        self._patcher = patch.object(
            app, "DB_PATH", Path(self._tmp.name) / "inventory.db"
        )
        self._patcher.start()
        app.init_db()
        stamp = app.now_text()
        self.part_id = app.execute(
            "INSERT INTO parts (part_number, min_stock, created_at, updated_at)"
            " VALUES (?, 0, ?, ?)",
            ("TEST-PART", stamp, stamp),
        )
        self.location_id = app.execute(
            "INSERT INTO locations (code, name, created_at) VALUES (?, ?, ?)",
            ("A1", "A1", stamp),
        )
        app.execute(
            """INSERT INTO batches
                   (part_id, location_id, quantity, received_quantity, purchase_date, created_at)
               VALUES (?, ?, 1, 1, ?, ?)""",
            (self.part_id, self.location_id, stamp, stamp),
        )

    def tearDown(self):
        self._patcher.stop()
        self._tmp.cleanup()

    def _handler(self):
        handler = object.__new__(app.InventoryHandler)
        handler.command = "POST"
        responses = []
        handler.send_json = lambda status, payload: responses.append((status, payload))
        handler.log_activity = lambda *args, **kwargs: None
        return handler, responses

    def test_non_finite_quantity_is_rejected(self):
        handler, responses = self._handler()
        for bad in ("nan", "inf", "-inf"):
            handler.api_stock_inbound(
                {
                    "part_id": self.part_id,
                    "location_id": self.location_id,
                    "quantity": bad,
                }
            )
        self.assertEqual([status for status, _ in responses], [400, 400, 400])
        # 库存没被动过：仍然是那 1 个
        self.assertEqual(
            app.query_one("SELECT SUM(quantity) AS n FROM batches")["n"], 1
        )

    def test_shortage_returns_400_with_readable_message(self):
        handler, responses = self._handler()
        handler.api_stock_outbound({"part_id": self.part_id, "quantity": 5})
        status, payload = responses[-1]
        self.assertEqual(status, 400)
        self.assertIn("可用库存不足", payload["error"])


class StartPageTests(unittest.TestCase):
    """首页左上角的起始页入口 + /start 页面本身。"""

    def test_start_page_is_always_public(self):
        self.assertIn("/start", app.ALWAYS_PUBLIC_PAGES)
        self.assertIn("/start", app.PAGE_VIEW_PATHS)
        handler = object.__new__(app.InventoryHandler)
        self.assertTrue(handler.base_public_allowed("/start", "GET"))
        self.assertTrue(handler.guest_request_allowed("/start", "GET", None))

    def test_home_search_entry_mirrors_theme_toggle(self):
        home = (app.STATIC_DIR / "site" / "site.html").read_text(encoding="utf-8")
        self.assertIn('id="showcase-start"', home)
        self.assertIn('id="startEntry"', home)
        self.assertIn('href="/start"', home)
        self.assertIn('data-live-stage="start"', home)
        self.assertIn('aria-label="打开起始页"', home)
        self.assertIn('id="themeToggle"', home)
        self.assertIn('class="home-icon-btn theme-float ds-radial-btn"', home)

    def test_start_page_assets_and_controls(self):
        page = (app.STATIC_DIR / "start.html").read_text(encoding="utf-8")
        self.assertIn("<title>Home</title>", page)
        self.assertIn("/static/start.css", page)
        self.assertIn("/static/start.js", page)
        self.assertIn('id="spQuery"', page)
        self.assertIn('id="spEngineMenu"', page)
        self.assertIn('id="spGrid"', page)
        self.assertIn('id="spLinkForm"', page)
        self.assertIn('id="spWallpaper"', page)
        self.assertIn('id="spShortcutBoard"', page)
        self.assertIn('id="spShortcutGrid"', page)
        self.assertIn('id="spWallpaperPanel"', page)
        self.assertIn('id="spWallpaperGrid"', page)
        self.assertIn('id="spWallpaperFile"', page)
        self.assertIn("/static/vendor/Sortable.min.js", page)

        script = (app.STATIC_DIR / "start.js").read_text(encoding="utf-8")
        for marker in (
            "https://www.bing.com/search?q=",
            "https://www.baidu.com/s?wd=",
            "https://www.google.com/search?q=",
            "https://yandex.com/search/?text=",
        ):
            self.assertIn(marker, script)
        for removed in (
            "https://www.sogou.com/web?query=",
            "https://www.so.com/s?q=",
        ):
            self.assertNotIn(removed, script)
        # 快捷入口地址只允许 http(s) / 站内绝对路径，防止 localStorage 被改成 javascript:
        self.assertIn("normalizeLink", script)
        self.assertIn("errorStartShortcutsV2", script)
        self.assertIn("errorStartTheme", script)
        self.assertNotIn("errorSiteTheme", script)
        # 从搜索结果返回起始页时：清空输入框，并确保搜索词进入历史记录
        self.assertIn('window.addEventListener("pageshow"', script)
        self.assertIn("function resetSearchAfterReturn", script)
        self.assertIn('rememberSearch(pending)', script)
        self.assertIn('input.value = "";', script)

    def test_start_page_has_mobile_grid_and_reduced_motion(self):
        css = (app.STATIC_DIR / "start.css").read_text(encoding="utf-8")
        self.assertIn("@media (max-width: 640px)", css)
        self.assertIn("grid-template-columns: repeat(5, 40px)", css)
        self.assertIn("@media (prefers-reduced-motion: reduce)", css)
        self.assertIn(":focus-within", css)
        # 起始页只占一屏，任何宽度下都不该出现页面级滚动条
        self.assertIn("overflow: hidden !important", css)

    def test_start_page_quote_and_footer_controls(self):
        page = (app.STATIC_DIR / "start.html").read_text(encoding="utf-8")
        script = (app.STATIC_DIR / "start.js").read_text(encoding="utf-8")
        self.assertIn('id="spFooterClose"', page)
        self.assertNotIn('id="spFooterRestore"', page)
        self.assertNotIn("显示备案号", page + script)
        self.assertNotIn("ls-footer-restore", page + script)
        self.assertIn('FOOTER_HIDDEN_KEY = "errorStartFooterHidden"', script)
        self.assertIn(
            'writeText(FOOTER_HIDDEN_KEY, hidden ? "1" : "0")', script
        )
        self.assertIn(
            'applyFooterHidden(readText(FOOTER_HIDDEN_KEY) === "1")', script
        )
        self.assertIn("function handleAllShortcutsClick", script)
        self.assertIn("shortcutRestoreClickWindow = 320", script)
        self.assertIn("allShortcutsLastClickAt", script)
        self.assertNotIn("allShortcutsClickTimer", script)
        self.assertIn("setFooterHidden(false)", script)

        css = (app.STATIC_DIR / "start.css").read_text(encoding="utf-8")
        # 便签默认隐藏，只有搜索态出现；背景和换句按钮只在 hover 时出现
        quote_rule = css[css.index(".ls-quote {") :]
        quote_rule = quote_rule[: quote_rule.index("}")]
        self.assertIn("opacity: 0", quote_rule)
        self.assertIn("visibility: hidden", quote_rule)
        self.assertIn("background: transparent", quote_rule)
        self.assertIn("body.is-searching .ls-quote", css)
        # 点进搜索框进入搜索态后，中央的「搜索」占位文字隐藏
        self.assertIn("body.is-searching .ls-input::placeholder", css)
        self.assertIn("text-align: center", css)
        self.assertIn(
            ".ls-quote:hover .ls-quote-next", css
        )
        # 备案号隐藏后底部整体下移占位
        self.assertIn('html[data-footer-hidden="1"]', css)
        self.assertIn("--ls-shift: 26px", css)
        self.assertNotIn(".ls-footer-restore", css)
        # 浅色主题不是只改透明度：文字换深色、玻璃换白色
        self.assertIn("--ls-text: #1b1d22", css)
        self.assertIn("--ls-glass: rgba(255, 255, 255, 0.42)", css)
        self.assertIn('html[data-theme="light"] .ls-time', css)

    def test_start_page_shortcuts_wallpaper_and_independent_theme(self):
        page = (app.STATIC_DIR / "start.html").read_text(encoding="utf-8")
        script = (app.STATIC_DIR / "start.js").read_text(encoding="utf-8")
        css = (app.STATIC_DIR / "start.css").read_text(encoding="utf-8")
        for identifier in (
            'id="spShortcutGrid"',
            'id="spShortcutBoard"',
            'id="spWallpaperPanel"',
            'id="spWallpaperClose"',
            'id="spWallpaperGrid"',
            'id="spWallpaperCustom"',
            'id="spWallpaperFile"',
            'accept="image/*"',
        ):
            self.assertIn(identifier, page)
        self.assertNotIn('id="spPanel"', page)
        self.assertNotIn("spSweep", page)
        self.assertNotIn('id="spWallpaperNext"', page)
        self.assertNotIn('id="spTheme"', page)
        self.assertIn("errorStartTheme", page)
        self.assertNotIn("errorSiteTheme", page)
        builtins = script[script.index("var BUILTIN_SHORTCUTS = [") :]
        builtins = builtins[: builtins.index("  ];")]
        for name in ("errorjiang", "theme", "wallpaper", "Error酱", "壁纸"):
            self.assertIn(name, builtins)
        for removed in (
            "github",
            "cloudmusic",
            "bilibili",
            "GitHub",
            "云音乐",
            "Bilibili",
        ):
            self.assertNotIn(removed, builtins)
        self.assertNotIn("https://github.com/IslaGiftia/ErrorJ", script)
        self.assertNotIn("https://www.bilibili.com/", script)
        self.assertIn("BUILTIN_SHORTCUTS", script)
        self.assertIn("SHORTCUT_ICONS", script)
        self.assertIn("Sortable.create", script)
        self.assertNotIn("Sortable.create(grid", script)
        self.assertIn("FileReader", script)
        self.assertIn("canvas.toDataURL", script)
        self.assertIn("contextmenu", script)
        self.assertIn("is-shortcuts-open", script)
        self.assertNotIn("runSweep", script)
        self.assertNotIn('id: "theme-dark"', script)
        self.assertNotIn('id: "theme-light"', script)
        self.assertNotIn("icon: \"🐙\"", script)
        self.assertIn(".ls-shortcut-board", css)
        self.assertIn("body.is-shortcuts-open .ls-blur", css)
        self.assertIn(".ls-sortable-fallback", css)
        self.assertIn(".ls-sortable-ghost", css)
        self.assertNotIn(".ls-sweep", css)
        sortable = app.STATIC_DIR / "vendor" / "Sortable.min.js"
        self.assertTrue(sortable.is_file())
        self.assertIn("Sortable", sortable.read_text(encoding="utf-8")[:200])
        self.assertIn(".ls-wallpaper-grid", css)
        self.assertIn(".ls-wallpaper-tile.is-active", css)
        self.assertNotIn("AI 作图", page + script)
        self.assertNotIn("AI作图", page + script)

    def test_start_page_permission_gate(self):
        page = (app.STATIC_DIR / "start.html").read_text(encoding="utf-8")
        self.assertIn('id="spToast"', page)
        script = (app.STATIC_DIR / "start.js").read_text(encoding="utf-8")
        self.assertIn("权限不足", script)
        self.assertIn("/api/auth/status", script)
        self.assertIn("guest_pages", script)
        self.assertIn("ErrorStartAccess", script)
        self.assertIn("guest:page:messages", script)
        self.assertIn("aa:view", script)
        # 起始页本身以及它读取的登录状态接口都必须公开
        self.assertIn("/start", app.ALWAYS_PUBLIC_PAGES)
        self.assertIn("/api/auth/status", app.ALWAYS_PUBLIC_APIS)

    def test_start_page_search_suggestions_and_context_menu_lock(self):
        self.assertIn("/api/start/suggest", app.ALWAYS_PUBLIC_APIS)
        self.assertEqual(
            app.parse_search_suggestions(
                '({q:"搜索",p:false,s:["搜索 AI 伙伴","搜索测试","","搜索 1"]});'
            ),
            ["搜索 AI 伙伴", "搜索测试", "搜索 1"],
        )
        page = (app.STATIC_DIR / "start.html").read_text(encoding="utf-8")
        script = (app.STATIC_DIR / "start.js").read_text(encoding="utf-8")
        css = (app.STATIC_DIR / "start.css").read_text(encoding="utf-8")
        self.assertIn('id="spHistoryTitle"', page)
        self.assertIn("/api/start/suggest", script)
        self.assertIn("function renderSuggestions", script)
        self.assertIn("function requestSuggestions", script)
        self.assertIn("--ls-search-focus-bg", css)
        self.assertIn("--ls-suggest-bg", css)
        context = script[script.index('document.addEventListener("contextmenu"') :]
        self.assertIn("event.preventDefault()", context[:500])

    def test_start_page_compact_shortcut_grid_gaussian_menu_and_exit_animation(self):
        css = (app.STATIC_DIR / "start.css").read_text(encoding="utf-8")
        script = (app.STATIC_DIR / "start.js").read_text(encoding="utf-8")
        self.assertIn("grid-template-columns: repeat(7, var(--sc-tile));", css)
        self.assertIn("--sc-tile: clamp(54px, 4.3vw, 66px);", css)
        self.assertIn("--sc-gap-x: clamp(24px, 2.5vw, 42px);", css)
        self.assertIn("grid-auto-rows: calc(var(--sc-tile) + var(--sc-extra));", css)
        self.assertIn("--ls-suggest-bg: rgba(0, 0, 0, 0.08);", css)
        self.assertIn("--ls-suggest-bg: rgba(255, 255, 255, 0.08);", css)
        self.assertIn("backdrop-filter: blur(22px);", css)
        self.assertIn(".ls-shortcut-board.is-closing", css)
        self.assertIn('shortcutBoard.classList.add("is-closing")', script)
        self.assertIn("shortcutBoardClickGuardUntil", script)
        self.assertIn(".ls-shortcut-card, .ls-shortcut-add, .ls-shortcut-delete", script)
        self.assertIn('addName.textContent = "添加网站";', script)
        self.assertIn('window.open(url, "_blank", "noopener")', script)
        self.assertNotIn("window.location.href = url", script)
        self.assertIn('node.target = "_blank";', script)

    def test_start_page_wallpaper_zoom_blur_transition(self):
        css = (app.STATIC_DIR / "start.css").read_text(encoding="utf-8")
        self.assertIn("scale 0.36s var(--ls-ease);", css)
        self.assertIn("scale: 1.035;", css)
        self.assertIn("backdrop-filter: blur(22px) saturate(1.12);", css)
        self.assertIn(
            "transition: opacity 0.28s var(--ls-ease), visibility 0s 0.28s;", css
        )
        self.assertIn(
            "transition: opacity 0.28s var(--ls-ease), visibility 0s;", css
        )
        # 用预模糊层的透明度淡入配合壁纸缩放，不再逐帧过渡大面积滤镜半径
        self.assertNotIn("backdrop-filter 0.22s", css)
        self.assertNotIn("-webkit-backdrop-filter 0.22s", css)
        for selector in (
            "body.is-searching .ls-wallpaper",
            "body.is-panel-open .ls-wallpaper",
            "body.is-shortcuts-open .ls-wallpaper",
        ):
            self.assertIn(selector, css)

    def test_start_page_light_search_and_history_match_reference(self):
        css = (app.STATIC_DIR / "start.css").read_text(encoding="utf-8")
        search = css[css.index('html[data-theme="light"] .ls-search {') :]
        search = search[: search.index("}")]
        self.assertIn("background: rgba(255, 255, 255, 0.22);", search)
        focus = css[
            css.index(
                'html[data-theme="light"] .ls-search:focus-within,\n'
                'html[data-theme="light"] body.is-searching .ls-search {'
            ) :
        ]
        focus = focus[: focus.index("}")]
        self.assertIn("background: rgba(255, 252, 242, 0.88);", focus)
        self.assertIn("color: rgba(255, 255, 255, 0.88);", css)
        history = css[css.index('html[data-theme="light"] .ls-history {') :]
        history = history[: history.index("}")]
        self.assertIn("background: rgba(34, 34, 18, 0.34);", history)
        self.assertIn(
            "color: rgba(255, 252, 238, 0.92);", css
        )

    def test_start_page_light_theme_and_footer_clearance(self):
        css = (app.STATIC_DIR / "start.css").read_text(encoding="utf-8")
        # 壁纸底色、兜底渐变、压暗层、模糊层和面板遮罩不随主题变化。
        light_theme = css[css.index('[data-theme="light"] {') :]
        light_theme = light_theme[: light_theme.index("}")]
        for variable in ("--ls-scrim-1", "--ls-scrim-2", "--ls-scrim-3"):
            self.assertNotIn(variable, light_theme)
        for selector in (
            'html[data-theme="light"].ls-html',
            'html[data-theme="light"] body[data-page="start"]',
            'html[data-theme="light"] .ls-wallpaper-fallback',
            'html[data-theme="light"] .ls-blur',
            'html[data-theme="light"] .ls-overlay',
        ):
            self.assertNotIn(selector, css)
        self.assertIn("--ls-scrim-1: rgba(0, 0, 0, 0.38);", css)
        self.assertIn("background: #121212;", css)
        self.assertNotIn("filter: brightness(1.04) saturate(0.94);", css)
        # 浅色搜索便签保持透明，不再显示白底框。
        self.assertIn('html[data-theme="light"] .ls-quote,', css)
        self.assertIn('html[data-theme="light"] .ls-quote:hover {', css)
        light_quote = css[css.index('html[data-theme="light"] .ls-quote,') :]
        light_quote = light_quote[: light_quote.index("}")]
        self.assertIn("background: transparent;", light_quote)
        self.assertIn("border-color: transparent;", light_quote)
        self.assertIn("box-shadow: none;", light_quote)
        self.assertIn("backdrop-filter: blur(0) saturate(1);", light_quote)
        self.assertNotIn("background: rgba(255, 255, 255, 0.52);", css)
        self.assertNotIn("background: rgba(255, 255, 255, 0.66);", css)
        self.assertNotIn('html[data-theme="light"] .ls-quote-text', css)
        self.assertNotIn('html[data-theme="light"] .ls-quote-source', css)
        quote_text = css[css.index(".ls-quote-text {") :]
        quote_text = quote_text[: quote_text.index("}")]
        self.assertIn("color: rgba(255, 255, 255, 0.9);", quote_text)
        quote_source = css[css.index(".ls-quote-source {") :]
        quote_source = quote_source[: quote_source.index("}")]
        self.assertIn("color: rgba(255, 255, 255, 0.52);", quote_source)
        light_time = css[css.index('html[data-theme="light"] .ls-time') :]
        light_time = light_time[: light_time.index("}")]
        self.assertIn("color: #fff", light_time)
        # 去掉悬停图标时扫过的白色光柱
        self.assertNotIn(".ls-tile::after", css)
        self.assertNotIn("ls-sheen", css)
        # Dock 底部预留备案条和间距，避免 Chrome 字体高度下与 footer 重合
        self.assertIn("bottom: clamp(40px, calc(4.4vh + 12px), 60px);", css)
        self.assertIn("bottom: 64px;", css)

    def test_start_page_custom_shortcut_icon_library_and_edit_entry(self):
        page = (app.STATIC_DIR / "start.html").read_text(encoding="utf-8")
        script = (app.STATIC_DIR / "start.js").read_text(encoding="utf-8")
        css = (app.STATIC_DIR / "start.css").read_text(encoding="utf-8")
        vendor_path = app.STATIC_DIR / "vendor" / "tabler-icons.js"
        license_path = app.STATIC_DIR / "vendor" / "tabler-icons.LICENSE"
        self.assertTrue(vendor_path.is_file())
        self.assertTrue(license_path.is_file())
        vendor = vendor_path.read_text(encoding="utf-8")
        self.assertIn("Tabler Icons", vendor[:200])
        self.assertIn("MIT License", vendor[:200])
        self.assertIn("window.ErrorStartIconLibrary = ", vendor)
        icons = json.loads(
            vendor.split("window.ErrorStartIconLibrary = ", 1)[1].strip().rstrip(";")
        )
        self.assertEqual(len(icons), 20)
        self.assertEqual(len({item["id"] for item in icons}), len(icons))
        self.assertEqual(
            {item["id"] for item in icons},
            {
                "world",
                "home",
                "link",
                "search",
                "star",
                "heart",
                "bookmark",
                "settings",
                "user",
                "users",
                "bell",
                "calendar",
                "clock",
                "mail",
                "message",
                "send",
                "tag",
                "external-link",
                "compass",
                "flag",
            },
        )
        self.assertEqual({item["group"] for item in icons}, {"常用"})
        self.assertTrue(all('stroke="currentColor"' in item["svg"] for item in icons))
        self.assertTrue(all("<script" not in item["svg"].lower() for item in icons))
        license_text = license_path.read_text(encoding="utf-8")
        self.assertIn("MIT License", license_text)
        self.assertIn("Paweł Kuna", license_text)

        for element_id in (
            "spIconPreview",
            "spIconUseFavicon",
            "spIconOpenLibrary",
            "spIconLibrary",
            "spIconLibraryGrid",
            "spShortcutContext",
            "spShortcutEdit",
        ):
            self.assertIn('id="' + element_id + '"', page)
        for removed_id in (
            "spLinkFormTitle",
            "spIconModeLabel",
            "spIconModeHint",
            "spIconSearch",
            "spIconLibraryGroups",
        ):
            self.assertNotIn('id="' + removed_id + '"', page)
        script_at = page.index('src="/static/vendor/tabler-icons.js"')
        self.assertLess(script_at, page.index('src="/static/vendor/Sortable.min.js"'))
        self.assertLess(script_at, page.index('src="/static/start.js"'))
        self.assertNotIn("cdn.", page[script_at:])
        self.assertIn('value="tabler-world"', page)
        self.assertIn('FALLBACK_ICON = "tabler-world";', script)
        self.assertIn('TABLER_ICON_PREFIX = "tabler-";', script)
        self.assertIn("window.ErrorStartIconLibrary", script)
        self.assertIn("/api/start/favicon?url=", script)
        self.assertIn('cache: "no-store"', script)
        self.assertIn("/static/site/error-chan-favicon.png", script)
        self.assertIn("function renderIconLibrary", script)
        self.assertIn("function renderIconPicker", script)
        self.assertIn("function fetchFaviconForForm", script)
        self.assertIn("function retryMissingFavicons", script)
        self.assertIn("retryMissingFavicons();", script)
        self.assertIn("function positionShortcutForm", script)
        self.assertIn("function openShortcutForm(editId)", script)
        self.assertIn("function openShortcutContext", script)
        self.assertIn("event.composedPath()", script)
        self.assertIn("data-shortcut-custom", script)
        self.assertIn('remove.textContent = "×";', script)
        legacy = script[script.index("var legacy = {") :]
        legacy = legacy[: legacy.index("};") + 2]
        for old_icon in (
            "globe: FALLBACK_ICON",
            'link: "link"',
            'star: "star"',
            'folder: "folder"',
            'mail: "mail"',
            'chat: "chat"',
            'play: "play"',
            'code: "code"',
        ):
            self.assertIn(old_icon, legacy)
        self.assertIn(".ls-shortcut-favicon", css)
        self.assertIn(".ls-icon-picker-preview", css)
        self.assertIn(".ls-icon-library-grid", css)
        self.assertIn(".ls-shortcut-context", css)
        self.assertIn("grid-template-columns: repeat(10, minmax(0, 1fr));", css)
        self.assertIn("grid-template-columns: repeat(5, minmax(0, 1fr));", css)
        self.assertIn("#spLinkSave:disabled", css)
        self.assertIn("is-shortcut-form-open", script)
        self.assertIn("body.is-shortcut-form-open .ls-shortcut-board", css)
        self.assertIn("top: var(--ls-form-center, 50%);", css)
        self.assertIn("max-height: var(--ls-form-max-height", css)
        self.assertNotIn("body.is-shortcut-form-open .ls-dock", css)
        self.assertNotIn("body.is-shortcut-form-open .ls-footer", css)
        for removed in (
            "formTitle",
            "iconModeLabel",
            "iconModeHint",
            "iconSearch",
            "iconLibraryGroups",
            "iconLibraryGroup",
            "iconLibraryQuery",
        ):
            self.assertNotIn(removed, script)
        for removed_css in (
            ".ls-icon-picker-status",
            ".ls-icon-picker-label",
            ".ls-icon-library-toolbar",
            ".ls-icon-library-groups",
            ".ls-icon-library-empty",
            "#spIconSearch",
            "#spIconModeLabel",
            "#spIconModeHint",
        ):
            self.assertNotIn(removed_css, css)

    def test_start_page_white_grid_labels_and_light_wallpaper_panel(self):
        css = (app.STATIC_DIR / "start.css").read_text(encoding="utf-8")
        self.assertIn(
            ".ls-shortcut-grid .ls-shortcut-name {\n  color: #fff;\n}", css
        )
        self.assertIn(
            'html[data-theme="light"] .ls-wallpaper-panel {\n'
            "  border-color: rgba(255, 255, 255, 0.72);\n"
            "  background: rgba(255, 255, 255, 0.58);\n"
            "  color: #1b1d22;",
            css,
        )
        self.assertIn(
            'html[data-theme="light"] .ls-wallpaper-panel .ls-panel-head h1 {\n'
            "  color: #1b1d22;\n}",
            css,
        )
        self.assertIn(
            'html[data-theme="light"] .ls-wallpaper-panel .ls-wallpaper-lead {\n'
            "  color: #1b1d22;\n}",
            css,
        )

    def test_start_page_footer_has_no_x_placeholder_and_expands_on_hover(self):
        css = (app.STATIC_DIR / "start.css").read_text(encoding="utf-8")
        footer = css[css.index(".ls-footer {") :]
        footer = footer[: footer.index("}")]
        self.assertNotIn("background: rgba(0, 0, 0, 0.06);", footer)
        self.assertIn(".ls-footer::before {", css)
        footer_backdrop = css[css.index(".ls-footer::before {") :]
        footer_backdrop = footer_backdrop[: footer_backdrop.index("}")]
        self.assertIn("pointer-events: auto;", footer_backdrop)
        self.assertNotIn("pointer-events: none;", footer_backdrop)
        self.assertIn(".ls-footer:hover::before,", css)
        self.assertIn("right: -28px;", css)
        self.assertIn("left: calc(100% + 4px);", css)
        self.assertIn("@media (hover: none)", css)
        self.assertIn("position: static;", css)
        self.assertIn("html[data-theme=\"light\"] .ls-footer::before {", css)

    def test_start_page_daily_wallpaper_toggle_and_information_card(self):
        page = (app.STATIC_DIR / "start.html").read_text(encoding="utf-8")
        script = (app.STATIC_DIR / "start.js").read_text(encoding="utf-8")
        css = (app.STATIC_DIR / "start.css").read_text(encoding="utf-8")
        self.assertIn('id="spWallpaperDaily"', page)
        self.assertIn('type="checkbox" role="switch"', page)
        self.assertIn('id="spWallpaperCurrent"', page)
        self.assertIn('getElementById("spWallpaperDaily")', script)
        self.assertIn("DAILY_WALLPAPER_KEY", script)
        self.assertIn("function readDailyWallpaperPreference", script)
        self.assertIn("function checkWallpaperDayChange", script)
        self.assertIn("function renderWallpaperCurrent", script)
        self.assertIn("图片来源：必应", script)
        self.assertIn("下载原图", script)
        self.assertIn("readDailyWallpaperPreference", script)
        self.assertIn("state.wallpaperDaily = false;", script)
        self.assertIn(".ls-wallpaper-daily", css)
        self.assertIn(".ls-wallpaper-switch", css)
        self.assertIn(".ls-wallpaper-feature", css)
        self.assertNotIn("点赞", script)

    def test_start_daily_wallpaper_switch_and_footer_hover_bridge(self):
        page = (app.STATIC_DIR / "start.html").read_text(encoding="utf-8")
        script = (app.STATIC_DIR / "start.js").read_text(encoding="utf-8")
        css = (app.STATIC_DIR / "start.css").read_text(encoding="utf-8")
        for marker in (
            'DAILY_WALLPAPER_PICK_KEY = "errorStartDailyWallpaperPick"',
            "function dailyWallpaperDateLabel",
            "function clearDailyWallpaperPick",
            "function saveDailyWallpaperPick",
            "function readDailyWallpaperPickIndex",
            "function changeDailyWallpaper",
            'change.setAttribute("data-wallpaper-change", "1")',
            'change.textContent = "换一张"',
            "if (current.daily && state.wallpapers.length > 1)",
            "每日一图 ·",
            "var next = (state.dailyOffset + 1) % state.wallpapers.length;",
            "wallpaperCurrent.addEventListener(\"click\"",
        ):
            self.assertIn(marker, script)
        self.assertNotIn('id="spWallpaperNext"', page)
        self.assertIn("@media (hover: hover) and (pointer: fine)", css)
        bridge = re.search(
            r"@media \(hover: hover\) and \(pointer: fine\) \{\s*"
            r"\.ls-footer-close::before \{([^}]*)\}",
            css,
            re.S,
        )
        self.assertIsNotNone(bridge)
        self.assertIn("left: -10px", bridge.group(1))
        self.assertIn("width: 10px", bridge.group(1))
        self.assertIn(".ls-wallpaper-feature-actions button", css)
        self.assertIn(
            'html[data-theme="light"] .ls-wallpaper-panel .ls-wallpaper-feature-actions button',
            css,
        )

    def test_start_page_account_scoped_shortcuts_and_local_history(self):
        script = (app.STATIC_DIR / "start.js").read_text(encoding="utf-8")
        for marker in (
            "/api/start/shortcuts",
            "function loadIdentityData",
            "function loadServerShortcutState",
            "function readGuestShortcutPayload",
            "function historyStorageKey",
            "scopeForAccess",
            "CLOUD_SYNC_KEY_PREFIX",
            "function handleShortcutSyncClick",
            "已清除本机同步的快捷方式（服务器备份已保留）。",
            "快捷方式保存失败，已恢复服务器上的数据。",
            "正在加载你的快捷方式，请稍候。",
            "historyStorageKey()",
        ):
            self.assertIn(marker, script)
        self.assertNotIn("writeJSON(HISTORY_KEY, state.history);", script)
        self.assertNotIn("readJSON(HISTORY_KEY, []));", script)
        self.assertNotIn("loadShortcutState();", script)
        self.assertNotIn("function loadShortcutState()", script)
        self.assertIn("window.setInterval(checkWallpaperDayChange, 60000);", script)

    def test_start_wallpaper_endpoint_and_parser(self):
        self.assertIn("/api/start/wallpaper", app.ALWAYS_PUBLIC_APIS)
        items = app.parse_bing_wallpaper(
            {
                "images": [
                    {
                        "url": "/th?id=OHR.Test_1920x1080.jpg&pid=hp",
                        "title": "Test",
                        "copyright": "© Test / Bing",
                        "startdate": "20261213",
                    },
                    {"url": "http://insecure.example/x.jpg"},
                    {"url": "https://example.com/ok.jpg", "title": "Ok"},
                ]
            }
        )
        self.assertEqual(
            [item["url"] for item in items],
            [
                "https://cn.bing.com/th?id=OHR.Test_1920x1080.jpg&pid=hp",
                "https://example.com/ok.jpg",
            ],
        )
        self.assertEqual(items[0]["copyright"], "© Test / Bing")
        self.assertEqual(app.parse_bing_wallpaper({}), [])

    def test_start_wallpaper_disk_cache_survives_restart_and_refresh_failure(self):
        sample = [
            {
                "url": "https://cn.bing.com/th?id=OHR.Persisted_1920x1080.jpg",
                "title": "Persisted",
                "copyright": "© Persisted / Bing",
                "date": "20270102",
            }
        ]
        orig_path = app.BING_WALLPAPER_CACHE_PATH
        orig_cache = dict(app.BING_WALLPAPER_CACHE)
        orig_fetch = app._fetch_bing_wallpaper_remote
        orig_async = app._trigger_bing_wallpaper_refresh_async
        with tempfile.TemporaryDirectory() as tmpdir:
            try:
                app.BING_WALLPAPER_CACHE_PATH = Path(tmpdir) / "bing_cache.json"
                app.BING_WALLPAPER_CACHE.update(
                    {"expires": 0.0, "items": [], "loaded_disk": False, "refreshing": False}
                )
                app._fetch_bing_wallpaper_remote = lambda: list(sample)
                first = app.bing_wallpaper_items()
                self.assertEqual(first, sample)
                self.assertTrue(app.BING_WALLPAPER_CACHE_PATH.exists())

                # Simulate process restart (empty memory cache) while remote fetch fails.
                app.BING_WALLPAPER_CACHE.update(
                    {"expires": 0.0, "items": [], "loaded_disk": False, "refreshing": False}
                )
                app._fetch_bing_wallpaper_remote = lambda: (_ for _ in ()).throw(
                    OSError("dns failed")
                )
                restarted = app.bing_wallpaper_items()
                self.assertEqual(restarted, sample)

                # Simulate expired disk cache: serves stale items immediately and schedules async refresh.
                app._save_bing_wallpaper_disk_cache(sample, time.time() - app.BING_WALLPAPER_TTL - 60)
                app.BING_WALLPAPER_CACHE.update(
                    {"expires": 0.0, "items": [], "loaded_disk": False, "refreshing": False}
                )
                async_called = []
                app._trigger_bing_wallpaper_refresh_async = lambda: async_called.append(True)
                stale = app.bing_wallpaper_items()
                self.assertEqual(stale, sample)
                self.assertEqual(async_called, [True])
            finally:
                app.BING_WALLPAPER_CACHE_PATH = orig_path
                app.BING_WALLPAPER_CACHE.clear()
                app.BING_WALLPAPER_CACHE.update(orig_cache)
                app._fetch_bing_wallpaper_remote = orig_fetch
                app._trigger_bing_wallpaper_refresh_async = orig_async


class StartFaviconTests(unittest.TestCase):
    def setUp(self):
        app.START_FAVICON_CACHE.clear()
        with app.START_FAVICON_LOCKS_GUARD:
            app.START_FAVICON_LOCKS.clear()

    def tearDown(self):
        app.START_FAVICON_CACHE.clear()
        with app.START_FAVICON_LOCKS_GUARD:
            app.START_FAVICON_LOCKS.clear()

    def test_start_favicon_route_is_public_and_validates_target_url(self):
        self.assertIn("/api/start/favicon", app.ALWAYS_PUBLIC_APIS)
        for bad_url in (
            "",
            "file:///etc/passwd",
            "ftp://example.com/icon.ico",
            "javascript:alert(1)",
            "http://user:password@example.com/",
            "http://example.com:70000/",
            "http://example.com/\nnext",
        ):
            with self.subTest(bad_url=bad_url):
                with self.assertRaises(ValueError):
                    app.resolve_start_favicon_url(bad_url)

        for infos in (
            [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("127.0.0.1", 443))],
            [
                (
                    socket.AF_INET6,
                    socket.SOCK_STREAM,
                    6,
                    "",
                    ("::ffff:127.0.0.1", 443, 0, 0),
                )
            ],
            [
                (socket.AF_INET, socket.SOCK_STREAM, 6, "", ("10.0.0.8", 443)),
                (
                    socket.AF_INET,
                    socket.SOCK_STREAM,
                    6,
                    "",
                    ("93.184.216.34", 443),
                ),
            ],
        ):
            with self.subTest(infos=infos):
                with patch.object(app.socket, "getaddrinfo", return_value=infos):
                    with self.assertRaisesRegex(ValueError, "公网"):
                        app.resolve_start_favicon_url("https://example.com/")

        public_infos = [
            (
                socket.AF_INET,
                socket.SOCK_STREAM,
                6,
                "",
                ("93.184.216.34", 443),
            )
        ]
        with patch.object(
            app.socket, "getaddrinfo", return_value=public_infos
        ) as getaddrinfo:
            normalized, addresses = app.resolve_start_favicon_url(
                "HTTPS://Example.COM:443/a?b=1#fragment"
            )
        self.assertEqual(normalized, "https://example.com/a?b=1")
        self.assertEqual(addresses, ["93.184.216.34"])
        getaddrinfo.assert_called_once_with(
            "example.com", 443, socket.AF_UNSPEC, socket.SOCK_STREAM
        )

    def test_start_favicon_page_and_manifest_candidate_parsing(self):
        html = (
            '<html><head><base href="/assets/">'
            '<link rel="apple-touch-icon" href="/touch.png">'
            '<link rel="icon" href="16.png" sizes="16x16">'
            '<link rel="icon" href="32.png" sizes="32x32">'
            '<link rel="icon" href="vector.svg" sizes="any">'
            '<link rel="manifest" href="app.webmanifest">'
            "</head></html>"
        )
        candidates, manifest = app.parse_start_favicon_page(
            html, "https://example.com/page"
        )
        self.assertEqual(
            candidates,
            [
                "https://example.com/assets/vector.svg",
                "https://example.com/assets/32.png",
                "https://example.com/assets/16.png",
                "https://example.com/touch.png",
            ],
        )
        self.assertEqual(manifest, "https://example.com/assets/app.webmanifest")
        manifest_icons = app.parse_start_manifest_icons(
            json.dumps(
                {
                    "icons": [
                        {"src": "small.png", "sizes": "64x64"},
                        "ignored",
                        {"src": "large.png", "sizes": "192x192"},
                    ]
                }
            ),
            manifest,
        )
        self.assertEqual(
            manifest_icons,
            [
                "https://example.com/assets/large.png",
                "https://example.com/assets/small.png",
            ],
        )

    def test_start_favicon_type_detection_only_trusts_image_magic(self):
        samples = {
            b"\x89PNG\r\n\x1a\nbody": "image/png",
            b"\xff\xd8\xff\xe0body": "image/jpeg",
            b"GIF89abody": "image/gif",
            b"\x00\x00\x01\x00body": "image/x-icon",
            b"RIFF\x10\x00\x00\x00WEBPbody": "image/webp",
            b"\xef\xbb\xbf  <svg xmlns=\"http://www.w3.org/2000/svg\"></svg>": "image/svg+xml",
        }
        for body, expected in samples.items():
            with self.subTest(expected=expected):
                self.assertEqual(app.detect_start_favicon_mime(body), expected)
        for body in (
            b"",
            b"<html><link rel=\"icon\" href=\"/favicon.ico\"></html>",
            b"{\"icon\": \"image/png\"}",
        ):
            self.assertEqual(app.detect_start_favicon_mime(body), "")
        data_url = app.start_favicon_data_url(b"\x89PNG\r\n\x1a\nbody")
        self.assertTrue(data_url.startswith("data:image/png;base64,"))
        oversized = b"\x89PNG\r\n\x1a\n" + b"0" * app.START_FAVICON_ICON_BYTES
        self.assertEqual(app.start_favicon_data_url(oversized), "")

    def test_start_favicon_cache_uses_origin_and_caches_failures(self):
        with patch.object(
            app,
            "resolve_start_favicon_url",
            return_value=("https://example.com/", ["93.184.216.34"]),
        ), patch.object(
            app, "download_start_favicon", return_value="data:image/png;base64,AA=="
        ) as download:
            self.assertEqual(
                app.start_favicon_for_url("https://example.com/a"),
                "data:image/png;base64,AA==",
            )
            self.assertEqual(
                app.start_favicon_for_url("https://example.com/b"),
                "data:image/png;base64,AA==",
            )
        download.assert_called_once_with("https://example.com/")
        self.assertIn("https://example.com", app.START_FAVICON_CACHE)

        with patch.object(
            app,
            "resolve_start_favicon_url",
            return_value=("https://empty.example/", ["93.184.216.35"]),
        ), patch.object(app, "download_start_favicon", return_value=""):
            self.assertEqual(app.start_favicon_for_url("https://empty.example/"), "")
        failed = app.START_FAVICON_CACHE["https://empty.example"]
        self.assertEqual(failed["icon"], "")
        self.assertLessEqual(
            failed["expires"] - time.time(), app.START_FAVICON_FAIL_TTL + 1
        )

    def test_start_favicon_redirect_target_is_revalidated(self):
        calls = []

        def resolve(url):
            calls.append(url)
            if len(calls) == 1:
                return "https://example.com/", ["93.184.216.34"]
            raise ValueError("只支持公网 http/https 地址。")

        class RedirectingOpener:
            def open(self, request, timeout=None):
                raise app.HTTPError(
                    request.full_url,
                    302,
                    "Found",
                    {"Location": "http://127.0.0.1/private"},
                    io.BytesIO(b""),
                )

        with patch.object(
            app, "resolve_start_favicon_url", side_effect=resolve
        ), patch.object(
            app.urllib.request, "build_opener", return_value=RedirectingOpener()
        ):
            with self.assertRaisesRegex(ValueError, "公网"):
                app.fetch_start_favicon_resource(
                    "https://example.com/", timeout=1, max_bytes=1024, accept="*/*"
                )
        self.assertEqual(calls, ["https://example.com/", "http://127.0.0.1/private"])

    def test_start_favicon_uses_parent_domain_hosts_without_breaking_suffixes(self):
        self.assertEqual(
            app.start_favicon_fallback_hosts("t.bilibili.com"),
            ["bilibili.com", "www.bilibili.com"],
        )
        self.assertEqual(
            app.start_favicon_fallback_hosts("www.example.co.uk"),
            ["example.co.uk"],
        )
        self.assertEqual(
            app.start_favicon_fallback_hosts("example.com"),
            ["www.example.com"],
        )
        self.assertEqual(app.start_favicon_fallback_hosts("39.104.166.76"), [])
        self.assertEqual(app.start_favicon_fallback_hosts("2001:db8::1"), [])

        with patch.object(
            app,
            "fetch_start_favicon_resource",
            side_effect=app.URLError("blocked"),
        ):
            candidates = app.start_favicon_candidates(
                "https://t.bilibili.com/?spm_id_from=333.1007.0.0"
            )
        self.assertEqual(
            candidates,
            [
                "https://t.bilibili.com/favicon.ico",
                "https://bilibili.com/favicon.ico",
                "https://www.bilibili.com/favicon.ico",
            ],
        )

    def test_start_favicon_tls_failure_retries_http_but_other_errors_do_not(self):
        opened = []

        class FakeHeaders:
            def get_content_type(self):
                return "text/html"

        class FakeResponse:
            headers = FakeHeaders()

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

            def read(self, limit):
                return b"page"

            def geturl(self):
                return "http://example.com/page"

        class CertFailOpener:
            def open(self, request, timeout=None):
                opened.append(request.full_url)
                raise app.URLError(
                    app.ssl.SSLCertVerificationError(
                        "certificate verify failed"
                    )
                )

        class SuccessOpener:
            def open(self, request, timeout=None):
                opened.append(request.full_url)
                return FakeResponse()

        class TimeoutOpener:
            def open(self, request, timeout=None):
                opened.append(request.full_url)
                raise app.URLError("timed out")

        with patch.object(
            app,
            "resolve_start_favicon_url",
            side_effect=lambda url: (url, ["93.184.216.34"]),
        ), patch.object(
            app.urllib.request,
            "build_opener",
            side_effect=[CertFailOpener(), SuccessOpener()],
        ):
            data, final_url, content_type = app.fetch_start_favicon_resource(
                "https://example.com/page",
                timeout=1,
                max_bytes=1024,
                accept="*/*",
            )
        self.assertEqual(data, b"page")
        self.assertEqual(final_url, "http://example.com/page")
        self.assertEqual(content_type, "text/html")
        self.assertEqual(
            opened, ["https://example.com/page", "http://example.com/page"]
        )

        opened.clear()
        with patch.object(
            app,
            "resolve_start_favicon_url",
            side_effect=lambda url: (url, ["93.184.216.34"]),
        ), patch.object(
            app.urllib.request, "build_opener", return_value=TimeoutOpener()
        ):
            with self.assertRaises(app.URLError):
                app.fetch_start_favicon_resource(
                    "https://example.com/page",
                    timeout=1,
                    max_bytes=1024,
                    accept="*/*",
                )
        self.assertEqual(opened, ["https://example.com/page"])

    def test_start_favicon_handler_reports_required_json_fields(self):
        handler = object.__new__(app.InventoryHandler)
        sent = []
        handler.send_json = lambda status, payload, **kwargs: sent.append(
            (status, payload)
        )
        with patch.object(
            app, "start_favicon_for_url", return_value="data:image/png;base64,AA=="
        ):
            handler.api_start_favicon({"url": ["https://example.com/"]})
        self.assertEqual(
            sent[-1],
            (
                200,
                {"ok": True, "icon": "data:image/png;base64,AA=="},
            ),
        )
        handler.api_start_favicon({"url": [""]})
        self.assertEqual(sent[-1][0], 400)
        self.assertFalse(sent[-1][1]["ok"])
        with patch.object(
            app, "start_favicon_for_url", side_effect=ValueError("只支持公网地址。")
        ):
            handler.api_start_favicon({"url": ["http://127.0.0.1/"]})
        self.assertEqual(sent[-1][0], 400)
        self.assertEqual(sent[-1][1]["icon"], "")


class StartShortcutStorageTests(unittest.TestCase):
    def setUp(self):
        self._temp = tempfile.TemporaryDirectory()
        self._patch = patch.object(
            app, "DB_PATH", Path(self._temp.name) / "inventory.db"
        )
        self._patch.start()
        app.init_db()

    def tearDown(self):
        self._patch.stop()
        self._temp.cleanup()

    def payload(self, shortcut_id, name, url="https://example.com/"):
        return {
            "order": ["errorjiang", shortcut_id, "theme"],
            "custom": [
                {
                    "id": shortcut_id,
                    "name": name,
                    "url": url,
                    "icon": "tabler-star",
                    "useFavicon": False,
                    "favicon": "",
                }
            ],
        }

    def test_shortcut_profiles_are_isolated_by_account(self):
        app.save_start_shortcut_profile(7, self.payload("custom-user7", "账号七"))
        app.save_start_shortcut_profile(8, self.payload("custom-user8", "账号八"))
        app.save_start_shortcut_profile(0, self.payload("custom-owner", "站长"))

        self.assertEqual(
            [item["name"] for item in app.start_shortcut_profile(7)["custom"]],
            ["账号七"],
        )
        self.assertEqual(
            [item["name"] for item in app.start_shortcut_profile(8)["custom"]],
            ["账号八"],
        )
        self.assertEqual(
            [item["name"] for item in app.start_shortcut_profile(0)["custom"]],
            ["站长"],
        )
        self.assertEqual(app.start_shortcut_profile(99)["custom"], [])
        self.assertEqual(
            app.start_shortcut_profile(7)["order"],
            ["errorjiang", "custom-user7", "theme"],
        )

    def test_shortcut_sanitizer_enforces_limits_and_safe_urls(self):
        self.assertEqual(app.START_SHORTCUT_LIMIT, 16)
        custom = []
        for index in range(app.START_SHORTCUT_LIMIT + 4):
            custom.append(
                {
                    "id": f"custom-item-{index}",
                    "name": "N" * 40,
                    "url": f"example.com/{index}",
                    "icon": "tabler-star",
                    "useFavicon": True,
                    "favicon": "data:image/png;base64,AA==",
                }
            )
        clean = app.sanitize_start_shortcut_payload(
            {
                "order": [
                    "theme-dark",
                    "custom-item-0",
                    "custom-item-0",
                    "bad id",
                    "theme",
                ],
                "custom": custom
                + [
                    {
                        "id": "custom-item-0",
                        "name": "重复",
                        "url": "https://example.com/",
                    }
                ],
            }
        )
        self.assertEqual(len(clean["custom"]), app.START_SHORTCUT_LIMIT)
        self.assertEqual(clean["order"], ["theme", "custom-item-0"])
        self.assertEqual(clean["custom"][0]["name"], "N" * 24)
        self.assertEqual(clean["custom"][0]["url"], "https://example.com/0")
        self.assertEqual(clean["custom"][0]["favicon"], "data:image/png;base64,AA==")

        self.assertEqual(
            app.sanitize_start_shortcut_payload(
                {
                    "custom": [
                        {
                            "id": "custom-bad-url",
                            "name": "危险",
                            "url": "javascript:alert(1)",
                        }
                    ]
                }
            )["custom"],
            [],
        )
        self.assertEqual(
            app.sanitize_start_shortcut(
                {
                    "id": "custom-internal",
                    "name": "站内",
                    "url": "/bookmarks",
                    "icon": "globe",
                    "useFavicon": True,
                    "favicon": "/static/site/error-chan-favicon.png",
                }
            ),
            {
                "id": "custom-internal",
                "custom": True,
                "action": "link",
                "name": "站内",
                "url": "/bookmarks",
                "icon": "tabler-world",
                "useFavicon": True,
                "favicon": "/static/site/error-chan-favicon.png",
            },
        )

    def test_shortcut_handlers_use_only_the_current_identity(self):
        self.assertEqual(app.required_permission("/api/start/shortcuts", "GET"), "")
        self.assertEqual(app.required_permission("/api/start/shortcuts", "POST"), "")
        sent = []
        handler = object.__new__(app.InventoryHandler)
        handler.send_json = lambda status, payload: sent.append((status, payload))

        handler.session_identity = lambda: None
        handler.api_start_shortcuts_get()
        self.assertEqual(sent[-1][0], 401)
        handler.api_start_shortcuts_save(self.payload("custom-guest", "游客"))
        self.assertEqual(sent[-1][0], 401)

        handler.session_identity = lambda: {
            "kind": "member",
            "user_id": 7,
            "username": "tester",
            "nickname": "Tester",
            "role": "member",
        }
        handler.api_start_shortcuts_save(self.payload("custom-member", "普通账号"))
        self.assertEqual(sent[-1][0], 200)
        self.assertEqual(
            sent[-1][1]["custom"][0]["name"],
            "普通账号",
        )
        handler.api_start_shortcuts_get()
        self.assertEqual(sent[-1][1]["order"][1], "custom-member")

        handler.session_identity = lambda: {
            "kind": "owner",
            "user_id": 0,
            "username": "管理员",
            "role": "owner",
        }
        handler.api_start_shortcuts_get()
        self.assertEqual(sent[-1][0], 200)
        self.assertEqual(sent[-1][1]["custom"], [])
        handler.api_start_shortcuts_save(self.payload("custom-owner", "管理员"))
        handler.api_start_shortcuts_get()
        self.assertEqual(sent[-1][1]["custom"][0]["name"], "管理员")
        handler.session_identity = lambda: {
            "kind": "member",
            "user_id": 7,
            "username": "tester",
            "nickname": "Tester",
            "role": "member",
        }
        handler.api_start_shortcuts_get()
        self.assertEqual(sent[-1][1]["custom"][0]["name"], "普通账号")

    def test_auth_status_exposes_current_account_id(self):
        sent = []
        handler = object.__new__(app.InventoryHandler)
        handler.send_json = lambda status, payload, **kwargs: sent.append(
            (status, payload)
        )
        handler.session_identity = lambda: {
            "kind": "member",
            "user_id": 7,
            "username": "tester",
            "nickname": "Tester",
            "role": "member",
        }
        handler.api_auth_status()
        self.assertEqual(sent[-1][0], 200)
        self.assertEqual(sent[-1][1]["user_id"], 7)
        self.assertEqual(sent[-1][1]["role"], "member")


class NotificationReliabilityAndMapPreviewTests(unittest.TestCase):
    def setUp(self):
        self.temp_dir = tempfile.TemporaryDirectory()
        self.orig_db = app.DB_PATH
        app.DB_PATH = Path(self.temp_dir.name) / "inventory.db"
        app.init_db()

    def tearDown(self):
        app.DB_PATH = self.orig_db
        self.temp_dir.cleanup()

    def make_handler(self, identity, admin=False):
        sent = []
        handler = object.__new__(app.InventoryHandler)
        handler.headers = {"User-Agent": "test"}
        handler.client_address = ("127.0.0.1", 12345)
        handler.session_identity = lambda: identity
        handler.is_admin = lambda: admin
        handler.send_json = lambda status, payload, **kwargs: sent.append(
            (status, payload)
        )
        return handler, sent

    def test_home_preview_uses_amap_light_and_esri_dark_with_coord_sync(self):
        source = (app.BASE_DIR / "static" / "map.js").read_text(encoding="utf-8")
        self.assertIn('return isDarkTheme() ? "esriDark" : "amap";', source)
        self.assertIn("if (prevGcj !== nextGcj)", source)
        self.assertIn("map.setView(displayLatLng(wgsCenter[0], wgsCenter[1])", source)

    def test_deliver_notification_validates_channel_business_codes(self):
        class FakeResp:
            def __init__(self, status, payload):
                self.status = status
                self._raw = json.dumps(payload, ensure_ascii=False).encode("utf-8")

            def read(self, _limit=-1):
                return self._raw

            def __enter__(self):
                return self

            def __exit__(self, *_args):
                return False

        cases = [
            ("serverchan", {"code": 0, "message": ""}, True),
            ("serverchan", {"code": 40001, "message": "bad sendkey"}, False),
            ("wecom", {"errcode": 0, "errmsg": "ok"}, True),
            ("wecom", {"errcode": 93000, "errmsg": "invalid webhook"}, False),
            ("dingtalk", {"errcode": 310000, "errmsg": "keywords not in content"}, False),
            ("feishu", {"code": 0, "msg": "success"}, True),
            ("feishu", {"code": 19021, "msg": "sign match fail"}, False),
            ("bark", {"code": 200, "message": "success"}, True),
            ("bark", {"code": 400, "message": "failed to get device token"}, False),
            ("json", {"anything": "goes"}, True),
        ]
        for channel, body, expected_ok in cases:
            with self.subTest(channel=channel, expected_ok=expected_ok):
                with patch.object(
                    app, "urlopen", return_value=FakeResp(200, body)
                ):
                    ok, detail = app.deliver_notification(
                        channel,
                        "https://example.com/hook",
                        "标题",
                        "正文",
                        "message",
                    )
                self.assertEqual(ok, expected_ok, detail)
                if not expected_ok:
                    self.assertIn("HTTP 200:", detail)

    def test_notify_async_retries_transient_error_and_stops_on_business_error(self):
        app.app_meta_set("notify_enabled", "1")
        app.app_meta_set("notify_channel", "serverchan")
        app.app_meta_set("notify_url", "https://sctapi.ftqq.com/SCTtest.send")
        app.app_meta_set("notify_events", json.dumps(["message"]))

        calls = []

        def flaky(*_args):
            calls.append(len(calls) + 1)
            if len(calls) == 1:
                return False, "Temporary failure in name resolution", True
            return True, "HTTP 200", False

        threads = []
        orig_thread = app.threading.Thread

        def capture_thread(*args, **kwargs):
            t = orig_thread(*args, **kwargs)
            threads.append(t)
            return t

        with patch.object(app, "NOTIFY_RETRY_DELAYS", (0, 0)), patch.object(
            app, "_deliver_notification_once", side_effect=flaky
        ), patch.object(app.threading, "Thread", side_effect=capture_thread):
            dispatched = app.notify_async("message", "标题", "正文")
        for t in threads:
            t.join(timeout=2)
        self.assertTrue(dispatched)
        self.assertEqual(len(calls), 2)
        row = app.query_one("SELECT status, detail FROM notify_log ORDER BY id DESC LIMIT 1")
        self.assertEqual(row["status"], "ok")
        self.assertIn("重试 1 次后成功", row["detail"])

        # 非瞬时业务错误不应重试
        biz_calls = []
        threads.clear()

        def biz_fail(*_args):
            biz_calls.append(1)
            return False, "HTTP 200: code=40001 bad sendkey", False

        with patch.object(app, "NOTIFY_RETRY_DELAYS", (0, 0)), patch.object(
            app, "_deliver_notification_once", side_effect=biz_fail
        ), patch.object(app.threading, "Thread", side_effect=capture_thread):
            app.notify_async("message", "标题", "正文")
        for t in threads:
            t.join(timeout=2)
        self.assertEqual(len(biz_calls), 1)
        row = app.query_one("SELECT status, detail FROM notify_log ORDER BY id DESC LIMIT 1")
        self.assertEqual(row["status"], "fail")
        self.assertNotIn("重试", row["detail"])

    def test_notify_settings_prunes_obsolete_events_and_controls_agent_channel(self):
        app.app_meta_set(
            "notify_events",
            json.dumps(
                [
                    "register",
                    "attachment",
                    "message",
                    "download_request",
                    "moment_comment",
                    "map_interaction",
                ]
            ),
        )
        for v in ("v2", "v3", "v4", "v5", "v6", "v7"):
            app.app_meta_set(f"notify_events_migrated_{v}", "1")

        settings = app.notify_settings()
        self.assertEqual(settings["events"], ["register", "attachment", "message"])
        self.assertFalse(settings["agent_enabled"])
        persisted = json.loads(app.app_meta_get("notify_events", "[]"))
        self.assertEqual(persisted, ["register", "attachment", "message"])

        # 默认关闭鲸鲸转发时，不应触发 notify_agent_async
        with patch.object(app, "notify_agent_async") as agent_push:
            self.assertFalse(app.notify_async("message", "标题", "正文"))
            agent_push.assert_not_called()

        # 开启鲸鲸转发后，应按真实响应写入 fail / skip / ok
        app.app_meta_set("notify_agent_enabled", "1")
        threads = []
        orig_thread = app.threading.Thread

        def capture_thread(*args, **kwargs):
            t = orig_thread(*args, **kwargs)
            threads.append(t)
            return t

        with patch.dict(os.environ, {"ERRORJIANG_AGENT_TOKEN": "tok"}), patch.object(
            app,
            "agent_internal_request",
            return_value={
                "ok": False,
                "delivered": 0,
                "failed": 1,
                "skipped": False,
                "detail": "OneBot 投递失败：Connection refused",
            },
        ), patch.object(app.threading, "Thread", side_effect=capture_thread):
            self.assertTrue(app.notify_async("message", "标题", "正文"))
        for t in threads:
            t.join(timeout=2)
        row = app.query_one(
            "SELECT channel, status, detail FROM notify_log ORDER BY id DESC LIMIT 1"
        )
        self.assertEqual(row["channel"], "agent")
        self.assertEqual(row["status"], "fail")
        self.assertIn("OneBot 投递失败", row["detail"])

    def test_admin_notify_api_permissions_and_self_message_filter(self):
        now = app.now_text()
        member_id = app.execute(
            """INSERT INTO users (username, nickname, password_hash, role, status, created_at, updated_at)
               VALUES (?, ?, 'x', 'member', 'approved', ?, ?)""",
            ("member_notify", "普通用户", now, now),
        )
        member_identity = {
            "kind": "member",
            "user_id": member_id,
            "username": "member_notify",
            "nickname": "普通用户",
            "role": "member",
        }
        member_handler, member_sent = self.make_handler(member_identity, admin=False)
        member_handler.api_admin_notify({})
        self.assertEqual(member_sent[-1][0], 403)
        member_handler.api_admin_notify_save({"enabled": False, "agent_enabled": True})
        self.assertEqual(member_sent[-1][0], 403)
        member_handler.api_admin_notify_test({})
        self.assertEqual(member_sent[-1][0], 403)

        admin_identity = {"kind": "owner", "user_id": 0, "username": "管理员", "role": "owner"}
        admin_handler, admin_sent = self.make_handler(admin_identity, admin=True)
        admin_handler.api_admin_notify_save(
            {"enabled": False, "agent_enabled": True, "channel": "serverchan", "events": ["message"]}
        )
        self.assertEqual(admin_sent[-1][0], 200)
        admin_handler.api_admin_notify({})
        self.assertEqual(admin_sent[-1][0], 200)
        self.assertTrue(admin_sent[-1][1]["agent_enabled"])

        # 管理员自己发留言不推通知，普通用户发留言正常推通知
        with patch.object(app, "rate_allow", return_value=True), patch.object(
            app, "notify_async"
        ) as pushed:
            admin_handler.api_site_message_create({"content": "管理员自测留言"})
        self.assertEqual(admin_sent[-1][0], 200)
        pushed.assert_not_called()

        with patch.object(app, "rate_allow", return_value=True), patch.object(
            app, "notify_async"
        ) as pushed:
            member_handler.api_site_message_create({"content": "普通成员留言"})
        self.assertEqual(member_sent[-1][0], 200)
        pushed.assert_called_once()
        self.assertEqual(pushed.call_args[0][0], "message")

    def test_homepage_brand_finance_guard_line_sidebar_and_gallery_grid(self):
        html = (app.BASE_DIR / "static" / "site" / "site.html").read_text(
            encoding="utf-8"
        )
        site_css = (app.BASE_DIR / "static" / "site" / "site.css").read_text(
            encoding="utf-8"
        )
        showcase_css = (
            app.BASE_DIR / "static" / "site" / "showcase.css"
        ).read_text(encoding="utf-8")
        site_js = (app.BASE_DIR / "static" / "site" / "site.js").read_text(
            encoding="utf-8"
        )

        # 顶栏品牌文字改为 ErrorJ，财务入口恢复 aa:view 权限隐藏
        self.assertIn("<span>ErrorJ</span>", html)
        self.assertNotIn("<span>Error酱</span>", html)
        self.assertIn(
            'id="aaEntry" data-nav-guard="finance" data-permission-any="aa:view" hidden',
            html,
        )
        self.assertIn(
            'id="aaMobileEntry" data-nav-guard="finance" data-permission-any="aa:view" hidden',
            html,
        )

        # 仅首页隐藏右侧原生滚动条
        self.assertIn('body[data-page="home"]', site_css)
        self.assertIn("scrollbar-width: none;", site_css)
        self.assertIn("is-home-no-scrollbar", site_js)

        # 右侧 Line Sidebar 7 项按序存在，且去掉紫色主题色
        ordered_targets = [
            ('data-scroll-target="top"', "顶部"),
            ('data-scroll-target="#showcase-map"', "足迹"),
            ('data-scroll-target="#showcase-player"', "音乐"),
            ('data-scroll-target="#showcase-gallery"', "图库"),
            ('data-scroll-target="#showcase-start"', "起始"),
            ('data-scroll-target="#showcase-downloads"', "下载"),
            ('data-scroll-target="#showcase-docs"', "文档"),
        ]
        prev_pos = -1
        for attr, label in ordered_targets:
            pos = html.find(attr)
            self.assertGreater(pos, prev_pos, f"Missing or out-of-order {attr}")
            self.assertIn(f'<span class="line-sidebar-label">{label}</span>', html)
            prev_pos = pos
        self.assertNotIn("#A855F7", showcase_css.upper())

        # 图库占位入口位于私人云音乐下方、起始页上方，且 10 张 WebP 测试素材齐备
        player_pos = html.find('id="showcase-player"')
        gallery_pos = html.find('id="showcase-gallery"')
        start_pos = html.find('id="showcase-start"')
        self.assertLess(player_pos, gallery_pos)
        self.assertLess(gallery_pos, start_pos)
        self.assertIn('id="galleryGridContainer"', html)
        for i in range(1, 11):
            img_path = (
                app.BASE_DIR
                / "static"
                / "site"
                / "showcase"
                / "gallery"
                / f"gallery-{i:02d}.webp"
            )
            self.assertTrue(img_path.is_file(), f"Missing {img_path}")

    def test_homepage_mobile_alignment_and_lite_rendering(self):
        html = (app.BASE_DIR / "static" / "site" / "site.html").read_text(
            encoding="utf-8"
        )
        site_css = (app.BASE_DIR / "static" / "site" / "site.css").read_text(
            encoding="utf-8"
        )
        showcase_css = (
            app.BASE_DIR / "static" / "site" / "showcase.css"
        ).read_text(encoding="utf-8")
        site_js = (app.BASE_DIR / "static" / "site" / "site.js").read_text(
            encoding="utf-8"
        )

        # 横向裁剪防止 118vw 艺术底纹撑宽手机视口导致偏左
        self.assertIn("overflow-x: clip;", site_css)
        self.assertIn("overflow-x: clip;", showcase_css)

        # 移动端首屏卡片与顶栏同宽对齐，标题响应式防孤字换行
        self.assertIn("clamp(23px, 7.2vw, 31px)", site_css)
        self.assertIn("min-height: 100svh;", site_css)

        # 移动端轻量模式：静态 WebP 预览图齐备、不挂载 iframe、跳过右侧栏/3D 倾角/60fps 图库循环
        for name in (
            "map-light.webp",
            "map-dark.webp",
            "player-preview.webp",
            "start-light.webp",
            "start-dark.webp",
            "downloads-books-light.webp",
            "downloads-books-dark.webp",
            "docs-home-light.webp",
            "docs-home-dark.webp",
        ):
            self.assertIn(f"/static/site/showcase/{name}", html)
            self.assertTrue(
                (app.BASE_DIR / "static" / "site" / "showcase" / name).is_file(),
                f"Missing showcase static preview {name}",
            )

        self.assertIn("is-home-mobile-lite", site_js)
        self.assertIn("function showStaticPreviewImages()", site_js)
        self.assertIn("if (isHomeMobileLite) return;", site_js)
        self.assertIn("if (isHomeMobileLite || reducedMotion) return;", site_js)

        # 浅色磨砂 Toast 气泡文字必须覆盖为深色墨迹，深色模式恢复纯白，避免白底白字
        atmo_css = (
            app.BASE_DIR / "static" / "site" / "atmosphere.css"
        ).read_text(encoding="utf-8")
        self.assertIn("--toast-ink: var(--flat-ink, #1f2328);", atmo_css)
        self.assertIn("color: var(--flat-ink, #1f2328);", atmo_css)
        self.assertIn("--toast-ink: #ffffff;", atmo_css)

    def test_homepage_gallery_tilt_sidebar_dismiss_and_start_enhancements(self):
        site_html = (app.STATIC_DIR / "site" / "site.html").read_text(encoding="utf-8")
        showcase_css = (app.STATIC_DIR / "site" / "showcase.css").read_text(encoding="utf-8")
        site_js = (app.STATIC_DIR / "site" / "site.js").read_text(encoding="utf-8")
        btn_js = (app.STATIC_DIR / "site" / "button-effects.js").read_text(encoding="utf-8")
        start_html = (app.STATIC_DIR / "start.html").read_text(encoding="utf-8")
        start_css = (app.STATIC_DIR / "start.css").read_text(encoding="utf-8")
        start_js = (app.STATIC_DIR / "start.js").read_text(encoding="utf-8")

        # 首页图库排除 .fx-press 覆盖，确保 3D 后仰过渡速度一致
        self.assertIn('id="galleryEntry"', site_html)
        self.assertIn("data-no-button-fx", site_html)
        self.assertIn('".live-stage"', btn_js)

        # 右侧导航栏点击后仅清除焦点：鼠标留在触发区时保持展开与波浪展开态，移出触发区才由 pointerleave 自动隐藏
        self.assertIn(".home-line-sidebar:has(:focus-visible) .line-sidebar-track", showcase_css)
        self.assertNotIn("is-dismissed", showcase_css)
        self.assertNotIn("dismissSidebarImmediately", site_js)
        self.assertIn("btn.blur()", site_js)
        self.assertIn('sidebar.matches(":hover")', site_js)

        # 起始页标题、4 引擎 Logo、悬停不显示按下才显示、主题蓝放大镜、7x3 网格与云同步按钮
        self.assertIn("<title>Home</title>", start_html)
        self.assertNotIn(".ls-search:hover .ls-icon", start_css)
        self.assertIn("body.is-searching .ls-search .ls-icon", start_css)
        self.assertIn("z-index: 16;", start_css)
        self.assertIn("color: #0969da;", start_css)
        self.assertIn("color: #58a6ff;", start_css)
        self.assertIn("grid-template-columns: repeat(7, var(--sc-tile));", start_css)
        self.assertIn("var CUSTOM_LIMIT = 16;", start_js)
        self.assertIn('sync.id = "spShortcutSync";', start_js)
        self.assertIn("function handleShortcutSyncClick()", start_js)
        self.assertIn("closeEngineMenu(false, true);", start_js)
        self.assertNotIn("Alt+", start_js)


if __name__ == "__main__":
    unittest.main()
