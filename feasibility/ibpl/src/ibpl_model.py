"""Deterministic financial and physics model for the IBPL feasibility study.

All money values are USD millions, real 2026 terms. Every input is an
assumption listed in the study's assumption table; this script owns the
arithmetic so the document and the charts use one set of numbers.

Usage:
    python ibpl_model.py --out build/model.json
    python ibpl_model.py --selftest
"""
from __future__ import annotations

import argparse
import copy
import json
import math
import sys
from dataclasses import asdict, dataclass, field
from typing import Dict, List

import numpy as np
from scipy.optimize import brentq

YEARS: List[int] = list(range(2027, 2039))  # 12-year horizon
EXIT_YEAR: int = 2036                       # exit valuation at end of year 10


@dataclass
class Scenario:
    """Inputs for one scenario. Lists are indexed to YEARS."""

    name: str
    asp: float = 9.0                      # tool ASP, USD M [estimate]
    beta_price_frac: float = 0.60         # beta units sold at a discount
    units: List[float] = field(default_factory=lambda: [0, 0, 0, 0, 2, 2, 4, 5, 7, 9, 10, 11])
    beta_units_year: int = 2031
    apps_rev: List[float] = field(default_factory=lambda: [0, 0, 0, 0.5, 1.5, 3, 4, 5, 6, 7, 8, 9])
    service_rate: float = 0.09            # of prior-year installed base value
    gm_beta: float = 0.0
    gm_early: float = 0.38                # first two commercial years
    gm_mid: float = 0.45
    gm_steady: float = 0.52               # from 2035
    gm_service: float = 0.55
    gm_apps: float = 0.50
    rnd_fixed: List[float] = field(default_factory=lambda: [7, 13, 15, 20, 20, 18])  # 2027-2032
    rnd_floor: float = 16.0
    rnd_pct: float = 0.14
    sga_fixed: List[float] = field(default_factory=lambda: [1.5, 2.0, 3.0, 4.0, 5.5, 7.5])
    sga_floor: float = 8.0
    sga_pct: float = 0.11
    capex_fixed: List[float] = field(default_factory=lambda: [1.5, 4.0, 2.0, 5.0, 2.0, 6.0])
    capex_pct: float = 0.03
    dep_years: int = 5
    wc_pct: float = 0.25                  # working capital on incremental revenue
    tax_rate: float = 0.25
    grant_frac: float = 0.0               # share of R&D 2027-2032 funded non-dilutively
    exit_multiple: float = 4.0            # EV / revenue in EXIT_YEAR
    delay_years: int = 0                  # shifts all revenue right


def _shift(xs: List[float], k: int) -> List[float]:
    """Shift a year-indexed list right by k years, padding with zeros."""
    if k <= 0:
        return list(xs)
    return [0.0] * k + list(xs[:-k])


def run(s: Scenario) -> Dict[str, object]:
    """Compute annual P&L, free cash flow and valuation metrics for one scenario."""
    n = len(YEARS)
    if len(s.units) != n or len(s.apps_rev) != n:
        raise ValueError(f"{s.name}: units/apps_rev must have {n} entries")
    units = _shift(s.units, s.delay_years)
    apps = _shift(s.apps_rev, s.delay_years)
    beta_year = s.beta_units_year + s.delay_years
    first_comm = beta_year + 1

    tool_rev, tool_cogs, svc_rev, svc_cogs = [], [], [], []
    installed_value = 0.0
    for i, y in enumerate(YEARS):
        is_beta = (y == beta_year)
        price = s.asp * (s.beta_price_frac if is_beta else 1.0)
        tr = units[i] * price
        if is_beta:
            gm = s.gm_beta
        elif y < first_comm:
            gm = 0.0
        elif y < first_comm + 2:
            gm = s.gm_early
        elif y < 2035 + s.delay_years:
            gm = s.gm_mid
        else:
            gm = s.gm_steady
        sr = s.service_rate * installed_value
        tool_rev.append(tr)
        tool_cogs.append(tr * (1 - gm))
        svc_rev.append(sr)
        svc_cogs.append(sr * (1 - s.gm_service))
        installed_value += units[i] * s.asp

    revenue = [tool_rev[i] + svc_rev[i] + apps[i] for i in range(n)]
    cogs = [tool_cogs[i] + svc_cogs[i] + apps[i] * (1 - s.gm_apps) for i in range(n)]
    gross = [revenue[i] - cogs[i] for i in range(n)]

    rnd, sga, capex = [], [], []
    for i in range(n):
        if i < len(s.rnd_fixed):
            rnd.append(max(s.rnd_fixed[i], s.rnd_pct * revenue[i]))
            sga.append(max(s.sga_fixed[i], s.sga_pct * revenue[i]))
            capex.append(s.capex_fixed[i])
        else:
            rnd.append(max(s.rnd_floor, s.rnd_pct * revenue[i]))
            sga.append(max(s.sga_floor, s.sga_pct * revenue[i]))
            capex.append(max(2.0, s.capex_pct * revenue[i]))
    # a delay keeps the development team on fixed burn for longer
    if s.delay_years > 0:
        for i in range(6, min(6 + s.delay_years, n)):
            rnd[i] = max(rnd[i], s.rnd_fixed[-1])
            sga[i] = max(sga[i], s.sga_fixed[-1])

    grant = [s.grant_frac * rnd[i] if YEARS[i] <= 2032 + s.delay_years else 0.0 for i in range(n)]

    dep = []
    for i in range(n):
        dep.append(sum(capex[j] / s.dep_years for j in range(max(0, i - s.dep_years + 1), i + 1)))

    ebitda = [gross[i] - rnd[i] - sga[i] + grant[i] for i in range(n)]
    ebit = [ebitda[i] - dep[i] for i in range(n)]

    tax, losses = [], 0.0
    for i in range(n):
        taxable = ebit[i]
        if taxable < 0:
            losses += -taxable
            tax.append(0.0)
        else:
            use = min(losses, taxable)
            losses -= use
            tax.append(s.tax_rate * (taxable - use))

    dwc = [s.wc_pct * (revenue[i] - (revenue[i - 1] if i else 0.0)) for i in range(n)]
    fcf = [ebit[i] - tax[i] + dep[i] - capex[i] - dwc[i] for i in range(n)]
    cum = list(np.cumsum(fcf))

    exit_i = YEARS.index(EXIT_YEAR)
    exit_value = s.exit_multiple * revenue[exit_i]
    flows_exit = fcf[: exit_i + 1]
    flows_exit = flows_exit[:-1] + [flows_exit[-1] + exit_value]

    peak_funding = -min(0.0, min(np.cumsum(fcf[: exit_i + 1])))
    breakeven = next((YEARS[i] for i in range(n) if ebitda[i] > 0 and YEARS[i] >= first_comm), None)
    cash_positive = next((YEARS[i] for i in range(n) if fcf[i] > 0 and YEARS[i] >= first_comm), None)

    return {
        "name": s.name,
        "inputs": asdict(s),
        "years": YEARS,
        "units": units,
        "tool_rev": tool_rev, "service_rev": svc_rev, "apps_rev": apps,
        "revenue": revenue, "gross": gross,
        "rnd": rnd, "sga": sga, "grant": grant, "capex": capex, "dep": dep,
        "ebitda": ebitda, "ebit": ebit, "tax": tax, "dwc": dwc,
        "fcf": fcf, "cum_fcf": cum,
        "exit_value": exit_value,
        "flows_with_exit": flows_exit,
        "peak_funding": peak_funding,
        "ebitda_breakeven_year": breakeven,
        "fcf_positive_year": cash_positive,
        "npv25": npv(flows_exit, 0.25),
        "npv15": npv(flows_exit, 0.15),
        "irr": irr(flows_exit),
        "moic": (sum(f for f in flows_exit if f > 0)) / max(1e-9, -sum(f for f in flows_exit if f < 0)),
        "rev_exit_year": revenue[exit_i],
        "ebitda_exit_year": ebitda[exit_i],
    }


def npv(flows: List[float], r: float) -> float:
    """NPV of year-end flows; first flow discounted one year (start of 2027 = t0)."""
    return float(sum(f / (1 + r) ** (t + 1) for t, f in enumerate(flows)))


def irr(flows: List[float]) -> float | None:
    """IRR by bracketing; None if no sign change."""
    if not (min(flows) < 0 < max(flows)):
        return None
    f = lambda r: npv(flows, r)
    try:
        return float(brentq(f, -0.95, 5.0))
    except ValueError:
        return None


def risk_adjusted(base: Scenario, r: float = 0.25) -> Dict[str, object]:
    """Probability-weighted NPV across stage-gate outcomes.

    Gate 1 end-2029 (alpha), Gate 2 end-2031 (beta acceptance), Gate 3 end-2033
    (commercial orders). A failed gate stops spend after that year, costs a
    wind-down of USD 1 M the next year, and recovers an IP/asset salvage value.
    """
    full = run(base)
    fcf = full["fcf"]
    gates = [
        {"gate": "G1 alpha demonstrator", "year": 2029, "p": 0.55, "salvage": 0.0},
        {"gate": "G2 beta acceptance", "year": 2031, "p": 0.60, "salvage": 5.0},
        {"gate": "G3 commercial traction", "year": 2033, "p": 0.75, "salvage": None},
    ]
    branches, p_reach, exp = [], 1.0, 0.0
    for g in gates:
        k = YEARS.index(g["year"])
        salvage = g["salvage"] if g["salvage"] is not None else 1.0 * full["revenue"][k]
        flows = fcf[: k + 1] + [-1.0 + salvage]
        p_branch = p_reach * (1 - g["p"])
        v = npv(flows, r)
        branches.append({"outcome": f"Stop at {g['gate']}", "prob": p_branch, "npv": v})
        exp += p_branch * v
        p_reach *= g["p"]
    v_full = npv(full["flows_with_exit"], r)
    branches.append({"outcome": "All gates passed (base case)", "prob": p_reach, "npv": v_full})
    exp += p_reach * v_full
    return {"rate": r, "branches": branches, "p_success": p_reach, "rnpv": exp, "gates": gates}


def tornado(base: Scenario) -> List[Dict[str, object]]:
    """One-at-a-time sensitivities on base NPV at 25 %."""
    b = run(base)["npv25"]
    tests = [
        ("Tool ASP ±20 %", {"asp": base.asp * 0.8}, {"asp": base.asp * 1.2}),
        ("Unit volume ±30 %", {"units": [u * 0.7 for u in base.units]}, {"units": [u * 1.3 for u in base.units]}),
        ("Exit multiple 3× / 5× revenue", {"exit_multiple": 3.0}, {"exit_multiple": 5.0}),
        ("Schedule slip +1 yr / none", {"delay_years": 1}, {}),
        ("Steady-state gross margin ±5 pp", {"gm_steady": base.gm_steady - 0.05, "gm_mid": base.gm_mid - 0.05},
         {"gm_steady": base.gm_steady + 0.05, "gm_mid": base.gm_mid + 0.05}),
        ("Development R&D ±20 %", {"rnd_fixed": [x * 1.2 for x in base.rnd_fixed]},
         {"rnd_fixed": [x * 0.8 for x in base.rnd_fixed]}),
        ("Non-dilutive funding 0 % / 35 % of R&D", {}, {"grant_frac": 0.35}),
    ]
    out = []
    for label, lo, hi in tests:
        s_lo = copy.deepcopy(base); s_hi = copy.deepcopy(base)
        for k, v in lo.items():
            setattr(s_lo, k, v)
        for k, v in hi.items():
            setattr(s_hi, k, v)
        out.append({"label": label, "low": run(s_lo)["npv25"] - b, "high": run(s_hi)["npv25"] - b})
    out.sort(key=lambda d: abs(d["high"] - d["low"]), reverse=True)
    return out


def physics() -> Dict[str, object]:
    """Wavelength, shot-noise dose floor and areal throughput (deterministic physics)."""
    h, e, amu = 6.62607015e-34, 1.602176634e-19, 1.66053906660e-27
    species = {"H+": 1.00728, "He+": 4.0026, "Ne+": 19.992, "Ar+": 39.962, "Ga+": 68.926}
    wl = {}
    for sp, m in species.items():
        for keV in (10, 30, 75):
            E = keV * 1e3 * e
            p = math.sqrt(2 * m * amu * E)
            wl[f"{sp}@{keV}keV"] = h / p * 1e9  # nm
    # electron at 100 keV (relativistic) for comparison
    me, c = 9.1093837015e-31, 2.99792458e8
    E = 100e3 * e
    p_e = math.sqrt(E ** 2 + 2 * E * me * c ** 2) / c
    wl["e-@100keV"] = h / p_e * 1e9

    # Shot noise: pixel = (feature/2)^2 ; require 3 sigma / N^0.5 <= tol
    rows = []
    for feat_nm in (10, 20, 50):
        pix_cm2 = (feat_nm * 0.5e-7) ** 2
        for tol in (0.10, 0.05):
            n_req = (3.0 / tol) ** 2
            dose_ions = n_req / pix_cm2
            rows.append({"feature_nm": feat_nm, "tol": tol, "ions_per_pixel": n_req,
                         "dose_ions_cm2": dose_ions, "dose_uC_cm2": dose_ions * e * 1e6})
    # Areal throughput cm^2/h = I / D
    thr = []
    pix20 = (20 * 0.5e-7) ** 2
    cases = (("Sparse dopant / colour-centre implant, 1e12 ions/cm²", 1e12 * e),
             ("Resist exposure at shot-noise floor, 20 nm CD (9e14 ions/cm²)", (3 / 0.10) ** 2 / pix20 * e),
             ("Resistless milling / 3D sculpting, 5e16 ions/cm²", 5e16 * e))
    for label, dose_C in cases:
        for I_nA in (10, 100):
            cm2_h = I_nA * 1e-9 / dose_C * 3600
            thr.append({"case": label, "I_nA": I_nA, "dose_C_cm2": dose_C, "cm2_per_h": cm2_h,
                        "wafers150_per_h": cm2_h / (math.pi * 7.5 ** 2)})
    return {"wavelength_nm": wl, "shot_noise": rows, "throughput": thr}


def scenarios() -> Dict[str, Scenario]:
    """The three operating scenarios plus a structured (grant-leveraged) base."""
    base = Scenario(name="Base")
    bear = Scenario(name="Bear", asp=7.0, units=[0, 0, 0, 0, 2, 1, 2, 3, 4, 5, 6, 7],
                    gm_steady=0.48, exit_multiple=3.0, delay_years=1,
                    apps_rev=[0, 0, 0, 0.5, 1, 2, 2.5, 3, 3.5, 4, 4.5, 5])
    bull = Scenario(name="Bull", asp=11.0, units=[0, 0, 0, 0, 2, 3, 6, 8, 11, 14, 16, 18],
                    gm_steady=0.56, gm_mid=0.48, exit_multiple=5.0,
                    apps_rev=[0, 0, 0, 0.5, 2, 4, 6, 8, 10, 12, 14, 16])
    structured = copy.deepcopy(base); structured.name = "Base + 35 % non-dilutive R&D"; structured.grant_frac = 0.35
    return {"bear": bear, "base": base, "bull": bull, "structured": structured}


def build() -> Dict[str, object]:
    sc = scenarios()
    res = {k: run(v) for k, v in sc.items()}
    return {
        "years": YEARS,
        "exit_year": EXIT_YEAR,
        "scenarios": res,
        "risk_adjusted": risk_adjusted(sc["base"]),
        "risk_adjusted_structured": risk_adjusted(sc["structured"]),
        "tornado": tornado(sc["base"]),
        "physics": physics(),
    }


def selftest() -> None:
    """Check the arithmetic against hand-computable cases."""
    assert abs(npv([100.0], 0.0) - 100.0) < 1e-9
    assert abs(npv([110.0], 0.10) - 100.0) < 1e-9
    r = irr([-100.0, 0.0, 121.0])
    assert r is not None and abs(npv([-100.0, 0.0, 121.0], r)) < 1e-6
    ph = physics()
    # He+ at 10 keV: lambda ~ 1.43e-4 nm
    assert abs(ph["wavelength_nm"]["He+@10keV"] - 1.435e-4) < 2e-6, ph["wavelength_nm"]["He+@10keV"]
    # 900 ions per pixel for 10 % at 3 sigma
    assert abs(ph["shot_noise"][0]["ions_per_pixel"] - 900) < 1e-9
    # throughput: 10 nA at 1e12 ions/cm2 = 10e-9*3600/(1e12*e) cm2/h
    assert abs(ph["throughput"][0]["cm2_per_h"] - 10e-9 * 3600 / (1e12 * 1.602176634e-19)) < 1e-6
    s = Scenario(name="t")
    out = run(s)
    assert len(out["fcf"]) == len(YEARS)
    assert out["revenue"][0] == 0.0
    # beta units at discount in 2031
    i31 = YEARS.index(2031)
    assert abs(out["tool_rev"][i31] - 2 * 9.0 * 0.6) < 1e-9
    try:
        run(Scenario(name="bad", units=[1, 2]))
    except ValueError:
        pass
    else:
        raise AssertionError("malformed input not rejected")
    ra = risk_adjusted(s)
    assert abs(sum(b["prob"] for b in ra["branches"]) - 1.0) < 1e-9
    print("selftest OK")


def main(argv: List[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--out", default="build/model.json")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args(argv)
    if a.selftest:
        selftest()
        return 0
    data = build()
    with open(a.out, "w", encoding="utf-8") as fh:
        json.dump(data, fh, indent=1, default=float)
    for k, v in data["scenarios"].items():
        irr_s = f"{v['irr']*100:.1f}%" if v["irr"] is not None else "n/a"
        print(f"{k:11s} peak {v['peak_funding']:6.1f}  rev36 {v['rev_exit_year']:6.1f}  "
              f"EBITDA36 {v['ebitda_exit_year']:6.1f}  exit {v['exit_value']:6.1f}  NPV25 {v['npv25']:7.1f}  "
              f"NPV15 {v['npv15']:7.1f}  IRR {irr_s}  MOIC {v['moic']:.2f}  BE {v['ebitda_breakeven_year']}  FCF+ {v['fcf_positive_year']}")
    ra = data["risk_adjusted"]
    print("rNPV25 base", round(ra["rnpv"], 1), "p_success", round(ra["p_success"], 3))
    for b in ra["branches"]:
        print("   ", b)
    print("rNPV25 structured", round(data["risk_adjusted_structured"]["rnpv"], 1))
    for t in data["tornado"]:
        print(f"  {t['label']:40s} {t['low']:7.1f} {t['high']:7.1f}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
