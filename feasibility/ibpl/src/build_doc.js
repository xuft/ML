// Build the IBPL feasibility study (.docx) in Claude brand style.
// Usage: node build_doc.js <model.json> <figdir> <out.docx> [toc_pages.json]
"use strict";
const fs = require("fs");
const path = require("path");
const d = require("docx");
const {
  Document, Packer, Paragraph, TextRun, ImageRun, Table, TableRow, TableCell, WidthType, ShadingType,
  BorderStyle, AlignmentType, HeadingLevel, PageBreak, Header, Footer, PageNumber, TabStopType,
  LevelFormat, HorizontalPositionRelativeFrom, VerticalPositionRelativeFrom, TextWrappingType,
  VerticalAlign, TableLayoutType, LeaderType, SectionType,
} = d;

const [, , MODEL, FIGDIR, OUT, TOCJSON] = process.argv;
if (!MODEL || !FIGDIR || !OUT) { console.error("usage: node build_doc.js model.json figdir out.docx [toc.json]"); process.exit(2); }
const M = JSON.parse(fs.readFileSync(MODEL, "utf8"));
if (!M.scenarios || !M.physics) throw new Error("model.json malformed");
const TOC = TOCJSON && fs.existsSync(TOCJSON) ? JSON.parse(fs.readFileSync(TOCJSON, "utf8")) : {};

// ---------- tokens ----------
const INK = "141413", INK2 = "5E5D59", MID = "B0AEA5", LGRAY = "E8E6DC", CREAM = "FAF9F5", ORANGE = "D97757";
const BLUE = "6A9BCC", GREEN = "788C5D", TAG = "8C8A82";
const H = "Poppins", HSB = "Poppins SemiBold", HMD = "Poppins Medium", B = "Lora";
const PAGE_W = 11906, PAGE_H = 16838, MARGIN_LR = 1134, CONTENT_W = PAGE_W - 2 * MARGIN_LR; // 9638
const FX = 0.65; // USD per AUD [estimate]
const DATE = "14 December 2026";

// ---------- number helpers ----------
const S = M.scenarios, base = S.base, bear = S.bear, bull = S.bull, st = S.structured;
const Y = M.years;
const yi = (y) => Y.indexOf(y);
const f0 = (x) => { const r = Math.round(x); return (r < 0 ? "−" : "") + Math.abs(r).toLocaleString("en-AU"); };
const f1 = (x) => { const r = Math.round(x * 10) / 10; return (r < 0 ? "−" : "") + Math.abs(r).toFixed(1); };
const usd = (x, dp = 0) => `US$${dp ? f1(x) : f0(x)} M`;
const aud = (x) => `A$${f0(x / FX)} M`;
const pct = (x, dp = 0) => `${x < 0 ? "−" : ""}${Math.abs(x * 100).toFixed(dp)} %`;
const sgn = (x) => (x < 0 ? `−US$${f0(-x)} M` : `US$${f0(x)} M`);
const cumAt = (s, y) => -s.cum_fcf[yi(y)];
const unitsSum = (s, a, b) => s.units.slice(yi(a), yi(b) + 1).reduce((p, c) => p + c, 0);
const RA = M.risk_adjusted, RAS = M.risk_adjusted_structured;
const thr = M.physics.throughput, wl = M.physics.wavelength_nm;
const sci = (x, dp = 1) => { const e = Math.floor(Math.log10(Math.abs(x))); const m = x / 10 ** e; return `${m.toFixed(dp)} × 10^{${e < 0 ? "−" + (-e) : e}}`; };

const fmtT = (v) => (v >= 100 ? f0(v) : v >= 1 ? v.toFixed(1) : v.toPrecision(2));
const THR_LABEL = ["Sparse dopant or colour-centre implant, 10^{12} ions/cm^{2}", "Resist exposure at the shot-noise floor, 20 nm CD (9 × 10^{14} ions/cm^{2})", "Resistless milling or 3D sculpting, 5 × 10^{16} ions/cm^{2}"];

// ---------- inline markup → runs ----------
// **bold**, *italic*, ^{sup}, _{sub}, [published…]/[typical range…]/[estimate…] tags
function runs(text, o = {}) {
  // keep numbers with their units on one line
  text = text.replace(/(\d) (%|keV|nm|nA|mm|cm|µC|M\b|B\b|h\b|kg\b)/g, "$1\u00A0$2");
  const font = o.font || B, size = o.size || 21, color = o.color || INK;
  const re = /(\*\*[^*]+\*\*|\*[^*]+\*|\^\{[^}]+\}|_\{[^}]+\}|\[(?:published|typical range|estimate)[^\]]*\])/g;
  const out = []; let last = 0, m;
  const mk = (t, extra = {}) => new TextRun({ text: t, font, size, color, bold: o.bold, italics: o.italics, ...extra });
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

// Notice page
push(new Paragraph({ children: [new TextRun({ text: "Important notice", font: HSB, size: 28, color: INK })], spacing: { after: 160 } }));
push(P("This study supports an initial investment-committee discussion on a proposed ion beam projection lithography (IBPL) equipment venture. It is not investment advice, a fairness or valuation opinion, or an offer of securities.", { size: 19 }));
push(P("The study uses public sources accessed on " + DATE + " (Appendix B) and the assumptions in Section 07. Commercial market-research publishers disagree widely and disclose little method; this study therefore shows their figures as ranges. All forward-looking figures are estimates with material uncertainty. Independent technical, intellectual-property (IP) and commercial due diligence is necessary before any commitment.", { size: 19 }));
push(P("Currency: US dollars (USD), real 2026 terms, unless stated. Australian-dollar equivalents use USD 0.65 per AUD [estimate; spot traded 0.64–0.66 in early December 2026, published].", { size: 19 }));
push(spacer(120));
push(new Paragraph({ children: [new TextRun({ text: "How to read the numbers", font: HSB, size: 22, color: INK })], spacing: { after: 100 } }));
push(table([2400, CONTENT_W - 2400], ["Tag", "Meaning"], [
  ["[published]", "Value from a named public source in Appendix B. Market-research values carry the qualifier “market research”."],
  ["[typical range]", "Industry-typical range from several sources and practice. Not tied to one source. Confirm for the specific case."],
  ["[estimate]", "Assumption or model output of this study. Test it in due diligence."],
], { size: 15 }));
push(spacer(200));
push(new Paragraph({ children: [new TextRun({ text: "Document control", font: HSB, size: 22, color: INK })], spacing: { after: 100 } }));
push(table([1400, 2400, 3038, 2800], ["Version", "Date", "Status", "Prepared by"], [["0.9", DATE, "Draft for discussion", "Chenglong Xu"]], { size: 15 }));
push(spacer(200));
push(new Paragraph({ children: [new TextRun({ text: "Model reproducibility", font: HSB, size: 22, color: INK })], spacing: { after: 100 } }));
push(P("A deterministic Python model (ibpl_model.py, with a self-test) produces every financial and physics figure in this study. The charts come from the same output file. A change to one assumption therefore flows through every table and chart without manual edits.", { size: 19 }));

// Contents
push(new Paragraph({ pageBreakBefore: true, children: [new TextRun({ text: "Contents", font: HSB, size: 40, color: INK })], spacing: { after: 280 },
  border: { bottom: { style: BorderStyle.SINGLE, size: 6, color: ORANGE, space: 10 } } }));
const TOC_PLACE = C.length; // contents lines inserted here later

// ===== 01 Executive summary =====
push(H1("Executive summary"));
push(LEAD("**The question.** Is a new ion beam projection lithography tool a sound equipment-development investment for a 2027 start?"));
push(callout("VERDICT: CONDITIONAL — BUY THE OPTION, NOT THE PROGRAMME", [
  "**Technically feasible** as a maskless multi-beam ion platform. **Not feasible** as a stencil-mask IPL scanner for leading-edge chip production.",
  `**Commercially viable** only as a specialist tool for implantation and resistless patterning in quantum, photonics and research markets.`,
  `**Not underwritable today** as a full-programme equity case: base IRR ${pct(base.irr, 0)} against a 25 % venture hurdle; probability-weighted NPV ${sgn(RA.rnpv)} at 25 %.`,
  `**Recommendation:** fund Phase 0 (US$1.5 M, six months). Release Phase 1 capital only when the five Gate 0 conditions in Section 09 are met.`,
]));
push(spacer(200));
push(kpis([
  { label: "Peak funding, base case", value: usd(base.peak_funding), sub: `${aud(base.peak_funding)} · [estimate]` },
  { label: "Base-case IRR (exit 2036)", value: pct(base.irr, 0), sub: `MOIC ${base.moic.toFixed(1)}× · [estimate]` },
  { label: "Probability of success", value: pct(RA.p_success, 0), sub: "all three gates · [estimate]" },
  { label: "Risk-adjusted NPV at 25 %", value: sgn(RA.rnpv), sub: "probability-weighted · [estimate]" },
]));
push(spacer(160));
push(H2("Key findings"));
push(numbered([
  `**The leading edge is closed to ion projection.** The industry chose EUV over ion projection lithography in Q4 2001 [published]. ASML shipped its first production High-NA EUV scanner (EXE:5200B, 175 wafers per hour specification) in Q2 2025 [published] and reported €32.7 B net sales for 2025 [published]. No new entrant can realistically fund a competing scanner, mask and resist ecosystem. This study rejects that configuration.`,
  `**Ions have real physical advantages.** A 10 keV He^{+} ion has a de Broglie wavelength of ${sci(wl["He+@10keV"])} nm [estimate; calculated], so diffraction is irrelevant. Helium-ion lithography shows about 60× lower proximity effect than electron-beam lithography in HSQ resist [published]. Ions also pattern without resist: they implant, mill and intermix.`,
  `**Shot noise removes the speed argument.** Counting statistics set the dose, not resist sensitivity. A 20 nm feature at 10 % (3σ) dose noise needs about 9 × 10^{14} ions/cm^{2} [estimate; calculated]. At 100 nA, that is about ${thr[3].cm2_per_h.toFixed(1)} cm^{2}/h. Ion resist lithography is therefore a precision tool, not a volume tool.`,
  `**The investable product is a maskless multi-beam ion platform.** The lead application is maskless implantation (about ${f0(Number(thr[1].cm2_per_h.toPrecision(2)))} cm^{2}/h at 10^{12} ions/cm^{2} and 100 nA [estimate]). Resistless 3D patterning and small-area lithography follow. The heritage is proven: the EU CHARPAN project ran 43,000 programmable ion beamlets with a 12.5 nm spot at 10 keV H^{+} [published].`,
  `**The market is niche but real.** Quantum devices, photonic masters, national nanofabrication facilities and specialty devices need 14–29 tools per year by 2035 [estimate]. At US$9 M per tool, that is US$126–261 M per year of equipment [estimate], next to a focused-ion-beam market of US$1.16–1.78 B in 2025 [published; market research].`,
  `**Returns are adequate only with structure.** Base case: peak funding ${usd(base.peak_funding)}, EBITDA break-even ${base.ebitda_breakeven_year}, exit at 4× 2036 revenue of ${usd(base.rev_exit_year)}. IRR ${pct(base.irr, 0)}, MOIC ${base.moic.toFixed(1)}×, NPV ${sgn(base.npv25)} at 25 % and ${sgn(base.npv15)} at 15 % [estimate]. Bull case IRR ${pct(bull.irr, 0)}; bear case ${pct(bear.irr, 0)}. Non-dilutive funding for 35 % of R&D lifts the base IRR to ${pct(st.irr, 0)} [estimate].`,
  `**Three technical risks decide the case.** (1) Ion sputter erosion of the programmable aperture plate. (2) Brightness of a broad, mass-selected, multi-species ion source. (3) Coulomb blur at useful beam current. All three are testable in Phase 1 for about US$${f0(cumAt(base, 2028))} M cumulative, before the full demonstrator build [estimate].`,
]));
push(H2("What the investor buys"));
push(P(`The investor buys a staged option on a capability the industry already built once and set aside. The aperture-plate technology that began in ion projection now writes the industry’s EUV masks: IMS Nanofabrication, its main developer, was valued at about US$4.3 B in 2023 [published]. The option has value because the downside is bounded by gates. It loses value if the programme commits capital ahead of evidence.`));
push(P(`The base case does not clear a 25 % venture hurdle. It clears a 15 % strategic hurdle. A strategic co-investor (an ion-beam, electron-beam or implant OEM) therefore improves the case twice: it lowers the cost of capital, and it raises the exit multiple.`));

// ===== 02 Technology =====
push(H1("Technology and state of the art"));
push(LEAD("Ion beam projection lithography forms an image with ions instead of photons or electrons. The idea is forty years old. What has changed is the programmable aperture plate, which removes the stencil mask that made the original concept fail."));
push(H2("How the technology works"));
push(P("In the classical configuration, a broad ion beam (H^{+} or He^{+}, 10–100 keV) illuminates a **stencil mask**: a thin membrane with open holes. Electrostatic lenses demagnify the transmitted pattern, typically 4×, onto a resist-coated wafer. The European MEDEA programme built this tool in 1997–2001 and resolved 50 nm lines and spaces with a helium-ion projector [published]."));
push(P("In the maskless configuration, a **programmable aperture plate** replaces the stencil mask. The plate is a silicon membrane with tens of thousands of apertures. A CMOS circuit under each aperture deflects (blanks) its beamlet on or off. The optics demagnify the array 100–200× onto the substrate, and the stage scans while the data path switches the beamlets. This is the architecture of today’s multi-beam e-beam mask writers. The EU CHARPAN project (2005–2009) ran it with ions [published]."));
push(...figure("fig_architecture.png", "Reference architecture of the proposed multi-beam ion platform. Orange blocks are new or ion-specific subsystems; the rest adapts mature electron-beam or FIB practice. Parameter ranges are [estimate]."));
push(H2("Why ions: advantages and physical limits"));
push(caption("Table", "Ions compared with electrons and EUV photons for nanoscale patterning."));
push(table([2100, 2600, 2300, 2638], ["Property", "Ions (He^{+}, Ar^{+}, dopants)", "Electrons (EBL)", "Implication for the venture"], [
  ["Wavelength", `${sci(wl["He+@10keV"])} nm (He^{+}, 10 keV) [estimate; calculated]`, `${sci(wl["e-@100keV"])} nm (100 keV) [estimate; calculated]`, "Diffraction never limits resolution. Optics aberrations and source size do."],
  ["Proximity effect", "Very low: negligible backscatter, narrow forward cone", "High: backscatter spreads dose over micrometres", "About 60× lower proximity effect in HSQ [published]. Dense patterns need little correction."],
  ["Resist sensitivity", "High: dense energy deposition", "Lower", "No throughput benefit at small CD: shot noise sets the dose (Section 04)."],
  ["Resistless modes", "Implant, mill, intermix, deposit, 3D grey-scale", "Limited (beam-induced deposition)", "The main commercial wedge: one tool, several process steps removed."],
  ["Substrate effects", "Implanted species, amorphisation, sputtering", "Heating, charging", "A risk for some devices; the function itself for doping and colour centres."],
  ["Space charge", "Worse: heavy, slow particles", "Moderate", "Limits useful total current. Phase 1 must measure blur against current."],
], { size: 14 }));
push(H2("History: what failed, and what survived"));
push(P("The MEDEA ion projection programme targeted 50 nm resolution in a 12.5 mm field at 4× demagnification [published]. Its main obstacles were the stencil mask and image distortion. A stencil mask cannot hold an isolated island, such as the centre of a ring, so every such layer needs two complementary masks [published]. Mask heating, membrane distortion, ion-optic aberrations and space charge added error [published]. In Q4 2001 the industry chose EUV and ended further ion projection development [published]."));
push(P("IMS Nanofabrication, the Vienna company behind the MEDEA tool, renamed itself in 2001 and moved to programmable multi-beam patterning [published]. With ions, CHARPAN showed 4,008 and then about 40,000 beamlets; 43,000 beamlets at 10 keV H^{+} with a 12.5 nm spot; and resistless Ar^{+} milling of photonic structures 100 nm and 250 nm deep in silicon [published]. With electrons, the same architecture became the multi-beam mask writer. The third generation, MBMW-301 (2023), targets the 2 nm node and High-NA EUV masks [published]. Intel sold 20 % of IMS to Bain Capital and 10 % to TSMC in 2023, both at about US$4.3 B enterprise value [published]."));
push(callout("THE LESSON FOR INVESTORS", [
  "The enabling hardware for maskless ion patterning exists and is proven with ions. It went commercial with electrons because mask writing paid. A new ion venture succeeds only if it finds markets where ions do something electrons cannot do: put atoms in place, or remove material without resist.",
], { accent: BLUE }));
push(H2("State of the art in 2026"));
push(P("Capital is again flowing into post-EUV patterning. Figure 2 compares resolution and areal throughput across approaches. The table that follows places the proposed platform among current technologies and recent funding events."));
push(...figure("fig_landscape.png", "Indicative resolution and areal throughput by technology. Grey boxes are order-of-magnitude [typical range]; the orange box is this study’s target at 10–100 nA, with three process modes at 100 nA [estimate; calculated]."));
push(caption("Table", "Patterning technologies and recent developments relevant to this venture (December 2026)."));
push(table([2050, 2350, 3100, 2138], ["Technology", "Lead players", "Status and recent evidence", "Relevance"], [
  ["0.33 NA and High-NA EUV", "ASML", "First production High-NA EXE:5200B shipped Q2 2025 [published]; Intel completed acceptance in December 2025 [published]; about US$400 M per tool [published; press estimate].", "Defines the leading edge. Not a target."],
  ["Nanoimprint (NIL)", "Canon (FPA-1200NZ2C)", "First tool shipped to the Texas Institute for Electronics, September 2024 [published]; price about one tenth of EUV, per Canon’s CEO [published].", "A customer: NIL needs master templates."],
  ["Multi-beam e-beam mask writers", "IMS Nanofabrication; NuFlare", "MBMW-301 in production for leading-edge masks [published]; IMS above 30 % of the multi-beam e-beam market [published; market research].", "Architecture source; potential partner or competitor."],
  ["Multi-column e-beam direct write", "Multibeam Corp.", "First production system shipped to SkyWater [published]; MBX order from Taiwan, July 2026 [published]; US CHIPS letter of intent up to US$140 M, July 2026 [published].", "Closest business-model analogue."],
  ["Single-beam EBL", "Raith, JEOL, Elionix", "Mature research and prototyping tools.", "Incumbent in research facilities."],
  ["FIB, HIM, multi-species FIB", "Zeiss, Thermo Fisher, Hitachi, Raith, Ionoptika", "Raith VELION: Ga-free Si/Ge/Au beams, 5.7 nm Si^{++} beam at 35 keV [published]. Ionoptika Q-One: single-ion implantation, up to 98 % confidence [published; vendor claim].", "Direct incumbents in quantum implantation. Serial, therefore slow."],
  ["Emerging alternatives", "Substrate; xLight; Lace Lithography", "Substrate (accelerator X-ray): US$100 M at about US$1 B, October 2025 [published]. xLight (FEL EUV source): US$150 M CHIPS award, June 2026 [published]. Lace (neutral helium atom beam): US$40 M Series A, March 2026; pilot-fab test tool around 2029 [published].", "Valuation evidence and competition for the same investors."],
], { size: 14 }));

// ===== 03 Market =====
push(H1("Market assessment"));
push(LEAD("The tool cannot win in high-volume chip production. It can win in markets that value atomic placement, resistless processing and flexibility more than wafers per hour."));
push(H2("Why high-volume manufacturing is out of reach"));
push(P("Semiconductor equipment is a large and growing market. SEMI forecast US$125.5 B of total equipment sales in 2025 (July 2025) and US$145 B for 2026 and US$156 B for 2027 (December 2025) [published]. Lithography inside that market belongs to one supplier at the leading edge. ASML reported €32.7 B of 2025 net sales at 52.8 % gross margin, and guided €34–39 B for 2026 [published]."));
push(P("A lithography tool for chip production must fit an ecosystem of masks, resists, metrology, design rules and yield learning. That ecosystem took decades and tens of billions of dollars for EUV. The physics in Section 04 also caps the ion tool at a few square centimetres per hour in resist mode. The study therefore excludes leading-edge production from the addressable market."));
push(H2("Where ions win"));
push(caption("Table", "Target segments, buyer need and estimated tool demand in 2035."));
push(table([1900, 2350, 2300, 1900, 1188], ["Segment", "Job to be done", "Why multi-beam ions", "Incumbent today", "Tools/yr, 2035"], [
  ["Quantum devices", "Place donors (P, Sb), colour centres (NV, SnV, Si vacancy) and erbium at nanometre precision across chip-scale arrays", "Maskless, isotope-selected, parallel implantation; no resist on the qubit layer", "Single-beam implant FIB; e-beam mask plus broad implant; AFM nanostencil", "4–8 [estimate]"],
  ["Photonics, AR and NIL masters", "Originate grey-scale, slanted and 3D masters; metasurfaces in hard materials", "Resistless 3D sculpting; low proximity effect on insulators", "Grey-scale EBL plus etch; single-beam FIB", "3–6 [estimate]"],
  ["National and corporate nanofabrication facilities", "One flexible tool for many users and materials", "Several process modes; Ga-free", "Single-beam EBL, HIM, multi-species FIB", "5–10 [estimate]"],
  ["Specialty devices", "MEMS/NEMS, nanopores, sensors, defect engineering, trusted low-volume parts", "Direct-write doping and modification without masks", "FIB, EBL, conventional implant", "2–5 [estimate]"],
  ["**Total**", "", "", "", "**14–29 [estimate]**"],
], { size: 14 }));
push(P("Two remarks on the quantum segment. First, deterministic placement of single ions needs per-site detection. A 2025 roadmap lists placement precision of 15 nm or better as not yet demonstrated [published]. A multi-beam tool gives parallel, Poisson-limited placement; deterministic placement needs on-chip detectors per site, which is an R&D programme in its own right. Second, quantum hardware budgets follow funding cycles. The demand estimate therefore keeps quantum below a third of total units."));
push(H2("Market size"));
push(...figure("fig_market.png", "Adjacent markets in 2025 [published; market research, ranges across publishers] and this study’s serviceable addressable market (SAM) for multi-beam ion tools in 2035 [estimate]."));
push(P(`The serviceable addressable market (SAM) for equipment is US$126–261 M per year in 2035 [estimate]: 14–29 tools at US$9 M. Service adds about 9 % of the installed base value each year [typical range 8–12 %]. The base case sells 9 tools in 2036, about one third to two thirds of SAM units. This share is high, because the venture would be the only multi-beam ion supplier. The bear case (4 tools in 2036) tests a world where single-beam tools and electron-beam alternatives hold most of the demand.`));
push(H2("Pricing"));
push(P("The base-case average selling price (ASP) is US$9 M [estimate]. High-end single-beam EBL and multi-species FIB systems sell in the low-to-high single-digit US$ millions [estimate; confirm with vendor quotations]. A multi-beam ion tool sells on capability that no single-beam tool offers, but its buyers are research-funded. The bear case uses US$7 M and the bull case US$11 M."));
push(H2("Evidence required before commitment"));
push(bullets([
  "At least three paid application studies or letters of intent, from at least two segments, before Gate 0.",
  "Willingness-to-pay interviews with 20 or more buyers: quantum hardware companies, NIL master houses, national facilities.",
  "Two beta customers with deposits before the end of Phase 1.",
]));

// ===== 04 Technical feasibility =====
push(H1("Technical feasibility"));
push(LEAD("The platform is buildable. Most subsystems adapt proven electron-beam and FIB practice. Three ion-specific subsystems carry the risk, and Phase 1 must test them first."));
push(H2("Target specification"));
push(caption("Table", "Target specification by development gate. All targets are [estimate] unless marked."));
push(table([2500, 1950, 1950, 1950, 1288], ["Parameter", "Demonstrator (G1, 2029)", "Beta (G2, 2031)", "Product (G3, 2033)", "Reference"], [
  ["Active beamlets", "≥ 4,096", "≥ 16,384", "43,000–65,536", "CHARPAN 43,000 [published]"],
  ["Beam energy", "10–30 keV", "10–50 keV", "5–75 keV", ""],
  ["Ion species", "He^{+}, Ar^{+}", "+ H^{+}, Ne^{+}, Xe^{+}", "+ P^{+}, Sb^{+}, Er^{+}, Si^{+} (mass-selected)", ""],
  ["Beamlet size (FWHM)", "≤ 20 nm", "≤ 15 nm", "≤ 12 nm", "CHARPAN 12.5 nm [published]"],
  ["Placement, stitched (3σ)", "≤ 10 nm", "≤ 5 nm", "≤ 3 nm", ""],
  ["Dose uniformity over field", "≤ 3 %", "≤ 1.5 %", "≤ 1 %", ""],
  ["Total current at substrate", "≥ 10 nA", "≥ 30 nA", "≥ 100 nA", ""],
  ["Aperture-plate life at operating dose", "≥ 200 h", "≥ 1,000 h", "≥ 4,000 h, field-replaceable", ""],
  ["Substrate", "100 mm and pieces", "150 mm", "200 mm, SEMI-standard handling", ""],
], { size: 14 }));
push(H2("Throughput and stochastic limits"));
push(P(`Areal throughput equals current divided by dose. Dose depends on the process mode, and shot noise sets a floor for resist exposure. The table below gives the model results. The numbers are physics, not engineering targets: they assume all current reaches useful pattern area.`));
push(caption("Table", "Areal throughput by process mode at 10 nA and 100 nA total current [estimate; calculated]."));
push(table([3900, 1900, 1900, 1938], ["Process mode and dose", "10 nA (cm²/h)", "100 nA (cm²/h)", "150 mm wafers/h at 100 nA"],
  [0, 2, 4].map((i, k) => [THR_LABEL[k], fmtT(thr[i].cm2_per_h), fmtT(thr[i + 1].cm2_per_h), fmtT(thr[i + 1].wafers150_per_h)]),
  { size: 14, align: [AlignmentType.LEFT, AlignmentType.RIGHT, AlignmentType.RIGHT, AlignmentType.RIGHT] }));
push(P("Three conclusions follow. Sparse implantation runs at wafer scale (about 13 wafers of 150 mm per hour at 100 nA). Resist exposure of 20 nm features suits small fields: devices, masters and prototypes, not full wafers. Resistless milling suits square-millimetre areas: photonic elements, nanopores and repairs."));
push(H2("Technology readiness"));
push(caption("Table", "Technology readiness level (TRL, ISO 16290 scale) by subsystem [estimate]."));
push(table([2300, 2700, 900, 900, 2838], ["Subsystem", "Best analogue", "TRL now", "TRL at G1", "Main risk"], [
  ["Gas plasma ion source (H, He, Ne, Ar, Xe)", "CHARPAN; production implanters", "5", "6", "Brightness and stability at broad-beam illumination"],
  ["Mass-selected dopant source (P, Sb, Er)", "LMAIS FIB; implanter analysers", "3–4", "5", "Usable current after mass selection"],
  ["Programmable aperture plate for ions", "IMS mask writers (electrons, TRL 9); CHARPAN (ions)", "4", "6", "Sputter erosion, redeposition, charging"],
  ["Projection optics (×100–200)", "MEDEA and CHARPAN columns", "5", "6", "Aberrations and Coulomb blur at high current"],
  ["Stage and interferometry", "Commercial EBL stages", "8–9", "9", "Supplier lead time only"],
  ["Data path", "Multi-beam mask-writer class", "6–7", "7", "Licence or rebuild; bandwidth"],
  ["Charge neutralisation", "HIM electron flood", "6", "7", "Placement on insulators"],
  ["Process library", "Academic literature", "4", "5", "Repeatability across materials"],
], { size: 14 }));
push(H2("Critical risks and the tests that decide them"));
push(caption("Table", "Killer risks, discriminating tests and kill thresholds for Phase 1 [estimate]."));
push(table([2000, 2500, 2800, 2338], ["Risk", "Why it matters", "Discriminating test", "Kill threshold"], [
  ["Aperture-plate erosion", "Ions sputter the blanking plate. Aperture size drift changes dose per beamlet.", "Expose instrumented aperture coupons to 10 keV He^{+} and Ar^{+} at operating flux. Measure aperture size by SEM every 50 h.", "> 2 % size drift per 200 h with He^{+}, and no working mitigation (upstream shaping plate, coatings)."],
  ["Source brightness", "Broad, mass-selected beams lose current. Implant throughput falls with it.", "Measure reduced brightness, energy spread and 8 h current stability per species.", "< 10 nA usable at the substrate for P^{+} or Sb^{+}."],
  ["Coulomb blur", "Blur grows with total current. Slow ions suffer more than electrons.", "Measure beamlet size against total current from 1 nA to 100 nA.", "> 20 nm blur at 30 nA."],
  ["Placement and stitching", "Field-to-field errors break devices and masters.", "Overlay test on calibrated marks across 100 mm.", "> 10 nm (3σ) after calibration."],
  ["Charging on insulators", "Fused-silica masters and diamond charge up and deflect beamlets.", "Pattern fused silica with electron-flood neutralisation; measure placement.", "> 15 nm placement error."],
  ["Substrate damage", "Helium bubbles and amorphisation degrade devices.", "Cross-section TEM; Raman and photoluminescence of colour centres.", "Damage that the target device cannot anneal out."],
], { size: 14 }));
push(H2("Intellectual property and freedom to operate"));
push(P("IMS Nanofabrication holds the deepest patent estate on programmable aperture plates and ion multi-beam patterning. Patents run 20 years from filing, so filings from the CHARPAN era (about 2000–2009) have lapsed or are lapsing. Later improvement patents on aperture-plate design, data paths and calibration run into the 2040s [typical range; confirm with a patent search]. A freedom-to-operate opinion is a Gate 0 condition. Three routes exist: a licence from IMS, a partnership with IMS or another OEM, or a design-around (for example, MEMS deflector arrays). The route chosen changes the cost base and the likely acquirer."));

// ===== 05 Competitive =====
push(H1("Competition and strategic position"));
push(LEAD("The venture competes against serial tools that are good enough today, and against well-funded new approaches that compete for the same capital."));
push(H2("Competitive map"));
push(caption("Table", "Competing solutions by segment and the venture’s wedge."));
push(table([2100, 2600, 2500, 2438], ["Segment", "Competing solution", "Its limit", "The venture’s wedge"], [
  ["Quantum devices", "Single-ion FIB implanters (for example Ionoptika Q-One); EBL plus broad implant", "Serial writing; resist on qubit layers; mask steps", "Parallel, isotope-selected, resist-free implantation"],
  ["Photonics and NIL masters", "Grey-scale EBL plus dry etch; single-beam FIB", "Several process steps; proximity correction; slow FIB", "One-step resistless 3D in hard materials"],
  ["Nanofabrication facilities", "Single-beam EBL; HIM; multi-species FIB (Raith VELION, Zeiss ORION NanoFab)", "One beam; limited modes per tool", "Many modes and species, multi-beam speed"],
  ["Electron alternatives", "Multi-beam and multi-column e-beam (IMS, Multibeam)", "No implantation or resistless removal", "Ion-only functions; partner rather than fight"],
  ["New entrants", "Lace (atom beam); Substrate (X-ray)", "Target chip production, years from product", "Different market; same investor attention"],
], { size: 14 }));
push(H2("Likely partners and acquirers"));
push(bullets([
  "**Ion- and electron-beam OEMs:** Zeiss, Thermo Fisher, Hitachi High-Tech, JEOL, Raith. A multi-beam ion tool extends their product lines.",
  "**Implant OEMs:** Applied Materials and Axcelis. Maskless implantation is adjacent to their core business.",
  "**IMS Nanofabrication** (Intel, Bain Capital, TSMC): owns the architecture. A partner, a licensor, or a blocker.",
  "**Strategic users:** quantum hardware companies and photonics foundries as co-development partners with rights of first refusal.",
]));
push(H2("Valuation reference points"));
push(caption("Table", "Transactions and funding rounds that frame value [published unless marked]."));
push(table([2600, 1700, 2700, 2638], ["Company", "Date", "Event", "Read-across"], [
  ["IMS Nanofabrication", "June 2023", "20 % stake to Bain Capital at about US$4.3 B [published]", "Category leader in multi-beam mask writing"],
  ["IMS Nanofabrication", "September 2023", "10 % stake to TSMC at the same value [published]", "Strategic users pay for supply security"],
  ["IMS Nanofabrication", "2023", "Revenue about US$654 M [published; aggregator estimate, unverified]", "Implies about 6.6× revenue [estimate]"],
  ["Substrate", "October 2025", "US$100 M at about US$1 B, pre-revenue [published]", "Narrative premium for US lithography"],
  ["Lace Lithography", "March 2026", "US$40 M Series A [published]", "Atom-beam patterning; pilot tool about 2029"],
  ["xLight", "June 2026", "US$150 M CHIPS award, final [published]", "Public money for lithography sources"],
  ["Multibeam", "July 2026", "CHIPS letter of intent up to US$140 M; equity stake to the US Government [published]", "Non-dilutive funding with strings"],
], { size: 14 }));
push(H2("Defensibility"));
push(P("Moats in this business come from four sources: ion-tolerant aperture-plate design and processing; calibrated process libraries for each species and material; application data from the installed base; and service. None exists on day one. The applications lab (Section 06) builds the second and third early."));

// ===== 06 Development plan =====
push(H1("Development plan and operating model"));
push(LEAD("Retire the killer risks first, build second. The plan spends the least money on the riskiest questions, and it starts earning revenue from an applications lab before the first tool ships."));
push(...figure("fig_roadmap.png", "Development roadmap and decision gates G0–G3 [estimate]."));
push(caption("Table", "Phases, scope and cumulative capital at each gate (base case) [estimate]."));
push(table([1700, 1500, 3700, 1300, 1438], ["Phase", "Timing", "Scope", "Cumulative capital", "Exit gate"], [
  ["0  Validation", "H1 2027", "IP freedom to operate; 20+ customer interviews; paid application studies; architecture freeze; core hires", "US$1.5 M", "G0"],
  ["1  Risk retirement and demonstrator", "H2 2027 – 2029", "Erosion, source and Coulomb tests by end-2028 (review R1); then a 4,096-beamlet demonstrator", `${usd(cumAt(base, 2028))} at R1; ${usd(cumAt(base, 2029))} at G1`, "G1"],
  ["2  Beta and applications lab", "2030 – 2031", "Two beta tools at lead customers; patterning-as-a-service lab", usd(cumAt(base, 2031)), "G2"],
  ["3  Launch and scale-up", "2032 – 2033", "Product release; manufacturing bay; field service", usd(cumAt(base, 2033)), "G3"],
], { size: 14 }));
push(H2("Business model"));
push(bullets([
  "**Tools:** direct sale; 30 % deposit with order, balance on acceptance [typical range].",
  "**Service:** annual contracts after warranty, about 9 % of tool value per year [typical range 8–12 %].",
  `**Applications lab:** paid patterning and implantation runs from 2030. Base revenue grows from US$0.5 M (2030) to US$7 M (2036) [estimate]. The lab finds customers, proves recipes and builds the process library.`,
]));
push(H2("Organisation"));
push(P("Headcount grows from about 20 (2027) to about 60 (2030) and about 90 (2033) [estimate]. The critical early hires are: a charged-particle optics lead; an aperture-plate (CMOS and MEMS) lead; an ion-source physicist; a data-path engineer; a systems engineer; and an applications scientist with quantum or photonics process experience. The first two roles are scarce worldwide. Failure to hire them is a Gate 0 stop."));
push(H2("Supply chain and export control"));
push(P("The aperture plate is the single point of failure. It needs a CMOS wafer run plus MEMS post-processing at a specialty foundry, with a qualified second source by Gate 2. Stages, vacuum hardware, high-voltage electronics and ion-source components are available from established suppliers. Lithography and implant equipment can fall under multilateral and national export controls. A classification opinion is part of Phase 0."));
push(H2("Location and non-dilutive funding"));
push(P("Location changes the funding mix. In the United States, CHIPS research awards have reached lithography ventures (xLight US$150 M; Multibeam letter of intent up to US$140 M) [published], but recent terms include a government equity stake [published]. In the European Union, Lace Lithography grew from EU-funded research (NanoLACE, €3.36 M) [published]. In Australia, the R&D Tax Incentive gives a refundable offset of the company tax rate plus 18.5 % (43.5 % at a 25 % rate) to companies with aggregated turnover below A$20 M [published]. The structured case assumes non-dilutive support for 35 % of R&D to 2032 [estimate]."));

// ===== 07 Financial =====
push(H1("Financial analysis"));
push(LEAD(`The base case reaches EBITDA break-even in ${base.ebitda_breakeven_year} after ${usd(base.peak_funding)} of peak funding. It returns ${pct(base.irr, 0)} IRR at a 4× revenue exit. Returns depend most on unit volume, schedule and exit multiple.`));
push(H2("Basis of preparation"));
push(bullets([
  "Annual model, 2027–2038, USD millions in real 2026 terms. Exit valuation at the end of 2036 (year 10).",
  "Free cash flow = EBIT − tax + depreciation − capital expenditure − change in working capital.",
  "Valuation: NPV of free cash flow plus exit value at 25 % (venture hurdle [typical range 25–40 %]) and 15 % (strategic investor) [estimate].",
  "Tax at 25 % with loss carry-forward [estimate]. Non-dilutive funding appears only in the structured case.",
]));
push(H2("Key assumptions"));
const ex = (s) => s.inputs;
push(caption("Table", "Scenario assumptions. All values are [estimate] unless marked."));
push(table([3200, 1500, 1500, 1500, 1938], ["Assumption", "Bear", "Base", "Bull", "Basis"], [
  ["Tool ASP (US$ M)", f1(ex(bear).asp), f1(ex(base).asp), f1(ex(bull).asp), "Section 03"],
  ["Beta tools: price as share of ASP", "60 %", "60 %", "60 %", "Two units at G2"],
  ["Tools sold in 2036", f0(bear.units[yi(2036)]), f0(base.units[yi(2036)]), f0(bull.units[yi(2036)]), "SAM 14–29 units"],
  ["Tools sold 2031–2036, cumulative", f0(unitsSum(bear, 2031, 2036)), f0(unitsSum(base, 2031, 2036)), f0(unitsSum(bull, 2031, 2036)), ""],
  ["Schedule slip", "+1 year", "none", "none", ""],
  ["Steady-state tool gross margin", pct(ex(bear).gm_steady), pct(ex(base).gm_steady), pct(ex(bull).gm_steady), "ASML 2025: 52.8 % [published]"],
  ["Service revenue, share of installed base", "9 %", "9 %", "9 %", "[typical range 8–12 %]"],
  ["Applications lab revenue 2036 (US$ M)", f1(bear.apps_rev[yi(2036)]), f1(base.apps_rev[yi(2036)]), f1(bull.apps_rev[yi(2036)]), ""],
  ["Development R&D 2027–2032 (US$ M)", f0(ex(base).rnd_fixed.reduce((a, b) => a + b)), f0(ex(base).rnd_fixed.reduce((a, b) => a + b)), f0(ex(base).rnd_fixed.reduce((a, b) => a + b)), "Then max(US$16 M, 14 % of revenue)"],
  ["Working capital", "25 %", "25 %", "25 %", "Of incremental revenue [typical range]"],
  ["Exit multiple (EV / 2036 revenue)", `${ex(bear).exit_multiple}×`, `${ex(base).exit_multiple}×`, `${ex(bull).exit_multiple}×`, "IMS implied about 6.6× [estimate]"],
], { size: 14, align: [AlignmentType.LEFT, AlignmentType.RIGHT, AlignmentType.RIGHT, AlignmentType.RIGHT, AlignmentType.LEFT] }));
push(H2("Results by scenario"));
const irrS = (s) => (s.irr === null ? "n/a" : pct(s.irr, 1));
push(caption("Table", "Scenario results (US$ M unless stated) [estimate]."));
push(table([3138, 1600, 1600, 1600, 1700], ["Metric", "Bear", "Base", "Bull", "Base + 35 % grants"], [
  ["Peak funding", f0(bear.peak_funding), f0(base.peak_funding), f0(bull.peak_funding), f0(st.peak_funding)],
  ["Peak funding (A$ M)", f0(bear.peak_funding / FX), f0(base.peak_funding / FX), f0(bull.peak_funding / FX), f0(st.peak_funding / FX)],
  ["EBITDA break-even year", String(bear.ebitda_breakeven_year ?? "after 2038"), String(base.ebitda_breakeven_year), String(bull.ebitda_breakeven_year), String(st.ebitda_breakeven_year)],
  ["Revenue 2036", f0(bear.rev_exit_year), f0(base.rev_exit_year), f0(bull.rev_exit_year), f0(st.rev_exit_year)],
  ["EBITDA 2036", f0(bear.ebitda_exit_year), f0(base.ebitda_exit_year), f0(bull.ebitda_exit_year), f0(st.ebitda_exit_year)],
  ["Exit enterprise value, end-2036", f0(bear.exit_value), f0(base.exit_value), f0(bull.exit_value), f0(st.exit_value)],
  ["NPV at 25 %", f0(bear.npv25), f0(base.npv25), f0(bull.npv25), f0(st.npv25)],
  ["NPV at 15 %", f0(bear.npv15), f0(base.npv15), f0(bull.npv15), f0(st.npv15)],
  ["IRR", irrS(bear), irrS(base), irrS(bull), irrS(st)],
  ["MOIC", `${bear.moic.toFixed(1)}×`, `${base.moic.toFixed(1)}×`, `${bull.moic.toFixed(1)}×`, `${st.moic.toFixed(1)}×`],
], { size: 14, firstColBold: true, align: [AlignmentType.LEFT, AlignmentType.RIGHT, AlignmentType.RIGHT, AlignmentType.RIGHT, AlignmentType.RIGHT] }));
push(...figure("fig_cash.png", "Base-case annual free cash flow, and cumulative free cash flow before exit for three scenarios [estimate]."));
push(H2("Base-case annual summary"));
const yrs = Y;
const colsY = [1500, ...yrs.map(() => Math.floor((CONTENT_W - 1500) / yrs.length))];
colsY[colsY.length - 1] = CONTENT_W - colsY.slice(0, -1).reduce((a, b) => a + b, 0);
const rowY = (lab, arr, dp = 0) => [lab, ...arr.map((v) => (Math.abs(v) < 0.05 ? "–" : (dp ? f1(v) : f0(v))))];
push(caption("Table", "Base-case annual summary, US$ M [estimate]."));
push(table(colsY, ["", ...yrs.map((y) => `’${String(y).slice(2)}`)], [
  rowY("Tools sold", base.units),
  rowY("Revenue", base.revenue),
  rowY("Gross profit", base.gross),
  rowY("R&D", base.rnd.map((v) => -v)),
  rowY("SG&A", base.sga.map((v) => -v)),
  rowY("EBITDA", base.ebitda),
  rowY("Capex", base.capex.map((v) => -v)),
  rowY("Free cash flow", base.fcf),
  rowY("Cumulative FCF", base.cum_fcf),
], { size: 13, hsize: 13, firstColBold: true, keep: true, align: [AlignmentType.LEFT, ...yrs.map(() => AlignmentType.RIGHT)] }));
push(H2("Risk-adjusted value"));
push(P("Each gate is a real chance of failure. The model stops spending at a failed gate, pays US$1 M to wind down, and recovers a salvage value: nil at G1, US$5 M of IP at G2, and one year of revenue at G3 [estimate]."));
push(caption("Table", "Probability-weighted NPV at 25 %, base case [estimate]."));
push(table([4600, 1700, 1700, 1638], ["Outcome", "Gate pass probability", "Branch probability", "Branch NPV (US$ M)"],
  RA.branches.map((b, i) => [b.outcome, i < 3 ? pct(RA.gates[i].p) : "–", pct(b.prob, 1), f0(b.npv)])
    .concat([["**Probability-weighted NPV**", "", "**100 %**", `**${f0(RA.rnpv)}**`]]),
  { size: 14, keep: true, align: [AlignmentType.LEFT, AlignmentType.RIGHT, AlignmentType.RIGHT, AlignmentType.RIGHT] }));
push(P(`The probability of passing all gates is ${pct(RA.p_success, 0)} [estimate]. With 35 % non-dilutive R&D funding, the probability-weighted NPV improves to ${sgn(RAS.rnpv)}. Neither figure is positive at 25 %. This is why the recommendation buys a staged option and not the full programme.`));
push(H2("Sensitivities"));
push(...figure("fig_tornado.png", "Change in base-case NPV at 25 % for one-at-a-time changes [estimate]."));
push(P("Unit volume, a one-year slip, ASP and the exit multiple drive value. Gross margin matters little at this scale. Non-dilutive funding is the cheapest lever that management controls."));
push(H2("What has to be true"));
push(bullets([
  `The venture sells ${f0(unitsSum(base, 2031, 2036))} tools from 2031 to 2036 at an ASP of US$9 M or more.`,
  "Phase 1 retires the three killer risks by the end of 2028 and holds the schedule.",
  "A strategic buyer values the business at 4× revenue or more in 2036.",
  "Non-dilutive funding or a strategic co-investor covers at least 30 % of development cost.",
]));

// ===== 08 Risk register =====
push(H1("Risk register"));
push(LEAD("The register ranks risks by likelihood and impact before and after mitigation. Ratings are this study’s judgement [estimate]."));
const RF = (r) => { const c = r[5]; const f = c.startsWith("Extreme") ? ORANGE : c.startsWith("High") ? "F6DED5" : c.startsWith("Medium") ? LGRAY : undefined; return [undefined, undefined, undefined, undefined, undefined, f, undefined, undefined]; };
push(caption("Table", "Principal risks, mitigation and residual rating."));
push(table([380, 1900, 1000, 900, 900, 950, 2500, 1108], ["#", "Risk", "Type", "Likelihood", "Impact", "Rating", "Mitigation", "Residual"], [
  ["1", "Aperture-plate erosion limits plate life", "Technical", "Possible", "Severe", "Extreme", "Test first (R1); upstream shaping plate; field-replaceable cartridge", "High"],
  ["2", "Mass-selected source gives too little current", "Technical", "Likely", "Major", "High", "Gas species first; dopants as a later option; source partner", "Medium"],
  ["3", "Coulomb blur caps useful current", "Technical", "Possible", "Major", "High", "Measure blur against current in Phase 1; optimise column", "Medium"],
  ["4", "Demand slower than modelled", "Market", "Likely", "Major", "High", "Applications lab revenue; pre-orders before G2; three segments", "Medium"],
  ["5", "Quantum funding cycle turns down", "Market", "Possible", "Moderate", "Medium", "Quantum below one third of units", "Low"],
  ["6", "IMS or another OEM enters ion multi-beam", "Competitive", "Possible", "Severe", "High", "FTO and licence at G0; partner rather than compete", "Medium"],
  ["7", "Key optics or aperture-plate staff not hired", "Execution", "Possible", "Severe", "High", "Hire before G0 closes; retention equity", "Medium"],
  ["8", "Single aperture-plate foundry", "Supply", "Likely", "Major", "High", "Second source qualified by G2", "Medium"],
  ["9", "Export-control classification limits sales", "Regulatory", "Possible", "Moderate", "Medium", "Classification opinion in Phase 0; design for licensability", "Low"],
  ["10", "Funding gap before break-even", "Financial", "Possible", "Severe", "High", "Tranched rounds against gates; grants; strategic investor", "Medium"],
], { size: 13, hsize: 13, zebra: false, rowFill: RF }));
push(spacer(120));
push(P("Rating scale: likelihood (rare, unlikely, possible, likely, almost certain) × impact (minor, moderate, major, severe) → low, medium, high or extreme.", { size: 17, color: INK2 }));

// ===== 09 Recommendation =====
push(H1("Recommendation and gate criteria"));
push(LEAD(`Fund Phase 0 now. Commit Phase 1 only when all Gate 0 conditions are met. Hold capital at risk to the first killer-risk review (R1, end of 2028) at about ${usd(cumAt(base, 2028))}.`));
push(callout("BOTTOM LINE", [
  `Ion beam projection lithography as a chip-production scanner is not investable. A maskless multi-beam ion platform for implantation and resistless patterning is feasible and fills a real gap. On base assumptions it needs ${usd(base.peak_funding)}, returns ${pct(base.irr, 0)} IRR, and has about a one-in-four chance of commercial success. Buy the option through Phase 0 and the first killer-risk review; do not pre-commit the programme.`,
]));

push(H2("Gate criteria"));
push(caption("Table", "Go criteria by gate. All criteria must be met to release the next tranche [estimate]."));
push(table([900, 1300, 5338, 2100], ["Gate", "Timing", "Go criteria", "Capital released"], [
  ["G0", "Mid-2027", "(1) Freedom-to-operate opinion clear, or a licence term sheet. (2) Three or more paid studies or LOIs in two or more segments. (3) Non-dilutive funding of 30 % or more of Phase 1 committed. (4) Strategic partner term sheet with co-investment. (5) Optics and aperture-plate leads hired.", `Phase 1 tranche A, to ${usd(cumAt(base, 2028))} cumulative`],
  ["R1", "End-2028", "Erosion, source and Coulomb-blur tests inside the kill thresholds set in Section 04.", `Tranche B, to ${usd(cumAt(base, 2029))} cumulative`],
  ["G1", "End-2029", "Demonstrator meets the G1 column of the target specification (Section 04). Two beta customers signed with deposits.", `Phase 2, to ${usd(cumAt(base, 2031))} cumulative`],
  ["G2", "End-2031", "Beta acceptance at two sites. Five or more orders or LOIs at 80 % or more of list price. Applications lab at US$1.5 M per year or more.", `Phase 3, to ${usd(cumAt(base, 2033))} cumulative`],
  ["G3", "End-2033", "Eight or more commercial orders cumulative. Tool gross margin 45 % or more. Service attach rate 80 % or more.", "Growth capital or exit process"],
], { size: 14, firstColBold: true }));
push(H2("Next 90 days"));
push(numbered([
  "Independent technical review of the architecture by a charged-particle optics expert without a stake in the venture.",
  "Patent landscape and freedom-to-operate opinion on programmable aperture plates and ion multi-beam methods.",
  "Twenty structured buyer interviews across quantum, photonics, nanofabrication facilities and specialty devices; three paid application studies scoped.",
  "Non-dilutive funding map for the candidate locations, with first applications drafted.",
  "Approach to two strategic partners (one beam OEM, one implant OEM) to test co-investment appetite; refresh the model with interview data and supplier quotations.",
], "nums2"));
// ===== Appendices =====
push(H1A("Appendix A", "Physics and calculation notes"));
push(H2("Wavelength"));
push(P("The non-relativistic de Broglie wavelength of an ion of mass m and kinetic energy E is λ = h / √(2mE). For electrons the model uses the relativistic momentum."));
push(caption("Table", "Wavelength by particle and energy (nm) [estimate; calculated]."));
const sp = ["H+", "He+", "Ne+", "Ar+", "Ga+"];
push(table([2338, 2400, 2400, 2500], ["Particle", "10 keV", "30 keV", "75 keV"], sp.map((s) => [s.replace("+", "^{+}"), sci(wl[`${s}@10keV`], 2), sci(wl[`${s}@30keV`], 2), sci(wl[`${s}@75keV`], 2)])
  .concat([["e^{−} (100 keV)", sci(wl["e-@100keV"], 2), "", ""], ["EUV photon (13.5 nm)", "13.5", "", ""]]), { size: 14 }));
push(H2("Shot-noise dose floor"));
push(P("Edge placement depends on the number of ions N that land in a pixel of side CD/2. Poisson statistics give a relative standard deviation of 1/√N. A 3σ limit of ε therefore needs N ≥ (3/ε)^{2}. The minimum dose is D = N / (CD/2)^{2}."));
push(caption("Table", "Minimum dose set by shot noise [estimate; calculated]."));
push(table([2000, 2000, 2400, 3238], ["Feature (CD)", "3σ dose noise", "Ions per pixel", "Dose (ions/cm² · µC/cm²)"],
  M.physics.shot_noise.map((r) => [`${r.feature_nm} nm`, pct(r.tol), f0(r.ions_per_pixel), `${sci(r.dose_ions_cm2)} · ${f0(r.dose_uC_cm2)}`]), { size: 14 }));
push(H2("Areal throughput"));
push(P("Throughput in cm²/s is I / (q·D), where I is the total current at the substrate, q the ion charge and D the dose in ions/cm². The model assumes singly charged ions and 100 % pattern fill. Real throughput is lower: stage overhead, beam calibration and partial fill reduce it."));

push(H1A("Appendix B", "Sources"));
push(P(`Public sources accessed on ${DATE}. Market-research figures come from commercial publishers with limited methodological disclosure.`, { size: 18, color: INK2 }));
const SRC = [
  ["IPL history (MEDEA, 1997–2001)", "IMS Nanofabrication, company history — https://www.ims.co.at/en/company/history/ ; SPIE Proc. 3997, “Overview of the ion projection lithography European MEDEA and international program” — https://electronicimaging.spiedigitallibrary.org/conference-proceedings-of-spie/3997/0000/Overview-of-the-ion-projection-lithography-European-MEDEA-and-international/10.1117/12.390063.full ; MRS Proceedings, “Status of ion projection lithography” — https://www.cambridge.org/core/journals/mrs-online-proceedings-library-archive/article/status-of-ion-projection-lithography/5145D538757C8BCDAE60B75A95B42075"],
  ["CHARPAN ion multi-beam results", "CORDIS final report summary — https://cordis.europa.eu/project/id/515803/reporting ; EIPBN 2008 abstract 8C-3 — https://eipbn.org/abstracts/2008/papers/8C-3.pdf ; EIPBN 2009 abstract 4A-3 — https://eipbn.org/abstracts/2009/papers/4A-3.pdf ; J. Vac. Sci. Technol. B — https://doi.org/10.1116/1.3242693"],
  ["MBMW-301", "SPIE Proc. PC12751, “MBMW-301: paving the way towards the ångström era” — https://opticalengineering.spiedigitallibrary.org/conference-proceedings-of-spie/PC12751/PC127510R/MBMW-301--paving-the-way-towards-the-angstrom-era/10.1117/12.2688204.full"],
  ["IMS stake sales (2023)", "Intel newsroom, Bain Capital — https://www.intel.com/content/www/us/en/newsroom/news/intel-sell-minority-stake-ims-bain-capital.html ; Intel newsroom, TSMC — https://newsroom.intel.com/corporate/ims-investment-sept-2023-news"],
  ["IMS revenue (aggregator)", "Preqin company profile — https://www.preqin.com/data/profile/asset/ims-nanofabrication-ag/86385"],
  ["High-NA EUV", "TrendForce, 17 July 2025 — https://www.trendforce.com/news/2025/07/17/news-asml-confirms-first-high-na-euv-exe5200-shipment-reportedly-prepping-for-intels-14a-in-2027/ ; Bits&Chips — https://bits-chips.com/article/asml-ships-first-high-na-euv-production-scanner/ ; tool price — https://www.aol.com/finance/asmls-400-million-beast-arrives-130035401.html"],
  ["ASML 2025 results and 2026 guidance", "ASML press release, 28 January 2026 — https://www.asml.com/en/news/press-releases/2026/q4-2025-financial-results"],
  ["SEMI equipment forecasts", "SEMI, July 2025 — https://www.semi.org/en/semi-press-release/semi-reports-global-total-semiconductor-equipment-sales-forecast-to-reach-125.5-billion-dollars-in-2025 ; SEMI, December 2025 — https://www.semi.org/en/semi-press-release/global-semiconductor-equipment-sales-projected-to-reach-a-record-of-156-billion-dollars-in-2027-semi-reports"],
  ["Canon nanoimprint", "Canon news release, 26 September 2024 — https://global.canon/en/news/2024/20240926.html ; price remark — https://www.tomshardware.com/tech-industry/canon-delivers-first-nanoimprint-lithography-tool-to-us-institute-backed-by-intel-samsung-darpa"],
  ["Multibeam", "GlobeNewswire, 23 July 2026 — https://www.globenewswire.com/news-release/2026/7/23/3332178/0/en/Multibeam-Secures-First-Taiwan-Order-for-Newly-Launched-MBX-Platform-The-Company-s-Second-Generation-Multi-Column-E-Beam-Lithography-System.html ; NIST, July 2026 letters of intent — https://nist.gov/news-events/news/2026/07/department-commerce-announces-letters-intent-7-companies-874-million"],
  ["Substrate", "SiliconANGLE, 28 October 2025 — https://siliconangle.com/2025/10/28/substrate-raises-100m-impossible-reinvent-chipmaking-industry/ ; Built In — https://builtin.com/articles/substrate-secures-100m-1b-valuation-20251103"],
  ["xLight", "NIST, June 2026 — https://nist.gov/news-events/news/2026/06/department-commerce-announces-finalization-chips-incentives-xlight-support"],
  ["Lace Lithography", "The Next Web, 24 March 2026 — https://thenextweb.com/news/lace-lithography-40m-series ; CORDIS project 101136719 — https://cordis.europa.eu/project/id/101136719"],
  ["Raith VELION", "Raith — https://raith.com/product/velion ; ORNL — https://www.ornl.gov/capabilities/raith-velion-multiple-ion-species-ion-beam-lithography-system/"],
  ["Ionoptika Q-One", "Adshead et al. (2023), “A high-resolution versatile focused ion implantation platform for nanoscale engineering” — https://spiral.imperial.ac.uk/bitstream/10044/1/107822/2/Adshead%20et%20al.%20-%202023%20-%20A%20High%e2%80%90Resolution%20Versatile%20Focused%20Ion%20Implantation%20Platform%20for%20Nanoscale%20Engineering.pdf"],
  ["Helium-ion lithography", "SPIE Newsroom — https://spie.org/news/6839-helium-ion-beam-lithography-for-sub-10nm-pattern-definition ; University of Southampton thesis (proximity effect) — https://eprints.soton.ac.uk/429740/1/Final_thesis.pdf"],
  ["Single-ion placement status", "“Roadmap on atomic-scale semiconductor devices” (2025) — https://arxiv.org/pdf/2501.04535"],
  ["Market research (FIB, EBL, multi-beam)", "Grand View Research — https://www.grandviewresearch.com/industry-analysis/focused-ion-beam-market-report ; Fortune Business Insights — https://www.fortunebusinessinsights.com/focused-ion-beam-market-116385 ; IMARC — https://www.marketresearch.com/IMARC-v3797/Focused-Ion-Beam-44746316/ ; Persistence Market Research — https://www.persistencemarketresearch.com/market-research/focused-ion-beam-fib-market.asp ; Global Market Insights (multi-beam) — https://www.gminsights.com/industry-analysis/multi-beam-e-beam-lithography-system-market ; Verified Market Research — https://www.verifiedmarketresearch.com/product/electron-beam-lithography-ebl-system-market/ ; Global Growth Insights — https://www.globalgrowthinsights.com/market-reports/electron-beam-lithography-system-market-121937 ; LP Information — https://www.marketresearch.com/LP-Information-Inc-v4134/Global-Electron-Beam-Lithography-Systems-40951206"],
  ["Australian R&D Tax Incentive", "ATO, rates of R&D tax incentive offset — https://www.ato.gov.au/businesses-and-organisations/income-deductions-and-concessions/incentives-and-concessions/research-and-development-tax-incentive/r-d-tax-incentive-rates-and-entitlements/rates-of-r-d-tax-incentive-offset ; business.gov.au — https://business.gov.au/grants-and-programs/research-and-development-tax-incentive/overview-of-rd-tax-incentive"],
  ["Exchange rate", "FXStreet, 11 December 2026 — https://fxstreet.com/news/aud-usd-price-forecast-downfall-extends-below-06500-as-us-dollar-extends-rally-202612110628"],
];
push(table([2300, CONTENT_W - 2300], ["Topic", "Source"], SRC, { size: 12, hsize: 13 }));

push(H1A("Appendix C", "Glossary"));
push(table([2300, CONTENT_W - 2300], ["Term", "Meaning"], [
  ["APS / aperture plate", "Silicon membrane with thousands of apertures and on-chip blanking electrodes that switch each beamlet on or off."],
  ["CD", "Critical dimension: the smallest feature width in a pattern."],
  ["EBL", "Electron-beam lithography."],
  ["EUV / High-NA EUV", "Extreme-ultraviolet lithography at 13.5 nm; High-NA uses 0.55 numerical-aperture optics."],
  ["FIB / HIM", "Focused ion beam; helium ion microscope."],
  ["FTO", "Freedom to operate: legal opinion that a product does not infringe valid third-party patents."],
  ["HSQ", "Hydrogen silsesquioxane, a high-resolution negative resist."],
  ["IPL", "Ion projection lithography, the 1990s stencil-mask concept."],
  ["LMAIS", "Liquid-metal alloy ion source, which supplies several ion species from one emitter."],
  ["MOIC / IRR / NPV", "Multiple on invested capital; internal rate of return; net present value."],
  ["NIL", "Nanoimprint lithography."],
  ["SAM", "Serviceable addressable market."],
  ["TRL", "Technology readiness level, 1 (principle) to 9 (proven in operation)."],
], { size: 14 }));

// ---------- contents ----------
const tocParas = tocEntries.map((e) => {
  const page = TOC[e.title] !== undefined ? String(TOC[e.title]) : "00";
  if (e.level === 1) {
    return new Paragraph({
      tabStops: [{ type: TabStopType.LEFT, position: 1100 }, { type: TabStopType.RIGHT, position: CONTENT_W, leader: LeaderType.DOT }],
      spacing: { before: 70, after: 20 },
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
    altText: { title: "Cover", description: "Abstract beamlet array graphic", name: "cover" } }),
  new TextRun({ text: "STRICTLY CONFIDENTIAL  ·  DRAFT FOR DISCUSSION", font: HMD, size: 15, color: ORANGE, characterSpacing: 40 })], spacing: { after: 0 } }),
  new Paragraph({ children: [], spacing: { before: 8000, after: 0 } }),
  new Paragraph({ children: [new TextRun({ text: "EQUIPMENT DEVELOPMENT FEASIBILITY STUDY", font: HMD, size: 17, color: MID, characterSpacing: 40 })], spacing: { after: 160 } }),
  new Paragraph({ children: [new TextRun({ text: "Ion Beam Projection", font: HSB, size: 68, color: CREAM })], spacing: { after: 0, line: 216, lineRule: "auto" } }),
  new Paragraph({ children: [new TextRun({ text: "Lithography", font: HSB, size: 68, color: CREAM })], spacing: { after: 260, line: 216, lineRule: "auto" } }),
  new Paragraph({ children: [new TextRun({ text: "Technical, market and financial feasibility of a maskless multi-beam ion patterning platform", font: B, italics: true, size: 26, color: LGRAY })],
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
  children: [new TextRun({ text: "Ion Beam Projection Lithography", font: HSB, size: 14, color: INK }),
    new TextRun({ text: "  ·  Equipment Development Feasibility Study", font: H, size: 14, color: INK2 }),
    new TextRun({ text: "\tSTRICTLY CONFIDENTIAL", font: HMD, size: 13, color: ORANGE, characterSpacing: 30 })] })] });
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
  creator: "Chenglong Xu", title: "Ion Beam Projection Lithography – Equipment Development Feasibility Study",
  description: "Feasibility study for an investment bank", fonts,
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
    { reference: "nums2", levels: [{ level: 0, format: LevelFormat.DECIMAL, text: "%1", alignment: AlignmentType.LEFT, style: { run: { color: ORANGE, font: HSB, size: 20 }, paragraph: { indent: { left: 460, hanging: 460 } } } }] },
  ] },
  sections: [
    { properties: { page: { size: { width: PAGE_W, height: PAGE_H }, margin: { top: 1134, bottom: 1134, left: MARGIN_LR, right: MARGIN_LR } } }, children: coverKids },
    { properties: { type: SectionType.NEXT_PAGE, page: { size: { width: PAGE_W, height: PAGE_H }, margin: { top: 1300, bottom: 1100, left: MARGIN_LR, right: MARGIN_LR, header: 600, footer: 560 } } },
      headers: { default: hdr }, footers: { default: ftr }, children: C },
  ],
});

Packer.toBuffer(doc).then((buf) => { fs.writeFileSync(OUT, buf); console.log("wrote", OUT, (buf.length / 1024).toFixed(0), "KiB; toc entries", tocEntries.length); });
fs.writeFileSync(path.join(path.dirname(OUT), "toc_titles.json"), JSON.stringify(tocEntries.map((e) => e.title), null, 1));
