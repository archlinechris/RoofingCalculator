"""
Parse roofing measurement data from XML files.
Handles EagleView-style XML exports and generic measurement XML.
"""
import re
from xml.etree import ElementTree as ET
from typing import Optional
from ..models import ProjectInfo, RoofMeasurements, ParseResult


def _text(root: ET.Element, *tags: str) -> Optional[str]:
    """Return first non-empty text found for any of the given tag names (case-insensitive)."""
    all_elements = list(root.iter())
    for tag in tags:
        tag_lower = tag.lower()
        for el in all_elements:
            local = el.tag.split("}")[-1].lower()
            if local == tag_lower and el.text and el.text.strip():
                return el.text.strip()
    return None


def _float_text(root: ET.Element, *tags: str) -> Optional[float]:
    raw = _text(root, *tags)
    if raw is None:
        return None
    cleaned = re.sub(r"[,\s]", "", raw.split()[0])
    try:
        return float(cleaned)
    except ValueError:
        return None


def _parse_project(root: ET.Element) -> ProjectInfo:
    name = _text(root, "ProjectName", "Name", "PropertyName", "CustomerName", "Client")

    # Try explicit address tags first, then composite
    street = _text(root, "Street", "Address1", "StreetAddress")
    city   = _text(root, "City")
    state  = _text(root, "State")
    zipcode = _text(root, "Zip", "ZipCode", "PostalCode")

    if street and city:
        parts = [street, city]
        if state:
            parts.append(state)
        if zipcode:
            parts.append(zipcode)
        address = ", ".join(parts)
    else:
        address = _text(root, "Address", "PropertyAddress", "Location")

    report_date = _text(root, "ReportDate", "OrderDate", "Date", "InspectionDate")
    company     = _text(root, "CompanyName", "Company", "PreparedBy", "Source")

    return ProjectInfo(name=name, address=address, report_date=report_date, company=company)


def _parse_measurements(root: ET.Element) -> tuple[RoofMeasurements, list[str]]:
    warnings: list[str] = []

    total_area    = _float_text(root, "TotalArea", "TotalRoofArea", "RoofArea", "Area")
    total_squares = _float_text(root, "TotalSquares", "Squares", "TotalSq")
    ridges        = _float_text(root, "Ridges", "Ridge", "TotalRidges")
    hips          = _float_text(root, "Hips", "Hip", "TotalHips")
    valleys       = _float_text(root, "Valleys", "Valley", "TotalValleys")
    rakes         = _float_text(root, "Rakes", "Rake", "TotalRakes")
    eaves         = _float_text(root, "Eaves", "Eave", "TotalEaves")
    flashing      = _float_text(root, "Flashing", "RoofFlashing")
    step_fl       = _float_text(root, "StepFlashing", "StepFlash")
    waste_factor  = _float_text(root, "SuggestedWasteFactor", "WasteFactor", "Waste")

    pitch_raw = _text(root, "PredominantPitch", "Pitch", "Slope")
    if pitch_raw:
        pitch_raw = pitch_raw.replace(":", "/")

    # Area by pitch — look for child elements with pitch attribute or tag
    pitch_areas: dict[str, float] = {}
    for el in root.iter():
        local = el.tag.split("}")[-1].lower()
        if local in ("pitcharea", "areabypitch", "slopearea"):
            p = el.get("pitch") or el.get("slope") or el.get("value") or _text(el, "Pitch", "Slope")
            a_text = el.get("area") or (el.text.strip() if el.text else None)
            if p and a_text:
                try:
                    pitch_areas[p.replace(":", "/")] = float(re.sub(r"[,\s]", "", a_text))
                except ValueError:
                    pass

    if not total_area and not total_squares:
        warnings.append("Could not find total area in XML. Check that TotalArea or TotalSquares element is present.")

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


def parse_xml(path: str) -> ParseResult:
    try:
        tree = ET.parse(path)
        root = tree.getroot()
    except ET.ParseError as e:
        raise ValueError(f"Invalid XML: {e}")

    project = _parse_project(root)
    measurements, warnings = _parse_measurements(root)
    return ParseResult(project=project, measurements=measurements, warnings=warnings)
