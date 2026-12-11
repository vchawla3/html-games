#!/usr/bin/env python3
"""Build blackjack/index.html by embedding src/strategy.json into src/trainer.html.

Usage: python3 blackjack/build.py          # writes blackjack/index.html
       python3 blackjack/build.py --check  # fails if index.html is out of date
"""
import json
import sys
from pathlib import Path

here = Path(__file__).resolve().parent
src = (here / "src" / "trainer.html").read_text(encoding="utf-8")
js = (here / "src" / "strategy.json").read_text(encoding="utf-8").strip()
json.loads(js)
assert "</script" not in js
assert src.count("/*STRATEGY_JSON*/") == 1
out = src.replace("/*STRATEGY_JSON*/", js)
target = here / "index.html"

if "--check" in sys.argv:
    if not target.exists() or target.read_text(encoding="utf-8") != out:
        sys.exit("blackjack/index.html is out of date: run python3 blackjack/build.py")
    print("index.html is up to date")
else:
    target.write_text(out, encoding="utf-8")
    print("built", len(out.encode()), "bytes")
