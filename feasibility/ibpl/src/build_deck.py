"""Build the 10-slide English investor deck (Slides artifact type) from the IBPL model.

Reads build/model.json from the feasibility-study model, so every financial and
throughput number on the slides comes from the same deterministic source.

Usage:
    python build_deck.py MODEL_JSON OUT_ROOT
    python build_deck.py --selftest
"""
from __future__ import annotations

import json
import math
import re
import sys
from pathlib import Path
from typing import Dict, List, Tuple

NOW = "2026-12-14T12:31:23Z"
TITLE = "Ion Multi-Beam Lithography — Investor Briefing"
ORDER = ["cover", "euv", "challengers", "ipl-history", "platform",
         "throughput", "market", "financials", "gates", "verdict"]

INK, ACCENT, REF, GRID = "#141413", "#d97757", "#8a8880", "#e3e0d6"


# ----------------------------------------------------------------- helpers
def foot(src: str, kind: str = "") -> str:
    """Footer band: one pinned 24px row with source and page number."""
    s = {"": ("src", "pg"), "dark": ("src-dark", "pg-dark"), "ink": ("src-ink", "pg-ink")}[kind]
    return f'<div class="foot"><p class="{s[0]}">{src}</p><p class="{s[1]}"></p></div>'


def head(eyebrow: str, title: str) -> str:
    return f'<p class="eyebrow">{eyebrow}</p>\n<h2 class="title">{title}</h2>'


def tag(t: str) -> str:
    return f'<span class="tag">[{t}]</span>'


def notes(text: str) -> str:
    text = " ".join(text.split()).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    if len(text) > 4000:
        raise ValueError(f"speaker notes too long: {len(text)}")
    return f"<aside>{text}</aside>"


def fmt_m(x: float, dp: int = 1) -> str:
    s = f"{abs(x):,.{dp}f}"
    return ("−" if x < 0 else "") + s


# ----------------------------------------------------------------- graphics
def cover_svg() -> str:
    """Beamlet array with a ring pattern (a 'doughnut' a stencil cannot hold), optics and image."""
    n, pitch, x0, y0, c = 11, 40, 56, 40, 5
    on = lambda i, j: (lambda r: 3.2 <= r <= 4.6 or r == 0)(math.hypot(i - c, j - c))
    p: List[str] = []
    for i in range(n):
        for j in range(n):
            o = on(i, j)
            p.append(f'<circle cx="{x0 + j * pitch}" cy="{y0 + i * pitch}" r="{7 if o else 5}" fill="{ACCENT if o else "#3d3d3a"}"/>')
    p.append('<path d="M56 470 L246 610 M456 470 L266 610" stroke="#5e5d59" stroke-width="1.5" fill="none"/>')
    p.append('<ellipse cx="256" cy="540" rx="105" ry="10" stroke="#8a8880" stroke-width="2" fill="none"/>')
    for i in range(n):
        for j in range(n):
            if on(i, j):
                p.append(f'<circle cx="{236 + j * 4}" cy="{620 + i * 4}" r="1.4" fill="{ACCENT}"/>')
    p.append('<path d="M156 664 L356 664" stroke="#3d3d3a" stroke-width="3"/>')
    return ('<svg class="cover-art" width="512" height="680" viewBox="0 0 512 680" '
            'aria-label="An 11 by 11 array of ion beamlets with a ring and its centre switched on, '
            'focused through a lens to a small copy of the pattern on a wafer">' + "".join(p) + "</svg>")


LOG_MIN, LOG_MAX, TRK_W = -5.0, 6.0, 800.0


def xlog(v: float) -> float:
    return (math.log10(v) - LOG_MIN) / (LOG_MAX - LOG_MIN) * TRK_W


def grid_svg() -> str:
    xs = [0.0] + [xlog(10 ** d) for d in (-4, -2, 0, 2, 4, 6)]
    lines = "".join(f'<path d="M{x:.1f} 0 L{x:.1f} 48" stroke="{GRID}" stroke-width="2"/>' for x in xs)
    return f'<svg class="gridbg" width="800" height="48" viewBox="0 0 800 48" aria-label="">{lines}</svg>'


def jcurve(cum: List[float], years: List[int]) -> Tuple[str, List[Tuple[float, float]]]:
    """Cumulative FCF line (base) in an 760x400 svg; returns svg and point coordinates."""
    x0, x1, ytop, k = 90.0, 740.0, 20.0, 2.25
    step = (x1 - x0) / (len(cum) - 1)
    pts = [(x0 + i * step, ytop - v * k) for i, v in enumerate(cum)]
    poly = " ".join(f"{x:.1f},{y:.1f}" for x, y in pts)
    area = f"{x0:.1f},{ytop} " + poly + f" {x1:.1f},{ytop}"
    g = "".join(f'<path d="M{x0} {ytop - v * k:.1f} L{x1} {ytop - v * k:.1f}" stroke="{GRID}" stroke-width="2"/>' for v in (-50, -100))
    zero = f'<path d="M{x0} {ytop} L{x1} {ytop}" stroke="{REF}" stroke-width="2"/>'
    gates = {2028: "R1", 2029: "G1", 2031: "G2", 2033: "G3"}
    dots = "".join(f'<circle cx="{pts[years.index(y)][0]:.1f}" cy="{pts[years.index(y)][1]:.1f}" r="8" fill="{INK}"/>' for y in gates)
    pk = min(range(len(cum)), key=lambda i: cum[i])
    dots += f'<circle cx="{pts[pk][0]:.1f}" cy="{pts[pk][1]:.1f}" r="10" fill="{ACCENT}" stroke="#faf9f5" stroke-width="3"/>'
    svg = (f'<svg class="jsvg" width="760" height="400" viewBox="0 0 760 400" '
           f'aria-label="Base-case cumulative free cash flow falls to a low of US$149 M in 2034, then recovers to minus US$68 M by 2038">'
           f'{g}{zero}<polygon points="{area}" fill="{ACCENT}" fill-opacity="0.14"/>'
           f'<polyline points="{poly}" fill="none" stroke="{ACCENT}" stroke-width="5" stroke-linejoin="round"/>{dots}</svg>')
    return svg, pts


# ----------------------------------------------------------------- CSS
CSS = """
:root {
  --ink: #141413;
  --paper: #faf9f5;
  --card: #f0eee6;
  --rule: #d9d6cb;
  --body: #4d4c48;
  --muted: #6b6a64;
  --accent: #d97757;
  --accent-ink: #a9512f;
  --accent-soft: #f3d3c6;
  --on-dark: #c8c6bd;
  --on-dark-muted: #9c9a92;
  --ref: #8a8880;
}
body { font-family: 'Lora', Georgia, serif; color: var(--ink); }
section { counter-increment: page; background: var(--paper); color: var(--ink); padding: 128px 128px 160px; display: flex; flex-direction: column; box-sizing: border-box; }
section.dark { background: var(--ink); color: var(--paper); }
section.accent { background: var(--accent); color: var(--ink); }

@keyframes rise { from { opacity: 0; transform: translateY(16px); } to { opacity: 1; transform: translateY(0px); } }
.rise { animation: rise 500ms ease-out both; animation-delay: calc(var(--i) * 100ms); }

.eyebrow { font-family: 'Poppins', Arial, sans-serif; font-size: 24px; font-weight: 600; letter-spacing: 3px; line-height: 1.2; color: var(--accent-ink); margin: 0 0 16px; }
.eyebrow-dark { font-family: 'Poppins', Arial, sans-serif; font-size: 24px; font-weight: 600; letter-spacing: 3px; line-height: 1.2; color: var(--accent); margin: 0 0 24px; }
.eyebrow-ink { font-family: 'Poppins', Arial, sans-serif; font-size: 24px; font-weight: 600; letter-spacing: 3px; line-height: 1.2; color: var(--ink); margin: 0 0 24px; }
.title { font-family: 'Poppins', Arial, sans-serif; font-size: 56px; font-weight: 600; line-height: 1.15; letter-spacing: -0.5px; color: var(--ink); margin: 0 0 40px; }
.lede { font-family: 'Lora', Georgia, serif; font-size: 28px; line-height: 1.45; color: var(--body); margin: 0 0 40px; }
.tag { color: var(--muted); }
.tag-d { color: var(--on-dark-muted); }

.foot { position: absolute; left: 128px; bottom: 64px; width: 1664px; display: flex; justify-content: space-between; align-items: center; gap: 32px; }
.src { font-family: 'Poppins', Arial, sans-serif; font-size: 24px; line-height: 1.2; color: var(--muted); }
.pg { font-family: 'Poppins', Arial, sans-serif; font-size: 24px; font-weight: 600; color: var(--muted); }
.pg::after { content: counter(page); }
.src-dark { font-family: 'Poppins', Arial, sans-serif; font-size: 24px; line-height: 1.2; color: var(--on-dark-muted); }
.pg-dark { font-family: 'Poppins', Arial, sans-serif; font-size: 24px; font-weight: 600; color: var(--on-dark-muted); }
.pg-dark::after { content: counter(page); }
.src-ink { font-family: 'Poppins', Arial, sans-serif; font-size: 24px; line-height: 1.2; color: var(--ink); }
.pg-ink { font-family: 'Poppins', Arial, sans-serif; font-size: 24px; font-weight: 600; color: var(--ink); }
.pg-ink::after { content: counter(page); }

/* cover */
section.cover { justify-content: flex-end; }
.cover-art { position: absolute; left: 1240px; top: 200px; width: 512px; height: 680px; }
.cover-title { font-family: 'Poppins', Arial, sans-serif; font-size: 104px; font-weight: 600; line-height: 1.05; letter-spacing: -1px; color: var(--paper); width: 1040px; margin: 0 0 32px; }
.cover-sub { font-family: 'Lora', Georgia, serif; font-size: 36px; line-height: 1.4; color: var(--on-dark); width: 1000px; margin: 0 0 40px; }
.cover-meta { font-family: 'Poppins', Arial, sans-serif; font-size: 24px; line-height: 1.4; color: var(--on-dark-muted); width: 1040px; }

/* KPI cards */
.kpis { display: flex; gap: 32px; margin: 0 0 48px; }
.kpi { flex: 1; background: var(--card); border-top: 6px solid var(--accent); padding: 28px 32px 32px; display: flex; flex-direction: column; gap: 8px; }
.kpi-num { font-family: 'Poppins', Arial, sans-serif; font-size: 56px; font-weight: 600; line-height: 1.1; color: var(--ink); white-space: nowrap; }
.kpi-tag { font-family: 'Poppins', Arial, sans-serif; font-size: 24px; line-height: 1.2; color: var(--muted); }
.kpi-txt { font-family: 'Lora', Georgia, serif; font-size: 24px; line-height: 1.4; color: var(--body); }

/* two-column body */
.duo { display: flex; gap: 48px; align-items: stretch; }
.col { flex: 1; display: flex; flex-direction: column; gap: 16px; }
.sub { font-family: 'Poppins', Arial, sans-serif; font-size: 28px; font-weight: 600; line-height: 1.3; color: var(--ink); margin: 0; }
.pts { font-family: 'Lora', Georgia, serif; font-size: 24px; line-height: 1.4; color: var(--body); padding-left: 32px; margin: 0; }
.pts li { margin-bottom: 12px; }
.pts li::marker { color: var(--accent); }
.panel-dark { width: 560px; background: var(--ink); padding: 40px; display: flex; flex-direction: column; gap: 16px; }
.pd-h { font-family: 'Poppins', Arial, sans-serif; font-size: 24px; font-weight: 600; letter-spacing: 3px; color: var(--accent); }
.pd-t { font-family: 'Lora', Georgia, serif; font-size: 28px; line-height: 1.45; color: var(--paper); }

/* tables */
.tbl { font-family: 'Poppins', Arial, sans-serif; font-size: 24px; line-height: 1.3; color: var(--body); width: 100%; }
.tbl th { background: var(--ink); color: var(--paper); font-weight: 600; text-align: left; padding: 12px 16px; }
.tbl td { padding: 12px 16px; }
.tbl .b { font-weight: 600; color: var(--ink); }
.tbl .num { text-align: right; }
.tbl .hot { background: var(--accent-soft); color: var(--ink); font-weight: 600; }
.tbl .tot { background: var(--card); color: var(--ink); font-weight: 600; }
.after { font-family: 'Lora', Georgia, serif; font-size: 28px; line-height: 1.4; color: var(--ink); margin: 32px 0 0; }

/* timeline */
.tl { display: grid; grid-template-columns: repeat(4, 1fr); gap: 32px; margin: 0 0 48px; }
.tl-item { border-top: 4px solid var(--ink); padding-top: 20px; display: flex; flex-direction: column; gap: 8px; }
.tl-year { font-family: 'Poppins', Arial, sans-serif; font-size: 36px; font-weight: 600; line-height: 1.2; color: var(--accent-ink); }
.tl-name { font-family: 'Poppins', Arial, sans-serif; font-size: 28px; font-weight: 600; line-height: 1.3; color: var(--ink); }
.tl-txt { font-family: 'Lora', Georgia, serif; font-size: 24px; line-height: 1.4; color: var(--body); }
.card { flex: 1; background: var(--card); padding: 32px 40px; display: flex; flex-direction: column; gap: 16px; }
.card-hot { flex: 1; background: var(--paper); border: 3px solid var(--accent); padding: 29px 37px; display: flex; flex-direction: column; gap: 16px; }
.card-txt { font-family: 'Lora', Georgia, serif; font-size: 24px; line-height: 1.4; color: var(--body); }

/* platform diagram */
.arch { width: 640px; display: flex; flex-direction: column; gap: 12px; }
.blk { background: var(--card); padding: 20px 28px; display: flex; flex-direction: column; gap: 4px; }
.blk-new { background: var(--paper); border: 3px solid var(--accent); padding: 17px 25px; display: flex; flex-direction: column; gap: 4px; }
.blk-h { font-family: 'Poppins', Arial, sans-serif; font-size: 28px; font-weight: 600; line-height: 1.3; color: var(--ink); }
.blk-t { font-family: 'Lora', Georgia, serif; font-size: 24px; line-height: 1.4; color: var(--body); }
.down { width: 48px; height: 28px; align-self: center; background: var(--ref); }
.apps { flex: 1; display: flex; flex-direction: column; gap: 24px; }
.apps-h { font-family: 'Poppins', Arial, sans-serif; font-size: 24px; font-weight: 600; letter-spacing: 3px; line-height: 1.2; color: var(--accent-ink); }
.app { background: var(--card); border-left: 6px solid var(--accent); padding: 24px 32px; display: flex; flex-direction: column; gap: 8px; }

/* throughput chart */
.chart { display: flex; flex-direction: column; gap: 8px; }
.crow { display: grid; grid-template-columns: 500px 800px 1fr; column-gap: 24px; align-items: center; height: 60px; }
.clab { font-family: 'Poppins', Arial, sans-serif; font-size: 24px; color: var(--body); white-space: nowrap; }
.clab-ion { font-family: 'Poppins', Arial, sans-serif; font-size: 24px; font-weight: 600; color: var(--ink); white-space: nowrap; }
.trk { position: relative; width: 800px; height: 48px; }
.gridbg { position: absolute; left: 0px; top: 0px; width: 800px; height: 48px; }
.stem { position: absolute; top: 22px; height: 4px; background: var(--ref); }
.stem-ion { position: absolute; top: 22px; height: 4px; background: var(--accent); }
.dot { position: absolute; top: 12px; width: 24px; height: 24px; background: var(--ref); }
.dot-ion { position: absolute; top: 12px; width: 24px; height: 24px; background: var(--accent); }
.rng { position: absolute; top: 14px; height: 20px; border-radius: 10px; background: var(--ref); }
.cval { font-family: 'Poppins', Arial, sans-serif; font-size: 24px; color: var(--ink); white-space: nowrap; }
.axis { position: relative; width: 800px; height: 36px; }
.tick { position: absolute; top: 0px; width: 140px; text-align: center; font-family: 'Poppins', Arial, sans-serif; font-size: 24px; line-height: 1.2; color: var(--muted); }
.axis-t { font-family: 'Poppins', Arial, sans-serif; font-size: 24px; color: var(--muted); white-space: nowrap; }

/* market bars */
.mkt { display: flex; gap: 64px; margin: 0 0 40px; }
.mleft { width: 700px; display: flex; flex-direction: column; gap: 16px; }
.mright { flex: 1; display: flex; flex-direction: column; gap: 4px; }
.mrow { display: grid; grid-template-columns: 340px 300px 1fr; column-gap: 20px; align-items: center; height: 52px; }
.mtrk { position: relative; width: 300px; height: 24px; }
.mbar { position: absolute; top: 0px; height: 24px; background: var(--ref); }
.mext { position: absolute; top: 0px; height: 24px; background: var(--rule); }
.mbar-ion { position: absolute; top: 0px; height: 24px; background: var(--accent); }
.mext-ion { position: absolute; top: 0px; height: 24px; background: var(--accent-soft); }
.mkey { font-family: 'Poppins', Arial, sans-serif; font-size: 24px; line-height: 1.3; color: var(--muted); margin: 12px 0 0; }
.cards2 { display: flex; gap: 32px; }

/* financials */
.fin { display: flex; gap: 64px; }
.fleft { width: 760px; display: flex; flex-direction: column; gap: 16px; }
.fright { flex: 1; display: flex; flex-direction: column; gap: 24px; }
.cap { font-family: 'Poppins', Arial, sans-serif; font-size: 24px; font-weight: 600; line-height: 1.3; color: var(--ink); }
.jhost { position: relative; width: 760px; height: 440px; }
.jsvg { position: absolute; left: 0px; top: 0px; width: 760px; height: 400px; }
.ylab { position: absolute; left: 0px; width: 70px; text-align: right; font-family: 'Poppins', Arial, sans-serif; font-size: 24px; line-height: 1.2; color: var(--muted); }
.xlab { position: absolute; top: 404px; width: 90px; text-align: center; font-family: 'Poppins', Arial, sans-serif; font-size: 24px; line-height: 1.2; color: var(--muted); }
.glab { position: absolute; width: 44px; font-family: 'Poppins', Arial, sans-serif; font-size: 24px; font-weight: 600; line-height: 1.2; color: var(--ink); }
.pklab { position: absolute; width: 230px; font-family: 'Poppins', Arial, sans-serif; font-size: 24px; font-weight: 600; line-height: 1.2; color: var(--accent-ink); }
.legend { font-family: 'Poppins', Arial, sans-serif; font-size: 24px; line-height: 1.4; color: var(--body); }
.callout { background: var(--ink); padding: 28px 32px; display: flex; flex-direction: column; gap: 8px; }
.co-t { font-family: 'Lora', Georgia, serif; font-size: 24px; line-height: 1.4; color: var(--paper); }

/* gates */
.gates { display: flex; gap: 24px; margin: 0 0 40px; }
.gate { flex: 1; background: var(--card); border-top: 6px solid var(--ink); padding: 24px; display: flex; flex-direction: column; gap: 8px; }
.gate-key { flex: 1; background: var(--card); border-top: 6px solid var(--accent); padding: 24px; display: flex; flex-direction: column; gap: 8px; }
.g-id { font-family: 'Poppins', Arial, sans-serif; font-size: 36px; font-weight: 600; line-height: 1.2; color: var(--ink); }
.g-when { font-family: 'Poppins', Arial, sans-serif; font-size: 24px; line-height: 1.2; color: var(--accent-ink); }
.g-txt { font-family: 'Lora', Georgia, serif; font-size: 24px; line-height: 1.4; color: var(--body); flex: 1; }
.g-cap { font-family: 'Poppins', Arial, sans-serif; font-size: 24px; font-weight: 600; line-height: 1.3; color: var(--ink); }
.g-p { font-family: 'Poppins', Arial, sans-serif; font-size: 24px; line-height: 1.3; color: var(--muted); }

/* verdict */
.v-title { font-family: 'Poppins', Arial, sans-serif; font-size: 104px; font-weight: 600; line-height: 1.05; letter-spacing: -1px; color: var(--ink); margin: 0 0 56px; }
.v-cols { display: flex; gap: 48px; margin: 0 0 48px; }
.v-col { flex: 1; border-top: 4px solid var(--ink); padding-top: 20px; display: flex; flex-direction: column; gap: 12px; }
.v-h { font-family: 'Poppins', Arial, sans-serif; font-size: 36px; font-weight: 600; line-height: 1.2; color: var(--ink); }
.v-t { font-family: 'Lora', Georgia, serif; font-size: 24px; line-height: 1.45; color: var(--ink); }
.v-next { font-family: 'Poppins', Arial, sans-serif; font-size: 24px; line-height: 1.45; color: var(--ink); }
""".strip() + "\n"


# ----------------------------------------------------------------- slides
def build(m: Dict) -> Dict[str, str]:
    sc = m["scenarios"]
    base, bear, bull, st = sc["base"], sc["bear"], sc["bull"], sc["structured"]
    years: List[int] = base["years"]
    cum: List[float] = base["cum_fcf"]
    cumat = lambda y: -cum[years.index(y)]
    thr = {(t["case"].split()[0], t["I_nA"]): t for t in m["physics"]["throughput"]}
    imp, res, mil = thr[("Sparse", 100)], thr[("Resist", 100)], thr[("Resistless", 100)]
    psucc = m["risk_adjusted"]["p_success"]
    rnpv_b, rnpv_s = m["risk_adjusted"]["rnpv"], m["risk_adjusted_structured"]["rnpv"]
    euv_cm2h = 175 * math.pi * 15.0 ** 2  # 300 mm wafer area x 175 wph
    usd_aud = 0.65
    S: Dict[str, str] = {}

    # 1 cover -----------------------------------------------------------
    S["cover"] = f"""<section id="cover" class="dark cover" data-transition="fade">
{cover_svg()}
<p class="eyebrow-dark">INVESTOR BRIEFING · CONFIDENTIAL DRAFT</p>
<h1 class="cover-title">Ion multi-beam<br>lithography</h1>
<p class="cover-sub">An equipment development opportunity, set against the state of the art in next-generation lithography</p>
<p class="cover-meta">From the IBPL Equipment Development Feasibility Study v0.9 · 14 December 2026</p>
{foot("Numbers carry [published], [typical range] or [estimate] tags · US$, real 2026 terms", "dark")}
{notes(f'''Purpose: a 10-slide briefing that introduces the state of the art in next-generation lithography (slides 2 to 4),
then the investment case for a maskless ion multi-beam platform (slides 5 to 10). Source: IBPL Equipment Development Feasibility
Study v0.9 and its deterministic model. Tag convention: [published] means a vendor, government, peer-reviewed or reputable press
figure. [typical range] means a range typical of the tool class. [estimate] means this study's model or judgement. Currency is US
dollars in real 2026 terms; A$ equivalents use {usd_aud} USD per AUD [estimate]. The graphic shows a ring with a centre island:
a stencil mask cannot hold that island, a programmable aperture plate can.''')}
</section>
"""

    # 2 EUV ---------------------------------------------------------------
    S["euv"] = f"""<section id="euv" data-transition="fade">
{head("NEXT-GENERATION LITHOGRAPHY · STATE OF THE ART 1/3", "EUV owns high-volume patterning")}
<div class="kpis">
<div class="kpi rise" style="--i:0"><p class="kpi-num">175 wph</p><p class="kpi-tag">published · vendor spec</p><p class="kpi-txt">High-NA EXE:5200B at 0.55 NA. Shipped from Q2 2025.</p></div>
<div class="kpi rise" style="--i:1"><p class="kpi-num">~US$400 M</p><p class="kpi-tag">estimate · press reports</p><p class="kpi-txt">Reported price of one High-NA scanner.</p></div>
<div class="kpi rise" style="--i:2"><p class="kpi-num">€32.7 B</p><p class="kpi-tag">published · ASML FY2025</p><p class="kpi-txt">ASML 2025 net sales at a 52.8% gross margin.</p></div>
<div class="kpi rise" style="--i:3"><p class="kpi-num">&gt;0.75 NA</p><p class="kpi-tag">published · roadmap</p><p class="kpi-txt">Hyper-NA: feasibility study, a mid-to-late-2030s option.</p></div>
</div>
<div class="duo">
<div class="col">
<h3 class="sub">What moves next</h3>
<ul class="pts">
<li>Large-format 12-inch masks for High-NA: ASML and TSMC announced the transition in September 2026 {tag("published")}.</li>
<li>Adoption splits: Intel targets High-NA for 14A; SemiAnalysis expects TSMC to wait until about A10, 2029–2030 {tag("estimate")}.</li>
<li>Directed self-assembly (studied for Intel 14A) and pattern shaping (AMAT Sculpta, TEL Acrevia) aim to remove EUV exposures.</li>
</ul>
</div>
<div class="panel-dark rise" style="--i:4">
<p class="pd-h">READ-ACROSS</p>
<p class="pd-t">No new particle displaces EUV in volume chips this decade. A new ion tool must earn its money off the EUV critical path.</p>
</div>
</div>
{foot("Sources: ASML results and press releases; TrendForce; Tom’s Hardware; SemiAnalysis. Links in speaker notes.")}
{notes('''Message: after 25 years of competing NGL routes (IPL, EPL, proximity X-ray, maskless e-beam), 13.5 nm EUV won volume
logic and DRAM. The frontier is now numerical aperture, mask format and source power, not a new particle. High-NA EXE:5200B:
175 wafers per hour spec, first shipments from Q2 2025; Intel completed acceptance of an EXE:5200B in December 2025 (reported).
Price about US$400 M per tool is a press estimate. ASML FY2025: EUR 32.7 B net sales, 52.8% gross margin; 2026 guidance EUR 34 to
39 B at 51 to 53%. Hyper-NA (NA above 0.75) has been on the ASML roadmap since 2024 and is still a feasibility study. Sources:
https://www.asml.com/en/news/press-releases/2026/q4-2025-financial-results ;
https://www.trendforce.com/news/2025/07/17/news-asml-confirms-first-high-na-euv-exe5200-shipment-reportedly-prepping-for-intels-14a-in-2027/ ;
https://bits-chips.com/article/asml-ships-first-high-na-euv-production-scanner/ ;
https://www.aol.com/finance/asmls-400-million-beast-arrives-130035401.html ;
https://www.tomshardware.com/tech-industry/semiconductors/asml-lithograpy-roadmap-examined-from-duv-to-hyper-na ;
https://asml.com/en/news/press-releases/2026/tsmc-and-asml-announce-industry-transition-to-large-format-photomasks-for-high-na-euv ;
https://newsletter.semianalysis.com/i/174558504/high-na-cost ;
https://newsletter.semianalysis.com/p/intels-14a-magic-bullet-directed''')}
</section>
"""

    # 3 challengers ------------------------------------------------------
    rows = [
        ("Nanoimprint (NIL)", "Canon FPA-1200NZ2C", f"First tool shipped to the Texas Institute for Electronics, September 2024; price about one tenth of EUV {tag('published, vendor claim')}"),
        ("Multi-column e-beam direct write", "Multibeam MBX", f"First Taiwan order July 2026; CHIPS letter of intent for up to US$140 M, with a government equity stake {tag('published')}"),
        ("Compact X-ray lithography", "Substrate", f"US$100 M raised at about US$1 B, October 2025; now pursuing a foundry model {tag('published')}"),
        ("Free-electron-laser EUV source", "xLight", f"US$150 M CHIPS award finalised June 2026 {tag('published')}"),
        ("Neutral helium atom beam", "Lace Lithography", f"US$40 M Series A, March 2026; pilot tool about 2029 {tag('published, company target')}"),
        ("Domestic EUV, China", "Shenzhen prototype (reported)", f"Makes EUV light, has not exposed a wafer; chips targeted 2028, 2030 more realistic {tag('published, Reuters report')}"),
    ]
    trs = "\n".join(f'<tr><td class="b">{a}</td><td>{b}</td><td>{c}</td></tr>' for a, b, c in rows)
    S["challengers"] = f"""<section id="challengers" data-transition="fade">
{head("NEXT-GENERATION LITHOGRAPHY · STATE OF THE ART 2/3", "Challengers attack cost, not resolution")}
<table class="tbl">
<tr><th style="width:23%">Route</th><th style="width:21%">Lead player</th><th style="width:56%">Status in 2026</th></tr>
{trs}
</table>
<p class="after">Capital is back: about US$430 M in raises, awards and LOIs since October 2025 {tag("estimate, sum of published")}.</p>
{foot("Sources: Canon; NIST CHIPS; GlobeNewswire; SiliconANGLE; The Next Web; Tom’s Hardware. Links in speaker notes.")}
{notes('''Message: the challengers compete on cost per layer, source physics or sovereignty, not on beating EUV resolution.
Sum of capital: Substrate US$100 M + xLight US$150 M + Lace US$40 M + Multibeam LOI up to US$140 M = about US$430 M. The
Multibeam figure is a letter of intent, not a final award. China: Reuters (December 2025) reported a Shenzhen prototype that
generates EUV light but has not exposed a wafer; analysts compare it with ASML demonstration tools of about 2006 to 2008.
Tsinghua's SSMB-EUV light source remains an early concept. SMEE still struggles to make 90 nm DUV tools at scale. Sources:
https://global.canon/en/news/2024/20240926.html ;
https://www.tomshardware.com/tech-industry/canon-delivers-first-nanoimprint-lithography-tool-to-us-institute-backed-by-intel-samsung-darpa ;
https://www.globenewswire.com/news-release/2026/7/23/3332178/0/en/Multibeam-Secures-First-Taiwan-Order-for-Newly-Launched-MBX-Platform-The-Company-s-Second-Generation-Multi-Column-E-Beam-Lithography-System.html ;
https://nist.gov/news-events/news/2026/07/department-commerce-announces-letters-intent-7-companies-874-million ;
https://siliconangle.com/2025/10/28/substrate-raises-100m-impossible-reinvent-chipmaking-industry/ ;
https://nist.gov/news-events/news/2026/06/department-commerce-announces-finalization-chips-incentives-xlight-support ;
https://thenextweb.com/news/lace-lithography-40m-series ;
https://www.tomshardware.com/tech-industry/semiconductors/china-may-have-reverse-engineered-euv-lithography-tool-in-covert-lab-report-claims-employees-given-fake-ids-to-avoid-secret-project-being-detected-prototypes-expected-in-2028''')}
</section>
"""

    # 4 IPL history ------------------------------------------------------
    tl = [
        ("1997–2001", "MEDEA IPL", f"He⁺ projector, 4× reduction, 12.5 mm field; 50 nm lines and spaces {tag('published')}"),
        ("Q4 2001", "Industry picks EUV", "Stencil masks cannot carry ring-shaped features; IPL leaves the volume race"),
        ("2005–2009", "CHARPAN (EU)", f"Programmable plate: 43,000 beamlets of 10 keV H⁺, 12.5 nm spot {tag('published')}"),
        ("2023", "IMS MBMW-301", f"The IPL team’s e-beam mask writer; IMS valued at ~US$4.3 B {tag('published')}"),
    ]
    tli = "\n".join(f'<div class="tl-item rise" style="--i:{i}"><p class="tl-year">{a}</p><p class="tl-name">{b}</p><p class="tl-txt">{c}</p></div>'
                    for i, (a, b, c) in enumerate(tl))
    S["ipl-history"] = f"""<section id="ipl-history" data-transition="fade">
{head("NEXT-GENERATION LITHOGRAPHY · STATE OF THE ART 3/3", "Ion projection lost the race, not the physics")}
<div class="tl">
{tli}
</div>
<div class="duo">
<div class="card">
<h3 class="sub">Why ions still matter</h3>
<ul class="pts">
<li>Wavelength ≈ 0.14 pm for 10 keV He⁺: diffraction never limits {tag("calculated")}</li>
<li>Helium-ion lithography: about 60× less proximity effect than EBL {tag("published")}</li>
<li>Ions implant, mill and pattern without resist</li>
</ul>
</div>
<div class="card-hot">
<h3 class="sub">Why a stencil-mask IPL scanner is not investable</h3>
<ul class="pts">
<li>Stencil masks cannot hold isolated islands (the doughnut problem)</li>
<li>A full-field scanner fights 175 wph EUV head-on</li>
<li>No volume fab will requalify a process flow for it</li>
</ul>
</div>
</div>
{foot("Sources: SPIE 3997 (MEDEA IPL); MRS; CORDIS CHARPAN; IMS; Intel; SPIE He-ion lithography. Links in speaker notes.")}
{notes('''Message: this is where the study disagrees with the original brief. A stencil-mask ion projection scanner for chip
production is not investable. The physics that made IPL attractive still holds, and the programmable aperture plate removed
the stencil mask. MEDEA IPL (1997 to 2001) printed 50 nm lines and spaces with a He+ projector, 12.5 mm field at 4x reduction.
The industry selected EUV in Q4 2001. IMS Nanofabrication, the Vienna company behind the MEDEA tool, moved to programmable
multi-beam patterning; with ions, CHARPAN (2005 to 2009) ran 43,000 beamlets at 10 keV H+ with a 12.5 nm spot and resistless
Ar+ milling 100 to 250 nm deep in Si. IMS then built the e-beam MBMW mask writers; 2023 stake sales valued IMS at about US$4.3 B.
The He+ wavelength is calculated from h over the square root of 2mE (non-relativistic). Sources:
https://electronicimaging.spiedigitallibrary.org/conference-proceedings-of-spie/3997/0000/Overview-of-the-ion-projection-lithography-European-MEDEA-and-international/10.1117/12.390063.full ;
https://www.cambridge.org/core/journals/mrs-online-proceedings-library-archive/article/status-of-ion-projection-lithography/5145D538757C8BCDAE60B75A95B42075 ;
https://cordis.europa.eu/project/id/515803/reporting ; https://eipbn.org/abstracts/2009/papers/4A-3.pdf ;
https://www.ims.co.at/en/company/history/ ;
https://www.intel.com/content/www/us/en/newsroom/news/intel-sell-minority-stake-ims-bain-capital.html ;
https://spie.org/news/6839-helium-ion-beam-lithography-for-sub-10nm-pattern-definition ; https://doi.org/10.1116/1.3242693''')}
</section>
"""

    # 5 platform ----------------------------------------------------------
    imp_h = imp["cm2_per_h"]
    S["platform"] = f"""<section id="platform" data-transition="fade">
{head("THE PROPOSAL", "Programmable beamlets replace the stencil mask")}
<div class="duo">
<div class="arch">
<div class="blk rise" style="--i:0"><p class="blk-h">Ion source</p><p class="blk-t">Gas ions first; mass-selected dopants later</p></div>
<x-shape kind="arrow-down" class="down"></x-shape>
<div class="blk-new rise" style="--i:1"><p class="blk-h">Aperture plate · new for ions</p><p class="blk-t">CMOS blanks 4,096 → 65,536 beamlets</p></div>
<x-shape kind="arrow-down" class="down"></x-shape>
<div class="blk rise" style="--i:2"><p class="blk-h">Demagnifying optics</p><p class="blk-t">Shrinks the array 100–200× onto the wafer</p></div>
<x-shape kind="arrow-down" class="down"></x-shape>
<div class="blk rise" style="--i:3"><p class="blk-h">Stage and data path</p><p class="blk-t">100 → 200 mm wafers; ≤ 3 nm stitching</p></div>
</div>
<div class="apps">
<p class="apps-h">WHERE IONS WIN</p>
<div class="app rise" style="--i:4"><h3 class="sub">1 · Maskless implantation</h3><p class="card-txt">Colour centres, single dopants and local doping for quantum and photonic devices. About {round(imp_h, -2):,.0f} cm²/h at 10¹² ions per cm² and 100 nA {tag("estimate")}.</p></div>
<div class="app rise" style="--i:5"><h3 class="sub">2 · Resistless 3D patterning</h3><p class="card-txt">Mill and sculpt photonic structures, metasurfaces and nanoimprint masters directly, with no resist step.</p></div>
<div class="app rise" style="--i:6"><h3 class="sub">3 · Multi-mode nanofabrication</h3><p class="card-txt">One gallium-free tool with several species and process modes for shared facilities.</p></div>
</div>
</div>
{foot("Targets [estimate]: study specification, demonstrator 2029 → product 2033. Heritage: CHARPAN, IMS mask writers.")}
{notes(f'''Message: the investable product is a maskless ion multi-beam platform, not a projection scanner. A silicon membrane with
tens of thousands of apertures and on-chip CMOS blanking switches each beamlet. The optics demagnify the array 100 to 200 times
and the stage scans while the data path switches beamlets. This is the architecture of today's multi-beam e-beam mask writers;
CHARPAN ran it with ions. Target specification [estimate]: demonstrator (G1, 2029) at least 4,096 beamlets, beamlet at most 20 nm,
at least 10 nA; beta (G2, 2031) at least 16,384 beamlets, at most 15 nm, at least 30 nA; product (G3, 2033) 43,000 to 65,536
beamlets, at most 12 nm, at least 100 nA, placement at most 3 nm (3 sigma), aperture-plate life at least 4,000 h. Species: He+,
Ar+ first; H+, Ne+, Xe+ at beta; mass-selected P+, Sb+, Er+, Si+ for the product. The aperture plate is the new, ion-specific
subsystem and the main technical risk (sputter erosion). Implant throughput {imp_h:,.0f} cm2/h is from the model at 100 nA and
1e12 ions/cm2 [estimate].''')}
</section>
"""

    # 6 throughput --------------------------------------------------------
    def stem_row(label: str, ion: bool, v: float, val: str, t: str, i: int) -> str:
        x = xlog(v)
        st_c, dot_c, lab_c = ("stem-ion", "dot-ion", "clab-ion") if ion else ("stem", "dot", "clab")
        return (f'<div class="crow rise" style="--i:{i}"><p class="{lab_c}">{label}</p>'
                f'<div class="trk">{grid_svg()}<div class="{st_c}" style="left:0px; width:{x:.0f}px"></div>'
                f'<x-shape kind="ellipse" class="{dot_c}" style="left:{x - 12:.0f}px"></x-shape></div>'
                f'<p class="cval">{val} <span class="tag">{t}</span></p></div>')

    def rng_row(label: str, lo: float, hi: float, val: str, t: str, i: int) -> str:
        a, b = xlog(lo), xlog(hi)
        return (f'<div class="crow rise" style="--i:{i}"><p class="clab">{label}</p>'
                f'<div class="trk">{grid_svg()}<div class="rng" style="left:{a:.0f}px; width:{max(b - a, 20):.0f}px"></div></div>'
                f'<p class="cval">{val} <span class="tag">{t}</span></p></div>')

    ticks = [(-4, "0.0001"), (-2, "0.01"), (0, "1"), (2, "100"), (4, "10,000"), (6, "1,000,000")]
    tick_html = "".join(f'<p class="tick" style="left:{xlog(10 ** d) - 70:.0f}px">{s}</p>' for d, s in ticks)
    wph150 = imp["wafers150_per_h"]
    chart = "\n".join([
        stem_row("High-NA EUV scanner, 300 mm", False, euv_cm2h, f"{round(euv_cm2h, -3):,.0f}", "published spec", 0),
        stem_row("Ion multi-beam: sparse implant", True, imp_h, f"{round(imp_h, -2):,.0f}", "estimate", 1),
        stem_row("Ion multi-beam: resist, 20 nm CD", True, res["cm2_per_h"], f"{res['cm2_per_h']:.1f}", "estimate", 2),
        rng_row("Single-beam EBL", 0.01, 1.0, "0.01–1", "typical range", 3),
        stem_row("Ion multi-beam: resistless milling", True, mil["cm2_per_h"], f"{mil['cm2_per_h']:.3f}", "estimate", 4),
        rng_row("Single-beam FIB or HIM", 1e-5, 1e-2, "0.00001–0.01", "typical", 5),
    ])
    S["throughput"] = f"""<section id="throughput" data-transition="fade">
{head("THE PHYSICS · THROUGHPUT = CURRENT ÷ (CHARGE × DOSE)", "Dose decides where the business works")}
<p class="lede">At 100 nA on the wafer, throughput falls in step with dose. A sparse implant runs about {wph150:.0f} wafers of 150 mm an hour; resist exposure and milling run at research speed.</p>
<div class="chart">
{chart}
<div class="crow"><p class="axis-t">cm² per hour, log scale</p><div class="axis">{tick_html}</div><div></div></div>
</div>
{foot("Ion rows: study model at 100 nA [estimate]. EUV row: 175 wph × 707 cm² per 300 mm wafer. Doses in speaker notes.")}
{notes(f'''Message: throughput equals beam current divided by (elementary charge times dose), so dose decides the business.
Doses used by the model: sparse dopant or colour-centre implant 1e12 ions/cm2 ({imp_h:,.0f} cm2/h, {wph150:.1f} wafers of 150 mm
per hour at 100 nA); resist exposure at the shot-noise floor for a 20 nm CD with 10% dose noise, 9e14 ions/cm2 (144 uC/cm2,
{res['cm2_per_h']:.1f} cm2/h); resistless milling 5e16 ions/cm2 ({mil['cm2_per_h']:.3f} cm2/h). At 10 nA divide each by ten.
The shot-noise floor follows N at least (3/epsilon)^2 ions per (CD/2)^2 pixel. EUV reference: 175 wafers per hour times 707 cm2
per 300 mm wafer = about {round(euv_cm2h, -3):,.0f} cm2/h, derived from the published spec. EBL and FIB or HIM ranges are
typical of single-beam tools [typical range]. Conclusion: the platform is a production tool only for low-dose work such as
implantation; patterning sells on capability, not speed.''')}
</section>
"""

    # 7 market ------------------------------------------------------------
    seg = [("Quantum devices", "4–8"), ("Photonics and NIL masters", "3–6"),
           ("Nanofabrication facilities", "5–10"), ("Specialty devices", "2–5")]
    seg_rows = "\n".join(f'<tr><td class="b">{a}</td><td class="num">{b}</td></tr>' for a, b in seg)
    k = 150.0  # px per US$ B

    def mrow(label: str, lo: float, hi: float, val: str, ion: bool, i: int) -> str:
        bc, ec = ("mbar-ion", "mext-ion") if ion else ("mbar", "mext")
        ext = f'<div class="{ec}" style="left:{lo * k:.0f}px; width:{(hi - lo) * k:.0f}px"></div>' if hi > lo else ""
        lab = "clab-ion" if ion else "clab"
        return (f'<div class="mrow rise" style="--i:{i}"><p class="{lab}">{label}</p><div class="mtrk">'
                f'<div class="{bc}" style="left:0px; width:{max(lo * k, 4):.0f}px"></div>{ext}</div><p class="cval">{val}</p></div>')

    mrows = "\n".join([
        mrow("EBL + mask writers", 1.93, 1.93, "US$1.93 B", False, 0),
        mrow("Focused ion beam", 1.16, 1.78, "US$1.16–1.78 B", False, 1),
        mrow("Multi-beam e-beam", 0.69, 0.69, "US$0.69 B", False, 2),
        mrow("EBL, excl. mask writers", 0.215, 0.511, "US$0.22–0.51 B", False, 3),
        mrow("Ion multi-beam SAM", 0.126, 0.261, "US$0.13–0.26 B", True, 4),
    ])
    S["market"] = f"""<section id="market" data-transition="fade">
{head("MARKET AND COMPETITION", "A specialist market of US$126–261 M a year")}
<div class="mkt">
<div class="mleft">
<table class="tbl">
<tr><th style="width:68%">Segment, 2035</th><th style="width:32%; text-align:right">Tools a year</th></tr>
{seg_rows}
<tr><td class="tot">Total × US$9 M ASP {tag("estimate")}</td><td class="tot" style="text-align:right">14–29</td></tr>
</table>
</div>
<div class="mright">
<p class="cap">Adjacent tool markets, 2025 {tag("published ranges")}</p>
{mrows}
<p class="mkey">Dark bar: low estimate; light bar: range to high estimate. SAM row is this study’s 2035 estimate.</p>
</div>
</div>
<div class="cards2">
<div class="card"><h3 class="sub">Nearest competitors are serial tools</h3><p class="card-txt">Raith VELION (5.7 nm Si⁺⁺ beam at 35 keV), Zeiss ORION NanoFab and Ionoptika Q-One (single ions, up to 98% confidence, vendor claim) {tag("published")}. One beam each.</p></div>
<div class="card"><h3 class="sub">Partners and acquirers</h3><p class="card-txt">Beam OEMs: Zeiss, Thermo Fisher, Hitachi High-Tech, JEOL, Raith. Implant OEMs: Applied Materials, Axcelis. IMS owns the architecture: partner, licensor or blocker.</p></div>
</div>
{foot("Market ranges: seven FIB and four EBL research reports (2025); SEMI forecasts US$145 B equipment sales in 2026.")}
{notes('''Message: this is a specialist capital-equipment niche, not a lithography mass market. Serviceable market in 2035 is 14
to 29 tools a year at a US$9 M average selling price, US$126 to 261 M a year [estimate]. Quantum is kept below one third of
units on purpose, because quantum funding is cyclical. Adjacent markets for scale (2025, published research ranges): focused ion
beam systems US$1.16 to 1.78 B; e-beam lithography plus mask writers US$1.93 B; multi-beam e-beam systems US$0.69 B; e-beam
lithography excluding mask writers US$0.215 to 0.511 B. SEMI forecasts total equipment sales of US$145 B in 2026 and US$156 B in
2027. Competitors: Raith VELION offers Ga-free Si, Ge and Au beams with a 5.7 nm Si++ beam at 35 keV; Ionoptika Q-One claims up to
98% single-ion confidence. Sources: https://www.grandviewresearch.com/industry-analysis/focused-ion-beam-market-report ;
https://www.fortunebusinessinsights.com/focused-ion-beam-market-116385 ;
https://www.gminsights.com/industry-analysis/multi-beam-e-beam-lithography-system-market ;
https://www.verifiedmarketresearch.com/product/electron-beam-lithography-ebl-system-market/ ;
https://www.semi.org/en/semi-press-release/global-semiconductor-equipment-sales-projected-to-reach-a-record-of-156-billion-dollars-in-2027-semi-reports ;
https://raith.com/product/velion''')}
</section>
"""

    # 8 financials --------------------------------------------------------
    svg, pts = jcurve(cum, years)
    ylabs = "".join(f'<p class="ylab" style="top:{20 - v * 2.25 - 15:.0f}px">{fmt_m(v, 0)}</p>' for v in (0, -50, -100))
    xlabs = "".join(f'<p class="xlab" style="left:{pts[years.index(y)][0] - 45:.0f}px">{y}</p>' for y in (2027, 2030, 2033, 2036))
    glabs = "".join(f'<p class="glab" style="left:{pts[years.index(y)][0] - 44:.0f}px; top:{pts[years.index(y)][1] + 7:.0f}px">{g}</p>'
                    for y, g in ((2028, "R1"), (2029, "G1"), (2031, "G2"), (2033, "G3")))
    pk = min(range(len(cum)), key=lambda i: cum[i])
    pklab = f'<p class="pklab" style="left:{pts[pk][0] + 16:.0f}px; top:{pts[pk][1] + 8:.0f}px">Peak US${-cum[pk]:.0f} M</p>'

    def row(label: str, f) -> str:
        cells = "".join(f'<td class="num">{f(s)}</td>' for s in (bear, base, bull, st))
        return f'<tr><td class="b">{label}</td>{cells}</tr>'

    pctf = lambda x: ("−" if x < 0 else "") + f"{abs(x) * 100:.1f}%"
    trs = "\n".join([
        row("Peak funding, US$ M", lambda s: f"{s['peak_funding']:.1f}"),
        row("EBITDA break-even", lambda s: str(s["ebitda_breakeven_year"])),
        row("2036 revenue, US$ M", lambda s: f"{s['rev_exit_year']:.1f}"),
        row("IRR", lambda s: pctf(s["irr"])),
        row("MOIC", lambda s: f"{s['moic']:.2f}×"),
        row("NPV at 25%, US$ M", lambda s: ("+" if s["npv25"] > 0 else "") + fmt_m(s["npv25"])),
    ])
    S["financials"] = f"""<section id="financials" data-transition="fade">
{head("FINANCIAL CASE · DETERMINISTIC MODEL v0.9", f"Base case: {base['irr'] * 100:.0f}% IRR on US${base['peak_funding']:.0f} M peak funding")}
<div class="fin">
<div class="fleft">
<p class="cap">Cumulative free cash flow, base case, US$ M {tag("estimate")}</p>
<div class="jhost">
{svg}
{ylabs}{xlabs}{glabs}{pklab}
</div>
<p class="legend">Capital at each gate: R1 US${cumat(2028):.0f} M · G1 US${cumat(2029):.0f} M · G2 US${cumat(2031):.0f} M · G3 US${cumat(2033):.0f} M</p>
</div>
<div class="fright">
<table class="tbl">
<tr><th style="width:36%">Scenario</th><th style="width:16%; text-align:right">Bear</th><th style="width:16%; text-align:right">Base</th><th style="width:16%; text-align:right">Bull</th><th style="width:16%; text-align:right">Grants</th></tr>
{trs}
</table>
<div class="callout"><p class="co-t">Risk-adjusted: all three gates pass with p ≈ {psucc * 100:.0f}%. rNPV at 25% is −US${-rnpv_b:.0f} M (base) and −US${-rnpv_s:.0f} M with grants <span class="tag-d">[estimate]</span>. Cheap early gates carry the case.</p></div>
</div>
</div>
{foot(f"All values [estimate]. Exit at 4× 2036 revenue. Grants = base + 35% of R&amp;D non-dilutive. A$ at {usd_aud} USD per AUD.")}
{notes(f'''Message: on base assumptions the programme needs US${base['peak_funding']:.1f} M (about A${base['peak_funding'] / usd_aud:.0f} M)
of peak funding, reaches EBITDA break-even in {base['ebitda_breakeven_year']} and positive free cash flow in {base['fcf_positive_year']},
and returns {base['irr'] * 100:.1f}% IRR and {base['moic']:.2f}x MOIC at an exit of 4 times 2036 revenue (US${base['exit_value']:.1f} M).
NPV at 25% is US${base['npv25']:.1f} M; at 15% it is +US${base['npv15']:.1f} M. The Grants column assumes 35% of R&D is funded
non-dilutively (for example the Australian R&D Tax Incentive refundable offset and government programmes): IRR {st['irr'] * 100:.1f}%,
NPV at 25% about break-even. Bear case never turns free cash flow positive in the horizon. Gate pass probabilities: G1 0.55,
G2 0.60, G3 0.75, so all gates pass with p = {psucc:.4f}. A failed gate stops spending, costs US$1 M to wind down and recovers
salvage (nil at G1, US$5 M of IP at G2, one year of revenue at G3). Largest sensitivities on NPV at 25%: one-year slip
−US$18.1 M; units ±30% −16.6/+16.0; exit multiple 3x/5x ±11.2; ASP ±20% −11.0/+10.7; grants +14.4.''')}
</section>
"""

    # 9 gates ---------------------------------------------------------------
    gates = [
        ("G0", "Mid-2027", "FTO clear; 3+ paid studies; 30% of Phase 1 non-dilutive", f"To US${cumat(2028):.0f} M", "Investor condition", "gate-key"),
        ("R1", "End-2028", "Erosion, source and blur tests inside kill limits", f"To US${cumat(2029):.0f} M", "Inside G1 odds", "gate"),
        ("G1", "End-2029", "Demonstrator meets spec; 2 beta customers with deposits", f"To US${cumat(2031):.0f} M", "Pass 55%", "gate"),
        ("G2", "End-2031", "Beta accepted at 2 sites; 5+ orders at ≥ 80% of list", f"To US${cumat(2033):.0f} M", "Pass 60%", "gate"),
        ("G3", "End-2033", "8+ orders; tool margin ≥ 45%; service attach ≥ 80%", "Growth or exit", "Pass 75%", "gate"),
    ]
    gh = "\n".join(f'<div class="{c} rise" style="--i:{i}"><p class="g-id">{a}</p><p class="g-when">{b}</p><p class="g-txt">{t}</p>'
                   f'<p class="g-cap">{cap}</p><p class="g-p">{p}</p></div>' for i, (a, b, t, cap, p, c) in enumerate(gates))
    risks = [
        ("Aperture-plate erosion", "Extreme → High", "Kill if > 2% aperture drift per 200 h with He⁺"),
        ("Source current too low for dopants", "High → Medium", "Kill if < 10 nA usable for P⁺ or Sb⁺"),
        ("Coulomb blur caps useful current", "High → Medium", "Kill if > 20 nm blur at 30 nA total current"),
        ("Demand slower than modelled", "High → Medium", "Lab revenue first; pre-orders before G2"),
    ]
    rr = "\n".join(f'<tr><td class="b">{a}</td><td class="{"hot" if b.startswith("Extreme") else ""}">{b}</td><td>{c}</td></tr>' for a, b, c in risks)
    S["gates"] = f"""<section id="gates" data-transition="fade">
{head("RISK AND STAGE GATES", "Capital is released one gate at a time")}
<div class="gates">
{gh}
</div>
<table class="tbl">
<tr><th style="width:31%">Top risk</th><th style="width:21%">Rating → residual</th><th style="width:48%">Test or control</th></tr>
{rr}
</table>
{foot("Gate capital is cumulative, base case. Ratings and probabilities are this study’s judgement [estimate].")}
{notes(f'''Message: spend the least money on the riskiest questions first. G0 (mid-2027): freedom-to-operate opinion or licence
term sheet; three or more paid studies or LOIs in two or more segments; 30% or more of Phase 1 non-dilutive; a strategic partner
term sheet; optics and aperture-plate leads hired. R1 (end-2028): aperture erosion, source brightness and Coulomb blur all
inside kill thresholds; capital at risk to here is about US${cumat(2028):.0f} M. G1 (end-2029): demonstrator meets the G1
specification and two beta customers sign with deposits. G2 (end-2031): beta acceptance at two sites, five or more orders or
LOIs at 80% or more of list price, applications lab at US$1.5 M a year or more. G3 (end-2033): eight or more orders, tool gross
margin 45% or more, service attach 80% or more. Other register risks: IMS or another OEM enters (High to Medium), key hires
(High to Medium), single aperture-plate foundry (High to Medium, second source by G2), export-control classification (Medium
to Low), funding gap before break-even (High to Medium).''')}
</section>
"""

    # 10 verdict --------------------------------------------------------------
    S["verdict"] = f"""<section id="verdict" class="accent" data-transition="fade">
<p class="eyebrow-ink">RECOMMENDATION</p>
<h2 class="v-title">Buy the option,<br>not the programme.</h2>
<div class="v-cols">
<div class="v-col rise" style="--i:0"><p class="v-h">Verdict</p><p class="v-t">Conditional. A stencil-mask IPL scanner is not investable. A maskless ion multi-beam platform is feasible and fills a real gap.</p></div>
<div class="v-col rise" style="--i:1"><p class="v-h">The ask</p><p class="v-t">Fund Phase 0 now. Hold capital at risk to US${cumat(2028):.0f} M (about A${cumat(2028) / usd_aud:.0f} M) until the killer-risk review at the end of 2028 [estimate].</p></div>
<div class="v-col rise" style="--i:2"><p class="v-h">Structure</p><p class="v-t">Target 35% non-dilutive R&amp;D. The R&amp;D Tax Incentive refunds 43.5% below A$20 M turnover [published]. Base IRR rises from {base['irr'] * 100:.0f}% to {st['irr'] * 100:.0f}% [estimate].</p></div>
</div>
<p class="v-next">Next 90 days: independent optics review · freedom-to-operate opinion · 20 buyer interviews · grant map · two strategic partner approaches</p>
{foot("IBPL Equipment Development Feasibility Study v0.9 · 14 December 2026", "ink")}
{notes(f'''Bottom line: ion beam projection lithography as a chip-production scanner is not investable. A maskless multi-beam ion
platform for implantation and resistless patterning is feasible and fills a real gap. On base assumptions it needs
US${base['peak_funding']:.0f} M, returns {base['irr'] * 100:.0f}% IRR and has about a one-in-four chance of commercial success.
Buy the option through Phase 0 and the first killer-risk review; do not pre-commit the programme. Next 90 days: (1) independent
technical review by a charged-particle optics expert with no stake; (2) patent landscape and freedom-to-operate opinion on
programmable aperture plates and ion multi-beam methods; (3) twenty structured buyer interviews across quantum, photonics,
facilities and specialty devices, with three paid application studies scoped; (4) non-dilutive funding map with first
applications drafted; (5) approach one beam OEM and one implant OEM on co-investment, then refresh the model with interview data
and supplier quotations. R&D Tax Incentive refundable offset: company tax rate plus 18.5 percentage points (43.5%) for aggregated
turnover below A$20 M: https://www.ato.gov.au/businesses-and-organisations/income-deductions-and-concessions/incentives-and-concessions/research-and-development-tax-incentive/r-d-tax-incentive-rates-and-entitlements/rates-of-r-d-tax-incentive-offset''')}
</section>
"""
    return S


def deck_json() -> Dict:
    return {
        "v": 5,
        "createdOnFiles": {"v": 1, "at": NOW},
        "lists": "css",
        "format": {"v": 1, "shared": ["project/deck.css"]},
        "title": TITLE,
        "order": ORDER,
        "cover": "cover",
        "sections": {
            "s1": {"description": "State of the art in next-generation lithography: EUV, its challengers and the history of ion projection.", "start": "cover"},
            "s2": {"description": "The proposal: a maskless ion multi-beam platform, and the dose physics that decides where it pays.", "start": "platform"},
            "s3": {"description": "Market, returns and gated capital.", "start": "market"},
            "s4": {"description": "Recommendation and next steps.", "start": "verdict"},
        },
        "faces": {
            "poppins": {"family": "Poppins", "href": "https://fonts.googleapis.com/css2?family=Poppins:wght@400;500;600;700&display=swap"},
            "lora": {"family": "Lora", "href": "https://fonts.googleapis.com/css2?family=Lora:ital,wght@0,400..700;1,400..700&display=swap"},
        },
        "designSystems": [],
    }


NB_UNIT = re.compile(r"(\d[\d.,]*)\s(M|B|nm|pm|keV|mm|wph|nA|h|cm²/h|NA)(?=[\s.,;:)<]|$)")


def nbsp(html: str) -> str:
    """Join numbers to units with U+00A0 in text nodes, leaving tags and SVG untouched."""
    out, pos = [], 0
    for m in re.finditer(r"<svg.*?</svg>|<[^>]+>", html, re.S):
        out.append(NB_UNIT.sub("\\1\u00a0\\2", html[pos:m.start()]))
        out.append(m.group(0))
        pos = m.end()
    out.append(NB_UNIT.sub("\\1\u00a0\\2", html[pos:]))
    return "".join(out)


def check(slides: Dict[str, str]) -> None:
    """Fail loudly on structural rules the Slides type enforces."""
    assert list(slides) == ORDER, "slide order mismatch"
    for sid, html in slides.items():
        assert html.startswith(f'<section id="{sid}"'), sid
        assert html.count("<section") == 1 and html.rstrip().endswith("</section>"), sid
        assert html.rstrip()[:-len("</section>")].rstrip().endswith("</aside>"), f"{sid}: notes must be last"
        for m in re.finditer(r"<svg[^>]*>.*?</svg>", html, re.S):
            assert len(m.group(0).encode()) <= 52_000, f"{sid}: svg too large"
            assert "<text" not in m.group(0), f"{sid}: svg text"
        n_el = len(re.findall(r"<(p|h1|h2|h3|div|li|td|th|tr|svg|x-shape|span|ul|table)\b", html))
        assert n_el <= 200, f"{sid}: {n_el} elements"
        assert "data:" not in html, sid


def selftest() -> None:
    assert abs(xlog(1e-5)) < 1e-9 and abs(xlog(1e6) - 800) < 1e-9
    yrs = list(range(2027, 2039))
    svg, pts = jcurve([-10.0 * (i + 1) for i in range(12)], yrs)
    assert len(pts) == 12 and "<svg" in svg and len(svg.encode()) < 52_000
    assert len(cover_svg().encode()) < 52_000
    assert nbsp("<p>US$4.3 B and 175 wph</p>") == "<p>US$4.3\u00a0B and 175\u00a0wph</p>"
    assert nbsp('<svg><path d="M1 M"/></svg>') == '<svg><path d="M1 M"/></svg>'
    print("selftest OK")


def main(argv: List[str]) -> None:
    if argv[1:] == ["--selftest"]:
        selftest()
        return
    if len(argv) != 3:
        raise SystemExit(__doc__)
    model = json.loads(Path(argv[1]).read_text())
    root = Path(argv[2])
    slides = {k: nbsp(v) for k, v in build(model).items()}
    check(slides)
    (root / "project" / "slides").mkdir(parents=True, exist_ok=True)
    (root / "project" / "deck.json").write_text(json.dumps(deck_json(), ensure_ascii=False, indent=1))
    (root / "project" / "deck.css").write_text(CSS)
    for sid, html in slides.items():
        (root / "project" / "slides" / f"{sid}.html").write_text(html)
    print("wrote", len(slides), "slides to", root)


if __name__ == "__main__":
    main(sys.argv)
