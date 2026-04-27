"use strict";

// ── State ──────────────────────────────────────────────────────────────────
let state = {
  parseResult: null,   // ParseResult from server
  calcResult:  null,   // MaterialCalculation from server
};

// ── Helpers ────────────────────────────────────────────────────────────────
const $  = id => document.getElementById(id);
const show  = id => $(id).classList.remove("hidden");
const hide  = id => $(id).classList.add("hidden");
const val   = id => $(id).value.trim();
const numVal = id => { const v = parseFloat($(id).value); return isNaN(v) ? null : v; };
const setVal = (id, v) => { $(id).value = (v !== null && v !== undefined) ? v : ""; };

function goToStep(n) {
  ["upload","review","results"].forEach((s, i) => {
    const sec = $(`section-${s}`);
    const ind = $(`step-ind-${i+1}`);
    if (i + 1 === n) {
      sec.classList.add("active");
      sec.classList.remove("hidden");
      ind.classList.add("active");
      ind.classList.remove("done");
    } else {
      sec.classList.remove("active");
      sec.classList.add("hidden");
      ind.classList.remove("active");
      if (i + 1 < n) ind.classList.add("done");
      else ind.classList.remove("done");
    }
  });
}

function showError(id, msg) {
  const el = $(id);
  el.textContent = msg;
  el.classList.remove("hidden");
}
function clearError(id) { $(id).textContent = ""; $(id).classList.add("hidden"); }

// ── Upload / Parse ─────────────────────────────────────────────────────────
function setupUpload() {
  const zone  = $("drop-zone");
  const input = $("file-input");

  zone.addEventListener("click", e => {
    if (e.target.tagName !== "BUTTON") input.click();
  });

  zone.addEventListener("dragover", e => {
    e.preventDefault();
    zone.classList.add("drag-over");
  });
  zone.addEventListener("dragleave", () => zone.classList.remove("drag-over"));
  zone.addEventListener("drop", e => {
    e.preventDefault();
    zone.classList.remove("drag-over");
    const file = e.dataTransfer.files[0];
    if (file) uploadFile(file);
  });

  input.addEventListener("change", () => {
    if (input.files[0]) uploadFile(input.files[0]);
  });

  $("btn-demo").addEventListener("click", loadSample);
}

async function uploadFile(file) {
  clearError("upload-error");
  show("upload-spinner");

  const form = new FormData();
  form.append("file", file);

  try {
    const res = await fetch("/api/parse", { method: "POST", body: form });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Parse failed.");
    applyParseResult(data, file.name.replace(/\..*$/, ""));
  } catch (e) {
    showError("upload-error", e.message);
  } finally {
    hide("upload-spinner");
  }
}

async function loadSample() {
  clearError("upload-error");
  show("upload-spinner");
  try {
    const res = await fetch("/api/sample");
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Failed to load sample.");
    applyParseResult(data, "demo");
  } catch (e) {
    showError("upload-error", e.message);
  } finally {
    hide("upload-spinner");
  }
}

// ── Populate Step 2 ────────────────────────────────────────────────────────
function applyParseResult(result, source) {
  state.parseResult = result;
  const { project: p, measurements: m, warnings } = result;

  // Project info display
  $("d-name").textContent    = p.name    || "—";
  $("d-address").textContent = p.address || "—";
  $("d-date").textContent    = p.report_date || "—";
  $("d-company").textContent = p.company || "—";

  // Project info inputs
  setVal("e-name",    p.name);
  setVal("e-address", p.address);
  setVal("e-date",    p.report_date);
  setVal("e-company", p.company);

  // Measurement fields
  setVal("m-total-area",    m.total_area);
  setVal("m-total-squares", m.total_squares);
  setVal("m-pitch",         m.predominant_pitch);
  setVal("m-waste",         m.waste_factor);
  setVal("m-ridges",        m.ridges);
  setVal("m-hips",          m.hips);
  setVal("m-valleys",       m.valleys);
  setVal("m-rakes",         m.rakes);
  setVal("m-eaves",         m.eaves);
  setVal("m-flashing",      m.flashing);
  setVal("m-step-flashing", m.step_flashing);

  // Sync squares <-> area on change
  $("m-total-area").oninput = () => {
    const a = parseFloat($("m-total-area").value);
    if (!isNaN(a)) setVal("m-total-squares", (a / 100).toFixed(2));
  };
  $("m-total-squares").oninput = () => {
    const sq = parseFloat($("m-total-squares").value);
    if (!isNaN(sq)) setVal("m-total-area", (sq * 100).toFixed(0));
  };

  // Pitch areas table
  if (m.pitch_areas && Object.keys(m.pitch_areas).length) {
    const tbody = $("pitch-areas-table").querySelector("tbody");
    tbody.innerHTML = "";
    for (const [pitch, area] of Object.entries(m.pitch_areas)) {
      const tr = document.createElement("tr");
      tr.innerHTML = `<td>${pitch}</td><td>${area.toLocaleString()}</td><td>${(area/100).toFixed(2)}</td>`;
      tbody.appendChild(tr);
    }
    show("pitch-areas-wrap");
  } else {
    hide("pitch-areas-wrap");
  }

  // Warnings
  const warnDiv = $("parse-warnings");
  warnDiv.innerHTML = "";
  warnings.forEach(w => {
    const d = document.createElement("div");
    d.className = "alert alert-warn";
    d.textContent = w;
    warnDiv.appendChild(d);
  });

  // Badge
  const badge = $("parse-source-badge");
  badge.textContent = source === "demo" ? "Demo Data" : `Parsed from ${source}`;

  goToStep(2);
}

// ── Project Edit ───────────────────────────────────────────────────────────
function setupProjectEdit() {
  $("btn-edit-project").addEventListener("click", () => {
    show("project-edit");
    hide("project-display");
  });
  $("btn-cancel-project").addEventListener("click", () => {
    hide("project-edit");
    show("project-display");
  });
  $("btn-save-project").addEventListener("click", () => {
    $("d-name").textContent    = val("e-name")    || "—";
    $("d-address").textContent = val("e-address") || "—";
    $("d-date").textContent    = val("e-date")    || "—";
    $("d-company").textContent = val("e-company") || "—";
    hide("project-edit");
    show("project-display");
  });
}

// ── Navigation ─────────────────────────────────────────────────────────────
function setupNav() {
  $("btn-back-upload").addEventListener("click", () => goToStep(1));
  $("btn-back-review").addEventListener("click", () => goToStep(2));
  $("btn-new-project").addEventListener("click", () => {
    state.parseResult = null;
    state.calcResult  = null;
    $("file-input").value = "";
    clearError("upload-error");
    clearError("calc-error");
    goToStep(1);
  });
}

// ── Calculate ──────────────────────────────────────────────────────────────
function buildCalcRequest() {
  return {
    measurements: {
      total_area:       numVal("m-total-area"),
      total_squares:    numVal("m-total-squares"),
      predominant_pitch: val("m-pitch") || null,
      ridges:           numVal("m-ridges"),
      hips:             numVal("m-hips"),
      valleys:          numVal("m-valleys"),
      rakes:            numVal("m-rakes"),
      eaves:            numVal("m-eaves"),
      flashing:         numVal("m-flashing"),
      step_flashing:    numVal("m-step-flashing"),
      waste_factor:     numVal("m-waste"),
      pitch_areas:      state.parseResult?.measurements?.pitch_areas ?? null,
    },
    waste_factor_override:    numVal("a-waste"),
    pitch_multiplier_override: $("a-pitch-mult").value ? parseFloat($("a-pitch-mult").value) : null,
    shingle_type:             $("a-shingle-type").value,
    underlayment_type:        $("a-underlayment").value,
    ice_water_at_eaves_ft:    numVal("a-iw-eaves") ?? 3,
  };
}

async function calculate() {
  clearError("calc-error");
  show("calc-spinner");

  try {
    const res = await fetch("/api/calculate", {
      method:  "POST",
      headers: { "Content-Type": "application/json" },
      body:    JSON.stringify(buildCalcRequest()),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.detail || "Calculation failed.");
    state.calcResult = data;
    renderResults(data);
    goToStep(3);
  } catch (e) {
    showError("calc-error", e.message);
  } finally {
    hide("calc-spinner");
  }
}

$("btn-calculate")?.addEventListener("click", calculate);

// ── Render Results ─────────────────────────────────────────────────────────
function renderResults(calc) {
  // Meta line
  const p = state.parseResult?.project;
  $("results-meta").textContent = [p?.name, p?.address].filter(Boolean).join(" · ") || "";

  // Notes
  const notesDiv = $("results-notes");
  if (calc.notes && calc.notes.length) {
    notesDiv.innerHTML = "<ul>" + calc.notes.map(n => `<li>${n}</li>`).join("") + "</ul>";
    notesDiv.classList.remove("hidden");
  } else {
    notesDiv.classList.add("hidden");
  }

  // Group lines by category
  const groups = {};
  for (const line of calc.lines) {
    if (!groups[line.category]) groups[line.category] = [];
    groups[line.category].push(line);
  }

  const tablesDiv = $("results-tables");
  tablesDiv.innerHTML = "";

  for (const [cat, lines] of Object.entries(groups)) {
    const wrap = document.createElement("div");
    wrap.className = "mat-category";
    wrap.innerHTML = `
      <h3>${cat}</h3>
      <table class="mat-table">
        <thead>
          <tr>
            <th style="width:36%">Item</th>
            <th style="width:14%">Qty</th>
            <th style="width:12%">Unit</th>
            <th>Notes / Calculation</th>
          </tr>
        </thead>
        <tbody>
          ${lines.map(l => `
            <tr>
              <td>${l.item}</td>
              <td class="qty">${Number.isInteger(l.quantity) ? l.quantity : l.quantity.toFixed(1)}</td>
              <td class="unit">${l.unit}</td>
              <td class="note">${l.note}</td>
            </tr>
          `).join("")}
        </tbody>
      </table>`;
    tablesDiv.appendChild(wrap);
  }

  $("results-squares").textContent = `${calc.shingles_squares} sq`;
}

// ── Init ───────────────────────────────────────────────────────────────────
setupUpload();
setupProjectEdit();
setupNav();
goToStep(1);
