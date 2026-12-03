#!/usr/bin/env python3
"""Rebuild src/data/etf-database.json from live mainland ETF listings.

Sources:
- Sina Finance etf_hq_fund node: currently tradable SH/SZ exchange ETFs
- East Money fundcode_search.js: official short names, pinyin, and fund type

Usage (from repo root):
  python scripts/build-etf-database.py
"""
from __future__ import annotations

import json
import re
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "src" / "data" / "etf-database.json"

SINA_URL = (
    "https://vip.stock.finance.sina.com.cn/quotes_service/api/json_v2.php/"
    "Market_Center.getHQNodeData?page={page}&num=80&sort=symbol&asc=1&node=etf_hq_fund"
)
EM_URL = "https://fund.eastmoney.com/js/fundcode_search.js"
HEADERS = {
    "User-Agent": "Mozilla/5.0",
    "Referer": "https://vip.stock.finance.sina.com.cn/",
}


def fetch(url: str, referer: str | None = None, timeout: int = 60) -> bytes:
    headers = dict(HEADERS)
    if referer:
        headers["Referer"] = referer
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=timeout) as response:
        return response.read()


def load_sina() -> list[dict]:
    rows: list[dict] = []
    page = 1
    while True:
        raw = fetch(SINA_URL.format(page=page)).decode("utf-8")
        if not raw.strip() or raw.strip() in ("null", "[]"):
            break
        data = json.loads(raw)
        if not data:
            break
        rows.extend(data)
        if len(data) < 80:
            break
        page += 1
        time.sleep(0.15)
    return rows


def load_eastmoney() -> dict[str, list]:
    text = fetch(EM_URL, referer="https://fund.eastmoney.com/").decode("utf-8-sig")
    match = re.search(r"var r\s*=\s*(\[.*\])\s*;?\s*$", text, re.S)
    if not match:
        raise RuntimeError("Unexpected East Money fundcode_search.js format")
    return {row[0]: row for row in json.loads(match.group(1))}


def build_records(sina: list[dict], eastmoney: dict[str, list]) -> list[dict]:
    records = []
    for item in sina:
        code = item["code"]
        suffix = "SH" if item["symbol"][:2].lower() == "sh" else "SZ"
        em_row = eastmoney.get(code)
        if em_row:
            _code, abbr, name, typ, _py = em_row
            cnspell = abbr or ""
            industry = typ or "ETF"
        else:
            name = item["name"]
            cnspell = ""
            industry = "ETF"
        records.append(
            {
                "ts_code": f"{code}.{suffix}",
                "symbol": code,
                "name": name,
                "area": "上海" if suffix == "SH" else "深圳",
                "industry": industry,
                "cnspell": cnspell,
                "market": "ETF",
                "list_date": "",
                "act_name": "",
                "act_ent_type": "",
                "fullname": name,
                "enname": "",
                "exchange": "SSE" if suffix == "SH" else "SZSE",
                "curr_type": "CNY",
                "list_status": "L",
                "delist_date": "",
                "is_hs": "",
                "security_type": "ETF",
            }
        )
    records.sort(key=lambda row: row["ts_code"])
    return records


def main() -> None:
    sina = load_sina()
    eastmoney = load_eastmoney()
    records = build_records(sina, eastmoney)
    if len(records) < 500:
        raise RuntimeError(f"ETF list looks too small: {len(records)}")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(records, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"Wrote {len(records)} ETFs to {OUT}")


if __name__ == "__main__":
    main()
