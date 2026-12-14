"""Render the study's figures from build/model.json (deterministic).

Usage: python ibpl_figures.py --model build/model.json --out fig
"""
from __future__ import annotations

import argparse
import json
import math
import os
from typing import Dict

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib import font_manager
from matplotlib.patches import FancyBboxPatch, Polygon, Rectangle

# Brand-derived tokens (chart slots validated with the dataviz validator)
INK = "#141413"; INK2 = "#5e5d59"; GRID = "#e8e6dc"; CREAM = "#faf9f5"; MID = "#b0aea5"
ORANGE = "#d97757"; BLUE = "#3d7fc1"; GREEN = "#5f7f3a"; VIOLET = "#8a6db0"; NEUTRAL = "#9a988f"

for f in os.listdir(os.path.expanduser("~/.fonts")):
    if f.endswith(".ttf"):
        font_manager.fontManager.addfont(os.path.join(os.path.expanduser("~/.fonts"), f))
plt.rcParams.update({
    "font.family": ["Poppins", "DejaVu Sans"], "font.size": 8.5, "axes.edgecolor": GRID, "axes.linewidth": 0.8,
    "axes.labelcolor": INK2, "xtick.color": INK2, "ytick.color": INK2, "axes.grid": True,
    "grid.color": GRID, "grid.linewidth": 0.6, "axes.spines.top": False, "axes.spines.right": False,
    "savefig.dpi": 220, "figure.facecolor": "white", "axes.facecolor": "white",
    "xtick.major.size": 0, "ytick.major.size": 0, "legend.frameon": False,
})


def save(fig, out: str, name: str) -> None:
    fig.savefig(os.path.join(out, name), bbox_inches="tight", pad_inches=0.06)
    plt.close(fig)


def fig_landscape(m: Dict, out: str) -> None:
    """Resolution vs areal throughput, indicative boxes (log-log)."""
    thr = m["physics"]["throughput"]
    ion_hi = max(t["cm2_per_h"] for t in thr)
    ion_lo = min(t["cm2_per_h"] for t in thr)
    boxes = [  # label, res_lo, res_hi, thr_lo, thr_hi, label x, label y, ha
        ("High-NA EUV", 8, 10, 0.9e5, 1.3e5, 7.6, 1.1e5, "right"),
        ("0.33 NA EUV", 13, 16, 1.0e5, 1.6e5, 14.4, 4.0e5, "center"),
        ("DUV immersion (single exposure)", 38, 45, 1.5e5, 2.1e5, 41, 5.5e5, "center"),
        ("Nanoimprint", 14, 20, 1e3, 2e4, 22, 1.3e4, "left"),
        ("Multi-beam e-beam mask writer", 10, 20, 5, 20, 55, 6, "left"),
        ("Multi-column e-beam direct write", 20, 50, 1, 100, 55, 40, "left"),
        ("Single-beam EBL", 5, 10, 0.01, 1, 5.25, 0.25, "left"),
        ("Single-beam FIB / HIM", 5, 30, 1e-5, 1e-2, 5.25, 1e-4, "left"),
    ]
    fig, ax = plt.subplots(figsize=(6.6, 4.2))
    ax.set_xscale("log"); ax.set_yscale("log")
    for lab, r0, r1, t0, t1, lx, ly, ha in boxes:
        ax.add_patch(Rectangle((r0, t0), r1 - r0, t1 - t0, facecolor=NEUTRAL, alpha=0.30, edgecolor=NEUTRAL, lw=0.8))
        ax.text(lx, ly, lab, va="center", ha=ha, fontsize=7.0, color=INK2)
    ax.annotate("", xy=(20, 10), xytext=(54, 6), arrowprops=dict(arrowstyle="-", color=MID, lw=0.7))
    ax.add_patch(Rectangle((10, ion_lo), 10, ion_hi - ion_lo, facecolor=ORANGE, alpha=0.18, edgecolor=ORANGE, lw=1.4))
    labels = {"Sparse": ("Sparse implant", 21.5, "left"), "Resist": ("Resist at shot-noise floor", 9.4, "right"),
              "Resistless": ("Resistless milling", 21.5, "left")}
    for t in thr:
        if t["I_nA"] == 100:
            ax.plot([14.1], [t["cm2_per_h"]], marker="o", ms=6, color=ORANGE, mec="white", mew=1.3, zorder=5)
            key = t["case"].split()[0]
            lab, x, ha = labels[key]
            ax.text(x, t["cm2_per_h"], lab, fontsize=6.9, color=INK, va="center", ha=ha)
    ax.add_patch(Rectangle((3.3, 9e2), 0.35, 1.0e3, facecolor=ORANGE, alpha=0.35, edgecolor=ORANGE, lw=1.0))
    ax.text(3.8, 1.4e3, "Multi-beam ion target\n(10–100 nA at substrate)", fontsize=7.4, color=INK, weight="semibold", va="center")
    ax.set_xlim(3, 200); ax.set_ylim(5e-6, 3e6)
    ax.set_xlabel("Minimum half-pitch or feature size (nm)")
    ax.set_ylabel("Areal throughput (cm² per hour)")
    ax.set_xticks([3, 5, 10, 20, 50, 100, 200]); ax.set_xticklabels(["3", "5", "10", "20", "50", "100", "200"])
    save(fig, out, "fig_landscape.png")


def fig_market(m: Dict, out: str) -> None:
    rows = [
        ("Focused ion beam systems (2025)", 1.16, 1.78, "range of 7 published estimates"),
        ("E-beam lithography + mask writers (2025)", 1.93, 1.93, "single published estimate"),
        ("Multi-beam e-beam systems (2025)", 0.69, 0.69, "single published estimate"),
        ("E-beam lithography systems, excl. mask writers (2025)", 0.215, 0.511, "range of 4 published estimates"),
        ("Multi-beam ion tools, SAM in 2035 (this study)", 0.126, 0.261, "estimate: 14–29 tools × US$9 M"),
    ]
    fig, ax = plt.subplots(figsize=(6.6, 2.7))
    for i, (lab, lo, hi, note) in enumerate(rows[::-1]):
        c = ORANGE if "this study" in lab else NEUTRAL
        if hi > lo:
            ax.plot([lo, hi], [i, i], color=c, lw=6, solid_capstyle="round", alpha=0.9)
        else:
            ax.plot([lo], [i], marker="o", ms=8, color=c, mec="white", mew=1.5)
        ax.text(hi + 0.05, i, f"US${lo:.2f}–{hi:.2f} B" if hi > lo else f"US${lo:.2f} B", va="center", fontsize=7.2, color=INK)
    ax.set_yticks(range(len(rows))); ax.set_yticklabels([r[0] for r in rows[::-1]], fontsize=7.4, color=INK)
    ax.set_xlim(0, 2.4); ax.set_xlabel("Annual market value (US$ billion)")
    ax.grid(axis="y", visible=False)
    save(fig, out, "fig_market.png")


def fig_architecture(out: str) -> None:
    fig, ax = plt.subplots(figsize=(6.6, 4.6))
    ax.set_xlim(0, 10); ax.set_ylim(0, 10); ax.axis("off")
    cx = 3.0
    blocks = [
        (9.0, "Ion source", "plasma (H, He, Ne, Ar, Xe) or LMAIS (P, Sb, Er, Si)"),
        (7.75, "Mass & energy filter", "E×B separator, isotope selection"),
        (6.5, "Condenser", "telecentric broad-beam illumination"),
        (5.25, "Programmable aperture plate", "10⁴–10⁵ beamlets, CMOS blanking"),
        (4.0, "Projection optics", "×100–200 demagnification"),
        (2.75, "Neutraliser & metrology", "e⁻ flood, beam/registration sensors"),
        (1.5, "Wafer stage", "laser-interferometer, vacuum, ≤ 200 mm"),
    ]
    for y, t, sub in blocks:
        hl = t.startswith("Programmable") or t.startswith("Ion source") or t.startswith("Mass")
        fc = ORANGE if hl else CREAM
        tc = "white" if hl else INK
        ax.add_patch(FancyBboxPatch((cx - 1.9, y - 0.42), 3.8, 0.84, boxstyle="round,pad=0.02,rounding_size=0.12",
                                    fc=fc, ec=ORANGE if hl else MID, lw=1.0))
        ax.text(cx, y + 0.12, t, ha="center", va="center", fontsize=8.2, color=tc, weight="semibold")
        ax.text(cx, y - 0.19, sub, ha="center", va="center", fontsize=6.0, color=tc if hl else INK2)
    for y0, y1 in zip([b[0] for b in blocks[:-1]], [b[0] for b in blocks[1:]]):
        ax.annotate("", xy=(cx, y1 + 0.44), xytext=(cx, y0 - 0.44),
                    arrowprops=dict(arrowstyle="-|>", color=INK2, lw=0.9))
    # data path
    ax.add_patch(FancyBboxPatch((6.3, 4.45), 3.3, 1.6, boxstyle="round,pad=0.02,rounding_size=0.12", fc="white", ec=BLUE, lw=1.0))
    ax.text(7.95, 5.62, "Data path", ha="center", va="center", fontsize=8.2, weight="semibold", color=INK)
    ax.text(7.95, 4.95, "layout → dose/grey-level map\n→ beamlet bitstream (Gbit/s)", ha="center", va="center", fontsize=6.2, color=INK2)
    ax.annotate("", xy=(cx + 1.92, 5.25), xytext=(6.28, 5.25), arrowprops=dict(arrowstyle="-|>", color=BLUE, lw=1.0))
    ax.add_patch(FancyBboxPatch((6.3, 1.0), 3.3, 1.6, boxstyle="round,pad=0.02,rounding_size=0.12", fc="white", ec=GREEN, lw=1.0))
    ax.text(7.95, 2.3, "Process modes", ha="center", va="center", fontsize=8.2, weight="semibold", color=INK)
    ax.text(7.95, 1.55, "maskless implant · resist exposure\nresistless mill / 3D grey-scale\nion-induced intermixing", ha="center", va="center", fontsize=6.2, color=INK2)
    ax.annotate("", xy=(cx + 1.92, 1.5), xytext=(6.28, 1.8), arrowprops=dict(arrowstyle="-|>", color=GREEN, lw=1.0))
    ax.add_patch(Rectangle((6.3, 7.3), 0.28, 0.28, fc=ORANGE, ec=ORANGE)); ax.text(6.7, 7.44, "Critical new subsystem (TRL ≤ 5)", fontsize=6.6, va="center", color=INK2)
    ax.add_patch(Rectangle((6.3, 6.8), 0.28, 0.28, fc=CREAM, ec=MID)); ax.text(6.7, 6.94, "Adapted from mature e-beam or FIB practice", fontsize=6.6, va="center", color=INK2)
    save(fig, out, "fig_architecture.png")


def fig_roadmap(out: str) -> None:
    fig, ax = plt.subplots(figsize=(6.6, 2.5))
    rows = [
        ("Phase 0  Validation", 2027.0, 2027.5, MID),
        ("Phase 1  Risk-retirement demonstrator", 2027.5, 2030.0, ORANGE),
        ("Phase 2  Beta tools + applications lab", 2030.0, 2032.0, BLUE),
        ("Phase 3  Commercial launch & scale-up", 2032.0, 2034.0, GREEN),
    ]
    for i, (lab, a, b, c) in enumerate(rows[::-1]):
        ax.barh(i, b - a, left=a, height=0.42, color=c, edgecolor="white", linewidth=2)
        ax.text(a, i + 0.36, lab, fontsize=7.2, color=INK, va="bottom")
    gates = [(2027.5, "G0"), (2030.0, "G1"), (2032.0, "G2"), (2034.0, "G3")]
    for x, g in gates:
        ax.plot([x], [-0.75], marker="D", ms=7, color=INK, mec="white", mew=1.2, clip_on=False)
        ax.text(x, -1.25, g, ha="center", fontsize=7, color=INK, weight="semibold")
    ax.set_ylim(-1.4, len(rows) - 0.2); ax.set_xlim(2026.9, 2034.4)
    ax.set_yticks([]); ax.set_xticks(range(2027, 2035)); ax.grid(axis="y", visible=False)
    ax.spines["left"].set_visible(False)
    save(fig, out, "fig_roadmap.png")


def fig_cash(m: Dict, out: str) -> None:
    yrs = m["years"]; sc = m["scenarios"]
    fig, (a1, a2) = plt.subplots(1, 2, figsize=(6.8, 2.7), gridspec_kw={"wspace": 0.32})
    f = sc["base"]["fcf"]
    a1.bar(yrs, f, width=0.62, color=[ORANGE if v < 0 else GREEN for v in f], edgecolor="white", linewidth=1)
    a1.axhline(0, color=INK2, lw=0.8)
    a1.set_title("Base case: annual free cash flow", fontsize=8, color=INK, loc="left")
    a1.set_ylabel("US$ million"); a1.set_xticks(yrs[::2]); a1.tick_params(axis="x", labelsize=7)
    for k, c in (("bear", NEUTRAL), ("base", ORANGE), ("bull", BLUE)):
        cum = sc[k]["cum_fcf"]
        a2.plot(yrs, cum, color=c, lw=2, solid_capstyle="round")
        a2.plot([yrs[-1]], [cum[-1]], marker="o", ms=5, color=c, mec="white", mew=1.2)
        a2.text(yrs[-1] + 0.3, cum[-1], k.capitalize(), fontsize=7, color=INK, va="center")
        i = int(min(range(len(cum)), key=lambda j: cum[j]))
        a2.plot([yrs[i]], [cum[i]], marker="o", ms=4.5, color=c, mec="white", mew=1)
    a2.axhline(0, color=INK2, lw=0.8)
    a2.set_title("Cumulative free cash flow (before exit)", fontsize=8, color=INK, loc="left")
    a2.set_xlim(2026.5, 2040.2); a2.set_xticks(yrs[::2]); a2.tick_params(axis="x", labelsize=7)
    save(fig, out, "fig_cash.png")


def fig_tornado(m: Dict, out: str) -> None:
    t = m["tornado"]
    base = m["scenarios"]["base"]["npv25"]
    fig, ax = plt.subplots(figsize=(6.6, 2.8))
    for i, d in enumerate(t[::-1]):
        lo, hi = d["low"], d["high"]
        ax.barh(i, lo, color=ORANGE, height=0.5, edgecolor="white")
        ax.barh(i, hi, color=BLUE, height=0.5, edgecolor="white")
        if abs(lo) > 0.05:
            ax.text(lo - 0.6, i, f"{lo:+.0f}", ha="right", va="center", fontsize=6.8, color=INK)
        if abs(hi) > 0.05:
            ax.text(hi + 0.6, i, f"{hi:+.0f}", ha="left", va="center", fontsize=6.8, color=INK)
    ax.set_yticks(range(len(t))); ax.set_yticklabels([d["label"] for d in t[::-1]], fontsize=7.2, color=INK)
    ax.axvline(0, color=INK, lw=0.9)
    ax.set_xlabel(f"Change in NPV at 25 % vs base (US$ M; base = {base:.0f})")
    ax.set_xlim(-24, 22); ax.grid(axis="y", visible=False)
    ax.plot([], [], color=ORANGE, lw=6, label="Downside setting"); ax.plot([], [], color=BLUE, lw=6, label="Upside setting")
    ax.legend(loc="lower left", fontsize=7)
    save(fig, out, "fig_tornado.png")


def fig_cover(out: str) -> None:
    """Abstract cover art: aperture array projecting to a demagnified field."""
    import numpy as np
    w, h = 8.27, 11.69
    fig = plt.figure(figsize=(w, h), dpi=150)
    ax = fig.add_axes([0, 0, 1, 1]); ax.set_xlim(0, w); ax.set_ylim(0, h); ax.axis("off")
    fig.patch.set_facecolor(INK); ax.set_facecolor(INK)
    rng = np.random.default_rng(7)
    # aperture plate grid (upper right)
    x0, y0, n, pitch = 5.0, 8.35, 20, 0.14
    for i in range(n):
        for j in range(n):
            x = x0 + i * pitch; y = y0 + j * pitch
            on = rng.random() < 0.20
            ax.add_patch(plt.Circle((x, y), 0.028 if not on else 0.036, color=ORANGE if on else "#3a3936", lw=0))
    # converging beam envelope
    xc, yc = x0 + (n - 1) * pitch / 2, 6.95
    for (xa, ya) in [(x0, y0), (x0 + (n - 1) * pitch, y0)]:
        ax.plot([xa, xc + (xa - xc) * 0.06], [ya - 0.05, yc + 0.35], color="#4a4945", lw=0.6)
    for k in range(40):
        i, j = rng.integers(0, n, 2)
        xa = x0 + i * pitch; ya = y0 + j * pitch * 0.0
        ax.plot([xa, xc + (xa - xc) * 0.06], [y0 - 0.05, yc + 0.35], color=ORANGE, lw=0.25, alpha=0.35)
    # demagnified field
    ax.add_patch(Rectangle((xc - 0.18, yc + 0.15), 0.36, 0.2, fc="none", ec=ORANGE, lw=0.8))
    ax.add_patch(Rectangle((0, 0), w, 0.12, fc=ORANGE, lw=0))
    fig.savefig(os.path.join(out, "cover.png"), dpi=150, facecolor=INK)
    plt.close(fig)


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default="build/model.json")
    ap.add_argument("--out", default="fig")
    a = ap.parse_args()
    with open(a.model, encoding="utf-8") as fh:
        m = json.load(fh)
    if "scenarios" not in m or "physics" not in m:
        raise ValueError("model.json is malformed: missing scenarios/physics")
    os.makedirs(a.out, exist_ok=True)
    fig_landscape(m, a.out); fig_market(m, a.out); fig_architecture(a.out)
    fig_roadmap(a.out); fig_cash(m, a.out); fig_tornado(m, a.out); fig_cover(a.out)
    print("figures written to", a.out)


if __name__ == "__main__":
    main()
