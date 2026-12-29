"""Exercise real files, worker processes, loopback APIs and the public builder."""
import base64
import concurrent.futures
import errno
import hashlib
import http.client
import importlib.util
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
from unittest import mock
import uuid

REPO = Path(__file__).resolve().parents[1]
SKILL = REPO / "plugins/paper-reader/skills/study-paper"
TEMPLATE = SKILL / "assets/reader"
BUILDER = SKILL / "scripts/reader.py"
DEMO = REPO / "examples/demo-paper"
PYTHON = [sys.executable, "-IB", "-X", "utf8"]


def load(path):
    spec = importlib.util.spec_from_file_location(path.stem, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def run(*args, success=True, cwd=None):
    result = subprocess.run([*PYTHON, *args], capture_output=True, encoding="utf-8",
                            errors="replace", timeout=210, cwd=cwd)
    if success != (result.returncode == 0):
        raise AssertionError(f"{args} -> {result.returncode}\n{result.stdout}\n{result.stderr}")
    return result


def copy_demo(target):
    shutil.copytree(DEMO, target, ignore=shutil.ignore_patterns("data", "__pycache__"))
    (target / "data").mkdir()


def request(port, path, obj=None, headers=None):
    connection = http.client.HTTPConnection("127.0.0.1", port, timeout=8)
    try:
        body = json.dumps(obj).encode() if obj is not None else None
        connection.request("POST" if body else "GET", path, body, headers or {})
        reply = connection.getresponse()
        return reply.status, reply.read()
    finally:
        connection.close()


class Scratch(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.base = Path(tmp.name).resolve()
        self.paper = self.base / "试读 #1"


class Server(Scratch):
    def setUp(self):
        super().setUp()
        copy_demo(self.paper)
        self.s = load(self.paper / "reader_server.py")

    def test_file_lock_is_exclusive_across_processes(self):
        lock = self.s.DATA / ".lock"
        child = """import sys
sys.path.insert(0, '.')
import reader_server as s
with s.file_lock(s.DATA / '.lock', blocking=False) as ok:
    print(int(ok))
"""
        with self.s.file_lock(lock) as ok:
            self.assertTrue(ok)
            self.assertEqual(run("-c", child, cwd=self.paper).stdout.strip(), "0")
        self.assertEqual(run("-c", child, cwd=self.paper).stdout.strip(), "1")
        with self.assertRaises(RuntimeError):
            with self.s.file_lock(lock):
                raise RuntimeError("test unlock")
        with self.s.file_lock(lock, blocking=False) as acquired:
            self.assertTrue(acquired)

    def test_windows_lock_contention_and_release(self):
        # Exercise both nonblocking and retry behavior even on a POSIX runner.
        lock = self.s.DATA / ".windows.lock"
        api = mock.Mock(LK_NBLCK=2, LK_UNLCK=0)
        calls = []
        def observe(fd, mode, count):
            self.assertEqual(os.lseek(fd, 0, os.SEEK_CUR), 0)
            self.assertGreaterEqual(os.fstat(fd).st_size, 1)
            calls.append((mode, count))
            if len(calls) <= 2:
                raise PermissionError(errno.EACCES, "busy")
        api.locking.side_effect = observe
        with mock.patch.dict(sys.modules, {"msvcrt": api}), mock.patch.object(self.s, "os", wraps=os) as win:
            win.name = "nt"
            with self.s.file_lock(lock, blocking=False) as acquired:
                self.assertFalse(acquired)
            with self.assertRaises(RuntimeError), self.s.file_lock(lock) as acquired:
                self.assertTrue(acquired)
                raise RuntimeError("release even after failure")
        self.assertEqual(calls, [(2, 1), (2, 1), (2, 1), (0, 1)])

    def test_probe_closes_connection(self):
        s = self.s
        link = {"instance": "test", "key": "reader-key", "port": 43210}
        for outcome in ("running", "stop", "different", "interrupted"):
            with self.subTest(outcome=outcome), mock.patch.object(s, "connection_info", return_value=link), \
                 mock.patch.object(http.client, "HTTPConnection") as factory:
                conn = factory.return_value
                if outcome == "interrupted":
                    conn.getresponse.side_effect = OSError("server shutting down")
                else:
                    instance = "other" if outcome == "different" else link["instance"]
                    conn.getresponse.return_value.read.return_value = json.dumps({"instance": instance}).encode()
                port = s.running(stop=outcome == "stop")
                self.assertEqual(port, link["port"] if outcome in ("running", "stop") else None)
                conn.close.assert_called_once_with()

    def test_loopback_bind_does_not_need_dns(self):
        s = self.s
        with mock.patch.object(s.socket, "getfqdn", side_effect=AssertionError("unexpected DNS lookup")):
            with s.ReaderServer((s.HOST, 0), s.Handler) as server:
                self.assertEqual(server.server_name, "127.0.0.1")
                self.assertEqual(server.server_port, server.socket.getsockname()[1])
                self.assertGreater(server.server_port, 0)

    def test_background_readiness_and_timeout(self):
        s = self.s
        with mock.patch.object(s, "time") as clock, mock.patch.object(subprocess, "Popen") as launch, \
             mock.patch.object(s, "running") as ping:
            worker = launch.return_value
            worker.poll.return_value = None
            clock.monotonic.side_effect = [0, 8]
            ping.side_effect = [None, 43210]
            self.assertEqual(s.start_background(), 43210)
            worker.terminate.assert_not_called()

            clock.monotonic.side_effect = [0, 31]
            ping.side_effect = [None]
            with self.assertRaisesRegex(RuntimeError, "启动超时"):
                s.start_background()
            worker.terminate.assert_called_once_with()
            worker.wait.assert_called_once()

    def test_background_start_and_open(self):
        s = self.s
        with mock.patch.multiple(subprocess, DETACHED_PROCESS=8, CREATE_NEW_PROCESS_GROUP=512,
                                 CREATE_NO_WINDOW=0x8000000, create=True):
            with mock.patch.object(sys, "platform", "win32"):
                self.assertEqual(s.background_options(), {"creationflags": 8 | 512 | 0x8000000})
            for platform in ("darwin", "linux"):
                with mock.patch.object(sys, "platform", platform):
                    self.assertEqual(s.background_options(), {"start_new_session": True})
        with mock.patch.object(s, "running", return_value=12345), mock.patch.object(sys, "argv", ["reader_server.py", "--open"]), \
             mock.patch.object(s.webbrowser, "open", return_value=True) as browser, mock.patch("builtins.print"):
            s.main()
            browser.assert_called_once_with((self.paper / "index.html").as_uri())

    def test_atomic_replacement_and_cleanup(self):
        path = self.s.PAPER_NOTE
        self.s.replace_file(path, "原文\n")
        with mock.patch.object(os, "replace", side_effect=OSError("disk error")):
            with self.assertRaises(OSError):
                self.s.replace_file(path, "改动")
        self.assertEqual(path.read_bytes(), "原文\n".encode())
        self.assertEqual(list(self.s.DATA.iterdir()), [path])
        records = [f"{i}\n" * 16000 for i in range(10)]
        self.s.replace_file(path, records[0])
        def write(text):
            self.s.replace_file(path, text)
            self.assertIn(self.s.paper_note({})["text"], records)
        with concurrent.futures.ThreadPoolExecutor(4) as pool:
            list(pool.map(write, records))
        self.assertIn(path.read_text(encoding="utf-8"), records)

    def test_note_read_during_windows_replace(self):
        s = self.s
        s.PAPER_NOTE.write_bytes(b"saved")
        denied = PermissionError(errno.EACCES, "file in use")
        with mock.patch.object(s, "os", wraps=os) as platform, mock.patch.object(s.time, "sleep") as delay:
            platform.name = "nt"
            with mock.patch.object(Path, "read_text", side_effect=[denied, "saved"]):
                self.assertEqual(s.paper_note({})["text"], "saved")
            delay.assert_called_once()
            with mock.patch.object(Path, "read_text", side_effect=denied) as read:
                with self.assertRaises(PermissionError):
                    s.paper_note({})
                self.assertEqual(read.call_count, 8)
                platform.name = "posix"
                read.reset_mock()
                with self.assertRaises(PermissionError):
                    s.paper_note({})
                read.assert_called_once()

    def test_named_notes_conflict_retry_and_history(self):
        s = self.s
        title = "论文笔记-推导.md"
        def save(version, text, name=title):
            return s.paper_note(dict(name=name, base=version, text=text, session=str(uuid.uuid4())))
        empty = s.paper_note(dict(name=title, create=True))
        self.assertEqual(empty["names"], ["论文笔记.md", title])
        with self.assertRaises(FileExistsError):
            s.paper_note(dict(name=title, create=True))
        one = save(empty["version"], "第一版\n")
        two = save(one["version"], "第二版")
        self.assertNotIn("conflict", save(one["version"], "第二版"))
        stale = save(one["version"], "并发副本")
        self.assertEqual(Path(stale["conflict"]).read_text(encoding="utf-8"), "并发副本")
        self.assertEqual(s.paper_note(dict(name=title))["text"], "第二版")
        snapshots = s.note_resource(dict(history=True, name=title))
        self.assertEqual(len(snapshots), 1)
        self.assertEqual(s.note_resource(dict(history=True)), [])
        restore = s.note_resource(dict(version=snapshots[0]["id"], name=title))
        save(two["version"], restore["text"])
        self.assertEqual(s.paper_note(dict(name=title))["text"], "第一版\n")
        self.assertEqual(s.paper_note({})["text"], "")
        version = s.history_folder(s.DATA / title) / snapshots[0]["id"]
        version.write_bytes(b"changed")
        with self.assertRaises(ValueError):
            s.note_resource(dict(version=version.name, name=title))

    def test_images_are_validated_and_deduplicated(self):
        s = self.s
        original = (DEMO / "images/fig-1.png").read_bytes()
        encoded = base64.b64encode(original).decode()
        item = s.note_resource({"upload": encoded})
        self.assertEqual(item["path"], f"attachments/{hashlib.sha256(original).hexdigest()[:24]}.png")
        self.assertEqual(item, s.note_resource({"upload": encoded}))
        self.assertEqual(s.note_resource({"image": item["path"]})["url"], "data:image/png;base64," + encoded)
        self.assertEqual(len(list((s.DATA / "attachments").iterdir())), 1)
        for value in ("%%%", "", "YWJj", base64.b64encode(b"<svg/>").decode()):
            with self.assertRaises(ValueError):
                s.note_resource({"upload": value})
        with mock.patch.object(s, "IMAGE_LIMIT", 8), self.assertRaises(ValueError):
            s.note_resource({"upload": encoded})

    def test_no_arbitrary_files(self):
        s = self.s
        for name in ("../notes.md", r"..\notes.md", r"C:\x.md", "论文笔记-..:x.md",
                     "论文笔记-../x.md", "论文笔记- .md", "读书笔记.md"):
            with self.subTest(name=name), self.assertRaises(ValueError):
                s.paper_note({"name": name, "create": True})
        for path in ("../source.pdf", r"..\source.pdf", "C:/x.pdf", "//server/share/a.md",
                     "CON.md", "Lpt1.pdf", "history/../file.md", "a.md:stream.md", ".hidden/file.md", "connection.js"):
            with self.subTest(path=path), self.assertRaises(ValueError):
                s.note_resource({"open": path})
        for job in ({"action": "copy", "kind": "pdf", "path": "source.pdf"},
                    {"action": "copy", "kind": "image", "image": "../notes.png"}):
            with self.assertRaises(ValueError):
                s.library_file_action(job)
        self.assertEqual(s.library_file_action({"action": "copy", "kind": "folder", "key": "folder/.."}),
                         {"status": "missing"})

    def test_link_escape(self):
        s = self.s
        outside = self.base / "outside.md"
        outside.write_bytes(b"private")
        try:
            s.PAPER_NOTE.symlink_to(outside)
        except OSError as e:
            self.skipTest(f"Creating symlinks unavailable: {e}")
        with self.assertRaises(ValueError):
            s.paper_note({})
        with self.assertRaises(ValueError):
            s.replace_file(s.PAPER_NOTE, "new")
        self.assertEqual(outside.read_bytes(), b"private")
        self.assertEqual(s.reveal_paper_note("main"), "missing")

    def test_platform_commands_without_launching_apps(self):
        s = self.s
        path = self.paper / "source.pdf"
        for platform, expected in (
            ("darwin", ["/usr/bin/open", "-R", str(path)]),
            ("win32", ["explorer.exe", "/select," + str(path)]),
            ("linux", ["xdg-open", str(path.parent)]),
        ):
            with mock.patch.object(sys, "platform", platform), mock.patch.object(s, "launch_file", return_value=True) as launch:
                self.assertEqual(s.finder_action(path, False, "show"), {"status": "revealed"})
                launch.assert_called_once_with(expected)
                if platform == "win32":
                    with mock.patch.object(os, "startfile", create=True) as open_file:
                        self.assertTrue(s.open_document(path))
                        open_file.assert_called_once_with(str(path))
                elif platform == "darwin":
                    launch.reset_mock()
                    launch.side_effect = [False, True]
                    self.assertTrue(s.open_document(s.PAPER_NOTE))
                    self.assertEqual(launch.call_args_list, [mock.call(["/usr/bin/open", "-a", "Obsidian", str(s.PAPER_NOTE)]),
                                                             mock.call(["/usr/bin/open", str(s.PAPER_NOTE)])])
                else:
                    self.assertTrue(s.open_document(path))
                    launch.assert_called_with(["xdg-open", str(path)])
        with mock.patch.object(Path, "home", return_value=self.base):
            self.assertEqual(s.chat_prefill({"target": "gemini", "prompt": "test"}), "unavailable")
        if sys.platform != "darwin":
            for opt in ("--install", "--uninstall"):
                self.assertIn("--open", run(self.paper / "reader_server.py", opt).stdout)

    def test_grouped_library_and_shared_order(self):
        (self.base / ".paper-library").touch()
        peer = self.base / "专题" / "Second"
        copy_demo(peer)
        m = json.loads((peer / "paper.json").read_bytes())
        m["id"] = "peer"
        self.s.dump(peer / "paper.json", m)
        rows = self.s.other_papers(True)
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0]["folder"], "专题")
        self.assertEqual(rows[0]["url"], (peer / "index.html").as_uri())
        second = load(peer / "reader_server.py")
        self.s.library_preferences({"pins": {"paper/peer/v1": True}}, rows)
        state = second.library_preferences({"sort": "recent"}, second.other_papers(True))
        self.assertEqual(state["pinned"], ["paper/peer/v1"])
        self.assertEqual(json.loads((self.base / "data/library.json").read_bytes())["sort"], "recent")


class BuildAndAPI(Scratch):
    def test_browser_lookup_and_dependency_help(self):
        # Browser discovery itself is independent of the PDF and DOM libraries.
        with mock.patch.dict(sys.modules, {"pymupdf": mock.Mock(), "lxml": mock.Mock()}):
            b = load(BUILDER)
        with mock.patch.dict(os.environ, {"READER_CHROME": "custom"}, clear=True):
            self.assertEqual(b.browser(), "custom")
        with mock.patch.dict(os.environ, {}, clear=True), mock.patch.object(sys, "platform", "linux"), \
             mock.patch.object(shutil, "which", side_effect=lambda cmd: "browser" if cmd == "chromium" else None):
            self.assertEqual(b.browser(), "browser")
        for key in ("ProgramFiles", "ProgramFiles(x86)", "LocalAppData"):
            with mock.patch.dict(os.environ, {key: str(self.base)}, clear=True), mock.patch.object(sys, "platform", "win32"):
                for name in ("Microsoft/Edge/Application/msedge.exe", "Google/Chrome/Application/chrome.exe"):
                    target = self.base / name
                    target.parent.mkdir(parents=True, exist_ok=True)
                    target.touch()
                    self.assertEqual(b.browser(), str(target))
                    target.unlink()
        # --help and upgrade work with Python stdlib only; init/build report a single-line install hint.
        self.assertIn("upgrade", run("-S", BUILDER, "--help").stdout)
        help_text = run("-S", BUILDER, "init", DEMO / "source.pdf", self.base / "missing-deps", success=False).stderr.strip()
        self.assertIn("pip install", help_text)
        self.assertEqual(len(help_text.splitlines()), 1)
        copy_demo(self.paper)
        (self.paper / "index.html").write_bytes(b"old")
        run("-S", BUILDER, "upgrade", self.paper)
        self.assertEqual((self.paper / "index.html").read_bytes(), (TEMPLATE / "index.html").read_bytes())

    def test_upgrade_checks_all_targets_before_writing(self):
        copy_demo(self.paper)
        index = self.paper / "index.html"
        index.write_bytes(b"old")
        assets = self.paper / "assets"
        shutil.rmtree(assets)
        assets.write_bytes(b"occupied")
        run(BUILDER, "upgrade", self.paper, success=False)
        self.assertEqual(assets.read_bytes(), b"occupied")
        self.assertEqual(index.read_bytes(), b"old")
        outside = self.base / "private"
        outside.mkdir()
        assets.unlink()
        try:
            assets.symlink_to(outside, target_is_directory=True)
        except OSError:
            return  # Windows may require Developer Mode to create symlinks.
        run(BUILDER, "upgrade", self.paper, success=False)
        self.assertEqual(list(outside.iterdir()), [])
        self.assertEqual(index.read_bytes(), b"old")

    def test_build_upgrade_and_save(self):
        dest = self.paper
        run(BUILDER, "init", DEMO / "source.pdf", dest, "--id", "test", "--version", "v1",
            "--translation", "--guide")
        run(BUILDER, "init", DEMO / "source.pdf", dest, success=False)
        meta = json.loads((DEMO / "paper.json").read_bytes())
        meta["id"] = "test"
        (dest / "paper.json").write_text(json.dumps(meta), encoding="utf-8")
        for name in ("body.txt", "examples.js"):
            shutil.copyfile(DEMO / name, dest / name)
        result = run(BUILDER, "build", dest)
        self.assertIn("window.paper", (dest / "content.js").read_text(encoding="utf-8"))
        self.assertTrue((dest / "images/fig-1.png").is_file())
        self.assertTrue((dest / "images/table-I.png").is_file())
        if "未找到" not in result.stdout:
            self.assertTrue((dest / "assets/print/温度缩放与注意力-中英对照.pdf").read_bytes().rstrip().endswith(b"%%EOF"))
        (dest / "data/论文笔记.md").write_bytes(b"keep me")
        (dest / "assets/print").mkdir(exist_ok=True)
        (dest / "assets/print/custom.txt").write_bytes(b"user")
        def protected():
            return {p.relative_to(dest): p.read_bytes() for p in dest.rglob("*") if p.is_file() and
                    (p.relative_to(dest).parts[0] in {"images", "data", "examples.js", "source.pdf", "paper.json", "body.txt", "content.js"}
                     or p.is_relative_to(dest / "assets/print"))}
        before = protected()
        for name in ("index.html", "reader_server.py", "assets/reader.js"):
            (dest / name).write_bytes(b"old")
        run(BUILDER, "upgrade", dest)
        self.assertEqual(before, protected())
        for name in ("index.html", "reader_server.py", "assets/reader.js"):
            self.assertEqual((dest / name).read_bytes(), (TEMPLATE / name).read_bytes())
        worker = dest / "reader_server.py"
        self.addCleanup(run, worker, "--stop")
        run(worker, "--start")
        s = load(worker)
        port = s.running()
        self.assertIsInstance(port, int)
        run(worker, "--start")
        self.assertEqual(s.running(), port)
        self.assertEqual(request(port, "/")[0], 200)
        for relative in ("source.pdf", "assets/reader.js?v=30", "images/fig-1.png"):
            self.assertEqual(request(port, "/" + relative)[0], 200)
        for url in ("/data/connection.js", "/paper.json", "/assets/../data/connection.js", "/%2e%2e/x",
                    "/assets/%5c..%5cdata%5cconnection.js", "/C:/other.pdf", "/reader_server.py", "/%00"):
            self.assertEqual(request(port, url)[0], 404, url)
        link = s.connection_info()
        def post(change, origin="null", key=link["key"], code=200):
            headers = {"Content-Type": "application/json", "Origin": origin, "X-Reader-Key": key}
            status, body = request(port, "/reading", {"paper": "test", "version": "v1", **change}, headers)
            self.assertEqual(status, code, body[:200])
            return json.loads(body) if body else None
        post({}, key="wrong", code=403)
        post({}, origin="https://example.org", code=403)
        post({"document": {"name": "../unsafe.md"}}, code=400)
        base = post({"document": {}})["document"]
        self.assertEqual(base["text"], "keep me")
        session = str(uuid.uuid4())
        def save(i):
            return post({"document": dict(text=f"同时写入 {i}", base=base["version"], session=session)})["document"]
        with concurrent.futures.ThreadPoolExecutor(5) as pool:
            edits = list(pool.map(save, range(5)))
        conflicts = [Path(x["conflict"]).read_text(encoding="utf-8") for x in edits if "conflict" in x]
        self.assertEqual(len(conflicts), 4)
        latest = post({"document": {}})["document"]["text"]
        self.assertEqual(set(conflicts + [latest]), {f"同时写入 {i}" for i in range(5)})
        def annotate(i):
            row = dict(id=f"mark-{i}", parts=[], note=f"annotation {i}", color="gold")
            post(dict(field="annotations", rows=[row], base=[], session=str(uuid.uuid4())))
        with concurrent.futures.ThreadPoolExecutor(4) as pool:
            list(pool.map(annotate, range(8)))
        self.assertEqual(len(post({})["data"]["annotations"]), 8)
        self.assertIn("annotation 7", s.NOTEBOOK.read_text(encoding="utf-8"))
        post({"document": {"name": "论文笔记-演算.md", "create": True}})
        post({"document": {"name": "论文笔记-演算.md", "create": True}}, code=409)
        self.assertEqual(json.loads(s.TARGET.read_bytes())["paper"], "test")
        run(worker, "--stop")
        for _ in range(50):
            if not s.running():
                break
            time.sleep(.05)
        self.assertFalse(s.running())

    def test_original_only_build_and_source_identity(self):
        dest = self.paper
        run(BUILDER, "init", DEMO / "source.pdf", dest, "--no-translation", "--no-guide")
        m = json.loads((dest / "paper.json").read_bytes())
        m.update(title="A reading", topic="Test", authors=["Demo"])
        (dest / "paper.json").write_text(json.dumps(m), encoding="utf-8")
        (dest / "body.txt").write_text("# start | Start\n\n:1 detail\nTwo readings.\nNext line.\n", encoding="utf-8")
        run(BUILDER, "build", dest)
        before = (dest / "content.js").read_bytes()
        self.assertFalse(json.loads(before.decode().removeprefix("window.paper = ").strip()[:-1])["bilingual"])
        (dest / "source.pdf").write_bytes(b"modified")
        run(BUILDER, "build", dest, success=False)
        self.assertEqual((dest / "content.js").read_bytes(), before)


if __name__ == "__main__":
    unittest.main(verbosity=2)
