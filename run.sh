#!/usr/bin/env bash
# Start RoofCalc Pro
# Usage: ./run.sh [port]
PORT=${1:-8000}
echo "Starting RoofCalc Pro on http://localhost:$PORT"
python3 -m uvicorn app.main:app --host 0.0.0.0 --port "$PORT" --reload
