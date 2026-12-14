"""Calculations and figures for the China lithography and Lace Lithography briefing.

All physics numbers in the report come from compute(), which writes calc.json.
The figures read the same dictionary, so text, tables and charts agree.

Usage:
    python ngl_figures.py --out fig --calc build/calc.json
    python ngl_figures.py --selftest
"""
from __future__ import annotations

import argparse
import json
import math
import os
import sys
from typing import Dict, List

# ---------- constants (CODATA 2018 exact or recommended values) ----------
H_PLANCK = 6.62607015e-34      # J s
K_B = 1.380649e-23             # J/K
U = 1.66053906660e-27          # kg
E_CHARGE = 1.602176634e-19     # C
M_E = 9.1093837015e-31         # kg
C_LIGHT = 299_792_458.0        # m/s
M_HE = 4.002602 * U            # kg, helium-4
HE_STAR_EV = 19.82             # eV, He 2^3S_1 internal energy [published]
EUV_NM = 13.5                  # nm
WAFER_AREA_CM2 = math.pi * 15.0 ** 2   # 300 mm wafer, full area
EPS = 0.10                     # 3-sigma dose uniformity target per pixel


def beam_velocity(t0_k: float) -> float:
    """Terminal velocity of a monatomic supersonic expansion, v = sqrt(5 k T0 / m)."""
    if t0_k <= 0:
        raise ValueError("source temperature must be positive")
    return math.sqrt(5.0 * K_B * t0_k / M_HE)


def de_broglie_nm(mass_kg: float, v_ms: float) -> float:
    """Non-relativistic de Broglie wavelength in nm."""
    return H_PLANCK / (mass_kg * v_ms) * 1e9


def ion_wavelength_nm(e_kev: float, mass_kg: float) -> float:
    """Non-relativistic wavelength of a singly charged ion of kinetic energy e_kev."""
    p = math.sqrt(2.0 * mass_kg * e_kev * 1e3 * E_CHARGE)
    return H_PLANCK / p * 1e9


def electron_wavelength_nm(e_kev: float) -> float:
    """Relativistic electron wavelength in nm."""
    ek = e_kev * 1e3 * E_CHARGE
    mc2 = M_E * C_LIGHT ** 2
    p = math.sqrt(ek ** 2 + 2.0 * ek * mc2) / C_LIGHT
    return H_PLANCK / p * 1e9


def photon_ev(lambda_nm: float) -> float:
    return H_PLANCK * C_LIGHT / (lambda_nm * 1e-9) / E_CHARGE


def shot_noise_dose(cd_nm: float, eps: float = EPS) -> float:
    """Minimum particles per cm^2 so that a (CD/2)^2 pixel holds (3/eps)^2 events."""
    if cd_nm <= 0 or not 0 < eps < 1:
        raise ValueError("bad CD or eps")
    pix_cm2 = (cd_nm / 2.0 * 1e-7) ** 2
    return (3.0 / eps) ** 2 / pix_cm2


def photons_per_cm2(dose_mj_cm2: float, lambda_nm: float = EUV_NM) -> float:
    return dose_mj_cm2 * 1e-3 / (photon_ev(lambda_nm) * E_CHARGE)


def rate_at_wafer(wph: float, dose_cm2: float) -> float:
    """Particles per second at the wafer for a full 300 mm wafer at wph wafers/hour."""
    return wph * WAFER_AREA_CM2 * dose_cm2 / 3600.0


def fresnel_blur_nm(lambda_nm: float, gap_um: float) -> float:
    """Proximity-printing diffraction blur, sqrt(lambda * gap)."""
    return math.sqrt(lambda_nm * 1e-9 * gap_um * 1e-6) * 1e9


def euv_wph_estimate(p_w: float, dose: float = 30.0) -> float:
    """Exposure-limited throughput scaled from NXE:3400B (>=125 wph at 20 mJ/cm2, 250 W class)."""
    return 125.0 * (p_w / 250.0) * (20.0 / dose)


def compute() -> Dict:
    c: Dict = {}
    beams = {}
    for t in (300.0, 77.0):
        v = beam_velocity(t)
        beams[str(int(t))] = {"v_ms": v, "lambda_nm": de_broglie_nm(M_HE, v),
                              "ekin_meV": 2.5 * K_B * t / E_CHARGE * 1e3}
    c["he_beam"] = beams
    c["he_star_eV"] = HE_STAR_EV
    c["euv_photon_eV"] = photon_ev(EUV_NM)
    c["he_ion_10keV_lambda_nm"] = ion_wavelength_nm(10.0, M_HE)
    c["e_100keV_lambda_nm"] = electron_wavelength_nm(100.0)
    c["wafer_area_cm2"] = WAFER_AREA_CM2
    c["shot_noise"] = {str(cd): shot_noise_dose(cd) for cd in (20, 10, 5)}
    c["euv_photons_cm2"] = {str(dz): photons_per_cm2(dz) for dz in (20, 30, 60)}
    i_100na = 100e-9 / E_CHARGE
    c["ion_100nA_per_s"] = i_100na
    req = rate_at_wafer(100, shot_noise_dose(20))
    c["he_req_100wph_20nm"] = req
    c["he_req_100wph_10nm"] = rate_at_wafer(100, shot_noise_dose(10))
    c["he_req_100wph_5nm"] = rate_at_wafer(100, shot_noise_dose(5))
    c["he_req_10wph_20nm"] = rate_at_wafer(10, shot_noise_dose(20))
    c["ratio_req_to_100nA"] = req / i_100na
    c["euv_3800e_rate"] = rate_at_wafer(195, photons_per_cm2(30))
    flux_ratio = 3.16e-3          # [published] near-field binary holography, d = 102.4 um
    c["holo_flux_ratio"] = flux_ratio
    c["he_incident_mask_100wph_20nm"] = req / flux_ratio
    lam = beams["300"]["lambda_nm"]
    c["blur_nm"] = {str(g): fresnel_blur_nm(lam, g) for g in (0.1, 0.5, 1, 2, 5, 10, 100)}
    c["gap_for_10nm_um"] = (10e-9) ** 2 / (lam * 1e-9) * 1e6
    c["gap_for_5nm_um"] = (5e-9) ** 2 / (lam * 1e-9) * 1e6
    c["euv_wph_est"] = {str(p): euv_wph_estimate(p) for p in (15, 100, 250)}
    c["ratio_lambda_euv_he"] = EUV_NM / lam
    c["arfi_hp_limit_nm"] = 193.4 / (4 * 1.35)   # k1 = 0.25, NA 1.35
    return c


# ---------- figures ----------
def _style():
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib import font_manager
    fdir = os.path.expanduser("~/.fonts")
    if os.path.isdir(fdir):
        for f in os.listdir(fdir):
            if f.endswith(".ttf"):
                font_manager.fontManager.addfont(os.path.join(fdir, f))
    plt.rcParams.update({
        "font.family": ["Poppins", "DejaVu Sans"], "font.size": 8.5, "axes.edgecolor": GRID, "axes.linewidth": 0.8,
        "axes.labelcolor": INK2, "xtick.color": INK2, "ytick.color": INK2, "axes.grid": True,
        "grid.color": GRID, "grid.linewidth": 0.6, "axes.spines.top": False, "axes.spines.right": False,
        "savefig.dpi": 220, "figure.facecolor": "white", "axes.facecolor": "white",
        "xtick.major.size": 0, "ytick.major.size": 0, "legend.frameon": False, "hatch.linewidth": 0.7,
    })
    return plt


INK = "#141413"; INK2 = "#5e5d59"; GRID = "#e8e6dc"; CREAM = "#faf9f5"; MID = "#b0aea5"
ORANGE = "#d97757"; BLUE = "#3d7fc1"; GREEN = "#5f7f3a"; VIOLET = "#8a6db0"; NEUTRAL = "#9a988f"


def save(plt, fig, out: str, name: str) -> None:
    fig.savefig(os.path.join(out, name), bbox_inches="tight", pad_inches=0.06)
    plt.close(fig)


def fig_sources(c: Dict, out: str) -> None:
    """EUV source power: measured, claimed and design values on one log axis."""
    plt = _style()
    rows = [  # label, watts, colour, style, value text, note
        ("ASML NXE, installed base", 250, BLUE, "solid", "250 W", "at intermediate focus · measured"),
        ("ASML roadmap", 1000, BLUE, "open", "1,000 W", "target"),
        ("HIT discharge-plasma source", 100, ORANGE, "hatch", "~100 W", "reported · point of measurement not stated"),
        ("Langdao Silex prototype", 15, ORANGE, "hatch", ">15 W", "claim · at the plasma, not at intermediate focus"),
        ("Tsinghua SSMB storage ring", 1000, ORANGE, "open", "~1 kW", "design study · no ring under construction"),
    ]
    fig, ax = plt.subplots(figsize=(6.6, 3.0))
    ax.set_xscale("log")
    y = list(range(len(rows)))[::-1]
    for yy, (lab, w, col, sty, val, note) in zip(y, rows):
        kw = dict(height=0.56, left=1, edgecolor=col, linewidth=1.1)
        if sty == "solid":
            ax.barh(yy, w - 1, color=col, **kw)
        elif sty == "hatch":
            ax.barh(yy, w - 1, color="white", hatch="////", **kw)
        else:
            ax.barh(yy, w - 1, color="white", linestyle=(0, (3, 2)), **kw)
        ax.text(w * 1.12, yy + 0.08, val, va="center", ha="left", fontsize=8, color=INK, weight="semibold")
        ax.text(w * 1.12, yy - 0.2, note, va="center", ha="left", fontsize=6.4, color=INK2)
    ax.axvline(250, color=MID, lw=0.8, ls=":", zorder=0)
    ax.set_yticks(y); ax.set_yticklabels([r[0] for r in rows], fontsize=7.6, color=INK)
    ax.set_xlim(1, 3.0e4); ax.set_ylim(-0.6, len(rows) - 0.4)
    ax.set_xticks([1, 10, 100, 1000, 10000]); ax.set_xticklabels(["1", "10", "100", "1,000", "10,000"])
    ax.set_xlabel("In-band EUV power, W (log scale)")
    ax.grid(axis="y", visible=False)
    from matplotlib.patches import Patch
    leg = [Patch(facecolor=BLUE, edgecolor=BLUE, label="Measured, in production"),
           Patch(facecolor="white", edgecolor=ORANGE, hatch="////", label="Claim, not independently verified"),
           Patch(facecolor="white", edgecolor=MID, linestyle=(0, (3, 2)), label="Target or design")]
    ax.legend(handles=leg, loc="upper center", bbox_to_anchor=(0.45, -0.2), ncol=3, fontsize=7, handlelength=1.6)
    save(plt, fig, out, "fig_euv_sources.png")


def fig_timeline(out: str) -> None:
    """ASML EUV milestones against the Chinese programme, with estimate bands."""
    plt = _style()
    from matplotlib.patches import Rectangle
    fig, ax = plt.subplots(figsize=(6.6, 3.7))
    ax.set_xlim(2000.6, 2036.6); ax.set_ylim(-2.55, 2.35)
    ax.grid(False); ax.spines["left"].set_visible(False); ax.set_yticks([])
    ya, yc = 0.95, -1.05
    # (year, label, level): level +-1 near, +-2 far (with leader line)
    asml = [(2006.0, "Alpha demo tools\nexpose wafers", 1), (2010.0, "NXE:3100\npre-production", -1),
            (2013.0, "NXE:3300B", 1), (2017.0, "NXE:3400B\n125 wph", -1), (2019.0, "EUV in volume\nproduction", 1),
            (2023.9, "EXE:5000\nfirst High-NA", -1), (2025.5, "EXE:5200B", 1)]
    china = [(2021.0, "SSMB proof\nof principle", -1), (2025.1, "Prototype makes\nEUV light", 1),
             (2026.8, "15 W source\nclaim", -1), (2028.0, "Official target:\nworking chips", 2),
             (2030.0, "Sources\u2019 realistic\ndate", -2)]
    def place(x, y0, lab, lev, col, hollow=False):
        ax.plot([x], [y0], "o", ms=5.5, color="white" if hollow else col, mec=col if hollow else "white",
                mew=1.2 if hollow else 1.0, zorder=5)
        off = 0.2 if abs(lev) == 1 else 0.72
        yt = y0 + (off if lev > 0 else -off)
        if abs(lev) == 2:
            ax.plot([x, x], [y0 + (0.1 if lev > 0 else -0.1), yt - (0.03 if lev > 0 else -0.03)], color=MID, lw=0.6, zorder=3)
        ax.text(x, yt, lab, ha="center", va="bottom" if lev > 0 else "top", fontsize=6.4, color=INK, linespacing=1.05)
    for yy, col, lab in ((ya, BLUE, "ASML"), (yc, ORANGE, "China")):
        ax.plot([2004.5, 2036.4], [yy, yy], color=GRID, lw=2.2, zorder=1, solid_capstyle="butt")
        ax.text(2000.8, yy, lab, ha="left", va="center", fontsize=8.5, weight="semibold", color=col)
    for x, lab, lev in asml:
        place(x, ya, lab, lev, BLUE)
    for x, lab, lev in china:
        place(x, yc, lab, lev, ORANGE, hollow=x >= 2028)
    ax.add_patch(Rectangle((2030, yc - 0.09), 2.0, 0.18, fc=ORANGE, alpha=0.32, ec="none", zorder=2))
    ax.add_patch(Rectangle((2033, yc - 0.09), 3.4, 0.18, fc=ORANGE, alpha=0.15, ec="none", zorder=2))
    ax.text(2031.0, yc + 0.2, "Limited use on\na few layers (est.)", ha="center", va="bottom", fontsize=6.4, color=INK2, linespacing=1.05)
    ax.text(2034.7, yc - 0.2, "NXE:3400-class\nequivalent (est.)", ha="center", va="top", fontsize=6.4, color=INK2, linespacing=1.05)
    ax.annotate("", xy=(2019.0, 2.0), xytext=(2006.0, 2.0), arrowprops=dict(arrowstyle="<->", color=MID, lw=0.8))
    ax.text(2012.5, 2.07, "13 years from first exposed wafers to volume production", ha="center", va="bottom", fontsize=6.4, color=INK2)
    for x in (2006.0, 2019.0):
        ax.plot([x, x], [ya + 0.62, 1.95], color=GRID, lw=0.6, zorder=0)
    ax.set_xticks(range(2005, 2037, 5))
    ax.tick_params(axis="x", labelsize=7.5)
    ax.spines["bottom"].set_color(GRID)
    save(plt, fig, out, "fig_timeline.png")


def fig_lace(c: Dict, out: str) -> None:
    """(a) He* delivery rate needed at the wafer; (b) proximity blur against mask gap."""
    plt = _style()
    import numpy as np
    fig, (a1, a2) = plt.subplots(1, 2, figsize=(6.6, 2.9), gridspec_kw=dict(wspace=0.42))
    w = np.logspace(0, np.log10(250), 100)
    lines = [("He*, 5 nm CD", shot_noise_dose(5), ORANGE, "-", 1.6),
             ("He*, 10 nm CD", shot_noise_dose(10), ORANGE, "-", 1.1),
             ("He*, 20 nm CD", shot_noise_dose(20), ORANGE, "-", 0.7)]
    for lab, dz, col, ls, lw in lines:
        a1.plot(w, rate_at_wafer(w, dz), color=col, ls=ls, lw=lw, label=lab)
    a1.plot(w, rate_at_wafer(w, photons_per_cm2(30)), color=BLUE, ls="--", lw=1.0, label="EUV photons, 30 mJ/cm²")
    a1.legend(loc="upper left", fontsize=6.4, handlelength=2.2, borderaxespad=0.3)
    a1.plot([195], [c["euv_3800e_rate"]], "o", ms=4.5, color=BLUE, mec="white", mew=0.8)
    a1.annotate("NXE:3800E, 195 wph", xy=(195, c["euv_3800e_rate"]), xytext=(235, 2.5e18), fontsize=6.2, color=BLUE,
                ha="right", va="bottom", arrowprops=dict(arrowstyle="-", color=BLUE, lw=0.6, shrinkB=3))
    a1.axhline(c["ion_100nA_per_s"], color=NEUTRAL, lw=1.0, ls=":")
    a1.text(1.15, c["ion_100nA_per_s"] * 1.6, "100 nA singly charged ion beam", fontsize=6.4, color=INK2)
    a1.plot([100], [c["he_req_100wph_20nm"]], "o", ms=4.5, color=ORANGE, mec="white", mew=0.8)
    a1.text(100, c["he_req_100wph_20nm"] / 3.2, "1.8 × 10¹⁶ s⁻¹", fontsize=6.2, color=INK, ha="center", va="top")
    a1.set_xscale("log"); a1.set_yscale("log")
    a1.set_xlim(1, 250); a1.set_ylim(1e11, 1e19)
    a1.set_xticks([1, 10, 100]); a1.set_xticklabels(["1", "10", "100"])
    a1.set_xlabel("Throughput, 300 mm wafers per hour")
    a1.set_ylabel("Particles per second at the wafer")
    a1.set_title("a  Delivery rate at the shot-noise floor", fontsize=8, loc="left", color=INK, weight="semibold")
    g = np.logspace(-1, 2, 100)
    lam = c["he_beam"]["300"]["lambda_nm"]
    a2.plot(g, np.sqrt(lam * 1e-9 * g * 1e-6) * 1e9, color=ORANGE, lw=1.4, label="300 K source")
    lam77 = c["he_beam"]["77"]["lambda_nm"]
    a2.plot(g, np.sqrt(lam77 * 1e-9 * g * 1e-6) * 1e9, color=ORANGE, lw=0.8, ls="--", label="77 K source")
    a2.legend(loc="upper left", fontsize=6.4, handlelength=2.2, borderaxespad=0.3)
    for cd in (10, 5):
        a2.axhline(cd, color=NEUTRAL, lw=0.8, ls=":")
        a2.text(90, cd * 1.06, f"{cd} nm feature", fontsize=6.2, color=INK2, ha="right", va="bottom")
    a2.set_xscale("log"); a2.set_yscale("log")
    a2.set_xlim(0.1, 100); a2.set_ylim(1, 100)
    a2.set_xticks([0.1, 1, 10, 100]); a2.set_xticklabels(["0.1", "1", "10", "100"])
    a2.set_yticks([1, 10, 100]); a2.set_yticklabels(["1", "10", "100"])
    a2.set_xlabel("Mask–wafer gap, µm")
    a2.set_ylabel("Diffraction blur √(λg), nm")
    a2.set_title("b  Proximity-mode blur", fontsize=8, loc="left", color=INK, weight="semibold")
    save(plt, fig, out, "fig_lace.png")


def fig_cover(out: str) -> None:
    """Cover art: a binary zone plate drawn as a dot matrix (an atom-sieve motif)."""
    plt = _style()
    import numpy as np
    w, h = 8.27, 11.69
    fig = plt.figure(figsize=(w, h), dpi=150)
    ax = fig.add_axes([0, 0, 1, 1]); ax.set_xlim(0, w); ax.set_ylim(0, h); ax.axis("off")
    fig.patch.set_facecolor(INK); ax.set_facecolor(INK)
    xc, yc, pitch, n = 5.95, 8.55, 0.085, 37
    r1 = 0.30  # first-zone radius in inches; zones at r_k = r1 sqrt(k)
    rng = np.random.default_rng(11)
    xs, ys, cs, ss = [], [], [], []
    for i in range(-n, n + 1):
        for j in range(-n, n + 1):
            x, y = i * pitch, j * pitch
            r = math.hypot(x, y)
            if r > n * pitch:
                continue
            k = int((r / r1) ** 2)
            open_zone = (k % 2 == 0)
            fade = max(0.0, 1.0 - r / (n * pitch))
            if open_zone and rng.random() < 0.92:
                xs.append(xc + x); ys.append(yc + y); cs.append((0.851, 0.467, 0.341, 0.35 + 0.65 * fade)); ss.append(5.5)
            else:
                xs.append(xc + x); ys.append(yc + y); cs.append((0.30, 0.30, 0.28, 0.55)); ss.append(1.6)
    ax.scatter(xs, ys, s=ss, c=cs, linewidths=0)
    ax.add_patch(plt.Rectangle((0, 0), w, 0.12, fc=ORANGE, lw=0))
    fig.savefig(os.path.join(out, "cover.png"), dpi=150, facecolor=INK)
    plt.close(fig)


# ---------- self-test ----------
def selftest() -> None:
    c = compute()
    def close(a: float, b: float, rel: float, what: str) -> None:
        if abs(a - b) > rel * abs(b):
            raise AssertionError(f"{what}: {a} vs {b}")
    close(c["he_beam"]["300"]["v_ms"], 1765.0, 0.005, "v(300 K)")
    close(c["he_beam"]["300"]["lambda_nm"], 0.0565, 0.01, "lambda He 300 K")
    close(c["he_beam"]["77"]["lambda_nm"], 0.1115, 0.01, "lambda He 77 K")
    close(c["euv_photon_eV"], 91.84, 0.002, "EUV photon energy")
    close(c["he_ion_10keV_lambda_nm"], 1.436e-4, 0.01, "10 keV He+ wavelength")
    close(c["e_100keV_lambda_nm"], 3.70e-3, 0.01, "100 keV electron wavelength")
    close(c["shot_noise"]["20"], 9.0e14, 1e-9, "shot-noise dose 20 nm")
    close(c["shot_noise"]["5"], 1.44e16, 1e-9, "shot-noise dose 5 nm")
    close(c["euv_photons_cm2"]["30"], 2.04e15, 0.01, "EUV photons at 30 mJ/cm2")
    close(c["he_req_100wph_20nm"], 1.767e16, 0.005, "He* rate 100 wph 20 nm")
    close(c["ratio_req_to_100nA"], 2.83e4, 0.01, "ratio to 100 nA")
    close(c["blur_nm"]["1"], 7.52, 0.01, "blur at 1 um")
    close(c["euv_wph_est"]["250"], 83.3, 0.01, "wph at 250 W, 30 mJ/cm2")
    close(c["arfi_hp_limit_nm"], 35.8, 0.005, "ArFi half-pitch limit")
    for bad in (lambda: shot_noise_dose(0), lambda: beam_velocity(-1), lambda: shot_noise_dose(10, 1.5)):
        try:
            bad()
        except ValueError:
            continue
        raise AssertionError("invalid input accepted")
    print("selftest ok")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="fig")
    ap.add_argument("--calc", default="build/calc.json")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    if a.selftest:
        selftest(); return
    os.makedirs(a.out, exist_ok=True)
    c = compute()
    with open(a.calc, "w", encoding="utf-8") as fh:
        json.dump(c, fh, indent=1)
    fig_sources(c, a.out); fig_timeline(a.out); fig_lace(c, a.out); fig_cover(a.out)
    print("wrote", a.calc, "and 4 figures to", a.out)


if __name__ == "__main__":
    main()
