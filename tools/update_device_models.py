#!/usr/bin/env python3
"""从 Google Play 官方支持设备清单生成型号代码到营销名称的本地映射。

数据源：
https://support.google.com/googleplay/android-developer/answer/9859371

只保留“一个型号代码对应唯一营销名称”的条目；一个代码对应多个名称时整条跳过，
由运行时回退显示原始型号代码。生成的映射随仓库发布，不在服务运行时联网拉取。
"""

import argparse
import csv
import gzip
import io
import json
import os
import re
import urllib.request
from collections import defaultdict
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
SOURCE_URL = "https://storage.googleapis.com/play_public/supported_devices.csv"
DEFAULT_OUTPUT = ROOT / "config" / "device-models.json.gz"


def clean_text(value):
    text = str(value or "").replace("\u00a0", " ")
    text = "".join(
        " " if ord(char) < 32 or ord(char) == 127 else char for char in text
    )
    return re.sub(r"\s+", " ", text).strip()


def build_device_model_map(csv_bytes):
    """解析 UTF-16 CSV，返回只含唯一映射的字典与统计信息。"""
    reader = csv.DictReader(io.StringIO(csv_bytes.decode("utf-16")))
    names = defaultdict(set)
    rows = 0
    for row in reader:
        rows += 1
        model = clean_text(row.get("Model")).upper()
        marketing_name = clean_text(row.get("Marketing Name"))
        if model and marketing_name:
            names[model].add(marketing_name)

    mapping = {}
    ambiguous = 0
    same_as_code = 0
    for model in sorted(names):
        values = names[model]
        if len(values) != 1:
            ambiguous += 1
            continue
        marketing_name = next(iter(values))
        if marketing_name.casefold() == model.casefold():
            same_as_code += 1
            continue
        mapping[model] = marketing_name[:80]
    return mapping, {
        "rows": rows,
        "model_codes": len(names),
        "ambiguous": ambiguous,
        "same_as_code": same_as_code,
        "mapped": len(mapping),
    }


def download_source():
    request = urllib.request.Request(
        SOURCE_URL,
        headers={"User-Agent": "ErrorJ-DeviceModelMap/1.0"},
    )
    with urllib.request.urlopen(request, timeout=60) as response:
        return response.read(), str(response.headers.get("Last-Modified") or "")


def write_mapping(output_path, mapping, stats, source_last_modified=""):
    payload = {
        "source": "Google Play supported devices",
        "source_url": SOURCE_URL,
        "source_last_modified": source_last_modified,
        "rows": stats["rows"],
        "model_codes": stats["model_codes"],
        "ambiguous": stats["ambiguous"],
        "same_as_code": stats["same_as_code"],
        "models": mapping,
    }
    raw = json.dumps(
        payload,
        ensure_ascii=False,
        sort_keys=True,
        separators=(",", ":"),
    ).encode("utf-8")
    output_path.parent.mkdir(parents=True, exist_ok=True)
    temporary = output_path.with_name(output_path.name + ".tmp")
    temporary.write_bytes(gzip.compress(raw, compresslevel=9, mtime=0))
    os.replace(temporary, output_path)


def main():
    parser = argparse.ArgumentParser(
        description="更新 Error酱的设备型号代码到营销名称映射"
    )
    parser.add_argument(
        "--input",
        type=Path,
        help="使用已经下载好的 supported_devices.csv（默认联网下载官方清单）",
    )
    parser.add_argument(
        "--output",
        type=Path,
        default=DEFAULT_OUTPUT,
        help="输出文件（默认 config/device-models.json.gz）",
    )
    args = parser.parse_args()
    if args.input:
        csv_bytes = args.input.read_bytes()
        last_modified = ""
    else:
        csv_bytes, last_modified = download_source()
    mapping, stats = build_device_model_map(csv_bytes)
    if not mapping:
        raise SystemExit("没有生成任何型号映射，未写入文件。")
    write_mapping(args.output, mapping, stats, last_modified)
    print(
        f"已写入 {args.output}：{stats['rows']} 行设备，"
        f"{stats['mapped']} 个唯一映射，{stats['ambiguous']} 个歧义代码跳过。"
    )


if __name__ == "__main__":
    main()
