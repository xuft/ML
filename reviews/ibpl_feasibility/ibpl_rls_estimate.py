"""Order-of-magnitude checks behind the IBPL feasibility review.

Three deterministic estimates, all with stated assumptions:

1. Shot noise: mean ion count and Poisson 1-sigma dose fluctuation in a
   w x w square, for a given areal dose.
2. Throughput: wafers per hour for a step-and-repeat ion projector whose
   wafer-level current is capped by stochastic Coulomb blur.
3. Dose deposited in a dielectric (gray) by an ion or electron fluence,
   from a stopping-power value the user supplies (take it from SRIM/ESTAR).

Run:
    python ibpl_rls_estimate.py            # print tables
    python ibpl_rls_estimate.py --json out.json
    python ibpl_rls_estimate.py --selftest
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from dataclasses import dataclass, asdict

E_CHARGE = 1.602176634e-19  # C
NM2_PER_CM2 = 1e14


@dataclass(frozen=True)
class ToolAssumptions:
    """Inputs to the throughput model. Every default is an [estimate] unless noted."""

    wafer_diameter_mm: float = 300.0
    edge_exclusion_mm: float = 3.0
    field_mm: float = 12.5          # PDT wafer-side field [published]
    current_at_wafer_A: float = 3e-6  # stochastic space-charge cap [published, Melngailis 1998 review]
    pattern_density: float = 0.5    # open fraction of the field
    exposures_per_layer: int = 1    # 2 for complementary stencil masks
    step_settle_s: float = 0.3      # per field, vacuum stage
    wafer_overhead_s: float = 60.0  # load, global align, unload (not pipelined)


def ions_per_square(dose_ions_cm2: float, w_nm: float) -> float:
    """Mean number of ions landing in a w x w nm square."""
    if dose_ions_cm2 <= 0 or w_nm <= 0:
        raise ValueError("dose and w must be positive")
    return dose_ions_cm2 / NM2_PER_CM2 * w_nm**2


def poisson_rel_sigma(n_mean: float) -> float:
    """Relative 1-sigma fluctuation of a Poisson count."""
    if n_mean <= 0:
        raise ValueError("mean count must be positive")
    return 1.0 / math.sqrt(n_mean)


def fields_on_wafer(t: ToolAssumptions) -> int:
    """Count grid fields that overlap the usable wafer disc (partial fields included)."""
    r = t.wafer_diameter_mm / 2 - t.edge_exclusion_mm
    f = t.field_mm
    n_half = int(math.ceil(r / f)) + 1
    count = 0
    for i in range(-n_half, n_half):
        for j in range(-n_half, n_half):
            x0, x1 = i * f, (i + 1) * f
            y0, y1 = j * f, (j + 1) * f
            # nearest point of the cell to the wafer centre
            nx = min(max(0.0, x0), x1)
            ny = min(max(0.0, y0), y1)
            if nx * nx + ny * ny < r * r:
                count += 1
    return count


def wafer_time_s(dose_ions_cm2: float, t: ToolAssumptions) -> dict[str, float]:
    """Exposure, overhead and total time per wafer; WPH = 3600 / total."""
    field_area_cm2 = (t.field_mm / 10) ** 2
    charge_per_field = dose_ions_cm2 * E_CHARGE * field_area_cm2 * t.pattern_density
    t_field = charge_per_field / t.current_at_wafer_A
    n = fields_on_wafer(t) * t.exposures_per_layer
    t_exp = n * t_field
    t_ovh = n * t.step_settle_s + t.wafer_overhead_s
    total = t_exp + t_ovh
    return {"fields": n, "t_field_s": t_field, "t_exposure_s": t_exp,
            "t_overhead_s": t_ovh, "t_total_s": total, "wph": 3600.0 / total}


def dose_gray(fluence_cm2: float, stopping_eV_per_nm: float, density_g_cm3: float) -> float:
    """Absorbed dose (Gy) in a thin layer from fluence x linear stopping power."""
    e_per_cm3_J = fluence_cm2 * stopping_eV_per_nm * 1e7 * E_CHARGE
    return e_per_cm3_J / density_g_cm3 * 1e3  # J/g -> J/kg


def euv_absorbed_per_nm2(dose_mJ_cm2: float, absorbed_fraction: float, e_photon_eV: float = 91.8) -> float:
    """Absorbed EUV photons per nm^2 for a given incident dose and resist absorbed fraction."""
    photons_cm2 = dose_mJ_cm2 * 1e-3 / (e_photon_eV * E_CHARGE)
    return photons_cm2 * absorbed_fraction / NM2_PER_CM2


def build_tables() -> dict:
    doses = [1e12, 1e13, 1e14, 1e15]
    widths = [100.0, 50.0, 20.0]
    t1 = ToolAssumptions()
    t2 = ToolAssumptions(exposures_per_layer=2)
    rows = []
    for d in doses:
        row = {"dose_ions_cm2": d, "dose_uC_cm2": d * E_CHARGE * 1e6}
        for w in widths:
            n = ions_per_square(d, w)
            row[f"n_{int(w)}"] = n
            row[f"sig_{int(w)}"] = poisson_rel_sigma(n)
        row["single"] = wafer_time_s(d, t1)
        row["complementary"] = wafer_time_s(d, t2)
        rows.append(row)
    # dose needed for a 2 % (1-sigma) count noise in a w x w square
    target = 0.02
    need = {int(w): (1 / target**2) / w**2 * NM2_PER_CM2 for w in widths}
    tid = {
        # stopping powers are placeholders spanning a plausible range; replace with SRIM/ESTAR values
        "ion_1e12_S50": dose_gray(1e12, 50.0, 2.2),
        "ion_1e12_S150": dose_gray(1e12, 150.0, 2.2),
        "ebl_300uC_S0p8": dose_gray(300e-6 / E_CHARGE, 0.8, 2.2),
    }
    euv = {"incident_30mJ_per_nm2": euv_absorbed_per_nm2(30, 1.0),
           "absorbed_30mJ_f0p2": euv_absorbed_per_nm2(30, 0.2),
           "absorbed_30mJ_f0p3": euv_absorbed_per_nm2(30, 0.3)}
    misc = {"mag_1e-4_corner_nm": 1e-4 * 12.5e6 / math.sqrt(2),
            "si_cte_per_K": 2.6e-6,
            "mask_halfwidth_mm": 25.0,
            "mask_nm_per_K": 2.6e-6 * 25e6,
            "wafer_nm_per_K": 2.6e-6 * 25e6 / 4}
    return {"assumptions": asdict(t1), "rows": rows, "dose_for_2pct": need,
            "tid_Gy": tid, "euv": euv, "misc": misc, "fields_300": fields_on_wafer(t1)}


def selftest() -> None:
    assert math.isclose(ions_per_square(1e14, 10), 100.0)
    assert math.isclose(poisson_rel_sigma(100), 0.1)
    # 1 uC/cm^2 over 1 cm^2 at 1 uA -> 1 s
    t = ToolAssumptions(field_mm=10.0, pattern_density=1.0, current_at_wafer_A=1e-6,
                        step_settle_s=0.0, wafer_overhead_s=0.0)
    r = wafer_time_s(1e-6 / E_CHARGE, t)
    assert math.isclose(r["t_field_s"], 1.0, rel_tol=1e-9)
    n300 = fields_on_wafer(ToolAssumptions())
    assert 430 < n300 < 520, n300  # disc area / field area = 435 full-field equivalents
    assert math.isclose(dose_gray(1e12, 100.0, 1.0), 1e12 * 100 * 1e7 * E_CHARGE * 1e3)
    assert 20 < euv_absorbed_per_nm2(30, 1.0) < 21
    try:
        ions_per_square(-1, 10)
    except ValueError:
        pass
    else:
        raise AssertionError("negative dose accepted")
    print("selftest passed")


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--json", help="write results to this JSON file")
    p.add_argument("--selftest", action="store_true")
    a = p.parse_args(argv)
    if a.selftest:
        selftest()
        return 0
    res = build_tables()
    print(f"fields on 300 mm wafer (12.5 mm, 3 mm EE): {res['fields_300']}")
    print("dose[ions/cm2] uC/cm2 | N100 s100 | N50 s50 | N20 s20 | WPH(1x) WPH(2x) | t_exp(1x) s")
    for r in res["rows"]:
        print(f"{r['dose_ions_cm2']:.0e} {r['dose_uC_cm2']:.3g} | {r['n_100']:.0f} {r['sig_100']:.1%} | "
              f"{r['n_50']:.0f} {r['sig_50']:.1%} | {r['n_20']:.0f} {r['sig_20']:.1%} | "
              f"{r['single']['wph']:.2f} {r['complementary']['wph']:.2f} | {r['single']['t_exposure_s']:.0f}")
    print("dose for 2% count noise:", {k: f"{v:.2e}" for k, v in res["dose_for_2pct"].items()})
    print("TID Gy:", {k: f"{v:.2e}" for k, v in res["tid_Gy"].items()})
    print("EUV per nm2:", {k: f"{v:.2f}" for k, v in res["euv"].items()})
    print("misc:", res["misc"])
    if a.json:
        with open(a.json, "w", encoding="utf-8") as fh:
            json.dump(res, fh, indent=2)
    return 0


if __name__ == "__main__":
    sys.exit(main())
