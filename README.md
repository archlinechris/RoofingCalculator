# RoofCalc Pro — Roofing Material Calculator

Upload a PDF or XML roofing measurement report (EagleView, Hover, RoofScope, etc.) and instantly get a complete material order list.

## Features

- **File parsing** — PDF and XML measurement reports; extracts project name, address, all measurements (area, squares, ridges, hips, valleys, rakes, eaves, flashing, pitch, waste factor)
- **Material calculator** — shingles (architectural, 3-tab, luxury), starter strip, hip & ridge cap, underlayment, ice & water shield, drip edge, valley metal, step flashing, nails
- **Adjustments** — override waste %, apply pitch multiplier for projected-area measurements, choose shingle/underlayment type, set ice & water eave coverage width
- **Editable fields** — every extracted measurement can be corrected before calculating
- **Print-ready results** — formatted material order table with calculation notes

## Quick Start

```bash
pip install -r requirements.txt
./run.sh          # opens at http://localhost:8000
```

Or specify a port: `./run.sh 8080`

## File Formats Supported

| Format | Notes |
|--------|-------|
| PDF    | Any text-layer PDF; best results with EagleView, Hover, RoofScope exports |
| XML    | EagleView XML export; generic measurement XML with standard element names |

A sample XML file is provided at `sample_files/sample_eagleview.xml` for testing.

## Material Coverage Assumptions

| Item | Coverage |
|------|----------|
| Architectural shingles | 3 bundles / square |
| 3-Tab shingles | 3 bundles / square |
| Luxury shingles | 4 bundles / square |
| Starter strip | 105 LF / bundle |
| Hip & Ridge cap | 33.3 LF / bundle |
| Synthetic underlayment | 1,000 sq ft / roll (10 squares) |
| 15-lb felt | 400 sq ft / roll (4 squares) |
| 30-lb felt | 200 sq ft / roll (2 squares) |
| Ice & water shield | 65 sq ft / roll |
| Drip edge | 10 LF / piece |
| Valley metal | 10 LF / piece |
| Coil nails | 1.25 lbs / square |

> Material quantities are estimates. Always verify with manufacturer specs and local code requirements.