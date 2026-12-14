#!/usr/bin/env bash
# Deterministic pipeline: model -> figures -> docx (two-pass contents) -> pdf.
# Needs python3 (numpy, scipy, matplotlib), node with the "docx" package, LibreOffice, poppler-utils.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p build fig fonts
for w in Regular Medium SemiBold Bold Italic; do
  [ -f fonts/Poppins-$w.ttf ] || curl -sSfL -o fonts/Poppins-$w.ttf "https://raw.githubusercontent.com/google/fonts/main/ofl/poppins/Poppins-$w.ttf"
done
for w in Regular Italic Bold BoldItalic; do
  [ -f fonts/Lora-$w.ttf ] || curl -sSfL -o fonts/Lora-$w.ttf "https://raw.githubusercontent.com/cyrealtype/Lora-Cyrillic/main/fonts/ttf/Lora-$w.ttf"
done
mkdir -p ~/.fonts && cp -n fonts/*.ttf ~/.fonts/ 2>/dev/null || true
to_pdf() { (cd build && timeout 300 soffice --headless --convert-to pdf "$1" >/dev/null 2>&1); }
python3 ibpl_model.py --selftest
python3 finish_docx.py --selftest
python3 ibpl_model.py --out build/model.json > build/model_summary.txt
python3 ibpl_figures.py --model build/model.json --out fig 2>&1 | grep -iv findfont || true
rm -f build/toc_pages.json
node build_doc.js build/model.json fig build/pass1.docx
python3 finish_docx.py fix build/pass1.docx build/pass1f.docx
to_pdf pass1f.docx
python3 finish_docx.py toc build/pass1f.pdf build/toc_titles.json build/toc_pages.json
node build_doc.js build/model.json fig build/pass2.docx build/toc_pages.json
python3 finish_docx.py fix build/pass2.docx build/final.docx
to_pdf final.docx
python3 finish_docx.py toc build/final.pdf build/toc_titles.json build/toc_check.json
cmp build/toc_pages.json build/toc_check.json && echo "contents page numbers verified"
