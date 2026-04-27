import os
import tempfile
from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from .models import ParseResult, CalculationRequest, MaterialCalculation, ProjectInfo, RoofMeasurements
from .parsers.pdf_parser import parse_pdf
from .parsers.xml_parser import parse_xml
from .calculator import calculate_materials

app = FastAPI(title="Roofing Calculator", version="1.0.0")

STATIC_DIR = os.path.join(os.path.dirname(os.path.dirname(__file__)), "static")


@app.post("/api/parse", response_model=ParseResult)
async def parse_file(file: UploadFile = File(...)):
    """Upload a PDF or XML roofing measurement report and extract data."""
    filename = file.filename or ""
    ext = os.path.splitext(filename)[1].lower()
    if ext not in (".pdf", ".xml"):
        raise HTTPException(status_code=400, detail="Only PDF and XML files are supported.")

    suffix = ext
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        tmp.write(await file.read())
        tmp_path = tmp.name

    try:
        if ext == ".pdf":
            result = parse_pdf(tmp_path)
        else:
            result = parse_xml(tmp_path)
    except Exception as e:
        raise HTTPException(status_code=422, detail=f"Could not parse file: {e}")
    finally:
        os.unlink(tmp_path)

    return result


@app.post("/api/calculate", response_model=MaterialCalculation)
async def calculate(req: CalculationRequest):
    """Calculate material quantities from measurements and options."""
    try:
        return calculate_materials(req)
    except ValueError as e:
        raise HTTPException(status_code=400, detail=str(e))


@app.get("/api/sample", response_model=ParseResult)
async def get_sample():
    """Return sample project data for demo purposes."""
    return ParseResult(
        project=ProjectInfo(
            name="Smith Residence",
            address="123 Main Street, Springfield, IL 62701",
            report_date="2024-03-15",
            company="EagleView Technologies",
        ),
        measurements=RoofMeasurements(
            total_area=2847.0,
            total_squares=28.47,
            predominant_pitch="6/12",
            pitch_areas={"6/12": 1923.0, "4/12": 924.0},
            ridges=45.0,
            hips=62.0,
            valleys=38.0,
            rakes=124.0,
            eaves=118.0,
            flashing=24.0,
            step_flashing=36.0,
            waste_factor=12.0,
        ),
        warnings=[],
    )


# Serve static frontend
app.mount("/", StaticFiles(directory=STATIC_DIR, html=True), name="static")
