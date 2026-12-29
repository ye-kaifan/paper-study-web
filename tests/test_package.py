"""Verify plugin layout, offline assets, generated content and published files."""
import hashlib
from html.parser import HTMLParser
import json
from pathlib import Path
import re
import subprocess
import unittest
from urllib.parse import unquote, urlsplit
from xml.etree import ElementTree

ROOT = Path(__file__).resolve().parents[1]
PLUGIN = ROOT / "plugins/paper-reader"
TEMPLATE = PLUGIN / "skills/study-paper/assets/reader"
DEMO = ROOT / "examples/demo-paper"


class Resources(HTMLParser):
    def __init__(self):
        super().__init__()
        self.urls = set()

    def handle_starttag(self, tag, attrs):
        row = dict(attrs)
        if "src" in row:
            self.urls.add(row["src"])
        if tag == "link":
            self.urls.add(row["href"])


class Distribution(unittest.TestCase):
    def test_marketplace(self):
        market = json.loads((ROOT / ".agents/plugins/marketplace.json").read_bytes())
        manifest = json.loads((PLUGIN / ".codex-plugin/plugin.json").read_bytes())
        self.assertEqual(market["name"], "paper-study-web")
        entry, = market["plugins"]
        self.assertEqual(entry["name"], "paper-reader")
        self.assertEqual(entry["source"], {"source": "local", "path": "./plugins/paper-reader"})
        self.assertEqual(entry["policy"], {"installation": "AVAILABLE", "authentication": "ON_INSTALL"})
        self.assertEqual(entry["category"], "Education & Research")
        self.assertEqual(manifest["interface"]["category"], entry["category"])
        self.assertEqual(manifest["name"], entry["name"])
        self.assertRegex(manifest["version"], r"^\d+\.\d+\.\d+$")
        self.assertEqual(manifest["skills"], "./skills/")
        for kind in ("logo", "composerIcon"):
            ElementTree.parse(PLUGIN / manifest["interface"][kind])
        for name in ("study-paper", "add-paper-notes"):
            skill = PLUGIN / "skills" / name
            front = (skill / "SKILL.md").read_text(encoding="utf-8").split("---", 2)[1]
            self.assertIn("name: " + name + "\n", front)
            self.assertIn("description: ", front)
            self.assertIn("$" + name, (skill / "agents/openai.yaml").read_text(encoding="utf-8"))

    def test_offline_assets(self):
        def check(base, url):
            if url.startswith(("data:", "#")):
                return
            parsed = urlsplit(url)
            self.assertFalse(parsed.scheme or parsed.netloc or parsed.path.startswith("/"), url)
            path = (base / unquote(parsed.path)).resolve()
            self.assertTrue(path.is_relative_to(DEMO) and path.is_file() and path.stat().st_size, url)

        parser = Resources()
        parser.feed((DEMO / "index.html").read_text(encoding="utf-8"))
        for url in parser.urls:
            check(DEMO, url)
        for css in (DEMO / "assets").rglob("*.css"):
            for match in re.finditer(r"""url\(\s*['"]?([^)'"]+)""", css.read_text(encoding="utf-8")):
                check(css.parent, match[1].strip())
        for license_file in ("katex/LICENSE", "katex/fonts/OFL.txt", "codemirror/LICENSE.txt",
                             "note-libs/LICENSE.txt", "markdown-it/LICENSE"):
            check(DEMO / "assets", license_file)

    def test_demo_matches_template(self):
        for source in TEMPLATE.rglob("*"):
            if source.is_file() and source.name != ".gitignore" and "__pycache__" not in source.parts:
                relative = source.relative_to(TEMPLATE)
                self.assertEqual(source.read_bytes(), (DEMO / relative).read_bytes(), str(relative))
        self.assertFalse((TEMPLATE / "assets/print").exists())
        meta = json.loads((DEMO / "paper.json").read_bytes())
        content = (DEMO / "content.js").read_text(encoding="utf-8").removeprefix("window.paper = ")
        rendered = json.loads(content.strip().removesuffix(";"))
        self.assertEqual(rendered.pop("body"), (DEMO / "body.txt").read_text(encoding="utf-8").strip())
        for image, expected in rendered.pop("generated").items():
            self.assertEqual(hashlib.sha256((DEMO / "images" / (image + ".png")).read_bytes()).hexdigest(), expected)
        self.assertEqual(meta, rendered)
        self.assertEqual(hashlib.sha256((DEMO / "source.pdf").read_bytes()).hexdigest(), meta["sha256"])
        pdf = (DEMO / "assets/print" / (meta["topic"] + "-中英对照.pdf")).read_bytes()
        self.assertTrue(pdf.startswith(b"%PDF-") and pdf.rstrip().endswith(b"%%EOF"))

    def test_public_files(self):
        names = subprocess.check_output(["git", "ls-files", "-z"], cwd=ROOT).decode().split("\0")
        files = [Path(name) for name in names if name]
        self.assertIn(Path("README.md"), files)
        allowed = {Path("examples/demo-paper/source.pdf"),
                   Path("examples/demo-paper/assets/print/温度缩放与注意力-中英对照.pdf")}
        self.assertEqual({p for p in files if p.suffix.lower() == ".pdf"}, allowed)
        for path in files:
            self.assertFalse(set(path.parts) & {"data", "articles", "node_modules", "__pycache__"}, str(path))
            self.assertFalse(any(part.endswith(".app") for part in path.parts))
            self.assertFalse((ROOT / path).is_symlink())
            self.assertNotEqual(path.name, ".DS" + "_Store")
            self.assertNotIn(b"file:///" + b"Users/", (ROOT / path).read_bytes(), str(path))


if __name__ == "__main__":
    unittest.main(verbosity=2)
