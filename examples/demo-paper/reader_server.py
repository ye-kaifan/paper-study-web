"""Project-local persistence for one paper. Python 3.9+, no third-party packages."""
import argparse
import base64
from contextlib import closing, contextmanager
import errno
import hashlib
import http.client
import json
import mimetypes
import os
from pathlib import Path
import plistlib
import re
import secrets
import socket
import subprocess
import sys
import tempfile
import threading
import time
import unicodedata
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from socketserver import TCPServer
from urllib.parse import unquote, urlsplit

ROOT = Path(__file__).resolve().parent
DATA = ROOT / "data"
LINK = DATA / "connection.js"
HOST = "127.0.0.1"
FIELDS = ("bookmarks", "annotations", "drafts")
LIMIT = 32 * 1024 * 1024
LOCK = threading.Lock()
PROJECT_ID = hashlib.sha256(str(ROOT).encode()).hexdigest()
DEFAULT_PORT = 42000 + int(PROJECT_ID[:8], 16) % 12000


def paper_metadata(folder):
    path = folder / "paper.json"
    if path.resolve() != path or not path.is_file():
        raise ValueError("缺少有效的 paper.json")
    return json.loads(path.read_text(encoding="utf-8"))


def source_pdf(folder):
    # The builder uses source.pdf, which may point to a named PDF beside it.
    pdf = (folder / "source.pdf").resolve()
    if pdf.parent == folder and pdf.suffix.lower() == ".pdf":
        return pdf
    return None


metadata = paper_metadata(ROOT)
PAPER, VERSION = metadata["id"], metadata["version"]
if not all(re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9.-]*", x) for x in (PAPER, VERSION)):
    raise ValueError("无效的论文编号或版本")
TARGET = DATA / f"{PAPER}-{VERSION}.json"
HEADER = dict(format="paper-reader/1", paper=PAPER, version=VERSION)


@contextmanager
def file_lock(path, blocking=True):
    """One byte on Windows, a whole-file advisory lock on POSIX."""
    if path.is_symlink() or path.resolve() != path:
        raise ValueError("锁文件路径无效")
    with path.open("a+b", buffering=0) as stream:
        fd = stream.fileno()
        if os.name == "nt":
            import msvcrt
            if not os.fstat(fd).st_size:
                stream.write(b"0")
            while True:
                stream.seek(0)
                try:
                    msvcrt.locking(fd, msvcrt.LK_NBLCK, 1)
                    break
                except OSError as exc:
                    if exc.errno not in (errno.EACCES, errno.EAGAIN, errno.EDEADLK) and getattr(exc, "winerror", None) != 33:
                        raise
                    if not blocking:
                        yield False
                        return
                    time.sleep(0.05)
            try:
                yield True
            finally:
                stream.seek(0)
                msvcrt.locking(fd, msvcrt.LK_UNLCK, 1)
        else:
            import fcntl
            try:
                fcntl.flock(fd, fcntl.LOCK_EX | (0 if blocking else fcntl.LOCK_NB))
            except BlockingIOError:
                if blocking:
                    raise
                yield False
                return
            try:
                yield True
            finally:
                fcntl.flock(fd, fcntl.LOCK_UN)


def retry_windows_sharing(operation, *args, **kwargs):
    """On Windows, either the reader or the replacer may briefly be denied access."""
    for attempt in range(8):
        try:
            return operation(*args, **kwargs)
        except PermissionError:
            if os.name != "nt" or attempt == 7:
                raise
            time.sleep(0.02 * (attempt + 1))


def replace_file(path, content):
    """Flush, close and atomically publish UTF-8 or binary data on the same volume."""
    if path.is_symlink() or path.resolve() != path:
        raise ValueError("拒绝通过链接写入文件")
    temp = None
    try:
        with tempfile.NamedTemporaryFile(dir=path.parent, delete=False) as stream:
            temp = Path(stream.name)
            stream.write(content.encode("utf-8") if isinstance(content, str) else content)
            stream.flush()
            os.fsync(stream.fileno())
        retry_windows_sharing(os.replace, temp, path)
        if os.name == "posix":
            fd = os.open(path.parent, os.O_RDONLY)
            try:
                os.fsync(fd)
            finally:
                os.close(fd)
    finally:
        if temp is not None:
            temp.unlink(missing_ok=True)


def dump(path, obj):
    replace_file(path, json.dumps(obj, ensure_ascii=False, indent=2, allow_nan=False) + "\n")



# The text between each pair of note comments is the editable Markdown body.
# Anchors and quotes are generated from the reader, never from executable JS.
NOTEBOOK = DATA / "读书笔记.md"
PENDING = DATA / ".notebook-write"
BODY = re.compile(r"^<!-- note:([a-zA-Z0-9-]{6,80}) -->\n(.*?)^<!-- /note -->[ \t]*(?:\n|\Z)", re.M | re.S)
CITATION = re.compile(r'^> \[.*?\]\(\.\./index\.html#[\w.-]+ "([\w./-]+):(\d{1,16})"\)$', re.M)


class NotebookError(Exception):
    pass


def notebook_index():
    """Use source order even for named units, guide lines and shared formulas."""
    manuscript = ROOT / "body.txt"
    body = manuscript.read_text(encoding="utf-8")
    reference_count = len(metadata.get("references", []))
    paragraph_lines = 1 if metadata.get("bilingual") is False else 2
    index, chapter, unit = {}, "", 0
    for block in re.split(r"\n\s*\n", body.strip()):
        if block.startswith("# "):
            chapter = block.split(" | ")[1]
            continue
        marker, *lines = block.splitlines()
        if not re.match(r"^:\d", marker):
            continue
        unit += 1
        page, _, key = marker[1:].partition(" ")
        key = key.strip() or str(unit)
        part = "part-" + key
        pos = pairs = untagged = 0
        while pos < len(lines):
            line = lines[pos]
            if line.startswith("?"):
                index["note-" + key] = (len(index), chapter, page)
                break
            if line == "@references":
                for n in range(1, reference_count + 1):
                    index["ref-" + str(n)] = (len(index), chapter, page)
                break
            if line.startswith("="):
                n = line[1:].split(" ", 1)[0]
                untagged += int(n == "0")
                ident = "eq-" + n if n != "0" else part + "-eq" + str(untagged)
                pos += 1
            else:
                pairs += 1
                if line.startswith(("*", "~")):
                    ident = ("fig-" if line[0] == "*" else "table-") + line[1:].split(" ", 1)[0]
                    pos += 1 + paragraph_lines
                else:
                    ident = part if pairs == 1 else part + "-p" + str(pairs)
                    pos += paragraph_lines
            index[ident] = (len(index), chapter, page)
    return index


INDEX = None


def note_location(key, offset):
    global INDEX
    if INDEX is None:
        INDEX = notebook_index()
    place, _, field = key.partition("/")
    order, section, page = INDEX.get(place, (10**8, "未定位", ""))
    line = re.fullmatch(r"line-(\d{1,8})", field)
    sub = int(line[1]) if line else int(field == "zh")
    lang = {"zh": "中文", "en": "英文", "formula": "公式", "ref": "文献"}.get(field, "讲解")
    label = " · ".join(filter(None, [section, lang, "第 " + page + " 页" if page else ""]))
    return (order, sub, offset), label, place + ("-" + field if line else "")


def note_order(row):
    if row["parts"]:
        p = row["parts"][0]
        return note_location(p["key"], p["from"])
    return min((note_location(k, int(i)) for k, i in CITATION.findall(row["note"])),
               default=((10**9, 0, 0), "全文笔记", ""))


def notebook_text(rows, meta=metadata):
    title = meta.get("topic") or meta["id"]
    lines = ["# " + title + " · 读书笔记", "",
             "<!-- 在每对 note 和 /note 标记之间编辑正文。保留标记、标题和原始引文。在文件末尾写新内容可新增一条全文笔记。 -->", ""]
    for row in sorted((r for r in rows if r["note"].strip()), key=lambda r: note_order(r)[0]):
        _, label, anchor = note_order(row)
        heading = "[" + label + "](../index.html#" + anchor + ")" if re.fullmatch(r"[\w.-]+", anchor) else label
        lines.append("## " + heading)
        lines.append("")
        for part in row["parts"]:
            lines.extend(("> " + part["text"].replace("\n", "\n> "), ""))
        lines.extend(("<!-- note:" + row["id"] + " -->", row["note"], "<!-- /note -->", ""))
    return "\n".join(lines) + "\n"


def read_markdown():
    if NOTEBOOK.is_symlink() or PENDING.is_symlink():
        raise NotebookError("注释文件不能使用符号链接")
    if not NOTEBOOK.exists():
        return None
    if NOTEBOOK.stat().st_size > LIMIT:
        raise NotebookError("注释文件过大，请检查文件内容")
    try:
        return retry_windows_sharing(NOTEBOOK.read_text, encoding="utf-8-sig")
    except UnicodeError as e:
        raise NotebookError("请将读书笔记.md 保存为 UTF-8") from e


def signature(text):
    return hashlib.sha256((text or "").encode()).hexdigest()


# The filenames are the catalog. Never include annotations, conflict copies
# or arbitrary Markdown files in the writable set.
PAPER_NOTE = DATA / "论文笔记.md"
NAMED_NOTE = re.compile(r'论文笔记-([^/\\:*?"<>|\x00-\x1f\x7f]{1,60})\.md')


def valid_note_name(name):
    match = NAMED_NOTE.fullmatch(name)
    return bool(match and match[1].strip() == match[1] and match[1] not in (".", ".."))


def paper_note_names(data):
    names = []
    for path in data.glob("论文笔记-*.md"):
        name = unicodedata.normalize("NFC", path.name)
        if valid_note_name(name) and not path.is_symlink() and path.is_file():
            names.append(name)
    return [PAPER_NOTE.name, *sorted(names)]


def paper_note_path(name):
    if not isinstance(name, str):
        raise ValueError()
    name = unicodedata.normalize("NFC", name)
    if name != PAPER_NOTE.name and not valid_note_name(name):
        raise ValueError()
    path = DATA / name
    if path.is_symlink() or path.resolve() != path:
        raise ValueError()
    return path


def reveal_paper_note(target):
    """Only this paper's notes or a conflict copy created by paper_note()."""
    if target == "main":
        note = PAPER_NOTE
    elif isinstance(target, str) and re.fullmatch(r"conflict-paper-note-[0-9a-f-]{36}-[0-9a-f]{12}\.md", target):
        note = DATA / target
    else:
        note = paper_note_path(target)
    return finder_action(note, False, "show")["status"]


def finder_action(path, directory, action):
    try:
        valid = path is not None and path.resolve() == path and (path.is_dir() if directory else path.is_file())
    except (OSError, RuntimeError):
        valid = False
    if not valid:
        return {"status": "missing"}
    if action == "copy":
        return {"status": "ready", "path": str(path)}
    if sys.platform == "darwin":
        command = ["/usr/bin/open", *([] if directory else ["-R"]), str(path)]
    elif sys.platform == "win32":
        command = ["explorer.exe", str(path) if directory else "/select," + str(path)]
    else:
        command = ["xdg-open", str(path if directory else path.parent)]
    return {"status": "revealed" if launch_file(command) else "failed"}


def launch_file(command):
    streams = dict(stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        if sys.platform == "win32":
            # Explorer can delegate to a running process and exit nonzero.
            subprocess.Popen(command, **streams)
        else:
            subprocess.run(command, check=True, timeout=5, **streams)
    except (OSError, subprocess.SubprocessError):
        return False
    return True


def open_document(path):
    if sys.platform == "win32":
        try:
            os.startfile(str(path))
            return True
        except OSError:
            return False
    if sys.platform == "darwin":
        if path.suffix.lower() != ".pdf" and launch_file(["/usr/bin/open", "-a", "Obsidian", str(path)]):
            return True
        return launch_file(["/usr/bin/open", str(path)])
    return launch_file(["xdg-open", str(path)])


# No static access to attachments or versions. These operations share the
# same origin check and per-paper lock as the notebook, including file://.
HISTORY = DATA / "history"
HISTORY_ID = re.compile(r"[0-9]{18,20}-[a-f0-9]{16}\.md")
IMAGE_LIMIT = 16 * 1024 * 1024


def history_folder(note):
    # Keep the original document's existing snapshots in place.
    return HISTORY if note == PAPER_NOTE else HISTORY / note.stem


def history_files(folder):
    if folder.resolve() != folder:
        raise OSError("无效历史目录")
    if not folder.exists():
        return []
    return sorted((p for p in folder.iterdir() if HISTORY_ID.fullmatch(p.name)
                   and not p.is_symlink() and p.is_file()), reverse=True)


def remember_version(note, text):
    if not text:
        return
    folder = history_folder(note)
    previous = history_files(folder)
    suffix = "-" + signature(text)[:16] + ".md"
    if previous and previous[0].name.endswith(suffix):
        return
    HISTORY.mkdir(exist_ok=True, mode=0o700)
    folder.mkdir(exist_ok=True, mode=0o700)
    replace_file(folder / (str(time.time_ns()) + suffix), text)
    # Expire only files generated by this feature, never other Markdown.
    size = len(text.encode())
    for i, path in enumerate(previous, 1):
        size += path.stat().st_size
        if i >= 100 or size > 64 * 1024 * 1024:
            path.unlink(missing_ok=True)


def note_file(name, suffixes):
    if (not isinstance(name, str) or not name or len(name) > 512 or
            any(part in ("", ".", "..") or part.startswith(".") or part.endswith((" ", "."))
                or re.fullmatch(r"(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?", part, re.I)
                for part in name.split("/"))
            or "\\" in name or ":" in name or "\0" in name):
        raise ValueError()
    path = DATA / name
    if (not path.is_relative_to(DATA) or path.suffix.lower() not in suffixes or path.resolve() != path
            or not path.is_file() or path.stat().st_size > LIMIT):
        raise ValueError()
    return path


def image_type(blob):
    if blob.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if blob.startswith(b"\xff\xd8\xff"):
        return "jpeg"
    if blob.startswith((b"GIF87a", b"GIF89a")):
        return "gif"
    if blob[:4] == b"RIFF" and blob[8:12] == b"WEBP":
        return "webp"
    raise ValueError()


def note_resource(job):
    if not isinstance(job, dict):
        raise ValueError()
    job = job.copy()
    note = paper_note_path(job.pop("name", PAPER_NOTE.name)) if "history" in job or "version" in job else None
    if len(job) != 1:
        raise ValueError()
    action, value = next(iter(job.items()))
    if action == "upload" and isinstance(value, str):
        blob = base64.b64decode(value, validate=True)
        if len(blob) > IMAGE_LIMIT:
            raise ValueError()
        ext = image_type(blob)
        folder = DATA / "attachments"
        if folder.resolve() != folder:
            raise ValueError()
        folder.mkdir(exist_ok=True, mode=0o700)
        target = folder / (hashlib.sha256(blob).hexdigest()[:24] + "." + ext)
        if target.is_symlink():
            raise ValueError()
        if not target.exists():
            replace_file(target, blob)
        elif target.read_bytes() != blob:
            raise OSError("附件内容不一致")
        return {"path": target.relative_to(DATA).as_posix()}
    if action == "image":
        path = note_file(value, {".png", ".jpg", ".jpeg", ".webp", ".gif"})
        if path.stat().st_size > IMAGE_LIMIT:
            raise ValueError()
        blob = path.read_bytes()
        return {"url": "data:image/" + image_type(blob) + ";base64," + base64.b64encode(blob).decode()}
    if action == "history" and value is True:
        return [{"id": p.name, "date": int(p.name.split("-")[0]) // 1000000, "bytes": p.stat().st_size}
                for p in history_files(history_folder(note))]
    if action == "version" and isinstance(value, str) and HISTORY_ID.fullmatch(value):
        path = note_file((history_folder(note) / value).relative_to(DATA).as_posix(), {".md"})
        text = path.read_text(encoding="utf-8")
        if not value.endswith("-" + signature(text)[:16] + ".md"):
            raise ValueError()
        return {"text": text}
    if action == "open":
        path = note_file(value, {".md", ".markdown", ".pdf"})
        return {"status": "opened" if open_document(path) else "failed"}
    raise ValueError()


def paper_note(payload):
    if not isinstance(payload, dict):
        raise ValueError()
    payload = payload.copy()
    note = paper_note_path(payload.pop("name", PAPER_NOTE.name))
    if set(payload) == {"create"} and payload["create"] is True and note != PAPER_NOTE:
        note.touch(mode=0o600, exist_ok=False)
        payload.clear()
    elif payload and set(payload) != {"base", "text", "session"}:
        raise ValueError()
    if note != PAPER_NOTE and not note.exists():
        raise FileNotFoundError()
    if note.exists() and (not note.is_file() or note.stat().st_size > LIMIT):
        raise OSError("无法读取论文笔记")
    text = retry_windows_sharing(note.read_text, encoding="utf-8-sig") if note.exists() else ""
    version = signature(text)
    result = {"path": str(note), "version": version}
    if not payload:
        result["text"] = text
        result["names"] = paper_note_names(DATA)
        return result

    base, new, session = payload["base"], payload["text"], payload["session"]
    if (not isinstance(new, str) or not isinstance(base, str) or not re.fullmatch(r"[0-9a-f]{64}", base)
            or not isinstance(session, str) or not re.fullmatch(r"[0-9a-f-]{36}", session)):
        raise ValueError()
    # Lost acknowledgments are idempotent. A concurrent editor keeps the main
    # file, and this tab gets its own ordinary, directly editable Markdown copy.
    if new == text:
        return result
    if base != version:
        token = signature(note.name + "\0" + new)[:12]
        backup = DATA / f"conflict-paper-note-{session}-{token}.md"
        replace_file(backup, new)
        result["conflict"] = str(backup)
        return result
    remember_version(note, text)
    replace_file(note, new)
    if not new:
        mark_clear()
    result["version"] = signature(new)
    return result


def commit_notes(doc, previous, save_json=True):
    """Recover a crash between two atomic replaces, without discarding outside edits."""
    text = notebook_text(doc["annotations"])
    if any(re.search(r"^<!-- (?:note:|/note -->)", r["note"], re.M) for r in doc["annotations"]):
        raise NotebookError("注释正文中不能使用保留的 note 分隔标记")
    if read_markdown() != previous:
        raise NotebookError("文件刚被修改，请刷新后核对")
    if text != previous and save_json:
        replace_file(PENDING, signature(previous))
    if save_json:
        dump(TARGET, doc)
    if text != previous:
        if read_markdown() != previous:
            raise NotebookError("文件刚被修改，请刷新后核对")
        replace_file(NOTEBOOK, text)
    PENDING.unlink(missing_ok=True)
    if save_json and not any(doc[k] for k in FIELDS):
        mark_clear()


def sync_notebook(doc):
    text = read_markdown()
    expected = notebook_text(doc["annotations"])
    if text == expected:
        PENDING.unlink(missing_ok=True)
        return text
    if text is None or (PENDING.exists() and PENDING.read_text() == signature(text)):
        commit_notes(doc, text, False)
        return expected
    # Only accept identified note bodies and a new trailing note. A truncated
    # or reordered file must never silently delete or reassign existing notes.
    have = list(BODY.finditer(text))
    want = list(BODY.finditer(expected))
    def structure(raw, matches):
        pos, result = 0, []
        for match in matches:
            result.append((raw[pos:match.start()].strip(), match[1]))
            pos = match.end()
        return result, raw[pos:].strip()
    a, tail = structure(text, have)
    b, suffix = structure(expected, want)
    if a != b or not tail.startswith(suffix):
        raise NotebookError("读书笔记.md 的标题、引文或标记有改动，文件已保留。请检查后刷新")
    addition = tail[len(suffix):].strip()
    changes = {m[1]: m[2].removesuffix("\n") for m in have}
    rows = [{**r, "note": changes.get(r["id"], r["note"])} for r in doc["annotations"]]
    rows = [r for r in rows if r["parts"] or r["note"].strip()]
    if addition:
        rows.append(dict(id=secrets.token_hex(16), parts=[], note=addition, color="gold"))
    commit_notes({**doc, "annotations": rows}, text)
    doc["annotations"] = rows
    return notebook_text(rows)



def rows_by_id(field, rows):
    if not isinstance(rows, list):
        raise ValueError()
    entries = {}
    for row in rows:
        if not isinstance(row, dict) or not isinstance(row.get("note"), str):
            raise ValueError()
        ident = row.get("id")
        if not isinstance(ident, str) or not ident or ident in entries:
            raise ValueError()
        if field == "drafts":
            if ident == "clips" and not row["note"] and isinstance(row.get("clips"), list):
                for clip in row["clips"]:
                    if (not isinstance(clip, dict) or
                            any(not isinstance(clip.get(k), str) for k in ("text", "where", "start")) or
                            any(type(clip.get(k)) is not bool for k in ("translated", "explanation", "example"))):
                        raise ValueError()
            elif ident != "text":
                raise ValueError()
        if field == "annotations":
            if not re.fullmatch(r"[a-zA-Z0-9-]{6,80}", ident) or row.get("color") not in ("gold", "mint", "rose", "sky"):
                raise ValueError()
            if not isinstance(row.get("parts"), list):
                raise ValueError()
            for p in row["parts"]:
                if (not isinstance(p, dict) or not isinstance(p.get("key"), str)
                        or not isinstance(p.get("text"), str) or not p["text"]
                        or type(p.get("from")) is not int or not 0 <= p["from"] < 2**53):
                    raise ValueError()
        entries[ident] = row
    return entries


def read_file():
    if TARGET.is_symlink():
        raise OSError("不能将阅读记录写入符号链接")
    doc = json.loads(TARGET.read_text(encoding="utf-8"))
    if not isinstance(doc, dict) or any(doc.get(k) != v for k, v in HEADER.items()):
        raise ValueError()
    # Older files remain untouched until the next real change.
    doc.setdefault("drafts", [])
    for name in FIELDS:
        rows_by_id(name, doc.get(name))
    return doc


def apply_edits(doc, payload, markdown):
    """Only apply rows changed since this browser's last acknowledged copy."""
    field = payload.get("field")
    if field not in FIELDS or not re.fullmatch(r"[0-9a-f-]{36}", str(payload.get("session"))):
        raise ValueError()
    before = rows_by_id(field, payload.get("base"))
    after = rows_by_id(field, payload.get("rows"))
    current = rows_by_id(field, doc[field])
    conflict = False
    for key in dict.fromkeys([*after, *before]):
        old, new, other = before.get(key), after.get(key), current.get(key)
        if new == old or new == other:
            continue
        if other != old:
            # Merge a legacy bookmark with a remark into a bare copy and vice versa.
            if old is None and other and new and {**other, "note": ""} == {**new, "note": ""}:
                if not new["note"]:
                    continue
                if not other["note"]:
                    current[key] = new
                    continue
            conflict = True
            continue
        if new is None:
            current.pop(key, None)
        else:
            current[key] = new
    backup = None
    if conflict:
        backup = f"conflict-{field}-{payload['session']}.json"
        dump(DATA / backup, {**doc, field: list(after.values())})
    updated = list(current.values())
    if doc[field] != updated:
        doc[field] = updated
        if field == "annotations":
            commit_notes(doc, markdown)
        else:
            dump(TARGET, doc)
            if not any(doc[k] for k in FIELDS):
                mark_clear()
    return backup


def chat_prefill(job):
    """One explicit request, independent of the notebook and its write lock."""
    if not isinstance(job, dict):
        raise ValueError()
    permission = job == {"permission": True}
    if not permission:
        if set(job) != {"target", "prompt"} or job["target"] not in ("gemini", "antigravity"):
            raise ValueError()
        prompt = job["prompt"]
        if not isinstance(prompt, str) or not prompt.strip() or "\x00" in prompt:
            raise ValueError()
        if len(prompt.encode("utf-8")) > 131072:
            return "long"
    # Only run a helper installed explicitly by the local user.
    app = Path.home() / "Applications" / "精读预填.app"
    if sys.platform != "darwin" or app.resolve() != app or not (app / "Contents/MacOS/ReaderPrefill").is_file():
        return "unavailable"
    # LaunchServices gives the small app its own accessibility permission.
    # Never request access for the interpreter. No selection in argv or logs.
    with tempfile.TemporaryDirectory(prefix="reader-prefill-") as folder:
        source, result = Path(folder) / "input", Path(folder) / "status"
        source.write_text(json.dumps({**job, "expires": time.time() + 4}, ensure_ascii=False), encoding="utf-8")
        result.touch()
        try:
            subprocess.run(["/usr/bin/open", "-gnW", "--stdin", str(source), "--stdout", str(result),
                            str(app), "--args", "permission" if permission else "prefill"],
                           timeout=7, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        except OSError:
            return "unavailable"
        except subprocess.TimeoutExpired:
            return "unverified"
        # A fast exit can race open -W. Only the helper's receipt counts.
        status = result.read_text(encoding="utf-8").strip()
        if status in ("permission", "ready", "occupied", "closed", "prepare", "filled",
                      "expired", "busy", "unknown", "unverified"):
            return status
        return "unverified"


class Handler(BaseHTTPRequestHandler):
    timeout = 15

    def log_message(self, *args):
        pass  # No request or reading history on disk.

    def allowed(self):
        return self.headers.get("Host") == f"{HOST}:{self.server.server_port}"

    def reply(self, code, data=b"", mime="application/json"):
        if not isinstance(data, bytes):
            data = json.dumps(data, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("Content-Type", mime)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        if self.path == "/reading" and self.headers.get("Origin") == "null":
            self.send_header("Access-Control-Allow-Origin", "null")
            self.send_header("Access-Control-Allow-Methods", "POST")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, X-Reader-Key")
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        self.reply(204 if self.allowed() and self.path == "/reading" and self.headers.get("Origin") == "null" else 403)

    def do_GET(self):
        if not self.allowed():
            return self.reply(403)
        if self.path == "/ping":
            return self.reply(200, {"instance": self.server.instance})
        # No directory listing, project files, private notes or connection file.
        try:
            url = unquote(urlsplit(self.path).path).removeprefix("/") or "index.html"
            if any(c in url for c in ("\\", ":", "\0")) or any(
                    not part or part.startswith(".") or part.endswith((" ", ".")) for part in url.split("/")):
                return self.reply(404)
            rel = Path(url)
            if rel.is_absolute() or rel.drive:
                return self.reply(404)
            path = ROOT / rel
            if url == "source.pdf":
                path = source_pdf(ROOT)
            elif url not in ("index.html", "content.js", "examples.js") and not (
                    rel.parts[0] in ("assets", "images") and
                    rel.suffix in (".css", ".js", ".woff", ".woff2", ".ttf", ".svg", ".png", ".pdf", ".jpg", ".webp")):
                return self.reply(404)
            if not path or not path.is_relative_to(ROOT) or path.resolve() != path or not path.is_file():
                return self.reply(404)
        except (ValueError, OSError, RuntimeError):
            return self.reply(404)
        data = path.read_bytes()
        if str(rel) == "index.html":
            # Resolve the reader's relative PDF link on disk even over loopback.
            meta = f'<meta name="project-reader" content="local" data-index-uri="{path.as_uri()}">'
            data = data.replace(b"<head>", b"<head>" + meta.encode(), 1)
        self.reply(200, data, {".js": "text/javascript", ".css": "text/css", ".html": "text/html; charset=utf-8",
                                ".woff2": "font/woff2"}.get(path.suffix) or mimetypes.guess_type(url)[0] or "application/octet-stream")

    def do_POST(self):
        if not self.allowed():
            return self.reply(403)
        origin = self.headers.get("Origin")
        key = self.headers.get("X-Reader-Key", "")
        authorized = key.isascii() and secrets.compare_digest(key, self.server.key)
        if self.path == "/stop" and not origin and authorized:
            self.reply(200, {"stopping": True})
            self.server.shutdown()
            return
        if (self.path != "/reading" or self.headers.get_content_type() != "application/json" or
                not (origin == f"http://{self.headers['Host']}" or (origin == "null" and authorized))):
            return self.reply(403)
        try:
            length = int(self.headers.get("Content-Length", "0"))
            if not 0 < length <= LIMIT:
                return self.reply(413)
            obj = json.loads(self.rfile.read(length))
            if not isinstance(obj, dict) or (obj.get("paper"), obj.get("version")) != (PAPER, VERSION):
                return self.reply(400)
            if "fileAction" in obj:
                if set(obj) != {"paper", "version", "fileAction"}:
                    return self.reply(400)
                result = library_file_action(obj["fileAction"])
                return self.reply(200, {"instance": self.server.instance, "fileAction": result})
            if "revealNote" in obj:
                if set(obj) != {"paper", "version", "revealNote"}:
                    return self.reply(400)
                result = reveal_paper_note(obj["revealNote"])
                return self.reply(200, {"instance": self.server.instance, "revealNote": result})
            if "prefill" in obj:
                if set(obj) != {"paper", "version", "prefill"}:
                    return self.reply(400)
                return self.reply(200, {"instance": self.server.instance, "prefill": chat_prefill(obj["prefill"])})
            if "noteResource" in obj:
                if set(obj) != {"paper", "version", "noteResource"}:
                    return self.reply(400)
                with LOCK:
                    result = note_resource(obj["noteResource"])
                return self.reply(200, {"instance": self.server.instance, "noteResource": result})
            if "document" in obj:
                if set(obj) != {"paper", "version", "document"}:
                    return self.reply(400)
                try:
                    with LOCK:
                        result = paper_note(obj["document"])
                except FileExistsError:
                    return self.reply(409)
                except FileNotFoundError:
                    return self.reply(404)
                return self.reply(200, {"instance": self.server.instance, "document": result})
            if obj.get("library") is True:
                if obj.keys() - {"paper", "version", "library", "change"}:
                    return self.reply(400)
                papers = other_papers(origin == "null")
                prefs = library_preferences(obj.get("change", {}), papers)
                return self.reply(200, {"instance": self.server.instance, "folder": paper_group(ROOT),
                                        "modified": paper_modified(ROOT, metadata), "preferences": prefs,
                                        "papers": papers})
            with LOCK:
                try:
                    doc = read_file()
                except (ValueError, OSError):
                    return self.reply(503, {"error": "file"})
                warning, markdown = "", None
                try:
                    markdown = sync_notebook(doc)
                except NotebookError as exc:
                    warning = str(exc)
                    if obj.get("field") == "annotations":
                        raise
                backup = apply_edits(doc, obj, markdown) if "field" in obj else None
            self.reply(200, {"instance": self.server.instance, "data": doc, "conflict": backup,
                             "notebookError": warning, "notebookPath": str(NOTEBOOK)})
        except NotebookError as exc:
            self.reply(409, {"notebookError": str(exc)})
        except (ValueError, TypeError, RuntimeError):
            self.reply(400)
        except OSError:
            self.reply(503)


def connection_info(folder=ROOT):
    try:
        link = folder / "data" / "connection.js"
        if link.resolve() != link:
            return None
        info = json.loads(link.read_text(encoding="utf-8").split("=", 1)[1].rstrip(";\n"))
        if (info["root"] == str(folder) and isinstance(info["port"], int) and 1024 <= info["port"] <= 65535
                and re.fullmatch(r"[A-Za-z0-9_-]{43}", info["key"]) and re.fullmatch(r"[0-9a-f]{32}", info["instance"])):
            return info
    except (OSError, ValueError, KeyError, TypeError, IndexError, RuntimeError):
        pass
    return None


def marked(folder):
    marker = folder / ".paper-library"
    return marker.is_file() and not marker.is_symlink()


def library_root():
    # An explicit marker enables one layer of subject folders. Never walk the
    # whole home tree or create a data directory next to a standalone reader.
    for folder in (ROOT.parent, ROOT.parent.parent):
        if marked(folder):
            return folder
    return ROOT.parent


def paper_group(folder):
    return "" if folder.parent == library_root() else folder.parent.name


def paper_folders():
    library = library_root()
    grouped = marked(library)
    for folder in sorted(library.iterdir()):
        if (folder.name.startswith(".") or folder.is_symlink() or
                not folder.is_dir() or folder.resolve() != folder):
            continue
        if (folder / "paper.json").is_file():
            yield folder
        elif grouped and folder.name not in ("data", "assets", "images"):
            try:
                yield from sorted(folder.iterdir())
            except OSError:
                continue


def mark_clear():
    # A deliberate deletion is an edit even if the result is indistinguishable
    # from a newly initialized empty notebook. Never block saving on this hint.
    marker = DATA / ".last-clear"
    try:
        if not marker.is_symlink():
            marker.touch(mode=0o600)
    except OSError:
        pass


def paper_modified(folder, meta):
    """Timestamps of editable paper content and reader work, never UI builds."""
    paths = [folder / name for name in ("body.txt", "paper.json", "examples.js")]
    pdf = source_pdf(folder)
    if pdf:
        paths.append(pdf)

    # Opening a new paper creates three empty files automatically. Skip exactly
    # those placeholders so the first visit cannot also count as an edit.
    data = folder / "data"
    if data.resolve() == data:
        record = data / (meta["id"] + "-" + meta["version"] + ".json")
        paths.append(data / ".last-clear")
        for path in (record, data / "读书笔记.md", *(data / name for name in paper_note_names(data))):
            try:
                if path.is_symlink() or not path.is_file():
                    continue
                size = path.stat().st_size
                if not size:
                    continue
                if path == record and size <= 512:
                    # Old empty records may lack the drafts collection.
                    info = json.loads(path.read_bytes())
                    if isinstance(info, dict) and not any(info.get(k) for k in FIELDS):
                        continue
                if path.name == "读书笔记.md":
                    blank = notebook_text([], meta).encode()
                    if size == len(blank) and path.read_bytes() == blank:
                        continue
                paths.append(path)
            except (OSError, ValueError):
                continue
    latest = 0
    for path in paths:
        try:
            if path.is_file() and path.resolve() == path:
                latest = max(latest, path.stat().st_mtime_ns // 1_000_000)
        except OSError:
            continue
    return latest


def paper_key(meta):
    return "paper/" + meta["id"] + "/" + meta["version"]


def library_preferences(change, papers):
    """Merge only the requested settings across the per-paper processes."""
    if not isinstance(change, dict) or change.keys() - {"sort", "pins", "opened"}:
        raise ValueError()
    now = time.time_ns() // 1_000_000
    order, opened, pins = change.get("sort"), change.get("opened", 0), change.get("pins", {})
    if order not in (None, "modified", "recent") or type(opened) is not int or opened < 0:
        raise ValueError()
    available = {paper_key(metadata), "folder/" + paper_group(ROOT)}
    for item in papers:
        available.update((paper_key(item), "folder/" + item["folder"]))
    if not isinstance(pins, dict) or not all(type(v) is bool for v in pins.values()):
        raise ValueError()

    library = library_root()
    data = library / "data" if papers or marked(library) else DATA
    if data.resolve() != data:
        raise OSError("无效的文献库数据目录")
    data.mkdir(mode=0o700, exist_ok=True)
    target, guard = data / "library.json", data / ".library.lock"
    if target.is_symlink() or guard.is_symlink():
        raise OSError("无效的文献库文件")
    with file_lock(guard):
        state = {"sort": "modified", "pinned": [], "recent": {}}
        if target.exists():
            state = json.loads(target.read_text(encoding="utf-8"))
            if (not isinstance(state, dict) or state.get("sort") not in ("modified", "recent")
                    or not isinstance(state.get("pinned"), list) or not all(isinstance(k, str) for k in state["pinned"])
                    or not isinstance(state.get("recent"), dict) or not all(type(t) is int for t in state["recent"].values())):
                raise ValueError()
        pinned = set(state["pinned"])
        for key, enabled in pins.items():
            if enabled and key in available:
                pinned.add(key)
            else:
                pinned.discard(key)
        recent = state["recent"].copy()
        if opened:
            key = paper_key(metadata)
            recent[key] = max(recent.get(key, 0), min(opened, now))
        updated = {**state, "sort": order or state["sort"], "pinned": sorted(pinned), "recent": recent}
        if updated != state:
            dump(target, updated)
        return updated


def catalog_peers():
    """Use exactly the same eligibility checks for the sidebar and file actions."""
    for folder in paper_folders():
        if folder == ROOT or folder.name.startswith(".") or folder.is_symlink() or not folder.is_dir():
            continue
        try:
            pdf = source_pdf(folder)
            if pdf is None:
                continue
            required = [folder / "index.html", folder / "reader_server.py", folder / "assets/reader.js",
                        folder / "paper.json", folder / "content.js", pdf]
            if not all(path.is_file() and path.resolve() == path for path in required):
                continue
            meta = paper_metadata(folder)
            if not isinstance(meta, dict):
                continue
            fields = ("id", "version", "topic", "title")
            if meta.get("bilingual") is not False:
                fields += ("translation",)
            if not all(isinstance(meta.get(k), str) and meta[k].strip() for k in fields):
                continue
            if not all(re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9.-]*", meta[k]) for k in ("id", "version")):
                continue
            yield folder, {k: meta[k] for k in fields}
        except (OSError, ValueError, RuntimeError, RecursionError):
            continue


def other_papers(local_files):
    papers = []
    for folder, entry in catalog_peers():
        try:
            entry["folder"] = paper_group(folder)
            entry["modified"] = paper_modified(folder, entry)
            if local_files:
                entry["url"] = (folder / "index.html").as_uri()
            else:
                # HTTP tabs cannot follow file: links. Use the peer's own listener,
                # so that its notes and local PDF path stay tied to its directory.
                info = connection_info(folder)
                entry["url"] = f"http://{HOST}:{info['port']}/" if info else None
            papers.append(entry)
        except (OSError, ValueError, RuntimeError, RecursionError):
            continue  # One incomplete or concurrently moved paper cannot hide the others.
    return papers


def library_target(kind, key, image):
    # The browser sends logical keys, never a filesystem path or an open command.
    if kind == "folder":
        names = {paper_group(ROOT)} | {paper_group(folder) for folder, _ in catalog_peers()}
        groups = {"folder/" + name: name for name in names}
        return library_root() / groups[key] if key in groups else None

    folder = ROOT
    if key != paper_key(metadata):
        if kind not in ("pdf", "directory", "note"):
            raise ValueError()
        matches = [f for f, m in catalog_peers() if paper_key(m) == key]
        if len(matches) != 1:
            return None
        folder = matches[0]
    if kind == "note":
        return folder / "data" / PAPER_NOTE.name
    if kind == "annotations":
        return NOTEBOOK
    if kind == "print":
        name = re.sub(r'[\\/:*?"<>|#%]', "-", metadata.get("topic") or PAPER)
        edition = "原文打印版" if metadata.get("bilingual") is False else "中英对照"
        return ROOT / "assets/print" / f"{name}-{edition}.pdf"

    source = folder / "body.txt"
    if kind == "directory":
        return folder
    if kind == "source":
        return source
    if kind == "pdf":
        return source_pdf(folder)
    images = folder / "images"
    if kind == "images":
        return images
    if kind == "image" and isinstance(image, str):
        # Figures may be supplied directly without a crop in paper.json.
        pattern = r"(fig|table)-([\w.-]+)\.png"
        match = re.fullmatch(pattern, image)
        if match and source.resolve() == source and source.is_file():
            prefix = ("*" if match[1] == "fig" else "~") + match[2] + " "
            with source.open(encoding="utf-8") as stream:
                if any(line.startswith(prefix) for line in stream):
                    return images / image
    raise ValueError()


def library_file_action(request):
    if not isinstance(request, dict) or request.get("action") not in ("show", "copy"):
        raise ValueError()
    kind, key = request.get("kind"), request.get("key", paper_key(metadata))
    fields = {"action", "kind", "key"} | ({"image"} if kind == "image" else set())
    if not isinstance(key, str) or request.keys() - fields:
        raise ValueError()
    try:
        target = library_target(kind, key, request.get("image"))
        directory = kind in ("folder", "directory", "images")
        return finder_action(target, directory, request["action"])
    except (OSError, RuntimeError):
        return {"status": "missing"}


def launch_socket():
    """Adopt the IPv4 loopback listener held by the user's launchd session."""
    import ctypes as c
    system = c.CDLL(None)
    fds, count = c.POINTER(c.c_int)(), c.c_size_t()
    activate = system.launch_activate_socket
    activate.argtypes = [c.c_char_p, c.POINTER(type(fds)), c.POINTER(c.c_size_t)]
    error = activate(b"Reader", c.byref(fds), c.byref(count))
    if error:
        raise OSError(error, os.strerror(error))
    try:
        if count.value != 1:
            raise RuntimeError("需要一个本机监听端口")
        listener = socket.socket(fileno=fds[0])
    finally:
        system.free.argtypes = [c.c_void_p]
        system.free.restype = None
        system.free(fds)
    if listener.getsockname()[0] != HOST:
        listener.close()
        raise RuntimeError("精读服务只能监听本机")
    return listener


class ReaderServer(ThreadingHTTPServer):
    # Standalone HTTP previews load styles, scripts and fonts in parallel.
    # The default five pending connections can drop part of a cold page load.
    request_queue_size = 64
    # Finish active writes before exiting. launchd keeps the listener while idle.
    daemon_threads = False
    last_request = None

    def server_bind(self):
        # HTTPServer normally calls getfqdn(), which can block on DNS before
        # the listener is ready. This server only serves the numeric loopback.
        TCPServer.server_bind(self)
        self.server_name, self.server_port = self.server_address[:2]

    def get_request(self):
        self.last_request = time.monotonic()
        return super().get_request()

    def service_actions(self):
        if self.activated and time.monotonic() - self.last_request >= 60:
            threading.Thread(target=self.shutdown).start()


def serve(activated=False):
    DATA.mkdir(mode=0o700, exist_ok=True)
    if DATA.is_symlink() or DATA.resolve() != DATA:
        raise ValueError("数据目录不能是符号链接")
    # Keep the same local URL on restart. One writer per project directory.
    with file_lock(DATA / ".reader.lock", blocking=False) as acquired:
        if not acquired:
            return
        info = connection_info()
        if activated:
            listener = launch_socket()
            address = listener.getsockname()
            server = ReaderServer(address, Handler, bind_and_activate=False)
            server.socket.close()
            server.socket = listener
            server.server_name, server.server_port = address
        else:
            try:
                server = ReaderServer((HOST, info["port"] if info else DEFAULT_PORT), Handler)
            except OSError:
                server = ReaderServer((HOST, 0), Handler)
        server.activated = activated
        server.last_request = time.monotonic()
        with server:
            if not TARGET.exists() and not TARGET.is_symlink():
                dump(TARGET, {**HEADER, **{field: [] for field in FIELDS}})
            if not PAPER_NOTE.exists() and not PAPER_NOTE.is_symlink():
                PAPER_NOTE.touch(mode=0o600, exist_ok=False)
            # Keep already-open file:// tabs authenticated across worker restarts.
            server.key = info["key"] if info else secrets.token_urlsafe(32)
            server.instance = info["instance"] if info else secrets.token_hex(16)
            link = dict(port=server.server_port, key=server.key, instance=server.instance, root=str(ROOT))
            if info != link:
                replace_file(LINK, "window.readerConnection=" + json.dumps(link) + ";\n")
            print(f"http://{HOST}:{server.server_port}/  {TARGET}", flush=True)
            server.serve_forever(poll_interval=0.2)


def running(stop=False):
    try:
        link = connection_info()
        if not link:
            return
        with closing(http.client.HTTPConnection(HOST, link["port"], timeout=3)) as conn:
            conn.request("GET", "/ping")
            if json.loads(conn.getresponse().read())["instance"] != link["instance"]:
                return
            if stop:
                conn.request("POST", "/stop", headers={"X-Reader-Key": link["key"]})
                conn.getresponse().read()
            return link["port"]
    except (OSError, http.client.HTTPException, ValueError, KeyError, IndexError):
        return


def configure_agent(install):
    """Register just this reader, with no login window and no privileged helper."""
    if sys.platform != "darwin":
        print("LaunchAgent 仅适用于 macOS。请用 python reader_server.py --open 或 --start 启动。")
        return
    label = "local.paper-reader." + PROJECT_ID[:12]
    domain = "gui/" + str(os.getuid())
    target = domain + "/" + label
    path = Path.home() / "Library/LaunchAgents" / (label + ".plist")
    script = str(ROOT / "reader_server.py")

    def launchctl(*args, check=True):
        return subprocess.run(["/bin/launchctl", *args], stdout=subprocess.DEVNULL, check=check,
                              stderr=None if check else subprocess.DEVNULL).returncode

    loaded = launchctl("print", target, check=False) == 0
    previous = None
    if path.exists():
        previous = plistlib.loads(path.read_bytes())
        if previous.get("Label") != label or previous.get("ProgramArguments", [])[-2:] != [script, "--activated"]:
            sys.exit("同名启动项属于其他程序，未修改")
    elif loaded:
        sys.exit("同名任务已运行，未修改")
    if not install:
        if loaded:
            launchctl("bootout", target)
        path.unlink(missing_ok=True)
        return
    # The reader waits up to four seconds for the catalog and for each save.
    # Background workers can starve under CPU load, even during Python startup.
    process_type = "Interactive"
    if loaded and previous.get("ProcessType") == process_type and running():
        print(path)
        return

    if loaded:
        launchctl("bootout", target)
    old = running(stop=True) if not loaded else None
    try:
        # Let the standalone process finish and release its port before transfer.
        port = (connection_info() or {}).get("port", DEFAULT_PORT)
        with socket.socket() as test:
            test.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            for attempt in range(50):
                try:
                    test.bind((HOST, port))
                    break
                except OSError:
                    if attempt == 49:
                        if old or loaded:
                            raise
                        test.bind((HOST, 0))
                        port = test.getsockname()[1]
                    time.sleep(.1)
        config = dict(Label=label, ProgramArguments=[sys.executable, "-I", "-B", script, "--activated"],
                      Sockets=dict(Reader=dict(SockNodeName=HOST, SockFamily="IPv4",
                                               SockType="stream", SockServiceName=str(port))),
                      ThrottleInterval=1, ProcessType=process_type)
        path.parent.mkdir(exist_ok=True)
        replace_file(path, plistlib.dumps(config).decode())
        launchctl("bootstrap", domain, str(path))
        try:
            # The first connection creates the private link even on a new paper.
            with closing(http.client.HTTPConnection(HOST, port, timeout=6)) as probe:
                probe.request("GET", "/ping")
                with probe.getresponse() as response:
                    if response.status != 200 or running() != port:
                        raise RuntimeError("项目存储未就绪")
        except Exception:
            launchctl("bootout", target, check=False)
            raise
    except Exception:
        if previous is not None:
            replace_file(path, plistlib.dumps(previous).decode())
            if loaded:
                launchctl("bootstrap", domain, str(path), check=False)
        else:
            path.unlink(missing_ok=True)
        if old:
            subprocess.run([sys.executable, "-I", "-B", script, "--start"])
        raise
    print(f"{path}\nhttp://{HOST}:{port}/")


def background_options():
    if sys.platform == "win32":
        return {"creationflags": subprocess.DETACHED_PROCESS | subprocess.CREATE_NEW_PROCESS_GROUP |
                subprocess.CREATE_NO_WINDOW}
    return {"start_new_session": True}


def start_background():
    proc = subprocess.Popen([sys.executable, "-IB", "-X", "utf8", str(ROOT / "reader_server.py")],
                            **background_options(), stdin=subprocess.DEVNULL,
                            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    deadline = time.monotonic() + 30
    while True:
        time.sleep(0.1)
        port = running()
        if port:
            return port
        if proc.poll() is not None:
            raise RuntimeError(f"后台进程已退出（退出码 {proc.returncode}），请直接运行 reader_server.py 查看原因。")
        if time.monotonic() >= deadline:
            # Stop only the worker we spawned. An older reader may own the port.
            proc.terminate()
            proc.wait(timeout=5)
            stage = "本机服务未响应" if connection_info() else "未取得连接信息"
            raise RuntimeError(f"后台服务启动超时（30 秒），{stage}。请直接运行 reader_server.py 查看原因。")


def main():
    # Windows pipes may otherwise use an ANSI code page for Chinese messages.
    if sys.platform == "win32":
        for stream in (sys.stdout, sys.stderr):
            if hasattr(stream, "reconfigure") and not stream.isatty():
                stream.reconfigure(encoding="utf-8")
    args = argparse.ArgumentParser(description=__doc__)
    modes = args.add_mutually_exclusive_group()
    for opt in ("start", "stop", "open", "install", "uninstall", "activated"):
        modes.add_argument("--" + opt, action="store_true")
    opts = args.parse_args()
    if opts.install or opts.uninstall:
        configure_agent(opts.install)
    elif opts.stop:
        running(stop=True)
    elif opts.start or opts.open:
        port = running() or start_background()
        print(f"阅读页 http://{HOST}:{port}/\n读书记录 {TARGET}")
        if opts.open:
            page = (ROOT / "index.html").as_uri()
            if not webbrowser.open(page):
                print(f"请在浏览器中打开 {page}")
    else:
        if opts.activated and sys.platform != "darwin":
            args.error("--activated 仅供 macOS LaunchAgent 使用，请改用 --start")
        serve(activated=opts.activated)


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError, RuntimeError, subprocess.SubprocessError) as error:
        sys.exit(f"精读服务启动失败 · {error}")
