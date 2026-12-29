"""Build a single web page from the included sources. Python 3, no dependencies."""
from pathlib import Path
import json
ROOT = Path(__file__).resolve().parent
def read(name):
    return (ROOT / name).read_text(encoding="utf-8")
maps = read("maps.json")
assert len(json.loads(maps)) == 3
html = read("page.html")
engine = "/*" + read("THREE-LICENSE.txt") + "*/" + read("three.js")
for marker, source in [("/* STYLE */",read("style.css")), ("/* ENGINE */",engine),
                       ("MAP_DATA",maps), ("/* GAME */",read("game.js"))]:
    assert html.count(marker) == 1
    html = html.replace(marker,source)
(ROOT / "index.html").write_text(html,encoding="utf-8")
print("Built index.html")
