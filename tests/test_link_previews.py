import json
import re
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.parse import urlencode

import app


PNG_BYTES = b"\x89PNG\r\n\x1a\n" + b"link-preview-test"


class MomentLinkPreviewTests(unittest.TestCase):
    def setUp(self):
        self._temp = tempfile.TemporaryDirectory()
        root = Path(self._temp.name)
        self._db_patch = patch.object(app, "DB_PATH", root / "inventory.db")
        self._data_patch = patch.object(app, "DATA_DIR", root / "data")
        self._db_patch.start()
        self._data_patch.start()
        app.DATA_DIR.mkdir(parents=True, exist_ok=True)
        app.init_db()
        app.MOMENT_LINK_CACHE.clear()
        self.stamp = app.now_text()

    def tearDown(self):
        app.MOMENT_LINK_CACHE.clear()
        self._data_patch.stop()
        self._db_patch.stop()
        self._temp.cleanup()

    def snapshot(
        self,
        url="https://example.com/article",
        title="文章标题",
        description="文章摘要",
    ):
        if url == "https://mp.weixin.qq.com/s/test":
            return {
                "url": url,
                "title": "我的 2026 年终总结",
                "description": "时间过得真快啊",
                "site_name": "intlsy 的狗窝",
                "domain": "mp.weixin.qq.com",
                "image_bytes": PNG_BYTES,
                "image_mime": "image/png",
                "icon_bytes": PNG_BYTES,
                "icon_mime": "image/png",
                "fetched_at": self.stamp,
                "degraded": False,
                "error": "",
            }
        return {
            "url": url,
            "title": title,
            "description": description,
            "site_name": "示例站点",
            "domain": "example.com",
            "image_bytes": PNG_BYTES,
            "image_mime": "image/png",
            "icon_bytes": PNG_BYTES,
            "icon_mime": "image/png",
            "fetched_at": self.stamp,
            "degraded": False,
            "error": "",
        }

    def handler(self, admin=True, method="POST"):
        handler = object.__new__(app.InventoryHandler)
        handler.command = method
        handler.headers = {
            "User-Agent": (
                "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
                "AppleWebKit/537.36 Chrome/124.0 Safari/537.36"
            ),
            "Host": "example.test",
        }
        handler.is_admin = lambda: admin
        handler.client_ip = lambda: "127.0.0.1"
        handler.session_identity = lambda: (
            {"kind": "owner", "user_id": 0, "nickname": "管理员"}
            if admin
            else {"kind": "member", "user_id": 7, "nickname": "成员"}
        )
        handler.log_activity = lambda *args, **kwargs: None
        handler.notify_members_new_moment = lambda *args, **kwargs: None
        responses = []
        handler.send_json = lambda status, payload: responses.append(
            (status, payload)
        )
        return handler, responses

    def create_moment(self, payload, snapshot=None):
        handler, responses = self.handler(method="POST")
        with patch.object(app, "notify_async", return_value=False):
            if snapshot is not None:
                with patch.object(
                    app,
                    "moment_link_snapshot_for_url",
                    return_value=snapshot,
                ):
                    handler.api_moment_create(payload)
            else:
                handler.api_moment_create(payload)
        self.assertEqual(responses[-1][0], 200, responses[-1])
        return responses[-1][1]["id"]

    def patch_moment(self, moment_id, payload):
        handler, responses = self.handler(method="PATCH")
        with patch.object(app, "get_payload", return_value=payload):
            handler.api_moment_item(f"/api/moments/{moment_id}")
        return handler, responses

    def list_moments(self, admin=True):
        handler, responses = self.handler(admin=admin, method="GET")
        handler.api_moments({})
        self.assertEqual(responses[-1][0], 200)
        return responses[-1][1]

    def test_generic_metadata_uses_open_graph_and_declared_icon(self):
        html = (
            '<html><head><base href="/assets/">'
            '<meta property="og:title" content="标题 &amp; 副标题">'
            '<meta property="og:description" content="摘要内容">'
            '<meta property="og:image" content="cover.jpg">'
            '<meta property="og:site_name" content="示例站点">'
            '<link rel="icon" href="icon.png">'
            "<title>备用标题</title></head></html>"
        )
        metadata = app.extract_moment_link_metadata(
            html, "https://example.com/posts/one"
        )
        self.assertEqual(metadata["title"], "标题 & 副标题")
        self.assertEqual(metadata["description"], "摘要内容")
        self.assertEqual(metadata["site_name"], "示例站点")
        self.assertEqual(metadata["domain"], "example.com")
        self.assertEqual(
            metadata["image_candidates"],
            ["https://example.com/assets/cover.jpg"],
        )
        self.assertEqual(
            metadata["icon_candidates"][0],
            "https://example.com/assets/icon.png",
        )

    def test_wechat_metadata_uses_account_name_and_avatar(self):
        html = (
            '<meta property="og:title" content="我的 2026 年终总结">'
            '<meta property="og:description" content="时间过得真快啊">'
            '<meta property="og:site_name" content="微信公众平台">'
            '<script>var nickname = htmlDecode("intlsy 的狗窝");'
            "var profile = {round_head_img: 'http://mmbiz.qpic.cn/avatar.png'};"
            "</script>"
        )
        metadata = app.extract_moment_link_metadata(
            html, "https://mp.weixin.qq.com/s/test"
        )
        self.assertEqual(metadata["site_name"], "intlsy 的狗窝")
        self.assertEqual(
            metadata["icon_candidates"][0],
            "https://mmbiz.qpic.cn/avatar.png",
        )

    def test_private_and_non_http_urls_are_rejected(self):
        for url in (
            "file:///etc/passwd",
            "javascript:alert(1)",
            "http://user:password@example.com/",
            "http://127.0.0.1/private",
        ):
            with self.subTest(url=url):
                with self.assertRaises(ValueError):
                    app.moment_link_snapshot_for_url(url, use_cache=False)

    def test_fetch_failure_falls_back_to_simplified_card(self):
        with patch.object(
            app,
            "fetch_start_favicon_resource",
            side_effect=app.URLError("blocked"),
        ):
            snapshot = app.fetch_moment_link_snapshot("https://example.com/a")
        self.assertTrue(snapshot["degraded"])
        self.assertEqual(snapshot["url"], "https://example.com/a")
        self.assertEqual(snapshot["title"], "example.com")
        self.assertEqual(snapshot["site_name"], "example.com")
        self.assertFalse(snapshot["image_bytes"])
        self.assertFalse(snapshot["icon_bytes"])

    def test_wechat_verification_page_uses_microlink_fallback(self):
        target = "https://mp.weixin.qq.com/s/test"
        verification = (
            "<html><body>当前环境异常，完成验证后即可继续访问</body></html>"
        ).encode("utf-8")
        microlink = json.dumps(
            {
                "status": "success",
                "data": {
                    "title": "我的 2026 年终总结",
                    "description": "时间过得真快啊",
                    "author": "intlsy\u00a0的狗窝",
                    "publisher": "Weixin Official Accounts Platform",
                    "image": {"url": "https://mmbiz.qpic.cn/cover.jpg"},
                    "logo": {"url": "https://res.wx.qq.com/logo.png"},
                },
            },
            ensure_ascii=False,
        ).encode("utf-8")
        calls = []

        def fake_fetch(url, timeout, max_bytes, accept):
            calls.append(url)
            if url.startswith(app.MOMENT_LINK_MICROLINK_API):
                return microlink, url, "application/json"
            if url == target:
                return (
                    verification,
                    "https://mp.weixin.qq.com/mp/wappoc_appmsgcaptcha?poc_token=abc",
                    "text/html",
                )
            if url == "https://mmbiz.qpic.cn/cover.jpg":
                return PNG_BYTES, url, "image/png"
            if url == "https://res.wx.qq.com/logo.png":
                return PNG_BYTES, url, "image/png"
            raise AssertionError("unexpected fetch: " + url)

        with patch.object(
            app, "fetch_start_favicon_resource", side_effect=fake_fetch
        ):
            snapshot = app.fetch_moment_link_snapshot(target)
        self.assertFalse(snapshot["degraded"])
        self.assertEqual(snapshot["title"], "我的 2026 年终总结")
        self.assertEqual(snapshot["description"], "时间过得真快啊")
        self.assertEqual(snapshot["site_name"], "intlsy 的狗窝")
        self.assertNotIn("\u00a0", snapshot["site_name"])
        self.assertEqual(snapshot["domain"], "mp.weixin.qq.com")
        self.assertEqual(snapshot["image_bytes"], PNG_BYTES)
        self.assertEqual(snapshot["image_mime"], "image/png")
        self.assertEqual(snapshot["icon_bytes"], PNG_BYTES)
        self.assertEqual(snapshot["icon_mime"], "image/png")
        self.assertEqual(
            calls[:2],
            [
                target,
                app.MOMENT_LINK_MICROLINK_API + "?" + urlencode({"url": target}),
            ],
        )
        self.assertEqual(
            set(calls[2:]),
            {"https://mmbiz.qpic.cn/cover.jpg", "https://res.wx.qq.com/logo.png"},
        )

    def test_successful_direct_fetch_never_calls_microlink(self):
        target = "https://mp.weixin.qq.com/s/test"
        page = (
            '<meta property="og:title" content="我的 2026 年终总结">'
            '<meta property="og:description" content="时间过得真快啊">'
            '<meta property="og:image" content="https://mmbiz.qpic.cn/cover.jpg">'
            '<script>var nickname = "intlsy 的狗窝";</script>'
        ).encode("utf-8")
        calls = []

        def fake_fetch(url, timeout, max_bytes, accept):
            calls.append(url)
            if url.startswith(app.MOMENT_LINK_MICROLINK_API):
                raise AssertionError("microlink should not be called")
            if url == target:
                return page, target, "text/html"
            if url.endswith("cover.jpg") or "/favicon.ico" in url:
                return PNG_BYTES, url, "image/png"
            raise AssertionError("unexpected fetch: " + url)

        with patch.object(
            app, "fetch_start_favicon_resource", side_effect=fake_fetch
        ):
            snapshot = app.fetch_moment_link_snapshot(target)
        self.assertFalse(snapshot["degraded"])
        self.assertEqual(snapshot["title"], "我的 2026 年终总结")
        self.assertEqual(snapshot["site_name"], "intlsy 的狗窝")
        self.assertFalse(
            any(call.startswith(app.MOMENT_LINK_MICROLINK_API) for call in calls)
        )

    def test_non_wechat_page_never_calls_microlink(self):
        target = "https://example.com/a"
        calls = []

        def fake_fetch(url, timeout, max_bytes, accept):
            calls.append(url)
            if url.startswith(app.MOMENT_LINK_MICROLINK_API):
                raise AssertionError("microlink should not be called")
            if url == target:
                return b"<html><body>no title</body></html>", target, "text/html"
            return PNG_BYTES, url, "image/png"

        with patch.object(
            app, "fetch_start_favicon_resource", side_effect=fake_fetch
        ):
            snapshot = app.fetch_moment_link_snapshot(target)
        self.assertTrue(snapshot["degraded"])
        self.assertEqual(snapshot["title"], "example.com")
        self.assertFalse(
            any(call.startswith(app.MOMENT_LINK_MICROLINK_API) for call in calls)
        )

    def test_wechat_verification_stays_degraded_when_microlink_fails(self):
        target = "https://mp.weixin.qq.com/s/test"
        calls = []

        def fake_fetch(url, timeout, max_bytes, accept):
            calls.append(url)
            if url.startswith(app.MOMENT_LINK_MICROLINK_API):
                raise app.URLError("microlink unavailable")
            if url == target:
                return (
                    "<html><body>环境异常，完成验证</body></html>".encode("utf-8"),
                    "https://mp.weixin.qq.com/mp/wappoc_appmsgcaptcha?poc_token=abc",
                    "text/html",
                )
            raise app.URLError("offline")

        with patch.object(
            app, "fetch_start_favicon_resource", side_effect=fake_fetch
        ):
            snapshot = app.fetch_moment_link_snapshot(target)
        self.assertTrue(snapshot["degraded"])
        self.assertEqual(snapshot["url"], target)
        self.assertEqual(snapshot["title"], "mp.weixin.qq.com")
        self.assertEqual(snapshot["site_name"], "mp.weixin.qq.com")
        self.assertEqual(snapshot["image_bytes"], b"")
        self.assertEqual(snapshot["icon_bytes"], b"")
        self.assertTrue(
            any(call.startswith(app.MOMENT_LINK_MICROLINK_API) for call in calls)
        )

    def test_private_redirect_is_not_turned_into_a_card(self):
        with patch.object(
            app,
            "fetch_start_favicon_resource",
            side_effect=ValueError("只支持公网 http/https 地址。"),
        ):
            with self.assertRaisesRegex(ValueError, "公网"):
                app.fetch_moment_link_snapshot("https://example.com/a")

    def test_metadata_parse_failure_still_returns_simplified_card(self):
        with patch.object(
            app,
            "fetch_start_favicon_resource",
            return_value=(b"<html>broken</html>", "https://example.com/a", "text/html"),
        ), patch.object(
            app,
            "extract_moment_link_metadata",
            side_effect=ValueError("bad metadata"),
        ):
            snapshot = app.fetch_moment_link_snapshot("https://example.com/a")
        self.assertTrue(snapshot["degraded"])
        self.assertEqual(snapshot["url"], "https://example.com/a")
        self.assertEqual(snapshot["title"], "example.com")

    def test_preview_endpoint_is_admin_only_and_returns_data_urls(self):
        member, member_responses = self.handler(admin=False)
        with patch.object(app, "moment_link_snapshot_for_url") as fetch:
            member.api_moment_link_preview({"url": "https://example.com/a"})
        self.assertEqual(member_responses[-1][0], 403)
        fetch.assert_not_called()
        self.assertIsNone(
            app.required_permission("/api/moments/link-preview", "POST")
        )

        admin, responses = self.handler(admin=True)
        with patch.object(
            app,
            "moment_link_snapshot_for_url",
            return_value=self.snapshot(),
        ):
            admin.api_moment_link_preview({"url": "https://example.com/a"})
        self.assertEqual(responses[-1][0], 200)
        payload = responses[-1][1]
        self.assertTrue(payload["ok"])
        self.assertTrue(payload["image_url"].startswith("data:image/png;base64,"))
        self.assertTrue(
            payload["site_icon_url"].startswith("data:image/png;base64,")
        )

    def test_create_and_list_link_card_uses_server_snapshot(self):
        moment_id = self.create_moment(
            {
                "content": "动态正文 https://example.com/other",
                "images": [],
                "link_url": "https://example.com/article",
                "link_title": "客户端伪造标题",
                "link_description": "客户端伪造摘要",
            },
            self.snapshot(),
        )
        link = app.query_one(
            "SELECT * FROM moment_links WHERE moment_id = ?", (moment_id,)
        )
        self.assertEqual(link["url"], "https://example.com/article")
        self.assertEqual(link["title"], "文章标题")
        self.assertEqual(link["description"], "文章摘要")
        self.assertTrue(link["image_path"].startswith("link_previews/"))
        self.assertTrue((app.DATA_DIR / link["image_path"]).is_file())
        self.assertTrue((app.DATA_DIR / link["icon_path"]).is_file())

        rows = self.list_moments()
        row = [item for item in rows if item["id"] == moment_id][0]
        self.assertEqual(row["link"]["url"], "https://example.com/article")
        self.assertEqual(row["link"]["title"], "文章标题")
        self.assertEqual(
            row["link"]["image_url"], "/site-files/" + link["image_path"]
        )
        self.assertEqual(
            row["link"]["site_icon_url"], "/site-files/" + link["icon_path"]
        )

    def test_link_only_moment_can_be_published(self):
        moment_id = self.create_moment(
            {
                "content": "",
                "images": [],
                "link_url": "https://mp.weixin.qq.com/s/test",
            },
            self.snapshot("https://mp.weixin.qq.com/s/test"),
        )
        row = app.query_one("SELECT content FROM moments WHERE id = ?", (moment_id,))
        self.assertEqual(row["content"], "")
        link = app.query_one(
            "SELECT * FROM moment_links WHERE moment_id = ?", (moment_id,)
        )
        self.assertEqual(link["site_name"], "intlsy 的狗窝")

    def test_unchanged_or_omitted_link_keeps_snapshot(self):
        moment_id = self.create_moment(
            {
                "content": "原动态",
                "images": [],
                "link_url": "https://example.com/article",
            },
            self.snapshot(),
        )
        old = app.query_one(
            "SELECT * FROM moment_links WHERE moment_id = ?", (moment_id,)
        )
        with patch.object(
            app,
            "moment_link_snapshot_for_url",
            side_effect=AssertionError("相同链接不应重新抓取"),
        ):
            _handler, responses = self.patch_moment(
                moment_id,
                {
                    "content": "改正文",
                    "link_url": "https://example.com/article",
                },
            )
            self.assertEqual(responses[-1][0], 200)
            _handler, responses = self.patch_moment(moment_id, {"pinned": True})
            self.assertEqual(responses[-1][0], 200)
        current = app.query_one(
            "SELECT * FROM moment_links WHERE moment_id = ?", (moment_id,)
        )
        self.assertEqual(current["url"], old["url"])
        self.assertEqual(current["image_path"], old["image_path"])
        self.assertEqual(current["fetched_at"], old["fetched_at"])
        self.assertTrue((app.DATA_DIR / old["image_path"]).is_file())

    def test_replacing_and_removing_link_cleans_old_files(self):
        moment_id = self.create_moment(
            {
                "content": "原动态",
                "images": [],
                "link_url": "https://example.com/article",
            },
            self.snapshot(),
        )
        old = app.query_one(
            "SELECT * FROM moment_links WHERE moment_id = ?", (moment_id,)
        )
        new_snapshot = self.snapshot(
            url="https://example.org/new",
            title="新文章",
            description="新摘要",
        )
        new_snapshot["domain"] = "example.org"
        with patch.object(
            app, "moment_link_snapshot_for_url", return_value=new_snapshot
        ):
            _handler, responses = self.patch_moment(
                moment_id,
                {"content": "原动态", "link_url": "https://example.org/new"},
            )
        self.assertEqual(responses[-1][0], 200)
        current = app.query_one(
            "SELECT * FROM moment_links WHERE moment_id = ?", (moment_id,)
        )
        self.assertEqual(current["url"], "https://example.org/new")
        self.assertEqual(current["title"], "新文章")
        self.assertNotEqual(current["image_path"], old["image_path"])
        self.assertFalse((app.DATA_DIR / old["image_path"]).exists())
        self.assertFalse((app.DATA_DIR / old["icon_path"]).exists())
        self.assertTrue((app.DATA_DIR / current["image_path"]).is_file())

        _handler, responses = self.patch_moment(
            moment_id, {"content": "原动态", "link_url": ""}
        )
        self.assertEqual(responses[-1][0], 200)
        self.assertIsNone(
            app.query_one(
                "SELECT moment_id FROM moment_links WHERE moment_id = ?",
                (moment_id,),
            )
        )
        self.assertFalse((app.DATA_DIR / current["image_path"]).exists())
        self.assertFalse((app.DATA_DIR / current["icon_path"]).exists())

    def test_deleting_moment_removes_link_files(self):
        moment_id = self.create_moment(
            {
                "content": "准备删除",
                "images": [],
                "link_url": "https://example.com/article",
            },
            self.snapshot(),
        )
        link = app.query_one(
            "SELECT * FROM moment_links WHERE moment_id = ?", (moment_id,)
        )
        handler, responses = self.handler(method="DELETE")
        handler.api_moment_item(f"/api/moments/{moment_id}")
        self.assertEqual(responses[-1][0], 200)
        self.assertIsNone(
            app.query_one(
                "SELECT moment_id FROM moment_links WHERE moment_id = ?",
                (moment_id,),
            )
        )
        self.assertFalse((app.DATA_DIR / link["image_path"]).exists())
        self.assertFalse((app.DATA_DIR / link["icon_path"]).exists())

    def test_link_preview_files_follow_moment_visibility(self):
        moment_id = app.execute(
            """INSERT INTO moments (content, hidden, kind, created_at)
               VALUES (?, 1, 'post', ?)""",
            ("隐藏动态", self.stamp),
        )
        app.execute(
            """INSERT INTO moment_links
                   (moment_id, url, image_path, icon_path, fetched_at)
               VALUES (?, ?, ?, ?, ?)""",
            (
                moment_id,
                "https://example.com/article",
                "link_previews/hidden.png",
                "link_previews/hidden-icon.png",
                self.stamp,
            ),
        )
        handler = object.__new__(app.InventoryHandler)
        member = {"kind": "member", "user_id": 7}
        admin = {"kind": "owner", "user_id": 0}
        self.assertFalse(
            handler.data_file_allowed("link_previews/hidden.png", member)
        )
        self.assertFalse(
            handler.data_file_allowed("link_previews/hidden.png", None)
        )
        self.assertTrue(
            handler.data_file_allowed("link_previews/hidden.png", admin)
        )

        app.execute("UPDATE moments SET hidden = 0 WHERE id = ?", (moment_id,))
        with patch.object(app, "guest_has_permission", return_value=True):
            self.assertTrue(
                handler.data_file_allowed("link_previews/hidden.png", None)
            )
        self.assertTrue(
            handler.data_file_allowed("link_previews/hidden.png", member)
        )
        self.assertIn("link_previews/", app.SITE_MEMBER_DATA_PREFIXES)
        self.assertIn(
            ("link_previews/", "guest:page:moments"),
            app.GUEST_DATA_RULES,
        )


class LinkPresentationTests(unittest.TestCase):
    def test_pages_include_shared_linkifier_and_render_plain_text_nodes(self):
        messages_html = (app.STATIC_DIR / "messages.html").read_text(encoding="utf-8")
        moments_html = (app.STATIC_DIR / "moments.html").read_text(encoding="utf-8")
        messages_js = (app.STATIC_DIR / "messages.js").read_text(encoding="utf-8")
        moments_js = (app.STATIC_DIR / "moments.js").read_text(encoding="utf-8")
        self.assertLess(
            messages_html.index("/static/site/linkify.js"),
            messages_html.index("/static/messages.js"),
        )
        self.assertLess(
            moments_html.index("/static/site/linkify.js"),
            moments_html.index("/static/moments.js"),
        )
        self.assertIn("ErrorLinkify.render(text, message.content)", messages_js)
        self.assertIn("ErrorLinkify.render(bodyText, moment.content)", moments_js)

    def test_inline_links_and_filing_links_never_show_underline(self):
        messages_css = (app.STATIC_DIR / "messages.css").read_text(encoding="utf-8")
        moments_css = (app.STATIC_DIR / "moments.css").read_text(encoding="utf-8")
        site_css = (app.STATIC_DIR / "site" / "site.css").read_text(
            encoding="utf-8"
        )
        for css, accent in (
            (messages_css, "--mg-accent"),
            (moments_css, "--mo-accent"),
        ):
            block = re.search(
                r"\.inline-link:hover,[\s\S]{0,180}?\{([^}]*)\}",
                css,
            )
            self.assertIsNotNone(block)
            self.assertIn(accent, block.group(1))
            self.assertIn("text-decoration: none", block.group(1))
            base = re.search(
                r"\.inline-link,\s*\.(?:mg|mo)-app \.inline-link:visited\s*\{([^}]*)\}",
                css,
            )
            self.assertIsNotNone(base)
            self.assertIn("text-decoration: none", base.group(1))

        filing_hover = re.search(
            r"\.landing-record a:hover\s*\{([^}]*)\}", site_css, re.S
        )
        self.assertIsNotNone(filing_hover)
        self.assertIn("var(--primary)", filing_hover.group(1))
        self.assertNotIn("underline", filing_hover.group(1))

    def test_linkify_script_opens_new_tab_and_handles_www(self):
        script = (app.STATIC_DIR / "site" / "linkify.js").read_text(
            encoding="utf-8"
        )
        self.assertIn('link.target = "_blank"', script)
        self.assertIn('link.rel = "noopener noreferrer"', script)
        self.assertIn("www\\.", script)
        self.assertIn("https://", script)


if __name__ == "__main__":
    unittest.main()
