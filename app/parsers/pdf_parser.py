"""
Parse roofing measurement reports from PDFs (EagleView, Hover, RoofScope, etc.)
Uses regex-based extraction on the raw text since these reports are text-layer PDFs.
"""
import re
import pdfplumber
from typing import Optional
from ..models import ProjectInfo, RoofMeasurements, ParseResult


def _find(pattern: str, text: str, flags: int = re.IGNORECASE) -> Optional[str]:
    m = re.search(pattern, text, flags)
    return m.group(1).strip() if m else None


def _float(s: Optional[str]) -> Optional[float]:
    if s is None:
        return None
    cleaned = re.sub(r"[,\s]", "", s)
    try:
        return float(cleaned)
    except ValueError:
        return None


def _extract_text(path: str) -> str:
    lines = []
    with pdfplumber.open(path) as pdf:
        for page in pdf.pages:
            txt = page.extract_text(x_tolerance=3, y_tolerance=3)
            if txt:
                lines.append(txt)
    return "\n".join(lines)


def _parse_project(text: str) -> ProjectInfo:
    # Project / property name
    name = (
        _find(r"(?:project\s+name|property\s+name|customer\s+name)\s*[:\-]?\s*(.+)", text)
        or _find(r"(?:prepared\s+for|client)\s*[:\-]?\s*(.+)", text)
    )

    # Address — look for labeled lines first, then a standalone address pattern
    address = (
        _find(r"(?:property\s+address|address|site\s+address)\s*[:\-]?\s*(.+)", text)
        or _find(r"\b(\d{2,5}\s+[A-Za-z0-9 ,\.#\-]+(?:St|Ave|Rd|Blvd|Dr|Ln|Way|Ct|Pl|Hwy|Route)[^\n]+)", text)
    )

    report_date = (
        _find(r"(?:report\s+date|order\s+date|inspection\s+date|date)\s*[:\-]?\s*(\d{1,2}[/\-]\d{1,2}[/\-]\d{2,4})", text)
        or _find(r"(?:report\s+date|order\s+date|date)\s*[:\-]?\s*(\w+\s+\d{1,2},?\s+\d{4})", text)
    )

    company = (
        _find(r"(?:company|prepared\s+by|contractor)\s*[:\-]?\s*(.+)", text)
        or _find(r"(EagleView|Hover|RoofScope|iRoofing|Verisk|AccuList)", text)
    )

    return ProjectInfo(
        name=name,
        address=address,
        report_date=report_date,
        company=company,
    )


def _parse_measurements(text: str) -> tuple[RoofMeasurements, list[str]]:
    warnings: list[str] = []

    # Total area — e.g. "Total Roof Area: 2,847 sq ft" or "Total Area  2847"
    total_area = _float(
        _find(r"total\s+(?:roof\s+)?area\s*[:\-]?\s*([\d,]+(?:\.\d+)?)\s*(?:sq\.?\s*ft|sf)?", text)
        or _find(r"area\s*[:\-]\s*([\d,]+(?:\.\d+)?)\s*sq", text)
    )

    total_squares = _float(
        _find(r"total\s+(?:roof\s+)?squares?\s*[:\-]?\s*([\d,]+(?:\.\d+)?)", text)
        or _find(r"(?:^|\n)\s*squares?\s*[:\-]?\s*([\d,]+(?:\.\d+)?)\s*(?:\n|$)", text, re.IGNORECASE | re.MULTILINE)
    )

    # Linear measurements — flexible spacing and unit labels
    def lf(label: str) -> Optional[float]:
        patterns = [
            rf"{label}\s*[:\-]?\s*([\d,]+(?:\.\d+)?)\s*(?:ft|lf|linear\s+ft)?",
            rf"([\d,]+(?:\.\d+)?)\s*(?:ft|lf)?\s+{label}",
        ]
        for p in patterns:
            v = _float(_find(p, text))
            if v is not None:
                return v
        return None

    ridges   = lf(r"ridges?")
    hips     = lf(r"hips?")
    valleys  = lf(r"valleys?")
    rakes    = lf(r"rakes?")
    eaves    = lf(r"eaves?")
    flashing = lf(r"(?:roof\s+)?flashing")
    step_fl  = lf(r"step\s+flashing")

    # Pitch — "6/12" or "6:12" or "6 in 12"
    pitch_raw = (
        _find(r"(?:predominant\s+)?pitch\s*[:\-]?\s*(\d+[/:]\d+)", text)
        or _find(r"(?:predominant\s+)?pitch\s*[:\-]?\s*(\d+)\s+in\s+12", text)
        or _find(r"(\d+)[/:](12)\s+(?:pitch|slope)", text)
    )
    if pitch_raw and ":" in pitch_raw:
        pitch_raw = pitch_raw.replace(":", "/")

    # Waste factor — "12%" or "Suggested Waste: 12" or "Waste Factor: 12%"
    waste_raw = _find(r"(?:suggested\s+waste|waste\s+factor|waste)\s*[:\-]?\s*([\d.]+)\s*%?", text)
    waste_factor = _float(waste_raw)

    # Area by pitch
    pitch_areas: dict[str, float] = {}
    for m in re.finditer(r"(\d+[/:]12)\s*[:\-]?\s*([\d,]+(?:\.\d+)?)\s*(?:sq\.?\s*ft|sf)?", text, re.IGNORECASE):
        pkey = m.group(1).replace(":", "/")
        pitch_areas[pkey] = float(m.group(2).replace(",", ""))

    if not total_area and not total_squares:
        warnings.append("Could not extract total roof area from this PDF.")

    # Derive missing total_area / total_squares from each other
    if total_area and not total_squares:
        total_squares = round(total_area / 100, 2)
    elif total_squares and not total_area:
        total_area = total_squares * 100

    return RoofMeasurements(
        total_area=total_area,
        total_squares=total_squares,
        predominant_pitch=pitch_raw,
        pitch_areas=pitch_areas or None,
        ridges=ridges,
        hips=hips,
        valleys=valleys,
        rakes=rakes,
        eaves=eaves,
        flashing=flashing,
        step_flashing=step_fl,
        waste_factor=waste_factor,
    ), warnings


def parse_pdf(path: str) -> ParseResult:
    text = _extract_text(path)
    project = _parse_project(text)
    measurements, warnings = _parse_measurements(text)
    return ParseResult(project=project, measurements=measurements, warnings=warnings)
