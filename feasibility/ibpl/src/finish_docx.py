"""Post-process the generated .docx and extract contents page numbers.

fix:  merge embedded font variants (Name__B/__I/__BI) into their base family,
      enable embedTrueTypeFonts, drop ZIP folder entries.
toc:  read the rendered PDF and map each heading title to its page number.

Usage:
    python finish_docx.py fix in.docx out.docx
    python finish_docx.py toc doc.pdf toc_titles.json toc_pages.json
    python finish_docx.py --selftest
"""
from __future__ import annotations

import json
import re
import subprocess
import sys
import zipfile
from typing import Dict, List

VARIANT_TAG = {"B": "embedBold", "I": "embedItalic", "BI": "embedBoldItalic"}
ORDER = ["embedRegular", "embedBold", "embedItalic", "embedBoldItalic"]


def merge_fonts(xml: str) -> str:
    """Move w:embedRegular of 'X__V' fonts into font 'X' as the matching variant."""
    font_re = re.compile(r'<w:font w:name="([^"]+)">(.*?)</w:font>', re.S)
    fonts = {m.group(1): m.group(2) for m in font_re.finditer(xml)}
    if not fonts:
        raise ValueError("fontTable.xml has no w:font elements")
    emb_re = re.compile(r'<w:embedRegular (r:id="[^"]+" w:fontKey="[^"]+")/>')
    extra: Dict[str, Dict[str, str]] = {}
    for name, body in fonts.items():
        if "__" in name:
            base, var = name.split("__", 1)
            if var not in VARIANT_TAG or base not in fonts:
                raise ValueError(f"unexpected font variant {name}")
            m = emb_re.search(body)
            if not m:
                raise ValueError(f"variant {name} has no embedded data")
            extra.setdefault(base, {})[VARIANT_TAG[var]] = m.group(1)

    def rebuild(m: re.Match) -> str:
        name, body = m.group(1), m.group(2)
        if "__" in name:
            return ""
        if name in extra:
            m2 = emb_re.search(body)
            parts = {"embedRegular": m2.group(1)} if m2 else {}
            parts.update(extra[name])
            body = emb_re.sub("", body)
            body += "".join(f"<w:{t} {parts[t]}/>" for t in ORDER if t in parts)
        return f'<w:font w:name="{name}">{body}</w:font>'

    return font_re.sub(rebuild, xml)


def fix(src: str, dst: str) -> None:
    zin = zipfile.ZipFile(src)
    zout = zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED)
    for item in zin.infolist():
        if item.filename.endswith("/"):
            continue
        data = zin.read(item.filename)
        if item.filename == "word/fontTable.xml":
            xml = merge_fonts(data.decode("utf-8"))
            # schema (ST_Guid) requires upper-case hex; key bytes are unchanged
            xml = re.sub(r'w:fontKey="(\{[0-9a-fA-F-]+\})"', lambda m: f'w:fontKey="{m.group(1).upper()}"', xml)
            data = xml.encode("utf-8")
        elif item.filename == "word/settings.xml":
            s = data.decode("utf-8")
            if "embedTrueTypeFonts" not in s:
                anchor = "<w:displayBackgroundShape/>"
                if anchor not in s:
                    raise ValueError("settings.xml anchor missing")
                s = s.replace(anchor, anchor + "<w:embedTrueTypeFonts/>", 1)
            data = s.encode("utf-8")
        zout.writestr(item, data)
    zout.close()


def norm(s: str) -> str:
    return re.sub(r"\s+", " ", s.replace("’", "'").replace("–", "-")).strip().lower()


def toc(pdf: str, titles_json: str, out_json: str) -> None:
    """Find the first page after the contents page whose text starts a line with each title."""
    titles: List[str] = json.load(open(titles_json, encoding="utf-8"))
    n = int(re.search(r"Pages:\s+(\d+)", subprocess.run(["pdfinfo", pdf], capture_output=True, text=True).stdout).group(1))
    pages = [subprocess.run(["pdftotext", "-layout", "-f", str(i), "-l", str(i), pdf, "-"], capture_output=True, text=True).stdout
             for i in range(1, n + 1)]
    contents_page = next(i for i, t in enumerate(pages) if "Contents" in t[:400])
    result: Dict[str, int] = {}
    start = contents_page + 1
    for t in titles:
        key = norm(t)
        found = None
        for i in range(start, n):
            lines = [norm(l) for l in pages[i].splitlines()]
            if any(l.startswith(key) or l == key for l in lines):
                found = i
                break
        if found is None:
            raise ValueError(f"heading not found in PDF: {t}")
        result[t] = found + 1
        start = found  # headings appear in order
    json.dump(result, open(out_json, "w", encoding="utf-8"), indent=1)
    print(f"mapped {len(result)} headings; contents on page {contents_page + 1}; {n} pages")


def selftest() -> None:
    xml = ('<w:fonts><w:font w:name="Lora"><w:sig/><w:embedRegular r:id="rId1" w:fontKey="{a}"/></w:font>'
           '<w:font w:name="Lora__B"><w:sig/><w:embedRegular r:id="rId2" w:fontKey="{b}"/></w:font></w:fonts>')
    out = merge_fonts(xml)
    assert "Lora__B" not in out
    assert '<w:embedRegular r:id="rId1" w:fontKey="{a}"/><w:embedBold r:id="rId2" w:fontKey="{b}"/>' in out, out
    try:
        merge_fonts("<w:fonts></w:fonts>")
    except ValueError:
        pass
    else:
        raise AssertionError("empty font table not rejected")
    assert norm("Market  assessment") == "market assessment"
    print("selftest OK")


if __name__ == "__main__":
    if sys.argv[1:2] == ["--selftest"]:
        selftest()
    elif sys.argv[1:2] == ["fix"]:
        fix(sys.argv[2], sys.argv[3])
    elif sys.argv[1:2] == ["toc"]:
        toc(sys.argv[2], sys.argv[3], sys.argv[4])
    else:
        print(__doc__)
        sys.exit(2)
