import hashlib
import io
import json
import tempfile
import threading
import unittest
from http.server import BaseHTTPRequestHandler, HTTPServer
from pathlib import Path
from unittest.mock import patch
from urllib.parse import parse_qs, urlsplit

import app


class CloudMusicPlayerSecurityAndHomepageTests(unittest.TestCase):
    def _make_handler(self, identity=None, headers=None):
        handler = object.__new__(app.InventoryHandler)
        handler.headers = dict(headers or {})
        handler.session_identity = lambda: identity
        handler.client_ip = lambda: "127.0.0.1"
        handler.origin_allowed = lambda: True
        handler.wfile = io.BytesIO()
        handler.rfile = io.BytesIO()
        handler._responses = []
        handler._headers = []
        handler._errors = []
        handler._redirects = []
        handler.send_response = lambda code, msg=None: handler._responses.append(code)
        handler.send_header = lambda k, v: handler._headers.append((k, v))
        handler.end_headers = lambda: None
        handler.send_error = lambda code, msg=None: handler._errors.append((code, msg))
        handler.redirect = lambda target: handler._redirects.append(target)
        return handler

    def test_player_and_proxy_routes_are_admin_only(self):
        for path in (
            "/player",
            "/player/",
            "/player/index.html",
            "/player/env-config.js",
            "/player/bridge.js",
            "/player/assets/app.js",
            "/api/player/config",
            "/api/player/test",
            "/api/player/proxy/rest/ping.view",
            "/api/auth/admin-check",
        ):
            self.assertIsNone(app.required_permission(path, "GET"), path)
            self.assertIsNone(app.required_permission(path, "POST"), path)

    def test_guest_is_blocked_from_player_apis_and_page(self):
        with patch.dict(app.AUTH_STATE, {"enabled": True}, clear=False):
            handler = self._make_handler(identity=None)
            self.assertFalse(handler.guard_request_inner("/player/", "GET"))
            self.assertEqual(handler._redirects, ["/login?next=/player/"])

            for api_path in (
                "/api/auth/admin-check",
                "/api/player/config",
                "/api/player/proxy/rest/ping.view",
            ):
                api_handler = self._make_handler(identity=None)
                with patch.object(app, "api_error") as api_error:
                    self.assertFalse(api_handler.guard_request_inner(api_path, "GET"))
                api_error.assert_called_once_with(api_handler, 401, "请登录后操作")

    def test_member_is_blocked_from_player_apis_and_page(self):
        member = {"kind": "member", "user_id": 7, "username": "alice"}
        with patch.dict(app.AUTH_STATE, {"enabled": True}, clear=False), patch.object(
            app, "user_has_permission", return_value=False
        ):
            handler = self._make_handler(identity=member)
            self.assertFalse(handler.guard_request_inner("/player/", "GET"))
            self.assertEqual(handler._redirects, ["/?access=denied"])

            for api_path in (
                "/api/auth/admin-check",
                "/api/player/config",
                "/api/player/proxy/rest/stream",
            ):
                api_handler = self._make_handler(identity=member)
                with patch.object(app, "api_error") as api_error:
                    self.assertFalse(api_handler.guard_request_inner(api_path, "GET"))
                api_error.assert_called_once_with(
                    api_handler, 403, "当前账号没有访问权限。"
                )

    def test_admin_can_access_player_and_proxy_routes(self):
        owner = {"kind": "owner", "user_id": 0, "username": "admin"}
        with patch.dict(app.AUTH_STATE, {"enabled": True}, clear=False):
            handler = self._make_handler(identity=owner)
            self.assertTrue(handler.guard_request_inner("/player/", "GET"))
            self.assertTrue(handler.guard_request_inner("/player/env-config.js", "GET"))
            self.assertTrue(handler.guard_request_inner("/api/player/config", "GET"))
            self.assertTrue(handler.guard_request_inner("/api/player/proxy/rest/ping.view", "GET"))
            self.assertTrue(handler.guard_request_inner("/api/auth/admin-check", "GET"))

    def test_send_player_file_rejects_path_traversal(self):
        handler = self._make_handler(identity={"kind": "owner", "user_id": 0})
        handler.send_player_file("../../app.py")
        self.assertEqual(handler._errors, [(403, None)])

    def test_cloud_music_config_save_switch_and_password_masking(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            cfg_path = Path(tmpdir) / "cloud_music.json"
            with patch.object(app, "CLOUD_MUSIC_CONFIG_PATH", cfg_path), patch.object(
                app, "CLOUD_MUSIC_SERVER_URL", ""
            ):
                app.update_cloud_music_config(
                    {
                        "active_device": "home",
                        "devices": {
                            "home": {
                                "url": "100.64.0.10:4533/",
                                "username": "nav_admin",
                                "password": "super-secret-password",
                            }
                        },
                    }
                )
                pub = app.cloud_music_public_config()
                self.assertTrue(pub["configured"])
                self.assertEqual(pub["active_device"], "home")
                self.assertEqual(pub["devices"]["home"]["url"], "http://100.64.0.10:4533")
                self.assertTrue(pub["devices"]["home"]["has_password"])
                self.assertNotIn("password", pub["devices"]["home"])
                self.assertNotIn("super-secret-password", json.dumps(pub))

                # Updating URL with blank password preserves existing saved password
                app.update_cloud_music_config(
                    {
                        "devices": {
                            "home": {
                                "url": "http://100.64.0.11:4533",
                                "username": "nav_admin",
                                "password": "",
                            },
                            "mobile": {
                                "url": "http://100.64.0.20:4533",
                                "username": "phone_user",
                                "password": "phone-secret",
                            },
                        },
                        "active_device": "mobile",
                    }
                )
                raw_cfg = app.load_cloud_music_config()
                self.assertEqual(raw_cfg["devices"]["home"]["password"], "super-secret-password")
                self.assertEqual(raw_cfg["active_device"], "mobile")
                active = app.cloud_music_active_device(raw_cfg)
                self.assertEqual(active["key"], "mobile")
                self.assertEqual(active["url"], "http://100.64.0.20:4533")

                # Reject self-loop and non-http schemes
                with self.assertRaises(ValueError):
                    app.normalize_cloud_music_url(f"http://127.0.0.1:{app.PORT}")
                with self.assertRaises(ValueError):
                    app.normalize_cloud_music_url("ftp://100.64.0.10:4533")

    def test_send_player_env_config_sets_zh_hans_and_hides_real_password(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            cfg_path = Path(tmpdir) / "cloud_music.json"
            with patch.object(app, "CLOUD_MUSIC_CONFIG_PATH", cfg_path), patch.object(
                app, "CLOUD_MUSIC_SERVER_URL", ""
            ):
                handler = self._make_handler(identity={"kind": "owner", "user_id": 0})
                handler.send_player_env_config()
                body = handler.wfile.getvalue().decode("utf-8")
                self.assertEqual(handler._responses, [200])
                self.assertIn("zh-Hans", body)
                self.assertIn("window.ERRORJIANG_PLAYER_CONFIGURED = false;", body)

                app.update_cloud_music_config(
                    {
                        "active_device": "home",
                        "devices": {
                            "home": {
                                "url": "http://100.64.0.10:4533",
                                "username": "myuser",
                                "password": "real-phone-password",
                            }
                        },
                    }
                )
                handler2 = self._make_handler(identity={"kind": "owner", "user_id": 0})
                handler2.send_player_env_config()
                body2 = handler2.wfile.getvalue().decode("utf-8")
                self.assertIn('window.location.origin + "/api/player/proxy"', body2)
                self.assertIn("window.HIDE_SERVER = true;", body2)
                self.assertIn("window.ERRORJIANG_PLAYER_CONFIGURED = true;", body2)
                self.assertNotIn("real-phone-password", body2)
                self.assertNotIn("100.64.0.10", body2)

    def test_build_subsonic_auth_query_replaces_credentials_and_preserves_params(self):
        qs = app.build_subsonic_auth_query(
            "u=dummy&t=bad&s=old&id=1&id=2&maxBitRate=192&f=json",
            "realuser",
            "realpass",
        )
        parsed = parse_qs(qs)
        self.assertEqual(parsed["u"], ["realuser"])
        self.assertEqual(parsed["id"], ["1", "2"])
        self.assertEqual(parsed["maxBitRate"], ["192"])
        salt = parsed["s"][0]
        expected_token = hashlib.md5(f"realpass{salt}".encode("utf-8")).hexdigest()
        self.assertEqual(parsed["t"], [expected_token])

    def test_server_proxy_injects_auth_and_streams_range_response(self):
        captured = {}

        class MockNavidromeHandler(BaseHTTPRequestHandler):
            def log_message(self, format, *args):
                return

            def do_GET(self):
                parsed = urlsplit(self.path)
                q = parse_qs(parsed.query)
                captured["path"] = parsed.path
                captured["query"] = q
                captured["range"] = self.headers.get("Range")
                if parsed.path == "/rest/ping.view":
                    u = (q.get("u") or [""])[0]
                    t = (q.get("t") or [""])[0]
                    s = (q.get("s") or [""])[0]
                    expected = hashlib.md5(f"navpass{s}".encode("utf-8")).hexdigest()
                    ok = u == "navuser" and t == expected
                    body = json.dumps(
                        {
                            "subsonic-response": {
                                "status": "ok" if ok else "failed",
                                "type": "navidrome",
                                "serverVersion": "0.55.0",
                            }
                        }
                    ).encode("utf-8")
                    self.send_response(200)
                    self.send_header("Content-Type", "application/json")
                    self.send_header("Content-Length", str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)
                elif parsed.path == "/rest/stream":
                    body = b"AUDIO-CHUNK-BYTES"
                    self.send_response(206)
                    self.send_header("Content-Type", "audio/mpeg")
                    self.send_header("Content-Range", "bytes 0-16/100")
                    self.send_header("Accept-Ranges", "bytes")
                    self.send_header("Content-Length", str(len(body)))
                    self.end_headers()
                    self.wfile.write(body)

        srv = HTTPServer(("127.0.0.1", 0), MockNavidromeHandler)
        port = srv.server_address[1]
        th = threading.Thread(target=srv.serve_forever, daemon=True)
        th.start()
        try:
            with tempfile.TemporaryDirectory() as tmpdir:
                cfg_path = Path(tmpdir) / "cloud_music.json"
                with patch.object(app, "CLOUD_MUSIC_CONFIG_PATH", cfg_path), patch.object(
                    app, "CLOUD_MUSIC_SERVER_URL", ""
                ):
                    ok, detail = app.ping_cloud_music_device(
                        f"http://127.0.0.1:{port}", "navuser", "navpass"
                    )
                    self.assertTrue(ok, detail)
                    self.assertIn("navidrome", detail["message"].lower())

                    app.update_cloud_music_config(
                        {
                            "active_device": "home",
                            "devices": {
                                "home": {
                                    "url": f"http://127.0.0.1:{port}",
                                    "username": "navuser",
                                    "password": "navpass",
                                }
                            },
                        }
                    )
                    h = self._make_handler(
                        identity={"kind": "owner", "user_id": 0},
                        headers={"Range": "bytes=0-16"},
                    )
                    h.api_player_proxy(
                        "/api/player/proxy/rest/stream",
                        "u=dummy&t=dummy&s=dummy&id=42",
                        method="GET",
                    )
                    self.assertEqual(h._responses, [206])
                    self.assertEqual(h.wfile.getvalue(), b"AUDIO-CHUNK-BYTES")
                    self.assertEqual(captured["range"], "bytes=0-16")
                    self.assertEqual(captured["query"]["u"], ["navuser"])
                    self.assertEqual(captured["query"]["id"], ["42"])
        finally:
            srv.shutdown()
            srv.server_close()

    def test_homepage_places_player_showcase_between_map_and_start(self):
        html = (app.STATIC_DIR / "site" / "site.html").read_text(encoding="utf-8")
        map_idx = html.index('id="showcase-map"')
        player_idx = html.index('id="showcase-player"')
        start_idx = html.index('id="showcase-start"')
        self.assertLess(map_idx, player_idx)
        self.assertLess(player_idx, start_idx)
        self.assertIn('data-showcase-guard="player"', html)
        self.assertIn('data-live-stage="player"', html)
        self.assertIn('data-frame-src="/player/?embed=1"', html)
        self.assertIn('href="#showcase-player"', html)
        player_anchor_start = html.index('id="playerEntry"')
        player_anchor_end = html.index(">", player_anchor_start)
        player_anchor = html[player_anchor_start:player_anchor_end]
        self.assertIn('href="/player/"', player_anchor)
        self.assertIn('target="_blank"', player_anchor)
        self.assertIn('rel="noopener noreferrer"', player_anchor)
        self.assertTrue(
            (app.STATIC_DIR / "site" / "showcase" / "player-preview.webp").is_file()
        )

    def test_player_dist_assets_bridge_and_license_exist(self):
        index_file = app.PLAYER_DIR / "index.html"
        license_file = app.PLAYER_DIR / "LICENSE.txt"
        bridge_js = app.PLAYER_DIR / "bridge.js"
        bridge_css = app.PLAYER_DIR / "bridge.css"
        self.assertTrue(index_file.is_file())
        self.assertTrue(license_file.is_file())
        self.assertTrue(bridge_js.is_file())
        self.assertTrue(bridge_css.is_file())
        html = index_file.read_text(encoding="utf-8")
        self.assertIn("./env-config.js", html)
        self.assertIn("./bridge.js", html)
        self.assertIn("./bridge.css", html)
        self.assertNotIn('href="/favicons/', html)


if __name__ == "__main__":
    unittest.main()
