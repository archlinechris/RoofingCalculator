from pydantic import BaseModel
from typing import Optional, List, Dict


class ProjectInfo(BaseModel):
    name: Optional[str] = None
    address: Optional[str] = None
    report_date: Optional[str] = None
    company: Optional[str] = None


class RoofMeasurements(BaseModel):
    total_area: Optional[float] = None       # sq ft (sloped)
    total_squares: Optional[float] = None
    predominant_pitch: Optional[str] = None
    pitch_areas: Optional[Dict[str, float]] = None  # {"6/12": 1923.0, ...}
    ridges: Optional[float] = None           # linear ft
    hips: Optional[float] = None             # linear ft
    valleys: Optional[float] = None          # linear ft
    rakes: Optional[float] = None            # linear ft
    eaves: Optional[float] = None            # linear ft
    flashing: Optional[float] = None         # linear ft
    step_flashing: Optional[float] = None    # linear ft
    waste_factor: Optional[float] = None     # suggested %, e.g. 12.0


class ParseResult(BaseModel):
    project: ProjectInfo
    measurements: RoofMeasurements
    warnings: List[str] = []


class CalculationRequest(BaseModel):
    measurements: RoofMeasurements
    waste_factor_override: Optional[float] = None   # % e.g. 15.0
    pitch_multiplier_override: Optional[float] = None  # e.g. 1.118 for 6/12
    shingle_type: str = "architectural"   # architectural | 3tab | luxury
    underlayment_type: str = "synthetic"  # synthetic | felt_15lb | felt_30lb
    ice_water_at_eaves_ft: float = 3.0    # ft of eave coverage with I&W


class MaterialLine(BaseModel):
    category: str
    item: str
    quantity: float
    unit: str
    note: str = ""


class MaterialCalculation(BaseModel):
    shingles_squares: float
    lines: List[MaterialLine]
    notes: List[str] = []
