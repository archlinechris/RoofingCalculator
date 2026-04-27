import math
from .models import RoofMeasurements, CalculationRequest, MaterialCalculation, MaterialLine

PITCH_MULTIPLIERS = {
    "2/12": 1.014, "3/12": 1.031, "4/12": 1.054, "5/12": 1.083,
    "6/12": 1.118, "7/12": 1.158, "8/12": 1.202, "9/12": 1.250,
    "10/12": 1.302, "11/12": 1.357, "12/12": 1.414,
}

SHINGLE_BUNDLES_PER_SQUARE = {"3tab": 3, "architectural": 3, "luxury": 4}
STARTER_LF_PER_BUNDLE = 105
RIDGE_CAP_LF_PER_BUNDLE = 33.3
UNDERLAYMENT_SQ_PER_ROLL = {"synthetic": 10.0, "felt_15lb": 4.0, "felt_30lb": 2.0}
ICE_WATER_SQFT_PER_ROLL = 65
DRIP_EDGE_LF_PER_PIECE = 10
VALLEY_METAL_LF_PER_PIECE = 10
NAILS_LBS_PER_SQUARE = 1.25


def calculate_materials(req: CalculationRequest) -> MaterialCalculation:
    m = req.measurements
    notes: list[str] = []
    lines: list[MaterialLine] = []

    # Resolve base area
    base_area = m.total_area
    if not base_area and m.total_squares:
        base_area = m.total_squares * 100
    if not base_area:
        raise ValueError("Total roof area is required — provide total_area (sq ft) or total_squares.")

    # Waste factor
    waste_pct = req.waste_factor_override if req.waste_factor_override is not None else (m.waste_factor or 12.0)
    notes.append(f"Waste factor: {waste_pct:.0f}%")

    # Pitch multiplier (only applied when user explicitly overrides; measurement reports
    # already supply sloped area, so the multiplier is not needed by default)
    pitch_mult = 1.0
    if req.pitch_multiplier_override is not None:
        pitch_mult = req.pitch_multiplier_override
        notes.append(f"Pitch multiplier applied: {pitch_mult:.3f}")
    elif m.predominant_pitch:
        # Auto-lookup but only apply if area looks like projected (flat) area
        # We leave it at 1.0 — user can override via the UI if needed
        pass

    adjusted_area = base_area * (1 + waste_pct / 100) * pitch_mult
    total_squares = adjusted_area / 100

    # ── Shingles ──────────────────────────────────────────────────────────────
    bpq = SHINGLE_BUNDLES_PER_SQUARE.get(req.shingle_type, 3)
    shingle_bundles = math.ceil(total_squares * bpq)
    lines.append(MaterialLine(
        category="Shingles",
        item=f"{req.shingle_type.title()} Shingles",
        quantity=shingle_bundles,
        unit="bundles",
        note=f"{total_squares:.2f} squares (includes {waste_pct:.0f}% waste)",
    ))

    # ── Starter Strip ─────────────────────────────────────────────────────────
    eaves = m.eaves or 0.0
    rakes = m.rakes or 0.0
    if eaves > 0:
        starter_bundles = math.ceil(eaves / STARTER_LF_PER_BUNDLE)
        lines.append(MaterialLine(
            category="Shingles",
            item="Starter Strip",
            quantity=starter_bundles,
            unit="bundles",
            note=f"{eaves:.0f} LF eaves ÷ {STARTER_LF_PER_BUNDLE} LF/bundle",
        ))
    else:
        notes.append("Eaves length missing — starter strip not calculated.")

    # ── Ridge Cap ─────────────────────────────────────────────────────────────
    ridges = m.ridges or 0.0
    hips = m.hips or 0.0
    ridge_hip = ridges + hips
    if ridge_hip > 0:
        ridge_bundles = math.ceil(ridge_hip / RIDGE_CAP_LF_PER_BUNDLE)
        lines.append(MaterialLine(
            category="Shingles",
            item="Hip & Ridge Cap",
            quantity=ridge_bundles,
            unit="bundles",
            note=f"{ridges:.0f} ft ridge + {hips:.0f} ft hip = {ridge_hip:.0f} LF",
        ))
    else:
        notes.append("Ridges/hips missing — ridge cap not calculated.")

    # ── Underlayment ──────────────────────────────────────────────────────────
    sqft_per_roll = UNDERLAYMENT_SQ_PER_ROLL.get(req.underlayment_type, 10.0) * 100
    und_rolls = math.ceil(adjusted_area / sqft_per_roll)
    und_labels = {"synthetic": "Synthetic Underlayment", "felt_15lb": "15-lb Felt", "felt_30lb": "30-lb Felt"}
    lines.append(MaterialLine(
        category="Underlayment",
        item=und_labels.get(req.underlayment_type, "Underlayment"),
        quantity=und_rolls,
        unit="rolls",
        note=f"{sqft_per_roll:.0f} sq ft/roll",
    ))

    # ── Ice & Water Shield ────────────────────────────────────────────────────
    valleys = m.valleys or 0.0
    iw_area = (eaves * req.ice_water_at_eaves_ft) + (valleys * 3.0)
    if iw_area > 0:
        iw_rolls = math.ceil(iw_area / ICE_WATER_SQFT_PER_ROLL)
        lines.append(MaterialLine(
            category="Underlayment",
            item="Ice & Water Shield",
            quantity=iw_rolls,
            unit="rolls",
            note=f"Eaves ({eaves:.0f} LF × {req.ice_water_at_eaves_ft:.0f} ft) + Valleys ({valleys:.0f} LF × 3 ft) = {iw_area:.0f} sq ft",
        ))

    # ── Drip Edge ─────────────────────────────────────────────────────────────
    drip_lf = eaves + rakes
    if drip_lf > 0:
        drip_pieces = math.ceil(drip_lf / DRIP_EDGE_LF_PER_PIECE)
        lines.append(MaterialLine(
            category="Metal",
            item="Drip Edge (10 ft pieces)",
            quantity=drip_pieces,
            unit="pieces",
            note=f"{eaves:.0f} ft eaves + {rakes:.0f} ft rakes = {drip_lf:.0f} LF",
        ))

    # ── Valley Metal ──────────────────────────────────────────────────────────
    if valleys > 0:
        valley_pieces = math.ceil(valleys / VALLEY_METAL_LF_PER_PIECE)
        lines.append(MaterialLine(
            category="Metal",
            item="Valley Metal (10 ft pieces)",
            quantity=valley_pieces,
            unit="pieces",
            note=f"{valleys:.0f} LF valleys",
        ))

    # ── Step Flashing ─────────────────────────────────────────────────────────
    step_fl = m.step_flashing or 0.0
    if step_fl > 0:
        step_pieces = math.ceil(step_fl / VALLEY_METAL_LF_PER_PIECE)
        lines.append(MaterialLine(
            category="Metal",
            item="Step Flashing (10 ft pieces)",
            quantity=step_pieces,
            unit="pieces",
            note=f"{step_fl:.0f} LF step flashing",
        ))

    # ── Roofing Nails ─────────────────────────────────────────────────────────
    nails_lbs = math.ceil(total_squares * NAILS_LBS_PER_SQUARE)
    lines.append(MaterialLine(
        category="Fasteners",
        item="Coil Roofing Nails (1-3/4\")",
        quantity=nails_lbs,
        unit="lbs",
        note=f"~{NAILS_LBS_PER_SQUARE} lb/square",
    ))

    return MaterialCalculation(
        shingles_squares=round(total_squares, 2),
        lines=lines,
        notes=notes,
    )
