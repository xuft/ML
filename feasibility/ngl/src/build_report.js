// Build the China lithography and Lace Lithography briefing (.docx) in Claude brand style.
// Usage: node build_report.js <calc.json> <figdir> <out.docx> [toc_pages.json]
"use strict";
const fs = require("fs");
const path = require("path");
const d = require("docx");
const {
  Document, Packer, Paragraph, TextRun, ImageRun, Table, TableRow, TableCell, WidthType, ShadingType,
  BorderStyle, AlignmentType, HeadingLevel, Header, Footer, PageNumber, TabStopType,
  LevelFormat, HorizontalPositionRelativeFrom, VerticalPositionRelativeFrom, TextWrappingType,
  VerticalAlign, TableLayoutType, LeaderType, SectionType,
} = d;

const [, , CALC, FIGDIR, OUT, TOCJSON] = process.argv;
if (!CALC || !FIGDIR || !OUT) { console.error("usage: node build_report.js calc.json figdir out.docx [toc.json]"); process.exit(2); }
const K = JSON.parse(fs.readFileSync(CALC, "utf8"));
for (const key of ["he_beam", "shot_noise", "he_req_100wph_20nm", "blur_nm", "euv_wph_est", "arfi_hp_limit_nm"]) {
  if (K[key] === undefined) throw new Error(`calc.json malformed: missing ${key}`);
}
const TOC = TOCJSON && fs.existsSync(TOCJSON) ? JSON.parse(fs.readFileSync(TOCJSON, "utf8")) : {};

// ---------- tokens ----------
const INK = "141413", INK2 = "5E5D59", MID = "B0AEA5", LGRAY = "E8E6DC", CREAM = "FAF9F5", ORANGE = "D97757";
const TAG = "8C8A82";
const H = "Poppins", HSB = "Poppins SemiBold", HMD = "Poppins Medium", B = "Lora";
const PAGE_W = 11906, PAGE_H = 16838, MARGIN_LR = 1134, CONTENT_W = PAGE_W - 2 * MARGIN_LR; // 9638
const DATE = "14 December 2026";

// ---------- number helpers ----------
const sci = (x, dp = 1) => { const e = Math.floor(Math.log10(Math.abs(x))); const m = x / 10 ** e; return `${m.toFixed(dp)} × 10^{${e < 0 ? "−" + (-e) : e}}`; };
const f0 = (x) => Math.round(x).toLocaleString("en-AU");
const fx = (x, dp) => x.toFixed(dp);
const B300 = K.he_beam["300"], B77 = K.he_beam["77"];
const REQ20 = K.he_req_100wph_20nm, ION = K.ion_100nA_per_s;
const RATIO = Math.round(K.ratio_req_to_100nA / 1000) * 1000;
const EST = "[estimate, App. A]";

// ---------- inline markup → runs ----------
// **bold**, *italic*, ^{sup}, _{sub}, [published…]/[typical range…]/[estimate…] tags
function runs(text, o = {}) {
  // keep numbers with their units on one line
  text = text.replace(/(\d) (%|keV|eV|meV|nm|nA|mm|µm|cm|µC|mJ|kW|W\b|wph|M\b|B\b|bn\b|h\b|kg\b|K\b|m\/s|years?\b|units?\b|times\b)/g, "$1\u00A0$2")
    .replace(/([≥≤<>~≈]) (\d)/g, "$1\u00A0$2").replace(/(\d) × 10/g, "$1\u00A0×\u00A010");
  text = text.replace(/He\*/g, "He\u0007"); // keep the He* asterisk out of the italic markup
  const font = o.font || B, size = o.size || 21, color = o.color || INK;
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|\^\{[^}]+\}|_\{[^}]+\}|\[(?:published|typical range|estimate)[^\]]*\])/g;
  const out = []; let last = 0, m;
  const mk = (t, extra = {}) => new TextRun({ text: t.replace(/\u0007/g, "*"), font, size, color, bold: o.bold, italics: o.italics, ...extra });
  while ((m = re.exec(text)) !== null) {
    if (m.index > last) out.push(mk(text.slice(last, m.index)));
    const tok = m[0];
    if (tok.startsWith("**")) out.push(mk(tok.slice(2, -2), { bold: true, font: o.boldFont || font }));
    else if (tok.startsWith("*")) out.push(mk(tok.slice(1, -1), { italics: true }));
    else if (tok.startsWith("^{")) out.push(mk(tok.slice(2, -1), { superScript: true }));
    else if (tok.startsWith("_{")) out.push(mk(tok.slice(2, -1), { subScript: true }));
    else out.push(new TextRun({ text: tok, font: H, size: Math.max(12, size - 6), color: o.tagColor || TAG }));
    last = m.index + tok.length;
  }
  if (last < text.length) out.push(mk(text.slice(last)));
  return out;
}

// ---------- block helpers ----------
const P = (text, o = {}) => new Paragraph({
  children: runs(text, o), alignment: o.align || AlignmentType.LEFT,
  spacing: { after: o.after ?? 140, before: o.before ?? 0, line: o.line ?? 288, lineRule: "auto" }, keepNext: o.keepNext, indent: o.indent,
});
const LEAD = (text) => P(text, { font: B, size: 24, color: INK, after: 200, line: 300 });
let h1count = 0, figcount = 0, tabcount = 0;
const tocEntries = [];
function H1(title) {
  h1count += 1;
  const num = String(h1count).padStart(2, "0");
  tocEntries.push({ level: 1, num, title });
  return [
    new Paragraph({ pageBreakBefore: true, children: [new TextRun({ text: `SECTION ${num}`, font: HMD, size: 16, color: ORANGE, characterSpacing: 40 })], spacing: { after: 60 } }),
    new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: title, font: HSB, size: 40, color: INK })],
      spacing: { after: 280 }, border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: ORANGE, space: 10 } } }),
  ];
}
function H1A(label, title) { // appendix
  inAppendix = true;
  tocEntries.push({ level: 1, num: label, title });
  return [
    new Paragraph({ pageBreakBefore: true, children: [new TextRun({ text: label.toUpperCase(), font: HMD, size: 16, color: ORANGE, characterSpacing: 40 })], spacing: { after: 60 } }),
    new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: title, font: HSB, size: 40, color: INK })],
      spacing: { after: 280 }, border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: ORANGE, space: 10 } } }),
  ];
}
let inAppendix = false;
function H2(title) {
  if (!inAppendix) tocEntries.push({ level: 2, title });
  return new Paragraph({ heading: HeadingLevel.HEADING_2, children: [new TextRun({ text: title, font: HSB, size: 26, color: INK })],
    spacing: { before: 300, after: 120 }, keepNext: true });
}
const H3 = (title) => new Paragraph({ heading: HeadingLevel.HEADING_3, children: [new TextRun({ text: title, font: HSB, size: 19, color: ORANGE })],
  spacing: { before: 200, after: 80 }, keepNext: true });
const bullets = (items, o = {}) => items.map((t) => new Paragraph({ children: runs(t, o), numbering: { reference: "dots", level: 0 }, spacing: { after: 80, line: 280, lineRule: "auto" } }));
const numbered = (items, ref = "nums") => items.map((t) => new Paragraph({ children: runs(t), numbering: { reference: ref, level: 0 }, spacing: { after: 100, line: 280, lineRule: "auto" } }));

const noB = { style: BorderStyle.NONE, size: 0, color: "FFFFFF" };
const hair = { style: BorderStyle.SINGLE, size: 4, color: LGRAY };
function cell(content, w, o = {}) {
  const paras = (Array.isArray(content) ? content : [content]).map((t) => typeof t === "string"
    ? new Paragraph({ children: runs(t, { font: o.font || H, size: o.size || 15, color: o.color || INK, bold: o.bold, boldFont: H }),
      alignment: o.align || AlignmentType.LEFT, keepNext: o.keepNext, spacing: { after: 30, line: 252, lineRule: "auto" } })
    : t);
  return new TableCell({
    children: paras, width: { size: w, type: WidthType.DXA }, verticalAlign: o.valign || VerticalAlign.TOP,
    shading: o.fill ? { type: ShadingType.CLEAR, color: "auto", fill: o.fill } : undefined,
    margins: { top: o.mt ?? 70, bottom: o.mb ?? 70, left: o.ml ?? 100, right: o.mr ?? 100 },
    borders: o.borders || { top: hair, bottom: hair, left: noB, right: noB }, columnSpan: o.span,
  });
}
function table(cols, header, rows, o = {}) {
  const total = cols.reduce((a, b) => a + b, 0);
  const trs = [];
  if (header) trs.push(new TableRow({ tableHeader: true, children: header.map((h, i) => cell(h, cols[i], {
    fill: INK, color: CREAM, size: o.hsize || 14, font: HSB, keepNext: o.keep, borders: { top: noB, bottom: noB, left: noB, right: noB },
    align: (o.align && o.align[i]) || AlignmentType.LEFT })) }));
  rows.forEach((r, ri) => {
    const fills = o.rowFill ? o.rowFill(r, ri) : null;
    trs.push(new TableRow({ cantSplit: true, children: r.map((c, i) => cell(c, cols[i], { keepNext: o.keep && ri < rows.length - 1,
      size: o.size || 15, fill: (fills && fills[i]) || (o.zebra !== false && ri % 2 === 1 ? CREAM : undefined),
      font: (o.firstColBold && i === 0) ? HMD : H, align: (o.align && o.align[i]) || AlignmentType.LEFT,
      color: (fills && fills[i] === ORANGE) ? "FFFFFF" : INK })) }));
  });
  return new Table({ width: { size: total, type: WidthType.DXA }, columnWidths: cols, layout: TableLayoutType.FIXED, rows: trs });
}
function caption(kind, text) {
  let n;
  if (kind === "Figure") { figcount += 1; n = figcount; } else { tabcount += 1; n = tabcount; }
  return new Paragraph({ children: [new TextRun({ text: `${kind} ${n}  `, font: HSB, size: 15, color: ORANGE }), ...runs(text, { font: H, size: 15, color: INK2 })],
    spacing: { before: kind === "Table" ? 160 : 60, after: kind === "Table" ? 80 : 240 }, keepNext: kind === "Table" });
}
function pngSize(buf) { return { w: buf.readUInt32BE(16), h: buf.readUInt32BE(20) }; }
function figure(file, text, widthIn = 6.6) {
  const buf = fs.readFileSync(path.join(FIGDIR, file));
  const { w, h } = pngSize(buf);
  const wpx = Math.round(widthIn * 96), hpx = Math.round(wpx * h / w);
  return [new Paragraph({ children: [new ImageRun({ type: "png", data: buf, transformation: { width: wpx, height: hpx },
    altText: { title: text.slice(0, 60), description: text, name: file } })], spacing: { before: 120, after: 40 }, keepNext: true }),
  caption("Figure", text)];
}
function callout(title, lines, o = {}) {
  const accent = o.accent || ORANGE;
  const kids = [new Paragraph({ children: [new TextRun({ text: title, font: HSB, size: 18, color: accent === ORANGE ? ORANGE : INK, characterSpacing: 10 })], spacing: { after: 80 } })];
  lines.forEach((t) => kids.push(new Paragraph({ children: runs(t, { font: o.font || B, size: o.size || 20 }), spacing: { after: 80, line: 276, lineRule: "auto" } })));
  return new Table({ width: { size: CONTENT_W, type: WidthType.DXA }, columnWidths: [CONTENT_W], layout: TableLayoutType.FIXED,
    rows: [new TableRow({ cantSplit: true, children: [new TableCell({ children: kids, width: { size: CONTENT_W, type: WidthType.DXA },
      shading: { type: ShadingType.CLEAR, color: "auto", fill: CREAM }, margins: { top: 160, bottom: 120, left: 240, right: 240 },
      borders: { left: { style: BorderStyle.SINGLE, size: 24, color: accent }, top: noB, bottom: noB, right: noB } })] })] });
}
const spacer = (after = 120) => new Paragraph({ children: [], spacing: { after } });
function kpis(items) {
  const w = Math.floor(CONTENT_W / items.length);
  const cols = items.map(() => w); cols[cols.length - 1] = CONTENT_W - w * (items.length - 1);
  return new Table({ width: { size: CONTENT_W, type: WidthType.DXA }, columnWidths: cols, layout: TableLayoutType.FIXED,
    rows: [new TableRow({ cantSplit: true, children: items.map((it, i) => new TableCell({ width: { size: cols[i], type: WidthType.DXA },
      shading: { type: ShadingType.CLEAR, color: "auto", fill: CREAM }, margins: { top: 140, bottom: 120, left: 150, right: 120 },
      borders: { top: { style: BorderStyle.SINGLE, size: 18, color: ORANGE }, bottom: noB, left: { style: BorderStyle.SINGLE, size: 12, color: "FFFFFF" }, right: { style: BorderStyle.SINGLE, size: 12, color: "FFFFFF" } },
      children: [
        new Paragraph({ children: [new TextRun({ text: it.label, font: HMD, size: 14, color: INK2 })], spacing: { after: 60 } }),
        new Paragraph({ children: runs(it.value, { font: HSB, size: 34, color: INK }), spacing: { after: 40 } }),
        new Paragraph({ children: runs(it.sub, { font: H, size: 13, color: INK2 }), spacing: { after: 0, line: 240, lineRule: "auto" } }),
      ] })) })] });
}


// ---------- content ----------
const C = [];
const push = (...xs) => xs.flat().forEach((x) => C.push(x));
const small = { size: 19 };
const sub = (t) => new Paragraph({ children: [new TextRun({ text: t, font: HSB, size: 22, color: INK })], spacing: { after: 100 } });

// Notice page
push(new Paragraph({ children: [new TextRun({ text: "Important notice", font: HSB, size: 28, color: INK })], spacing: { after: 160 } }));
push(P("This briefing summarises the public state of the art in Chinese advanced lithography and in Lace Lithography’s helium-atom approach, as at " + DATE + ". It supports discussion of the ion multi-beam lithography opportunity assessed in the IBPL Equipment Development Feasibility Study (v0.9). It is not investment advice, a valuation opinion or an offer of securities.", small));
push(P("Most evidence on Chinese programmes is indirect. The programmes are state-directed and publish no specifications. Many claims come from single anonymous sources, exhibition displays or state media. This briefing therefore grades each key claim and keeps the claim separate from our assessment.", small));
push(P("Scope limit: this review used English-language reporting of Chinese sources. It did not review Chinese-language primary sources (patents, procurement notices, provincial filings) directly. That review is the recommended next step before any investment decision that depends on China.", small));
push(spacer(100));
push(sub("How to read the numbers"));
push(table([2400, CONTENT_W - 2400], ["Tag", "Meaning"], [
  ["[published]", "Value from a named public source in Appendix B. A company or programme claim carries the word “claim”."],
  ["[typical range]", "Industry-typical range from several sources and practice. Not tied to one source."],
  ["[estimate]", "Assumption, calculation or judgement of this briefing. “App. A” marks a calculation shown in Appendix A."],
], { size: 15 }));
push(spacer(160));
push(sub("Evidence grades"));
push(table([1000, CONTENT_W - 1000], ["Grade", "Basis"], [
  ["A", "Company filing or product specification, peer-reviewed paper, or government document."],
  ["B", "Major wire service or trade press with named or multiple sources."],
  ["C", "Single anonymous source, or secondary reporting of state or company media."],
  ["D", "Exhibition display, marketing claim or social media. No independent measurement."],
], { size: 15 }));
push(spacer(160));
push(sub("Document control"));
push(table([1400, 2400, 3038, 2800], ["Version", "Date", "Status", "Prepared by"], [["0.9", DATE, "Draft for discussion", "Chenglong Xu"]], { size: 15 }));
push(spacer(160));
push(sub("Reproducibility"));
push(P("A deterministic Python script (ngl_figures.py, with a self-test) computes every physics number in this briefing and draws the charts from the same output file. Appendix A lists the formulas.", small));

// Contents
push(new Paragraph({ pageBreakBefore: true, children: [new TextRun({ text: "Contents", font: HSB, size: 40, color: INK })], spacing: { after: 280 },
  border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: ORANGE, space: 10 } } }));
const TOC_PLACE = C.length;

// ===== 01 Executive summary =====
push(H1("Executive summary"));
push(LEAD("**The questions.** How close is China to a domestic EUV scanner? What is the real state of its other lithography tools? Is Lace Lithography’s helium-atom approach a credible next-generation route?"));
push(callout("BOTTOM LINE", [
  "**China EUV.** A prototype in Shenzhen makes EUV light but has not printed a working chip [published, grade B]. Volume production before 2030 is unlikely. On the milestone that matters, exposed wafers, the programme has not yet reached the point ASML reached in 2006.",
  "**China’s real leading edge** to 2030 is DUV immersion with multipatterning. The binding constraint is immersion-scanner supply and servicing, not EUV. Domestic immersion scanners have entered low-rate production: about 5 in 2026 and about 20 in 2027 [published, grade C], against about 130 ASML immersion systems in 2026 [published, grade C].",
  "**Lace Lithography** has sound physics and serious investors (US$40 M Series A, March 2026 [published]). Its best demonstrated resolution is 50 nm half-pitch [published], coarser than production EUV. Its case rests on three numbers it has not published: delivered He* flux, resist dose-to-clear with pattern transfer, and mask yield and lifetime at sub-10 nm holes.",
  "**For the IBPL case** the verdict does not change. Add a no-China demand case and bring the export-classification opinion to the start of Phase 0.",
]));
push(spacer(200));
push(kpis([
  { label: "China EUV: exposed wafers", value: "None yet", sub: "Prototype makes EUV light · [published, grade B]" },
  { label: "Domestic immersion DUV output", value: "~5 → ~20", sub: "units, 2026 → 2027 · [published, grade C]" },
  { label: "Best Chinese source claim", value: ">15 W", sub: "at the plasma; ASML 250 W at IF · [published]" },
  { label: "Lace demonstrated resolution", value: "50 nm", sub: "half-pitch, SPIE 2026 · [published]" },
]));
push(spacer(120));
push(H2("Key judgements"));
push(caption("Table", "Key judgements, with our confidence and the main evidence"));
push(table([500, 4900, 1150, 3088], ["#", "Judgement", "Confidence", "Main evidence"], [
  ["1", "China has no domestic EUV scanner that has exposed a production wafer.", "High", "Reuters, December 2025 (B). No later contrary evidence."],
  ["2", "Domestic EUV in volume production before 2030 is unlikely.", "High", "Official target is working chips by 2028; sources call 2030 realistic (B). ASML needed 13 years from first exposed wafers to volume (A)."],
  ["3", "Low-throughput use of a domestic EUV tool on a few critical layers is plausible in 2030–2032 [estimate].", "Low", "Source, optics, masks and resists are all unproven at system level."],
  ["4", "A tool equivalent to ASML NXE:3400B (≥ 125 wph) is unlikely before about 2033 [estimate].", "Medium", "Best Chinese source claim is ≥ 2.5× short of 250 W; no public mask, pellicle or resist base."],
  ["5", "To 2030, China’s leading edge is DUV immersion with SAQP: SMIC N+3 (5 nm-class) at low yield.", "High", "TechInsights teardown of Kirin 9030 (B); yield estimates 20–50 % (C)."],
  ["6", "Domestic immersion scanners will not cover Chinese demand before about 2030 [estimate].", "Medium", "~20 units in 2027 (C) against ~130 ASML immersion units in 2026 (C). Overlay not disclosed."],
  ["7", "Export controls are moving from EUV to DUV immersion and servicing.", "Medium", "MATCH Act introduced April 2026 (B). Passage uncertain."],
  ["8", "Lace’s commercial case rests on three unpublished numbers: He* flux, resist dose-to-clear, mask yield and lifetime.", "High", "Physics in Section 05; Lace’s own published results."],
  ["9", "Lace is not an EUV competitor this decade. A 2029 tool will be a pilot-line research tool.", "Medium", "50 nm demonstrated (A); flux and transmission gap in Section 05."],
], { size: 14, hsize: 13 }));

// ===== 02 Context =====
push(H1("Context: why lithography is the chokepoint"));
push(LEAD("China’s leading-edge capacity depends on one foreign lithography supplier, and controls on that supplier are tightening."));
push(H2("Dependence on ASML"));
push(P("ASML states that it has never sold an EUV system in China [published, grade A]. China still bought about one third of ASML’s 2025 system sales [published]. ASML’s chief financial officer guides about 20 % for 2026, and the first-half 2026 share was about 16 % [published]. We read the fall as licensing plus the end of a stockpiling wave, not lower Chinese demand [estimate]."));
push(H2("Export-control position"));
push(caption("Table", "Main lithography export controls affecting China"));
push(table([3300, 1500, 2900, 1938], ["Measure", "Date", "Scope", "Status, " + DATE], [
  ["Netherlands withholds EUV export licences", "Since 2019", "All EUV systems", "In force [published]"],
  ["Dutch licence requirement for advanced immersion DUV", "2023", "NXT:2000i and later", "In force [published]"],
  ["MATCH Act (United States, bill)", "April 2026", "Could bar DUV immersion sales and servicing", "Introduced; enactment not confirmed"],
], { size: 14 }));
push(P("Analyst estimates of the revenue effect on ASML of a full DUV and servicing ban range from a single-digit percentage to 14–15 % of revenue [published, analyst estimates]. Servicing matters more than new sales: an installed immersion fleet without spare parts and field service loses overlay and uptime within months [estimate].", { before: 120 }));
push(H2("What China makes without EUV"));
push(P("SMIC’s N+3 process, a 5 nm-class node, runs on DUV immersion with self-aligned quadruple patterning (SAQP). TechInsights found it in the Kirin 9030 [published, grade B]. Yield estimates diverge: about 20 % (AEI, April 2026) against 30–50 % in other estimates [published, third-party estimates, grade C]. Goldman Sachs projects that China will still be 34 % short of chip self-sufficiency in 2035, with SMIC advanced-node yields rising from 23 % to 75 % [published]."));
push(P(`The physics explains the cost. ArF immersion at NA 1.35 has a hard single-exposure limit of λ/(4NA) = ${fx(K.arfi_hp_limit_nm, 1)} nm half-pitch ${EST}. Practical single exposure stops near 38–40 nm half-pitch [typical range]. A 5 nm-class node needs tightest metal pitches near 28–30 nm [typical range]. It therefore needs SAQP or repeated litho-etch steps. Each extra pass adds masks, process steps and an overlay term to the edge-placement error budget. The result is lower yield, longer cycle time and higher cost per wafer: a cost penalty, not an absolute barrier.`));

// ===== 03 China DUV =====
push(H1("China’s DUV and non-EUV lithography"));
push(LEAD("China’s lithography base is broad at mature nodes and thin at the leading edge."));
push(H2("Players and status"));
push(caption("Table", "Chinese lithography toolmakers and their public status"));
push(table([2450, 1300, 2300, 2900, 688], ["Organisation", "Tool class", "Claimed performance", "Status, December 2026", "Grade"], [
  ["**Shanghai Aishengna Electronic Technology Group** (state-owned, 2023; absorbed the Yuliangsheng and SMEE immersion teams)", "ArF immersion, 28 nm-class", "Not disclosed", "Production started: ~5 units in 2026, ~20 in 2027, for SMIC, Hua Hong and CXMT [published].", "C"],
  ["**SMEE**", "ArFi SSA800; KrF SSC800; i-line SSB800", "SSA800: 150 wph; 90–95 % yield claim disputed [published]. > 90 % domestic key parts [published, claim]", "SSA800 not yet in a commercial fab [published]. Immersion work moved out; EUV project kept [published].", "C–D"],
  ["**MIIT catalogue tools** (September 2024)", "ArF dry; KrF", "ArF dry ≤ 65 nm resolution, overlay ≤ 8 nm; KrF 110 nm, overlay ≤ 25 nm [published]", "Listed for promotion. The 8 nm figure is overlay, not feature size.", "A (listing)"],
  ["**AMIES** (spun off from SMEE, February 2025)", "Advanced-packaging and back-end lithography", "35 % global and ~90 % China share in packaging lithography [published, claim, 2025]", "Targets 100 systems in 2026. Front-end use proven only at ≥ 90 nm [published].", "C–D"],
  ["**Xizhi** (Zhejiang University Yuhang Quantum Research Institute)", "Electron-beam lithography", "8 nm lines; 0.6 nm “accuracy” [published, claim]", "Testing since August 2025. No 2026 deliveries found.", "D"],
], { size: 13, hsize: 13 }));
push(H2("Capacity, not resolution, is the constraint"));
push(P(`About 5 domestic immersion scanners in 2026 equals about ${Math.round(5 / 130 * 100)} % of ASML’s ~130 immersion shipments [estimate from published figures]. Even ~20 in 2027 equals about ${Math.round(20 / 130 * 100)} % of ASML’s 2026 output [estimate]. Imported components had capped domestic DUV output at about five machines a year [published, grade C]. Scale-up therefore depends on localising lenses, lasers and stages.`));
push(P("Overlay decides whether a scanner can run multipatterning in volume. Leading immersion scanners specify matched-machine overlay near 1–2 nm [typical range]. SAQP at 5 nm-class pitches needs overlay in that range [typical range]. No Chinese immersion tool has a published overlay figure. Until overlay data appear, assume domestic scanners serve 28 nm-class single-patterning layers and the non-critical layers of advanced nodes [estimate]. The measurement that settles it is on-product overlay (mean + 3σ) from a production fab, not a catalogue value."));
push(P("Chinese executives agree: leaders of SMIC, YMTC and Naura call the domestic ASML alternative “small, fragmented and weak” [published]. The Aishengna consolidation is the response. Adjacent steps are stronger: three Chinese toolmakers are in the global top 20 by sales, and Naura ranks fifth [published]. We found no 2026 public status for Chinese nanoimprint or directed self-assembly tools."));

// ===== 04 China EUV =====
push(H1("China’s EUV programme"));
push(LEAD("China has built a state-directed EUV programme. It has made EUV light. It has not printed a working chip."));
push(H2("What is known"));
push(bullets([
  "A prototype EUV system in Shenzhen was completed in early 2025. It fills nearly a whole factory floor. It generates EUV light but has not produced working chips [published, Reuters, grade B].",
  "The official target is working chips by 2028. People familiar with the project call 2030 more realistic [published, grade B].",
  "Former ASML engineers built it, including a former lead of ASML light-source technology. Recruits reportedly received signing bonuses of 3–5 M yuan [published, grade B].",
  "The prototype uses older ASML components bought through secondary markets. Huawei coordinates the programme [published, grade B].",
  "Earlier claims of Huawei EUV trial production in 2025 and mass production in 2026 were never confirmed [published].",
]));
push(H2("Programme structure"));
push(caption("Table", "Reported roles in the Chinese EUV programme"));
push(table([1650, 2050, 3250, 2688], ["Subsystem", "Lead (reported)", "Public status", "Gap to ASML"], [
  ["Light source: discharge plasma (LDP)", "Harbin Institute of Technology", "~100 W reported; point of measurement not stated [published, claim, grade C]", "ASML laser-produced plasma (LPP): 250 W at intermediate focus (IF) in production [published]. LDP is hard to scale in power and debris."],
  ["Light source: LPP", "Shanghai Institute of Optics and Fine Mechanics", "Team led by a former ASML source engineer. No figures [published, grade C].", "Unknown."],
  ["Light source: start-up", "Langdao Silex (Shanghai, founded 2024)", "> 15 W, ~90 % domestic parts, > 100 h operation claimed. Shown, not run, at CIIF, October 2026 [published, claim, grade D].", "Measured at the plasma, not at IF. Staff estimate 3–5 years to a commercial product [published]."],
  ["Light source: metrology", "EUVIC Optics", "Desktop LPP source for metrology and resist testing. Pre-A round ~RMB 50 M [published].", "Builds the ecosystem; not an exposure source."],
  ["Light source: accelerator", "Tsinghua University (SSMB)", "Proof of principle 2021; kW-class design at 13.5 nm in 2 % bandwidth, September 2025; preprint July 2026 [published].", "Dedicated ring needs 5–6 years once funded. No construction found [published]."],
  ["Projection optics", "Changchun Institute of Optics, Fine Mechanics and Physics", "Second-hand claims only. Unverified.", "ASML–Zeiss multilayer optics are the hardest subsystem to replicate [estimate]."],
  ["Integration", "SMEE EUV project; Huawei coordination", "Prototype in Shenzhen [published, grade B].", "No exposed-wafer data."],
  ["Masks, pellicles, resists, actinic inspection", "—", "No 2026 public evidence found.", "Full ecosystem gap."],
], { size: 13, hsize: 13 }));
push(H2("Light-source power"));
push(figure("fig_euv_sources.png", "EUV source power on a log scale. Blue: ASML. Orange: Chinese programmes. Fill shows evidence status. Sources in Appendix B."));
push(P(`Source power sets throughput. A 250 W-class source supports NXE:3400B throughput of at least 125 wph at 20 mJ/cm² [published]. Scaled linearly to 30 mJ/cm², exposure-limited throughput is about ${f0(K.euv_wph_est["15"])} wph at 15 W, ${f0(K.euv_wph_est["100"])} wph at 100 W and ${f0(K.euv_wph_est["250"])} wph at 250 W ${EST}. The scaling assumes ASML-class collector and optics transmission. It is therefore generous to the Chinese sources.`));
push(P("The point of measurement matters. Langdao’s figure is at the plasma, not at IF [published]. The collector and spectral-purity filter lose a large share of the power between the two. The measurement that settles each claim is in-band (2 % bandwidth) power at IF, with dose stability and collector lifetime over at least 100 hours of exposure duty."));
push(H2("Subsystem readiness"));
push(caption("Table", "Technology readiness of Chinese EUV subsystems, December 2026"));
push(table([2900, 1400, 5338], ["Subsystem", "TRL [estimate]", "Basis"], [
  ["EUV light source", "4–5", "Several sources make light. None has production power with proven collector life."],
  ["Projection optics (multilayer mirrors)", "3–4", "No public wavefront or reflectivity data."],
  ["Reticle and wafer stages", "5–6", "DUV-scanner heritage. Vacuum versions unproven."],
  ["EUV mask blanks and pellicles", "2–3", "No public evidence."],
  ["EUV resists", "3", "Laboratory work only in the public record."],
  ["Actinic metrology and inspection", "2–3", "Desktop sources such as EUVIC’s enable laboratory metrology."],
  ["Integrated system", "4", "Prototype in a relevant environment. No exposed wafers."],
], { size: 14 }));
push(H2("Timeline against ASML"));
push(figure("fig_timeline.png", "ASML EUV milestones [published] against the Chinese programme [published, grades B–D]. Shaded bands are this briefing’s estimates [estimate]."));
push(P("ASML shipped alpha demo tools in 2006. They exposed wafers. Volume production followed in 2019, 13 years later [published]. The Chinese prototype has not yet reached the alpha-demo-tool milestone. A fast follower gains from known physics, a known architecture and second-hand parts. It does not escape the source-power, collector-lifetime, mask-defect and resist problems that took ASML and its supply chain a decade [estimate]."));
push(P("Our central case: first exposed wafers in 2027–2028; low-throughput use on a few critical layers in 2030–2032; an NXE:3400B-class equivalent not before about 2033 [estimate]. Even limited use would matter strategically. It would remove SAQP steps from the layers that hurt yield most [estimate]."));
push(H2("The accelerator route"));
push(P("Steady-state microbunching (SSMB) uses an electron storage ring to emit coherent EUV. The 2021 proof of principle ran at the Metrology Light Source in Berlin [published]. A September 2025 design targets kilowatt power at 13.5 nm in 2 % bandwidth [published], and a July 2026 preprint proposes a “weak-strong” variant [published]. One ring could in principle feed several scanners [published, claim]. But no ring is under construction, the build takes 5–6 years once funded [published], and the beam needs new illumination optics. SSMB is a long-dated option, not on the 2030 critical path [estimate]."));

// ===== 05 Lace =====
push(H1("Lace Lithography"));
push(LEAD("Lace replaces photons with neutral metastable helium atoms. The physics removes several EUV limits. The engineering evidence for throughput does not yet exist in public."));
push(H2("Company"));
push(caption("Table", "Lace Lithography key facts"));
push(table([2300, CONTENT_W - 2300], ["Item", "Detail"], [
  ["Headquarters", "Bergen, Norway"],
  ["Founded", "July 2023, by Bodil Holst and Adrià Salvador Palau [published]"],
  ["Research origin", "University of Bergen atom-optics research; EU NanoLACE project, €3.36 M, 2019–2024 [published]"],
  ["Funding", "US$40 M (≈ €34.5 M) Series A, March 2026, led by Atomico with Microsoft’s M12 [published]"],
  ["Plan", "Pilot-fab test tool targeted for about 2029 [published]"],
  ["Claims", "Features “10× smaller than EUV”, “ultimately atomic resolution”; wavelength < 0.1 nm; patterning energy ≤ ~20 eV [published, claim]"],
], { size: 14, firstColBold: true }));
push(H2("How it works"));
push(P(`A supersonic expansion forms a helium beam. A fraction of the atoms is excited to the metastable 2^{3}S_{1} state (He*), which stores ${fx(K.he_star_eV, 2)} eV [published]. From a 300 K source the atoms move at about ${f0(Math.round(B300.v_ms / 10) * 10)} m/s, carry about ${fx(B300.ekin_meV, 0)} meV of kinetic energy and have a de Broglie wavelength of about ${fx(B300.lambda_nm, 3)} nm ${EST}. That is about ${Math.round(K.ratio_lambda_euv_he / 10) * 10} times shorter than the 13.5 nm EUV wavelength. A 77 K source gives about ${fx(B77.lambda_nm, 2)} nm ${EST}.`));
push(P("The mask is a free-standing membrane with holes. In proximity mode it acts as a stencil close to the wafer. In diffraction mode the hole layout is a binary hologram: the transmitted matter wave interferes into the target pattern at a set distance behind the mask (near-field binary holography) [published]."));
push(P("Exposure happens at the surface. A He* atom de-excites on contact and releases its internal energy into the top molecular layer [published]. Ground-state atoms at tens of meV expose nothing. There is no charge, no sputtering and no secondary-electron cascade inside the resist. This is the physical basis of the resolution claim: no backscatter proximity effect and no photoelectron blur."));
push(P("The hologram also solves the “doughnut” problem of stencil-mask ion projection: a stencil cannot hold an isolated opaque island, but a hologram never needs one. The price is transmission (see throughput below)."));
push(caption("Table", "Patterning probes compared. Calculated values are in Appendix A."));
push(table([1800, 2400, 1500, 2300, 1638], ["Probe", "Energy per particle", "Wavelength", "Where the energy goes", "Charging and damage"], [
  ["EUV photon", `${fx(K.euv_photon_eV, 1)} eV [estimate]`, "13.5 nm", "Electron blur of a few nm [typical range]", "No charging; stochastic defects"],
  ["He* atom, 300 K", `${fx(K.he_star_eV, 2)} eV internal [published]; ${fx(B300.ekin_meV, 0)} meV kinetic [estimate]`, `${fx(B300.lambda_nm, 3)} nm [estimate]`, "Top molecular layer only", "None; no sputtering"],
  ["He^{+} ion, 10 keV", "10 keV", `${sci(K.he_ion_10keV_lambda_nm, 1)} nm [estimate]`, "Tens to hundreds of nm in resist [typical range]", "Charges insulators; sputters"],
  ["Electron, 100 keV", "100 keV", `${sci(K.e_100keV_lambda_nm, 1)} nm [estimate]`, "Backscatter over tens of µm [typical range]", "Charges insulators"],
], { size: 13, hsize: 13 }));
push(H2("Demonstrated results"));
push(P("At SPIE Advanced Lithography + Patterning 2026, Lace showed proximity-mode holes down to 50 nm CD at 100 nm half-pitch, and a diffraction-mode line pattern at 50 nm half-pitch [published]. For scale, production 0.33 NA EUV prints about 13–16 nm half-pitch [typical range], and High-NA EUV targets 8 nm [published]. Lace’s demonstrated resolution is therefore about 3–4 times coarser than production EUV and about 6 times coarser than the High-NA target. The “10× smaller than EUV” statement is a physics limit, not yet a result."));
push(H2("Throughput and flux"));
push(figure("fig_lace.png", "(a) Particle delivery rate needed at the wafer at the shot-noise floor, against throughput; the orange dot marks 100 wph at 20 nm CD. (b) Proximity-mode diffraction blur against mask–wafer gap. All values calculated in Appendix A [estimate]."));
push(P(`Every lithography tool must deliver enough quanta to beat shot noise. A 20 nm feature needs at least ${sci(K.shot_noise["20"], 1)} exposure events per cm² for 10 % 3σ dose uniformity in a (CD/2)² pixel ${EST}. At 100 wph on 300 mm wafers that is ${sci(REQ20, 1)} He* atoms per second at the wafer ${EST}. This is the same order as the EUV photon rate in an NXE:3800E (${sci(K.euv_3800e_rate, 1)} s^{−1} at 195 wph and 30 mJ/cm² ${EST}), and about ${f0(RATIO)} times a 100 nA ion beam ${EST}. At 5 nm CD the requirement rises 16-fold.`));
push(P("This is a floor. It assumes that each arriving He* atom gives one useful exposure event. Published metastable-atom resists are self-assembled monolayers about 1–2 nm thick [typical range] or contamination resists grown under exposure. No public dose-to-clear exists for a He* resist that survives a production etch transfer."));
push(P(`Mask transmission multiplies the problem. Lace’s research group calculates that, for one near-field binary hologram 102.4 µm from the screen, about 0.32 % of the flux incident on the structured mask forms the pattern, and that the prefactor scales as d^{−3} with mask–screen distance [published]. If that ratio held at production scale, 100 wph at 20 nm would need about ${sci(K.he_incident_mask_100wph_20nm, 1)} He* atoms per second on the mask ${EST}. Lace has not published delivered He* flux. The measurement that settles the question is He* flux at the wafer plane, in atoms s^{−1} cm^{−2}, with the metastable fraction, from a calibrated detector over a full field.`));
push(P(`Proximity mode trades transmission for gap control. Diffraction blur scales as √(λg). For 10 nm features the gap must stay below about ${fx(K.gap_for_10nm_um, 1)} µm; for 5 nm, below about ${fx(K.gap_for_5nm_um, 2)} µm ${EST}. Holding a sub-micrometre gap over a full field, across wafer topography and without contact, is a hard mechanical and overlay problem. Proximity X-ray lithography, which ran gaps of 10–30 µm [typical range], never reached volume production.`));
push(H2("Risk register"));
push(caption("Table", "Lace Lithography technical risks and the evidence that would settle each"));
push(table([1700, 3200, 3200, 1538], ["Risk", "Why it matters", "Evidence that would settle it", "Public status"], [
  ["Delivered He* flux", `Sets throughput. 100 wph at 20 nm needs ${sci(REQ20, 1)} s^{−1} at the wafer ${EST}.`, "He* flux at the wafer plane (atoms s^{−1} cm^{−2}), metastable fraction, stability over hours.", "Not published"],
  ["Resist and pattern transfer", "Monolayer resists are 1–2 nm thick [typical range]. The pattern must survive transfer into a hard mask.", "Contrast curve (remaining thickness against He* dose per cm²) and an etched pattern in a production stack.", "Not published"],
  ["Mask fabrication and lifetime", "Sub-10 nm holes in membranes. Dispersion forces shrink the effective hole radius by 1–7 nm for He* [published]. He*-induced deposition, the contamination-resist mechanism, also acts on the mask [estimate].", "Hole CD against design and against cumulative dose; membrane yield per field.", "Not published"],
  ["Overlay and stitching", "Proximity mode needs sub-micrometre gap control. Diffraction mode needs field stitching.", "Two-layer overlay test (mean + 3σ).", "Not published"],
  ["Hologram computation", "Each layout needs an inverse-designed hologram. Full-chip computation is a large problem [estimate].", "Runtime and pattern fidelity for one full-chip layer.", "Not published"],
  ["Ecosystem", "No resist, metrology or design-software supplier base.", "Named resist, fab and software partners.", "No fab partner named"],
], { size: 13, hsize: 13, firstColBold: true }));
push(H2("Assessment"));
push(P("Lace is a credible deep-technology venture. It has a distinct physical route, a coherent publication record and strong investors. It is not an EUV competitor this decade. A 2029 pilot-fab test tool will be a research instrument. Its most likely first uses are low-throughput, high-value patterning, for example nanoimprint masters and research devices [estimate]. The value inflection is the first public full-field He* flux at the wafer, with a resist contrast curve and an etched transfer below 20 nm half-pitch (Section 07)."));
// ===== 06 Implications =====
push(H1("Implications for the IBPL investment case"));
push(LEAD("Nothing in this briefing changes the verdict of the IBPL feasibility study: **Conditional — buy the option, not the programme.** Two diligence items change."));
push(bullets([
  "**China as a market.** China is the natural buyer of non-EUV patterning and implantation tools. It is also the market most exposed to export controls. The study does not split demand by region. Add a no-China demand case to the model before Gate 0.",
  "**Export classification.** Multi-beam lithography and implantation tools can fall under national and multilateral controls. The MATCH Act shows controls moving to DUV and servicing. Bring the classification opinion to the start of Phase 0, and model service revenue with and without China.",
  "**China as a competitor.** Chinese EUV progress does not touch IBPL’s target segments (implantation, quantum, photonics, research). Domestic Chinese electron-beam tools such as Xizhi’s are more relevant: they can serve Chinese research demand that controls would close to a Western entrant [estimate].",
  "**Lace as a comparable.** Lace competes for capital and talent, not customers. Its US$40 M Series A before a test tool exists is a valuation reference for post-EUV patterning ventures [published]. It also sets the evidence bar: investors will ask any beam-based venture for delivered flux and resist dose.",
  "**Neutral atoms against ions.** Thermal He* atoms do not sputter or charge. The ion platform does both. That erodes apertures, but it also gives implantation and resistless milling, which atoms cannot do. The two routes are complements, not substitutes [estimate].",
]));
push(caption("Table", "Changes to the IBPL diligence plan"));
push(table([4600, 2600, 2438], ["Action", "Owner", "When"], [
  ["Add a no-China demand case and a region split to the model", "Financial model owner", "Before Gate 0"],
  ["Export-classification opinion for the tool, spares and field service", "Trade counsel", "Phase 0, month 1"],
  ["Track Lace flux, resist and mask-lifetime publications as a read-across for beam-based patterning", "Technical diligence lead", "Quarterly"],
], { size: 14 }));

// ===== 07 Indicators =====
push(H1("Indicators to watch, 12–24 months"));
push(caption("Table", "Leading indicators and the signals that would change this briefing’s judgements"));
push(table([3000, 2400, 4238], ["Indicator", "Why it matters", "Signal that would change our view"], [
  ["Image of a wafer exposed on the Chinese EUV prototype, with resolution and overlay", "Marks the alpha-demo-tool milestone", "Before end 2027: move judgements 3 and 4 earlier by 1–2 years [estimate]"],
  ["Chinese source power at IF, with duty cycle and collector lifetime", "Sets throughput", "≥ 100 W at IF with ≥ 1,000 h collector life [estimate]"],
  ["Domestic EUV mask blank, pellicle or resist disclosures", "Closes the ecosystem gap", "Any supplier qualified at a Chinese fab"],
  ["Teardown evidence of EUV-printed layers in a Chinese chip", "Direct proof of use", "Any instance"],
  ["Aishengna delivery counts and an overlay specification", "Real immersion capacity", "> 20 units in 2027 with matched overlay ≤ 2 nm [typical range]"],
  ["MATCH Act status; ASML China share", "Controls on DUV and servicing", "Enactment, or ASML China share below 15 % [estimate]"],
  ["SSMB ring funding or ground-breaking", "Accelerator route", "Funded construction"],
  ["Lace: He* flux, resist contrast curve, mask lifetime, sub-20 nm result, fab partner", "Commercial readiness", `Full-field flux ≥ 2 × 10^{15} s^{−1} at the wafer (10 wph at 20 nm CD) ${EST}; etched transfer below 20 nm half-pitch; hole-CD drift against dose`],
], { size: 14 }));

// ===== Appendix A =====
push(H1A("Appendix A", "Calculation notes"));
push(P("ngl_figures.py computes every value below from CODATA constants and the stated assumptions. All values are [estimate] unless an input is marked [published].", { size: 18, color: INK2 }));
const bl = K.blur_nm;
push(table([3100, 3000, 3538], ["Quantity", "Formula", "Value"], [
  ["Helium beam velocity, 300 K / 77 K source", "v = √(5k_{B}T_{0}/m)", `${f0(B300.v_ms)} / ${f0(B77.v_ms)} m/s`],
  ["Helium kinetic energy", "(5/2) k_{B}T_{0}", `${fx(B300.ekin_meV, 1)} / ${fx(B77.ekin_meV, 1)} meV`],
  ["Helium de Broglie wavelength", "λ = h/(mv)", `${fx(B300.lambda_nm, 4)} / ${fx(B77.lambda_nm, 3)} nm`],
  ["EUV photon energy", "hc/λ, λ = 13.5 nm", `${fx(K.euv_photon_eV, 1)} eV`],
  ["10 keV He^{+} wavelength", "h/√(2mE)", `${sci(K.he_ion_10keV_lambda_nm, 2)} nm`],
  ["100 keV electron wavelength", "Relativistic, h/p", `${sci(K.e_100keV_lambda_nm, 2)} nm`],
  ["Shot-noise dose", "N = (3/ε)^{2}/(CD/2)^{2}, ε = 0.10", `${sci(K.shot_noise["20"], 1)} / ${sci(K.shot_noise["10"], 1)} / ${sci(K.shot_noise["5"], 2)} cm^{−2} at 20 / 10 / 5 nm`],
  ["EUV photons per cm²", "Dose/(hc/λ)", `${sci(K.euv_photons_cm2["20"], 2)} / ${sci(K.euv_photons_cm2["30"], 2)} / ${sci(K.euv_photons_cm2["60"], 2)} at 20 / 30 / 60 mJ/cm²`],
  ["Particle rate at the wafer", `R = wph × ${fx(K.wafer_area_cm2, 1)} cm² × N/3600`, `${sci(REQ20, 2)} s^{−1} (100 wph, 20 nm); ${sci(K.he_req_10wph_20nm, 2)} s^{−1} (10 wph, 20 nm)`],
  ["EUV photon rate, NXE:3800E", "195 wph [published] at 30 mJ/cm²", `${sci(K.euv_3800e_rate, 2)} s^{−1}`],
  ["100 nA singly charged beam", "I/q", `${sci(ION, 2)} s^{−1}`],
  ["He* on the mask at 0.32 % patterning flux", "R/0.00316 [published ratio]", `${sci(K.he_incident_mask_100wph_20nm, 1)} s^{−1}`],
  ["Proximity diffraction blur, 300 K", "√(λg)", `${fx(bl["1"], 1)} nm at 1 µm; ${fx(bl["10"], 1)} nm at 10 µm; ${fx(bl["100"], 0)} nm at 100 µm`],
  ["Largest gap for 10 / 5 nm blur", "g = CD^{2}/λ", `${fx(K.gap_for_10nm_um, 2)} / ${fx(K.gap_for_5nm_um, 2)} µm`],
  ["ArF immersion half-pitch limit", "λ/(4NA), λ = 193.4 nm, NA = 1.35", `${fx(K.arfi_hp_limit_nm, 1)} nm`],
  ["EUV exposure-limited throughput", "125 wph × (P/250 W) × (20/D), D = 30 mJ/cm²", `${f0(K.euv_wph_est["15"])} / ${f0(K.euv_wph_est["100"])} / ${f0(K.euv_wph_est["250"])} wph at 15 / 100 / 250 W`],
], { size: 13, hsize: 13 }));
push(P("Assumptions: full 300 mm wafer area (edge fields ignored); one exposure event per arriving particle; singly charged ions; no stage or calibration overhead; linear scaling of EUV throughput with source power from the NXE:3400B specification.", { size: 17, color: INK2, before: 140 }));

// ===== Appendix B =====
push(H1A("Appendix B", "Sources"));
push(P(`Public sources accessed up to ${DATE}. Grades as defined in the notice.`, { size: 18, color: INK2 }));
const SRC = [
  ["Chinese EUV prototype (Reuters, December 2025)", "Reuters report as republished by Prothom Alo — https://en.prothomalo.com/international/china/w4eoqaw684 ; Engadget — https://www.engadget.com/big-tech/china-reportedly-has-a-prototype-euv-machine-built-by-ex-asml-employees-235833756.html ; Tom’s Hardware — https://www.tomshardware.com/tech-industry/semiconductors/china-may-have-reverse-engineered-euv-lithography-tool-in-covert-lab-report-claims-employees-given-fake-ids-to-avoid-secret-project-being-detected-prototypes-expected-in-2028 ; TrendForce, 18 December 2025 — https://www.trendforce.com/news/2025/12/18/news-china-reportedly-builds-euv-prototype-using-older-asml-components-eyes-2028-chipmaking/"],
  ["Chinese tool roadmap; unconfirmed Huawei EUV claims; DUV component cap", "Tom’s Hardware — https://www.tomshardware.com/tech-industry/semiconductors/chinese-chipmaking-tool-roadmap-examined"],
  ["HIT, SIOM and CIOMP roles", "Asia Times, December 2025 — https://asiatimes.com/2025/12/made-in-china-euv-machine-targets-ai-chip-output-by-2028"],
  ["Langdao Silex source (CIIF, October 2026)", "Tom’s Hardware — https://www.tomshardware.com/tech-industry/semiconductors/china-startup-demoes-prototype-euv-light-source-15w-of-output-power-and-90-percent-domestic-components-still-years-away-from-viability ; Bits&Chips — https://bits-chips.com/article/chinese-startup-presents-15-watt-euv-source-prototype/ ; TrendForce, 15 October 2026 — https://www.trendforce.com/news/2026/10/15/news-china-unveils-90-domestic-euv-light-source-prototype-mass-production-reportedly-3-5-years-away/ ; SCMP — https://www.scmp.com/tech/big-tech/article/3370966/start-unveils-prototype-heart-euv-lithography-amid-china-chipmaking-push ; HWBusters — https://hwbusters.com/news/chinas-first-homegrown-euv-light-source-puts-out-15w-and-the-hard-part-hasnt-started/"],
  ["Tsinghua SSMB", "Tsinghua University — https://www.tsinghua.edu.cn/en/info/1418/10283.htm ; arXiv preprint, July 2026 — https://arxiv.org/abs/2607.09243"],
  ["Domestic immersion DUV production (Reuters, 28 July 2026)", "Business Day — https://www.businessday.co.za/world/international-companies/2026-07-28-china-starts-production-of-home-grown-immersion-duv-lithography-tools-source/ ; Yahoo Finance — https://au.finance.yahoo.com/news/exclusive-china-starts-production-home-081938622.html ; Cybernews — https://cybernews.com/news/china-domestic-duv-lithography-breakthrough/"],
  ["SMEE SSA800 status and DUV gap", "Asia Times, July 2026 — https://asiatimes.com/2026/07/chinas-duv-lithography-still-lags-asml-by-four-generations/"],
  ["MIIT catalogue, September 2024", "TrendForce — https://www.trendforce.com/news/2024/09/19/insights-chinas-miit-unveils-latest-domestic-duv-equipment-faces-challenges-for-40nm-processes/ ; Jamestown Foundation — https://jamestown.org/miit-overhypes-lithography-breakthrough/"],
  ["SMEE at CIIE, November 2026", "TrendForce, 9 November 2026 — https://www.trendforce.com/news/2026/11/09/news-chinas-smee-showcases-lithography-systems-with-90-localized-parts-claims-10m-wafer/"],
  ["AMIES", "TrendForce, 2 December 2026 — https://www.trendforce.com/news/2026/12/02/news-amies-eyes-100-lithography-tool-deliveries-in-2026 ; XenoSpectrum — https://xenospectrum.com/en/amies-lithography-100-units-china-share/"],
  ["Xizhi electron-beam lithography", "SCMP — https://www.scmp.com/economy/china-economy/article/3321887/china-debuts-first-e-beam-lithography-machine-commercial-use-chipmaking-milestone ; TMTPost — https://en.tmtpost.com/post/7659832"],
  ["Industry fragmentation; toolmaker rankings", "Tom’s Hardware — https://www.tomshardware.com/tech-industry/semiconductors/chinas-top-chip-execs-admit-fragmentation-is-undermining-the-countrys-asml-alternative ; TrendForce, 2 February 2026 — https://www.trendforce.com/news/2026/02/02/news-three-chinese-chip-toolmakers-reportedly-enter-global-top-20-as-naura-rises-to-fifth-by-sales/"],
  ["SMIC N+3 yield; self-sufficiency projection", "Tech Times, 24 August 2026 — https://www.techtimes.com/articles/325392/20260824/goldman-sees-china-34-short-chip-self-sufficiency-2035-smic-yield-fragile-key.htm"],
  ["ASML China share; MATCH Act; licences", "CNBC, 17 July 2026 — https://www.cnbc.com/2026/07/17/us-china-ai-feud-asml-tightrope-sales-geopolitics.html ; XenoSpectrum — https://xenospectrum.com/en/china-duv-asml-production-gap/"],
  ["ASML EUV specifications", "ASML, NXE:3400B — https://www.asml.com/en/products/euv-lithography-systems/twinscan-nxe3400b ; Tom’s Hardware, NXE:3800E — https://www.tomshardware.com/uk/tech-industry/manufacturing/asml-delivers-3rd-generation-euv-chipmaking-tool-for-2nm-and-beyond"],
  ["Lace Lithography company and funding", "The Next Web — https://thenextweb.com/news/lace-lithography-40m-series ; EU-Startups — https://www.eu-startups.com/2026/03/norways-lace-lithography-lands-e34-5-million-to-extend-moores-law-by-replacing-light-with-atoms/ ; Tom’s Hardware — https://www.tomshardware.com/tech-industry/norwegian-start-up-raises-40-million-for-helium-atom-beam-lithography ; Bits&Chips — https://bits-chips.com/article/lace-takes-lithography-beyond-light/ ; Securities.io — https://www.securities.io/lace-lithography-replaces-euv-lithography-with-10x-smaller-atom-beams/"],
  ["Lace SPIE 2026 results; resist sensitivity concerns", "Semiecosystem — https://marklapedus.substack.com/p/the-latest-news-in-lithography-b2d"],
  ["Near-field binary holography", "Physical Review Applied 11, 024009 — https://journals.aps.org/prapplied/abstract/10.1103/PhysRevApplied.11.024009"],
  ["Patterning flux of atom binary holography", "“Atom binary holography at a finite distance: resolution, contrast and flux”, arXiv 2210.07858 — https://arxiv.org/abs/2210.07858"],
  ["Dispersion forces in mask holes", "NanoLACE publication — https://www.nanolace.eu/publication/an-atom-passing-through-a-hole-in-a-dielectric-membrane-impact-of-dispersion-forces-on-mask-based-matter-wave-lithography/"],
  ["Metastable helium resist exposure", "J. Appl. Phys. (2010), Stony Brook University copy — https://www.stonybrook.edu/metcalf/publication/J%20Appl%20Phys%202010%20Allred.pdf"],
];
push(table([2500, CONTENT_W - 2500], ["Topic", "Source"], SRC, { size: 12, hsize: 13 }));

// ===== Appendix C =====
push(H1A("Appendix C", "Glossary"));
push(table([2300, CONTENT_W - 2300], ["Term", "Meaning"], [
  ["ADT", "Alpha demo tool: ASML’s first EUV exposure tools (2006)."],
  ["CD", "Critical dimension: the smallest feature width in a pattern."],
  ["He*", "Helium in the metastable 2^{3}S_{1} state."],
  ["IF", "Intermediate focus: the point where an EUV source hands light to the scanner. Source power is specified there."],
  ["LDP / LPP", "Discharge-produced plasma / laser-produced plasma EUV sources."],
  ["NA", "Numerical aperture of the projection optics."],
  ["SAQP", "Self-aligned quadruple patterning: four-fold pitch division with spacers."],
  ["SSMB", "Steady-state microbunching: a storage-ring EUV source concept."],
  ["TRL", "Technology readiness level, 1 (principle) to 9 (proven in operation)."],
  ["wph", "Wafers per hour (300 mm)."],
], { size: 14 }));

// ---------- contents ----------
const tocParas = tocEntries.map((e) => {
  const page = TOC[e.title] !== undefined ? String(TOC[e.title]) : "00";
  if (e.level === 1) {
    return new Paragraph({
      tabStops: [{ type: TabStopType.LEFT, position: 1100 }, { type: TabStopType.RIGHT, position: CONTENT_W, leader: LeaderType.DOT }],
      spacing: { before: 90, after: 20 },
      children: [new TextRun({ text: e.num.startsWith("Appendix") ? e.num.replace("Appendix ", "App. ") : e.num, font: HSB, size: 18, color: ORANGE }),
        new TextRun({ text: "\t" + e.title, font: HSB, size: 20, color: INK }), new TextRun({ text: "\t" + page, font: HSB, size: 20, color: INK })],
    });
  }
  return new Paragraph({
    tabStops: [{ type: TabStopType.LEFT, position: 1100 }, { type: TabStopType.RIGHT, position: CONTENT_W, leader: LeaderType.DOT }],
    spacing: { after: 6 },
    children: [new TextRun({ text: "\t" + e.title, font: H, size: 17, color: INK2 }), new TextRun({ text: "\t" + page, font: H, size: 17, color: INK2 })],
  });
});
C.splice(TOC_PLACE, 0, ...tocParas);

// ---------- cover ----------
const coverBuf = fs.readFileSync(path.join(FIGDIR, "cover.png"));
const coverKids = [
  new Paragraph({ children: [new ImageRun({ type: "png", data: coverBuf, transformation: { width: 794, height: 1123 },
    floating: { horizontalPosition: { relative: HorizontalPositionRelativeFrom.PAGE, offset: 0 }, verticalPosition: { relative: VerticalPositionRelativeFrom.PAGE, offset: 0 },
      behindDocument: true, allowOverlap: true, wrap: { type: TextWrappingType.NONE } },
    altText: { title: "Cover", description: "Abstract dot-matrix zone-plate graphic", name: "cover" } }),
  new TextRun({ text: "CONFIDENTIAL  ·  DRAFT FOR DISCUSSION", font: HMD, size: 15, color: ORANGE, characterSpacing: 40 })], spacing: { after: 0 } }),
  new Paragraph({ children: [], spacing: { before: 7400, after: 0 } }),
  new Paragraph({ children: [new TextRun({ text: "STATE-OF-THE-ART BRIEFING", font: HMD, size: 17, color: MID, characterSpacing: 40 })], spacing: { after: 160 } }),
  ...["China’s Advanced Lithography", "and Lace Lithography"].map((t, i) => new Paragraph({ children: [new TextRun({ text: t, font: HSB, size: 60, color: CREAM })],
    spacing: { after: i === 1 ? 260 : 0, line: 216, lineRule: "auto" } })),
  new Paragraph({ children: [new TextRun({ text: "EUV, immersion DUV and helium-atom patterning: status, evidence quality and what it means for investors", font: B, italics: true, size: 26, color: LGRAY })],
    spacing: { after: 420 }, indent: { right: 2200 } }),
  new Table({ width: { size: 7600, type: WidthType.DXA }, columnWidths: [1800, 5800], layout: TableLayoutType.FIXED,
    rows: [["Prepared for", "[Client name], Technology & Industrials Investment Banking"], ["Prepared by", "Chenglong Xu"], ["Date", DATE + "  ·  Version 0.9"]].map(([a, b]) => new TableRow({ children: [
      new TableCell({ width: { size: 1800, type: WidthType.DXA }, borders: { top: noB, bottom: noB, left: noB, right: noB }, margins: { top: 40, bottom: 40, left: 0, right: 80 },
        children: [new Paragraph({ children: [new TextRun({ text: a.toUpperCase(), font: HMD, size: 14, color: MID, characterSpacing: 20 })] })] }),
      new TableCell({ width: { size: 5800, type: WidthType.DXA }, borders: { top: noB, bottom: noB, left: noB, right: noB }, margins: { top: 40, bottom: 40, left: 0, right: 0 },
        children: [new Paragraph({ children: [new TextRun({ text: b, font: H, size: 17, color: CREAM })] })] }),
    ] })) }),
];

// ---------- header/footer ----------
const hdr = new Header({ children: [new Paragraph({
  tabStops: [{ type: TabStopType.RIGHT, position: CONTENT_W }],
  border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: LGRAY, space: 6 } }, spacing: { after: 0 },
  children: [new TextRun({ text: "Next-Generation Lithography Briefing", font: HSB, size: 14, color: INK }),
    new TextRun({ text: "  ·  China and Lace Lithography", font: H, size: 14, color: INK2 }),
    new TextRun({ text: "\tCONFIDENTIAL", font: HMD, size: 13, color: ORANGE, characterSpacing: 30 })] })] });
const ftr = new Footer({ children: [new Paragraph({ style: "FooterText",
  tabStops: [{ type: TabStopType.RIGHT, position: CONTENT_W }], spacing: { before: 0 },
  children: [new TextRun({ text: `Draft for discussion  ·  v0.9  ·  ${DATE}`, font: H, size: 14, color: INK2 }),
    new TextRun({ children: ["\tPage ", PageNumber.CURRENT, " of ", PageNumber.TOTAL_PAGES], font: H, size: 14, color: INK2 })] })] });

// ---------- fonts (embedded; variants merged in post-processing) ----------
const FD = path.join(__dirname, "fonts");
const font = (name, file) => ({ name, data: fs.readFileSync(path.join(FD, file)) });
const fonts = [
  font("Lora", "Lora-Regular.ttf"), font("Lora__B", "Lora-Bold.ttf"), font("Lora__I", "Lora-Italic.ttf"), font("Lora__BI", "Lora-BoldItalic.ttf"),
  font("Poppins", "Poppins-Regular.ttf"), font("Poppins__B", "Poppins-Bold.ttf"), font("Poppins__I", "Poppins-Italic.ttf"),
  font("Poppins SemiBold", "Poppins-SemiBold.ttf"), font("Poppins Medium", "Poppins-Medium.ttf"),
];

const doc = new Document({
  creator: "Chenglong Xu", title: "China’s Advanced Lithography and Lace Lithography – State-of-the-Art Briefing",
  description: "State-of-the-art briefing for an investment bank", fonts,
  styles: {
    default: { document: { run: { font: B, size: 21, color: INK } } },
    paragraphStyles: [
      { id: "FooterText", name: "Footer Text", basedOn: "Normal", run: { font: H, size: 14, color: INK2 }, paragraph: { spacing: { after: 0 } } },
      { id: "Heading1", name: "Heading 1", basedOn: "Normal", next: "Normal", quickFormat: true, run: { font: HSB, size: 40, color: INK }, paragraph: { spacing: { before: 0, after: 280 }, keepNext: true, outlineLevel: 0 } },
      { id: "Heading2", name: "Heading 2", basedOn: "Normal", next: "Normal", quickFormat: true, run: { font: HSB, size: 26, color: INK }, paragraph: { spacing: { before: 300, after: 120 }, keepNext: true, outlineLevel: 1 } },
      { id: "Heading3", name: "Heading 3", basedOn: "Normal", next: "Normal", quickFormat: true, run: { font: HSB, size: 19, color: ORANGE }, paragraph: { spacing: { before: 200, after: 80 }, keepNext: true, outlineLevel: 2 } },
    ],
  },
  numbering: { config: [
    { reference: "dots", levels: [{ level: 0, format: LevelFormat.BULLET, text: "•", alignment: AlignmentType.LEFT, style: { run: { color: ORANGE, font: H }, paragraph: { indent: { left: 400, hanging: 260 } } } }] },
    { reference: "nums", levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "%1", alignment: AlignmentType.LEFT, style: { run: { color: ORANGE, font: HSB, size: 20 }, paragraph: { indent: { left: 460, hanging: 460 } } } }] },
  ] },
  sections: [
    { properties: { page: { size: { width: PAGE_W, height: PAGE_H }, margin: { top: 1134, bottom: 1134, left: MARGIN_LR, right: MARGIN_LR } } }, children: coverKids },
    { properties: { type: SectionType.NEXT_PAGE, page: { size: { width: PAGE_W, height: PAGE_H }, margin: { top: 1300, bottom: 1100, left: MARGIN_LR, right: MARGIN_LR, header: 600, footer: 560 } } },
      headers: { default: hdr }, footers: { default: ftr }, children: C },
  ],
});

Packer.toBuffer(doc).then((buf) => { fs.writeFileSync(OUT, buf); console.log("wrote", OUT, (buf.length / 1024).toFixed(0), "KiB; toc entries", tocEntries.length); });
fs.writeFileSync(path.join(path.dirname(OUT), "toc_titles.json"), JSON.stringify(tocEntries.map((e) => e.title), null, 1));
