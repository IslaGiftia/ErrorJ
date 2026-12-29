import gzip
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import app


ANDROID_UA = (
    "Mozilla/5.0 (Linux; Android 14; V2329A Build/UP1A) "
    "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 "
    "Mobile Safari/537.36"
)


class DeviceModelMapTests(unittest.TestCase):
    def test_snapshot_contains_iqoo_mapping_and_skips_ambiguous_codes(self):
        path = app.BASE_DIR / "config" / "device-models.json.gz"
        with gzip.open(path, "rt", encoding="utf-8") as handle:
            payload = json.load(handle)
        self.assertEqual(payload["source"], "Google Play supported devices")
        models = payload["models"]
        self.assertEqual(models.get("V2329A"), "iQOO 12 Pro")
        # Google Play 清单中 G2 对应多个营销名称，不能猜测。
        self.assertNotIn("G2", models)
        # 纯国行华为机型不在官方 Google Play 清单里，继续保留原始代码。
        self.assertNotIn("ALN-AL80", models)

    def test_profile_keeps_raw_code_but_label_uses_unique_marketing_name(self):
        profile = app.device_profile(ANDROID_UA, "V2329A")
        self.assertEqual(profile["device_info"], "来自 V2329A")
        self.assertEqual(profile["device_model"], "V2329A")
        self.assertEqual(
            app.device_info_label(ANDROID_UA, "V2329A"),
            "来自 iQOO 12 Pro",
        )
        self.assertEqual(app.device_info_label(ANDROID_UA, "G2"), "来自 G2")
        self.assertEqual(
            app.device_info_label(ANDROID_UA, "V9999X"), "来自 V9999X"
        )
        iphone = (
            "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) "
            "AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1"
        )
        self.assertEqual(app.device_info_label(iphone), "来自 iPhone")
        desktop = (
            "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
            "AppleWebKit/537.36 Chrome/131.0 Safari/537.36"
        )
        self.assertEqual(app.device_info_label(desktop, "V2329A"), "来自 Chrome")


class DeviceDisplayApiTests(unittest.TestCase):
    def setUp(self):
        self._temp = tempfile.TemporaryDirectory()
        self._db_patch = patch.object(
            app, "DB_PATH", Path(self._temp.name) / "inventory.db"
        )
        self._db_patch.start()
        app.init_db()
        self.stamp = app.now_text()
        self.message_id = app.execute(
            """INSERT INTO site_messages
                   (nickname, content, user_id, status, device_info, device_model,
                    browser_name, client_platform, show_region, created_at)
               VALUES ('历史访客', '旧留言', 1, 'approved', '来自 V2329A', 'V2329A',
                       '', 'Android', 0, ?)""",
            (self.stamp,),
        )
        self.moment_id = app.execute(
            """INSERT INTO moments
                   (content, kind, device_info, device_model, browser_name,
                    client_platform, show_region, created_at)
               VALUES ('旧动态', 'post', '来自 V2329A', 'V2329A', '',
                       'Android', 0, ?)""",
            (self.stamp,),
        )

    def tearDown(self):
        self._db_patch.stop()
        self._temp.cleanup()

    def handler(self):
        handler = object.__new__(app.InventoryHandler)
        handler.headers = {"User-Agent": "test", "Host": "example.test"}
        handler.session_identity = lambda: {
            "kind": "owner",
            "user_id": 0,
            "nickname": "管理员",
        }
        handler.is_admin = lambda: True
        responses = []
        handler.send_json = lambda status, payload: responses.append(
            (status, payload)
        )
        return handler, responses

    def test_existing_messages_and_moments_are_remapped_on_read(self):
        handler, responses = self.handler()
        handler.api_site_messages({})
        message = next(
            row for row in responses[-1][1] if row["id"] == self.message_id
        )
        self.assertEqual(message["device_info"], "来自 iQOO 12 Pro")
        self.assertNotIn("device_model", message)

        handler.api_moments({})
        moment = next(
            row for row in responses[-1][1] if row["id"] == self.moment_id
        )
        self.assertEqual(moment["device_info"], "来自 iQOO 12 Pro")
        self.assertNotIn("device_model", moment)

        # 读取时重算，不改写数据库里的原始型号代码。
        self.assertEqual(
            app.query_one(
                "SELECT device_info, device_model FROM site_messages WHERE id = ?",
                (self.message_id,),
            ),
            {"device_info": "来自 V2329A", "device_model": "V2329A"},
        )
        self.assertEqual(
            app.query_one(
                "SELECT device_info, device_model FROM moments WHERE id = ?",
                (self.moment_id,),
            ),
            {"device_info": "来自 V2329A", "device_model": "V2329A"},
        )


class DeviceModelUpdaterTests(unittest.TestCase):
    def load_updater(self):
        path = app.BASE_DIR / "tools" / "update_device_models.py"
        spec = importlib.util.spec_from_file_location(
            "errorj_update_device_models", path
        )
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        return module

    def test_builder_only_keeps_unique_marketing_names(self):
        updater = self.load_updater()
        csv_bytes = (
            "Retail Branding,Marketing Name,Device,Model\n"
            "Vivo,iQOO 12 Pro,PD2329,v2329a\n"
            "Brand A,Phone One,one,CODE1\n"
            "Brand B,Phone Two,two,CODE1\n"
            "Brand C,Same Name,three,CODE2\n"
            "Brand D,Same Name,four,CODE2\n"
            "Brand E,CODE3,five,CODE3\n"
        ).encode("utf-16")
        mapping, stats = updater.build_device_model_map(csv_bytes)
        self.assertEqual(
            mapping,
            {
                "V2329A": "iQOO 12 Pro",
                "CODE2": "Same Name",
            },
        )
        self.assertEqual(stats["rows"], 6)
        self.assertEqual(stats["ambiguous"], 1)
        self.assertEqual(stats["same_as_code"], 1)
        self.assertEqual(stats["mapped"], 2)


if __name__ == "__main__":
    unittest.main()
