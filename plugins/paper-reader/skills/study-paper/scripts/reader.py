# /// script
# requires-python = ">=3.9"
# dependencies = ["pymupdf>=1.24.3", "lxml>=4.9"]
# ///
"""Prepare a paper workspace, then build and smoke-test its offline reader."""
import argparse
import collections
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
import time
from urllib.parse import unquote, urlsplit

TEMPLATE = Path(__file__).resolve().parents[1] / "assets" / "reader"
LABEL = r"[a-zA-Z0-9]+(?:[.-][a-zA-Z0-9]+)*"
KEY = r"[a-z0-9]+(?:-[a-z0-9]+)*"
MISSING_DEPS = "缺少 PyMuPDF 或 lxml，请运行 python -m pip install pymupdf lxml，或使用 uv run reader.py。"


def load_fitz():
    try:
        import pymupdf as fitz
    except ImportError:
        sys.exit(MISSING_DEPS)
    return fitz


def load_html():
    try:
        from lxml import html
    except ImportError:
        sys.exit(MISSING_DEPS)
    return html


def require(test, message):
    if not test:
        raise ValueError(message)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def init(args):
    fitz = load_fitz()
    src, dest = args.pdf.resolve(), args.folder.resolve()
    require(not dest.exists(), f"目录已存在，未覆盖。续编请使用 build，另做一版请换目录。{dest}")
    data = src.read_bytes()
    with fitz.open(stream=data, filetype="pdf") as doc:
        require(doc.page_count and not doc.needs_pass, "需要可读取的 PDF")
        pages = doc.page_count
    sha = digest(data)
    identifier = args.id or "pdf-" + sha[:12]
    version = args.version or "pdf-" + sha[:10]
    require(all(re.fullmatch(LABEL, k) for k in (identifier, version)), "id 和 version 请用字母、数字、点或短横线")
    paper = dict(id=identifier, version=version, sha256=sha, bilingual=args.translation, field="", topic="", title="",
                 translation="", authors=[], journal="", doi="", arxiv="", sourceLabel="",
                 sourceUrl="", license="", scope="", equationNames={}, clips={}, references=[])
    if args.guide is not None:
        paper["guide"] = args.guide
    shutil.copytree(TEMPLATE, dest, ignore=shutil.ignore_patterns("__pycache__", "*.pyc", "print", "data"))
    (dest / "source.pdf").write_bytes(data)
    (dest / "paper.json").write_text(json.dumps(paper, ensure_ascii=False, indent=2)+"\n", encoding="utf-8")
    (dest / "body.txt").write_text("", encoding="utf-8")
    (dest / "examples.js").write_text("window.examples = {};\n", encoding="utf-8")
    (dest / "images").mkdir()
    (dest / "data").mkdir(mode=0o700)
    (dest / "data" / "论文笔记.md").touch(mode=0o600, exist_ok=False)
    print(f"{pages} 页 · SHA-256 {sha}\n{dest}\n填好 paper.json 和 body.txt 后运行 build。")


def validate(p, pages):
    bilingual = p.get("bilingual", True)
    require(isinstance(bilingual, bool) and ("guide" not in p or isinstance(p["guide"], bool)),
            "bilingual 和 guide 应为布尔值")
    for name in ("topic", "title"):
        require(isinstance(p.get(name), str) and p[name].strip(), f"缺少 {name}")
    if bilingual:
        require(isinstance(p.get("translation"), str) and p["translation"].strip(), "缺少 translation")
    else:
        require(not p.get("translation"), "原文版无需填写中文标题 translation")
    require(isinstance(p["authors"], list) and p["authors"] and all(isinstance(a,str) and a.strip() for a in p["authors"]), "authors 应为非空作者数组")
    require(all(re.fullmatch(LABEL,p[k]) for k in ("id","version")), "id 或 version 无效")
    if p.get("sourceUrl"):
        require(re.match(r"https?://[^\s]+$",p["sourceUrl"]), "sourceUrl 应为完整的网页地址")
    if p.get("doi"):
        require(p["doi"].startswith("10."), "doi 请填 10. 开头的编号")
    for k,v in p.get("extras",{}).items():
        require(re.fullmatch("[a-z]+",k) and len(v)==2 and re.match(r"https?://[^\s]+$",v[0]), f"无效的附加链接 {k}")
    refs = p.get("references",[])
    for i,ref in enumerate(refs,1):
        require(isinstance(ref,dict) and ref.get("text") and 1<=int(ref["page"])<=pages, f"检查参考文献 [{i}] 的 text 与 page")
        require(bilingual or not ref.get("zh"), f"原文版无需填写参考文献 [{i}] 的 zh")
    require(p["body"], "body.txt 为空")
    count, ids, images = collections.Counter(), set(), set()
    has_content = False

    def unique(id_):
        require(id_ not in ids, f"重复编号或锚点 {id_}")
        ids.add(id_)

    def paragraph(lines, key):
        require(lines and not re.match(r"^[=~*]|^\? |^@references$",lines[0]), f"{key} 缺少图表原文说明")
        if bilingual:
            require(len(lines)>=2 and not re.match(r"^[=~*]|^\? |^@references$",lines[1]), f"{key} 缺少紧随原文的译文")
        size = 2 if bilingual else 1
        for text in lines[:size]:
            require(text.strip() and text.count("$")%2==0, f"{key} 空行或 $ 未配对")
        del lines[:size]
        count["pairs"]+=1
        count["translations"]+=int(bilingual)

    for block in re.split(r"\n\s*\n",p["body"]):
        head,*lines=block.splitlines()
        if head.startswith("# "):
            parts=head[2:].split(" | ")
            lengths = (3,4) if bilingual else (2,3)
            require(not lines and len(parts) in lengths and all(parts) and re.fullmatch(KEY,parts[0]), f"章节格式有误，检查空行和分隔符 {head}")
            require(not count["sections"] or has_content, f"{head} 前一节为空")
            unique("sec-"+parts[0])
            count["sections"]+=1
            has_content=False
            continue
        m=re.fullmatch(r":(\d+)(?:–(\d+))? ("+KEY+r")",head)
        require(m and count["sections"] and lines, f"请检查页码、段落标识和空行 {head[:85]}")
        first,last,key=m.groups()
        require(1<=int(first)<=int(last or first)<=pages, f"{head} PDF 页码超出范围")
        require(not re.search(r"-(?:p|eq)\d+$",key), f"{key} 的尾缀留给自动锚点，请改名")
        unique("part-"+key)
        has_content=True
        count["units"]+=1
        if lines==["@references"]:
            count["bibliographies"]+=1
            continue
        require(not lines[0].startswith("? "), f"{key} 缺正文")
        while lines:
            line=lines[0]
            if line.startswith("? "):
                require(p.get("guide") is not False, f"{key} 含讲解，但本篇已选择不制作讲解")
                require(line[2:].strip() and len(lines)>1 and all(s.count("$")%2==0 for s in lines),f"{key} 讲解不完整或 $ 未配对")
                count["notes"]+=1
                break
            if line[0] in "=*~":
                mark=re.fullmatch(r"([=*~])("+LABEL+r") (.+)",lines.pop(0))
                require(mark,f"{key} 公式或图表标记无效 {line[:60]}")
                kind,num,text=mark.groups()
                if kind=="=":
                    require("$" not in text,f"{key} 独立公式无需 $")
                    if num!="0":
                        unique("eq-"+num)
                    count["equations"]+=1
                    continue
                name=("fig-" if kind=="*" else "table-")+num
                unique(name)
                images.add(name)
                count["figures"]+=1
            paragraph(lines,key)
    require(has_content,"末节为空")
    require(not p.get("guide") or count["notes"], "本篇已选择 AI 逐段讲解，但源稿中没有讲解")
    require(count["bibliographies"]==int(bool(refs)), "references 非空时应有且仅有一个单独的 @references 单元")
    require(set(p.get("clips",{}))<=images, "clips 中有未在正文使用的图表")
    return count,images


def upgrade(folder):
    """Refresh only template-owned files. Keep old content and all print outputs."""
    root = folder.resolve()
    require(root != TEMPLATE and all((root / name).is_file() for name in
            ("paper.json", "source.pdf", "body.txt", "examples.js", "index.html", "reader_server.py")),
            "请选择由 reader.py 创建的精读页目录")
    meta = json.loads((root / "paper.json").read_text(encoding="utf-8"))
    require(all(re.fullmatch(LABEL, meta[key]) for key in ("id", "version")), "论文身份无效")
    paths = [Path("index.html"), Path("reader_server.py")]
    for source in sorted((TEMPLATE / "assets").rglob("*")):
        rel = source.relative_to(TEMPLATE)
        if rel.parts[:2] == ("assets", "print") or "__pycache__" in rel.parts:
            continue
        if source.is_file():
            paths.append(rel)
    # Validate every destination before the first write, including junctions.
    for rel in paths:
        src, dst = TEMPLATE / rel, root / rel
        require(src.resolve() == src and dst.resolve() == dst and not dst.is_symlink()
                and (not dst.exists() or dst.is_file()), f"无法安全更新 {rel}")
        require(all(not parent.exists() or parent.is_dir() for parent in dst.parents),
                f"模板目录被文件占用 {rel}")
    with tempfile.TemporaryDirectory(dir=root) as tmp:
        stage = Path(tmp)
        for rel in paths:
            (stage / rel).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(TEMPLATE / rel, stage / rel)
        for rel in paths:
            (root / rel).parent.mkdir(parents=True, exist_ok=True)
            (stage / rel).replace(root / rel)
    print("模板已更新，正文、笔记和打印版均已保留。请重启本篇服务，按需运行 build 重新生成。")


def browser():
    override = os.environ.get("READER_CHROME")
    if override:
        return override
    names = ["google-chrome", "google-chrome-stable", "chromium", "chromium-browser", "microsoft-edge"]
    candidates = []
    if sys.platform == "darwin":
        for base in (Path("/Applications"), Path.home() / "Applications"):
            for name in ("Google Chrome", "Chromium", "Microsoft Edge"):
                candidates.append(base / (name + ".app") / "Contents/MacOS" / name)
    elif sys.platform == "win32":
        names = ["chrome.exe", "msedge.exe", "chromium.exe"]
        for key in ("ProgramFiles", "ProgramFiles(x86)", "LocalAppData"):
            if os.environ.get(key):
                base = Path(os.environ[key])
                candidates.extend((base / "Google/Chrome/Application/chrome.exe",
                                   base / "Microsoft/Edge/Application/msedge.exe"))
    for candidate in candidates:
        if candidate.is_file():
            return str(candidate)
    for name in names:
        found = shutil.which(name)
        if found:
            return found
    return None


@contextmanager
def browser_profile():
    path = tempfile.mkdtemp(prefix="reader-chrome-")
    try:
        yield path
    finally:
        # Some Windows helpers finish closing handles after the parent exits.
        for attempt in range(6):
            try:
                shutil.rmtree(path)
                break
            except FileNotFoundError:
                break
            except OSError:
                if attempt == 5:
                    print("浏览器临时配置仍在使用，可稍后删除", path, file=sys.stderr)
                else:
                    time.sleep(0.1 * (attempt + 1))


def chrome(stage, option, printing=False):
    exe=browser()
    require(exe,"生成打印版 PDF 需要 Chrome、Chromium 或 Edge")
    # On macOS a Chrome helper can outlive the browser and keep capture pipes
    # open. Read the completed output from temporary files after the browser exits.
    with browser_profile() as profile, tempfile.TemporaryFile() as out, tempfile.TemporaryFile() as err:
        url=(stage/"index.html").as_uri()+("?print" if printing else "")
        result = subprocess.run([exe,"--headless","--no-first-run","--user-data-dir="+profile,
              "--disable-background-networking","--disable-extensions","--virtual-time-budget=2200",
              "--no-pdf-header-footer",option,url],stdout=out,stderr=err,timeout=90)
        out.seek(0)
        err.seek(0)
        result.stdout, result.stderr = out.read(), err.read()
        # macOS Chrome can time out during teardown after flushing the DOM or PDF.
        # Never accept truncated output or skip the caller's content checks.
        if result.returncode == 2 and b"Teardown watchdog expired" in result.stderr:
            complete = option == "--dump-dom" and result.stdout.rstrip().endswith(b"</html>")
            if option.startswith("--print-to-pdf="):
                output = Path(option.split("=",1)[1])
                if output.is_file() and output.stat().st_size >= 32:
                    with output.open("rb") as pdf:
                        pdf.seek(-32, os.SEEK_END)
                        complete = pdf.read().rstrip().endswith(b"%%EOF")
            if complete:
                print("Chrome 在写完输出后退出超时，继续核验文件内容。")
                return result.stdout
        result.check_returncode()
        return result.stdout


def export_pdf(stage, doc=None):
    """Render the selected edition without opening the note store."""
    fitz = load_fitz()
    if doc is None:
        html = load_html()
        doc=html.fromstring(chrome(stage,"--dump-dom",printing=True).decode("utf-8"))
    names=doc.xpath('//*[@id="export-pdf"]/@download')
    require(len(names)==1,"本篇未启用打印版 PDF 模板")
    name=names[0]
    edition="原文打印版" if doc.xpath('//*[@id="export-pdf"][@data-original]') else "中英对照"
    require(Path(name).name==name and name.endswith(f"-{edition}.pdf"),"打印版 PDF 文件名无效")
    folder=stage/"assets"/"print"
    require(folder.resolve()==folder,"不能通过符号链接写入打印版目录")
    folder.mkdir(exist_ok=True)
    # The full web article is checked separately. The default PDF omits appendices.
    figures=len(doc.xpath("//article/section[not(@data-appendix)]//figure"))
    with tempfile.TemporaryDirectory(dir=folder) as tmp:
        output=Path(tmp)/"parallel.pdf"
        chrome(stage,"--print-to-pdf="+str(output),printing=True)
        require(output.is_file(),"Chrome 未写入打印版 PDF")
        with output.open("rb") as raw:
            require(raw.read(5) == b"%PDF-" and raw.seek(0, os.SEEK_END) >= 32, "打印版 PDF 不完整")
            raw.seek(-32, os.SEEK_END)
            require(raw.read().rstrip().endswith(b"%%EOF"), "打印版 PDF 尾部不完整")
        with fitz.open(output) as pdf:
            require(not pdf.is_repaired, "打印版 PDF 结构受损")
            require(len(pdf)>0 and edition in pdf[0].get_text(),f"打印版 PDF 缺少{edition}页眉")
            require(all(abs(p.rect.width-595)<2 and abs(p.rect.height-842)<2 for p in pdf),"打印版纸张应为 A4")
            require(sum(len(p.get_image_info()) for p in pdf)>=figures,"打印版缺少原图或表格")
            print(edition,"PDF",len(pdf),"页",name)
        output.replace(folder/name)
    return (folder/name).relative_to(stage)


def render_check(stage, expected):
    if not browser():
        print("未找到 Chrome、Chromium 或 Edge。已做结构检查，导出按钮将使用浏览器打印窗口。")
        return
    html = load_html()
    doc=html.fromstring(chrome(stage,"--dump-dom").decode("utf-8"))
    require(not doc.get("data-render-error"), f"浏览器渲染出错 · {doc.get('data-render-error')}")
    require(doc.get("data-ready")=="true","浏览器未完成渲染，请检查 KaTeX、examples.js 和浏览器控制台。")
    ids=doc.xpath("//@id")
    require(len(ids)==len(set(ids)), "网页中有重复 id")
    missing={k[1:] for k in doc.xpath('//a[starts-with(@href,"#")]/@href')} - set(ids)
    require(not missing, f"网页内部链接失效 {missing}")
    for ref in doc.xpath('//@src | //link/@href'):
        # Cache versions in asset URLs are not part of the on-disk filename.
        url = urlsplit(ref)
        path = Path(unquote(url.path))
        require(not url.scheme and not url.netloc and not path.is_absolute() and
                (stage/path).resolve().is_relative_to(stage.resolve()) and (stage/path).is_file(),
                f"离线资源缺失 {ref}")
    require(not doc.xpath('//*[@class="katex-error"] | //article//details[@open]'),"公式渲染失败或讲解默认展开")
    for kind,xpath in dict(sections="//article/section",units='//article//div[@class="unit"]',
            pairs='//article//p[@class="en"]',notes='//article//details[contains(@class,"note")]',
            equations='//article//div[contains(concat(" ",normalize-space(@class)," ")," display ")]',
            figures="//article//figure").items():
        n=len(doc.xpath(xpath))
        require(n==expected[kind], f"{kind} 预期 {expected[kind]}，实际 {n}")
    require(len(doc.xpath('//article//p[@class="zh"]'))==expected["translations"],"译文段落数不一致")
    print("Chrome 离线渲染、锚点、资源和段落计数通过。")
    if doc.xpath('//*[@id="export-pdf"]'):
        return export_pdf(stage,doc)


def build(folder):
    fitz = load_fitz()
    d=folder.resolve()
    for directory in (d/"assets", d/"images", d/"assets"/"print"):
        require(directory.resolve()==directory, "构建目录不能是符号链接")
    p=json.loads((d/"paper.json").read_text(encoding="utf-8"))
    p["body"]=(d/"body.txt").read_text(encoding="utf-8").strip()
    docfile=d/"source.pdf"
    require(digest(docfile.read_bytes())==p["sha256"],"底本已变化，请为新版本另建目录")
    target=d/"content.js"
    prefix="window.paper = "
    previous={}
    if target.exists():
        raw=target.read_text(encoding="utf-8")
        require(raw.startswith(prefix),"已有 content.js 不属于本生成器")
        previous=json.loads(raw[len(prefix):].strip().removesuffix(";"))
        require(all(previous[k]==p[k] for k in ("id","version","sha256")),"不能更换现有页面的论文身份，请另建目录")
    with fitz.open(docfile) as doc, tempfile.TemporaryDirectory(dir=d) as tmp:
        expected,images=validate(p,len(doc))
        stage=Path(tmp)
        for name in ("index.html","examples.js"):
            shutil.copyfile(d/name,stage/name)
        shutil.copytree(d/"assets",stage/"assets",ignore=shutil.ignore_patterns("print"))
        (stage/"images").mkdir()
        p["generated"]={}
        for name in sorted(images):
            path=Path("images")/(name+".png")
            clip=p.get("clips",{}).get(name)
            if clip:
                page,*coords=clip
                require(isinstance(page,int) and 1<=page<=len(doc) and len(coords)==4, f"{name} 裁切参数错误")
                box=fitz.Rect(coords)
                require(not box.is_empty and doc[page-1].rect.contains(box),f"{name} 裁切范围越界")
                if (d/path).exists():
                    require(digest((d/path).read_bytes())==previous.get("generated",{}).get(name),f"{path} 可能是手工原图，已保留。请核对 clips。")
                scale=min(5,3200/max(box.width,box.height))
                doc[page-1].get_pixmap(matrix=fitz.Matrix(scale,scale),clip=box,alpha=False).save(stage/path)
                p["generated"][name]=digest((stage/path).read_bytes())
            else:
                require((d/path).is_file(),f"缺少 {path} 或相应裁图坐标")
                fitz.Pixmap(str(d/path))
                shutil.copyfile(d/path,stage/path)
        if not browser():
            p["nativePrint"]=True
        (stage/"content.js").write_text(prefix+json.dumps(p,ensure_ascii=False,indent=2)+";\n",encoding="utf-8")
        printable=render_check(stage,expected)
        if printable:
            folder=(d/printable).parent
            require(folder.resolve()==folder,"打印版目录不能是符号链接")
            folder.mkdir(exist_ok=True)
            (stage/printable).replace(d/printable)
        for name in p["generated"]:
            path=Path("images")/(name+".png")
            (stage/path).replace(d/path)
        (stage/"content.js").replace(target)
    print(dict(expected), "references",len(p.get("references",[])))
    print(d/"index.html")


def main():
    # Windows pipes may otherwise use an ANSI code page for Chinese messages.
    if sys.platform == "win32":
        for stream in (sys.stdout, sys.stderr):
            if hasattr(stream, "reconfigure") and not stream.isatty():
                stream.reconfigure(encoding="utf-8")
    parser=argparse.ArgumentParser(description=__doc__)
    sub=parser.add_subparsers(dest="cmd",required=True)
    create=sub.add_parser("init",help="复制本地 PDF 和离线阅读器到新目录")
    create.add_argument("pdf",type=Path)
    create.add_argument("folder",type=Path)
    create.add_argument("--id")
    create.add_argument("--version")
    create.add_argument("--translation", action=argparse.BooleanOptionalAction, default=True,
                        help="制作中英对照版，或用 --no-translation 只排原文")
    create.add_argument("--guide", action=argparse.BooleanOptionalAction,
                        help="需要 AI 逐段讲解，或用 --no-guide 省略讲解")
    sub.add_parser("build",help="检查源稿，生成可直接打开的页面").add_argument("folder",type=Path)
    sub.add_parser("upgrade",help="更新已有精读页的模板并保留稿件和数据").add_argument("folder",type=Path)
    sub.add_parser("print",help="仅重建现有页面的打印版 PDF").add_argument("folder",type=Path)
    args=parser.parse_args()
    if args.cmd=="init":
        init(args)
    elif args.cmd=="upgrade":
        upgrade(args.folder)
    elif args.cmd=="print":
        d=args.folder.resolve()
        print(d/export_pdf(d))
    else:
        build(args.folder)


if __name__=="__main__":
    try:
        main()
    except (ValueError,KeyError,TypeError,OSError,RuntimeError,subprocess.SubprocessError) as error:
        raise SystemExit(f"精读页生成失败 · {error}")
