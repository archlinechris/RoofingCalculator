'use strict';

// ── pdf.js worker (loaded from same CDN as the main library) ──────────────
const PDFJS_WORKER = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';

// ── Material coverage constants ───────────────────────────────────────────
const SHINGLE_BUNDLES       = { '3tab': 3, 'architectural': 3, 'luxury': 4 };
const STARTER_LF_PER_BUNDLE = 105;
const RIDGE_CAP_LF_PER_BUNDLE = 33.3;
const UNDERLAYMENT_SQ_PER_ROLL = { 'synthetic': 10, 'felt_15lb': 4, 'felt_30lb': 2 };
const ICE_WATER_SQFT_PER_ROLL  = 65;
const DRIP_EDGE_LF_PER_PIECE   = 10;
const VALLEY_METAL_LF_PER_PIECE = 10;
const NAILS_LBS_PER_SQ = 1.25;

// ─────────────────────────────────────────────────────────────────────────
//  PDF TEXT EXTRACTION
// ─────────────────────────────────────────────────────────────────────────
async function extractPdfText(arrayBuffer) {
  const lib = window['pdfjs-dist/build/pdf'];
  if (!lib) throw new Error('PDF library failed to load. Check your internet connection and reload the page.');
  lib.GlobalWorkerOptions.workerSrc = PDFJS_WORKER;

  const pdf = await lib.getDocument({ data: arrayBuffer }).promise;
  let fullText = '';

  for (let p = 1; p <= pdf.numPages; p++) {
    const page = await pdf.getPage(p);
    const content = await page.getTextContent();
    let lastY = null;
    let pageText = '';

    for (const item of content.items) {
      if (!('str' in item) || item.str === '') continue;
      const y = item.transform[5];
      if (lastY !== null && Math.abs(y - lastY) > 3) {
        pageText += '\n';
      } else if (pageText.length > 0 && !pageText.endsWith(' ')) {
        pageText += ' ';
      }
      pageText += item.str;
      lastY = y;
    }
    fullText += pageText + '\n';
  }
  return fullText;
}

// ─────────────────────────────────────────────────────────────────────────
//  SHARED PARSE HELPERS
// ─────────────────────────────────────────────────────────────────────────
function rxFind(pattern, text, flags) {
  try {
    const m = new RegExp(pattern, flags !== undefined ? flags : 'i').exec(text);
    return m ? m[1].trim() : null;
  } catch (_) { return null; }
}

function toNum(s) {
  if (s === null || s === undefined) return null;
  const m = String(s).replace(/,/g, '').match(/\d+(\.\d+)?/);
  if (!m) return null;
  const n = parseFloat(m[0]);
  return isNaN(n) ? null : n;
}

// ─────────────────────────────────────────────────────────────────────────
//  PDF PARSER  — regex against extracted text
// ─────────────────────────────────────────────────────────────────────────
function parsePdfText(text) {
  // ── Project info ──────────────────────────────────────────────────────
  const name =
    rxFind('(?:project\\s+name|property\\s+name|customer\\s+name)\\s*[:\\-]?\\s*(.+)', text) ||
    rxFind('(?:prepared\\s+for|client)\\s*[:\\-]?\\s*(.+)', text);

  const address =
    rxFind('(?:property\\s+address|site\\s+address|address)\\s*[:\\-]?\\s*(.+)', text) ||
    rxFind('(\\d{2,5}\\s+[A-Za-z0-9 \\.#\\-]+(?:St|Ave|Rd|Blvd|Dr|Ln|Way|Ct|Pl|Hwy)[^\\n]{0,50})', text);

  const reportDate =
    rxFind('(?:report\\s+date|order\\s+date|inspection\\s+date)\\s*[:\\-]?\\s*(\\d{1,2}[/\\-]\\d{1,2}[/\\-]\\d{2,4})', text) ||
    rxFind('(?:report\\s+date|order\\s+date|date)\\s*[:\\-]?\\s*(\\w+\\s+\\d{1,2},?\\s+\\d{4})', text);

  const company =
    rxFind('(?:company|prepared\\s+by|contractor)\\s*[:\\-]?\\s*(.+)', text) ||
    rxFind('(EagleView|Hover|RoofScope|iRoofing|Verisk|AccuList)', text);

  // ── Area ──────────────────────────────────────────────────────────────
  const totalArea = toNum(
    rxFind('total\\s+(?:roof\\s+)?area\\s*[:\\-]?\\s*([\\d,]+(?:\\.\\d+)?)\\s*(?:sq\\.?\\s*ft|sf)?', text) ||
    rxFind('area\\s*[:\\-]\\s*([\\d,]+(?:\\.\\d+)?)\\s*sq', text)
  );
  const totalSquares = toNum(
    rxFind('total\\s+(?:roof\\s+)?squares?\\s*[:\\-]?\\s*([\\d,]+(?:\\.\\d+)?)', text)
  );

  // ── Linear measurements ───────────────────────────────────────────────
  function lfVal(label) {
    return toNum(
      rxFind(label + '\\s*[:\\-]?\\s*([\\d,]+(?:\\.\\d+)?)\\s*(?:ft|lf|linear\\s+ft)?', text) ||
      rxFind('([\\d,]+(?:\\.\\d+)?)\\s*(?:ft|lf)?\\s+' + label, text)
    );
  }
  const ridges       = lfVal('ridges?');
  const hips         = lfVal('hips?');
  const valleys      = lfVal('valleys?');
  const rakes        = lfVal('rakes?');
  const eaves        = lfVal('eaves?');
  const flashing     = lfVal('(?:roof\\s+)?flashing');
  const stepFlashing = lfVal('step\\s+flashing');

  // ── Pitch ─────────────────────────────────────────────────────────────
  let pitch =
    rxFind('(?:predominant\\s+)?pitch\\s*[:\\-]?\\s*(\\d+[/:]12)', text) ||
    rxFind('(\\d+)[/:]12\\s+(?:pitch|slope)', text);
  if (pitch) pitch = pitch.replace(':', '/');

  // ── Waste factor ──────────────────────────────────────────────────────
  const wasteFactor = toNum(
    rxFind('(?:suggested\\s+waste|waste\\s+factor|waste)\\s*[:\\-]?\\s*([\\d.]+)\\s*%?', text)
  );

  // ── Area by pitch ─────────────────────────────────────────────────────
  const pitchAreas = {};
  const paRe = /(\d+[/:]12)\s*[:\-]?\s*([\d,]+(?:\.\d+)?)\s*(?:sq\.?\s*ft|sf)?/gi;
  let pm;
  while ((pm = paRe.exec(text)) !== null) {
    const key  = pm[1].replace(':', '/');
    const area = parseFloat(pm[2].replace(/,/g, ''));
    if (!isNaN(area) && area >= 100) pitchAreas[key] = area;
  }

  const warnings = [];
  if (!totalArea && !totalSquares) {
    warnings.push('Could not automatically extract total roof area from this PDF. Please enter the values below manually.');
  }

  const fArea    = totalArea    || (totalSquares ? totalSquares * 100 : null);
  const fSquares = totalSquares || (fArea ? Math.round(fArea) / 100 : null);

  return {
    project: { name, address, reportDate, company },
    measurements: {
      totalArea: fArea,
      totalSquares: fSquares ? Math.round(fSquares * 100) / 100 : null,
      predominantPitch: pitch,
      pitchAreas: Object.keys(pitchAreas).length ? pitchAreas : null,
      ridges, hips, valleys, rakes, eaves, flashing, stepFlashing, wasteFactor,
    },
    warnings,
  };
}

// ─────────────────────────────────────────────────────────────────────────
//  XML PARSER  — DOMParser + tag-name lookups
// ─────────────────────────────────────────────────────────────────────────
function parseXmlString(xmlText) {
  const doc = new DOMParser().parseFromString(xmlText, 'text/xml');
  if (doc.querySelector('parsererror')) throw new Error('The file does not appear to be valid XML.');

  // Return text of first matching leaf element (case-insensitive tag name)
  function getText(...tags) {
    const all = [...doc.getElementsByTagName('*')];
    for (const tag of tags) {
      const lower = tag.toLowerCase();
      for (const el of all) {
        if (el.localName.toLowerCase() === lower && el.children.length === 0 && el.textContent.trim()) {
          return el.textContent.trim();
        }
      }
    }
    return null;
  }

  function getNum(...tags) {
    return toNum(getText(...tags));
  }

  // ── Project info ──────────────────────────────────────────────────────
  const street = getText('Street', 'Address1', 'StreetAddress');
  const city   = getText('City');
  const state  = getText('State');
  const zip    = getText('Zip', 'ZipCode', 'PostalCode');
  const address = (street && city)
    ? [street, city, state, zip].filter(Boolean).join(', ')
    : getText('Address', 'PropertyAddress', 'Location');

  let pitch = getText('PredominantPitch', 'Pitch', 'Slope');
  if (pitch) pitch = pitch.replace(':', '/');

  // ── Area by pitch child elements ──────────────────────────────────────
  const pitchAreas = {};
  for (const el of [...doc.getElementsByTagName('*')]) {
    const local = el.localName.toLowerCase();
    if (['pitcharea', 'areabypitch', 'slopearea'].includes(local)) {
      const p     = el.getAttribute('pitch') || el.getAttribute('slope') || el.getAttribute('value');
      const aText = el.getAttribute('area')  || el.textContent.trim();
      if (p && aText) {
        const a = parseFloat(aText.replace(/[,\s]/g, ''));
        if (!isNaN(a)) pitchAreas[p.replace(':', '/')] = a;
      }
    }
  }

  const totalArea    = getNum('TotalArea', 'TotalRoofArea', 'RoofArea', 'Area');
  const totalSquares = getNum('TotalSquares', 'Squares', 'TotalSq');

  const warnings = [];
  if (!totalArea && !totalSquares) warnings.push('Could not find total area in this XML. Please enter values manually.');

  const fArea    = totalArea    || (totalSquares ? totalSquares * 100 : null);
  const fSquares = totalSquares || (fArea ? Math.round(fArea * 100) / 100 : null);

  return {
    project: {
      name:       getText('Name', 'ProjectName', 'PropertyName', 'CustomerName'),
      address,
      reportDate: getText('ReportDate', 'OrderDate', 'Date', 'InspectionDate'),
      company:    getText('CompanyName', 'Company', 'PreparedBy', 'Source'),
    },
    measurements: {
      totalArea: fArea,
      totalSquares: fSquares,
      predominantPitch: pitch,
      pitchAreas: Object.keys(pitchAreas).length ? pitchAreas : null,
      ridges:       getNum('Ridges', 'Ridge', 'TotalRidges'),
      hips:         getNum('Hips',   'Hip',   'TotalHips'),
      valleys:      getNum('Valleys','Valley','TotalValleys'),
      rakes:        getNum('Rakes',  'Rake',  'TotalRakes'),
      eaves:        getNum('Eaves',  'Eave',  'TotalEaves'),
      flashing:     getNum('Flashing', 'RoofFlashing'),
      stepFlashing: getNum('StepFlashing', 'StepFlash'),
      wasteFactor:  getNum('SuggestedWasteFactor', 'WasteFactor', 'Waste'),
    },
    warnings,
  };
}

// ─────────────────────────────────────────────────────────────────────────
//  MATERIAL CALCULATOR
// ─────────────────────────────────────────────────────────────────────────
function calcMaterials(meas, opts) {
  const notes = [], lines = [];

  const baseArea = meas.totalArea || (meas.totalSquares ? meas.totalSquares * 100 : 0);
  if (!baseArea) throw new Error('Total roof area is required. Please fill in the area or squares field.');

  const waste = (opts.wasteOverride !== null && opts.wasteOverride !== undefined && opts.wasteOverride !== '')
    ? parseFloat(opts.wasteOverride)
    : (meas.wasteFactor || 12);
  notes.push(`Waste factor: ${waste}%`);

  let mult = 1;
  if (opts.pitchMult) {
    mult = parseFloat(opts.pitchMult);
    notes.push(`Pitch multiplier applied: ×${mult}`);
  }

  const adjArea = baseArea * (1 + waste / 100) * mult;
  const sq      = adjArea / 100;

  function add(cat, item, rawQty, unit, note) {
    lines.push({ cat, item, qty: Math.ceil(rawQty), unit, note });
  }

  // Shingles
  const bpq = SHINGLE_BUNDLES[opts.shingleType] || 3;
  add('Shingles',
    opts.shingleType.charAt(0).toUpperCase() + opts.shingleType.slice(1) + ' Shingles',
    sq * bpq, 'bundles',
    `${sq.toFixed(2)} squares (includes ${waste}% waste)`
  );

  const ev = meas.eaves || 0;
  const rv = meas.rakes || 0;

  if (ev > 0) {
    add('Shingles', 'Starter Strip', ev / STARTER_LF_PER_BUNDLE, 'bundles',
      `${ev} LF eaves ÷ ${STARTER_LF_PER_BUNDLE} LF/bundle`);
  }

  const ridgeHip = (meas.ridges || 0) + (meas.hips || 0);
  if (ridgeHip > 0) {
    add('Shingles', 'Hip & Ridge Cap', ridgeHip / RIDGE_CAP_LF_PER_BUNDLE, 'bundles',
      `${meas.ridges || 0} ft ridge + ${meas.hips || 0} ft hip = ${ridgeHip} LF`);
  }

  const sqftPerRoll = (UNDERLAYMENT_SQ_PER_ROLL[opts.underlayment] || 10) * 100;
  const undLabel = { synthetic: 'Synthetic Underlayment', felt_15lb: '15-lb Felt', felt_30lb: '30-lb Felt' }[opts.underlayment] || 'Underlayment';
  add('Underlayment', undLabel, adjArea / sqftPerRoll, 'rolls', `${sqftPerRoll.toLocaleString()} sq ft/roll`);

  const vals = meas.valleys || 0;
  const iwEaves = parseFloat(opts.iceWaterEavesFt) || 3;
  const iwArea  = (ev * iwEaves) + (vals * 3);
  if (iwArea > 0) {
    add('Underlayment', 'Ice & Water Shield', iwArea / ICE_WATER_SQFT_PER_ROLL, 'rolls',
      `Eaves (${ev} LF × ${iwEaves} ft) + Valleys (${vals} LF × 3 ft) = ${iwArea} sq ft`);
  }

  const dripLf = ev + rv;
  if (dripLf > 0) {
    add('Metal', 'Drip Edge (10 ft pieces)', dripLf / DRIP_EDGE_LF_PER_PIECE, 'pieces',
      `${ev} ft eaves + ${rv} ft rakes = ${dripLf} LF`);
  }
  if (vals > 0) {
    add('Metal', 'Valley Metal (10 ft pieces)', vals / VALLEY_METAL_LF_PER_PIECE, 'pieces', `${vals} LF valleys`);
  }

  const sf = meas.stepFlashing || 0;
  if (sf > 0) {
    add('Metal', 'Step Flashing (10 ft pieces)', sf / VALLEY_METAL_LF_PER_PIECE, 'pieces', `${sf} LF`);
  }

  add('Fasteners', 'Coil Roofing Nails (1-3/4")', sq * NAILS_LBS_PER_SQ, 'lbs',
    `~${NAILS_LBS_PER_SQ} lb/square`);

  return { squares: Math.round(sq * 100) / 100, lines, notes };
}

// ─────────────────────────────────────────────────────────────────────────
//  SAMPLE DATA
// ─────────────────────────────────────────────────────────────────────────
const SAMPLE = {
  project: { name: 'Smith Residence', address: '123 Main Street, Springfield, IL 62701', reportDate: '2024-03-15', company: 'EagleView Technologies' },
  measurements: {
    totalArea: 2847, totalSquares: 28.47, predominantPitch: '6/12',
    pitchAreas: { '6/12': 1923, '4/12': 924 },
    ridges: 45, hips: 62, valleys: 38, rakes: 124, eaves: 118,
    flashing: 24, stepFlashing: 36, wasteFactor: 12,
  },
  warnings: [],
};

// ─────────────────────────────────────────────────────────────────────────
//  UI HELPERS
// ─────────────────────────────────────────────────────────────────────────
const $      = id => document.getElementById(id);
const show   = id => $(id).classList.remove('hidden');
const hide   = id => $(id).classList.add('hidden');
const val    = id => $(id).value.trim();
const numVal = id => { const v = parseFloat($(id).value); return isNaN(v) ? null : v; };
const setVal = (id, v) => { $(id).value = (v !== null && v !== undefined) ? v : ''; };

function goToStep(n) {
  const sections = ['upload', 'review', 'results'];
  sections.forEach((s, i) => {
    const sec = $(`section-${s}`);
    const ind = $(`step-ind-${i + 1}`);
    if (i + 1 === n) {
      sec.classList.add('active'); sec.classList.remove('hidden');
      ind.classList.add('active'); ind.classList.remove('done');
    } else {
      sec.classList.remove('active'); sec.classList.add('hidden');
      ind.classList.remove('active');
      ind.classList[i + 1 < n ? 'add' : 'remove']('done');
    }
  });
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function showError(id, msg) { $(id).textContent = msg; show(id); }
function clearError(id)     { $(id).textContent = ''; hide(id); }

// ─────────────────────────────────────────────────────────────────────────
//  STEP 1 — UPLOAD WIRING
// ─────────────────────────────────────────────────────────────────────────
function setupUpload() {
  const zone  = $('drop-zone');
  const input = $('file-input');

  zone.addEventListener('click', e => { if (e.target.tagName !== 'BUTTON') input.click(); });
  zone.addEventListener('dragover',  e => { e.preventDefault(); zone.classList.add('drag-over'); });
  zone.addEventListener('dragleave', () => zone.classList.remove('drag-over'));
  zone.addEventListener('drop', e => {
    e.preventDefault(); zone.classList.remove('drag-over');
    if (e.dataTransfer.files[0]) handleFile(e.dataTransfer.files[0]);
  });
  input.addEventListener('change', () => { if (input.files[0]) handleFile(input.files[0]); });
  $('btn-demo').addEventListener('click', () => applyParseResult(SAMPLE, 'demo'));
}

async function handleFile(file) {
  clearError('upload-error');
  const ext = file.name.split('.').pop().toLowerCase();

  if (ext !== 'pdf' && ext !== 'xml') {
    showError('upload-error', 'Only PDF and XML files are supported.');
    return;
  }

  show('upload-spinner');
  $('spinner-label').textContent = ext === 'pdf' ? 'Extracting text from PDF…' : 'Parsing XML…';

  try {
    const buf = await file.arrayBuffer();
    let result;

    if (ext === 'pdf') {
      const text = await extractPdfText(buf);
      result = parsePdfText(text);
    } else {
      const text = new TextDecoder().decode(buf);
      result = parseXmlString(text);
    }

    applyParseResult(result, file.name.replace(/\.[^.]+$/, ''));
  } catch (e) {
    showError('upload-error', e.message || 'Could not parse the file. Please check the format and try again.');
  } finally {
    hide('upload-spinner');
  }
}

// ─────────────────────────────────────────────────────────────────────────
//  POPULATE STEP 2
// ─────────────────────────────────────────────────────────────────────────
let currentParseResult = null;

function applyParseResult(result, source) {
  currentParseResult = result;
  const { project: p, measurements: m, warnings } = result;

  // Project display
  $('d-name').textContent    = p.name       || '—';
  $('d-address').textContent = p.address    || '—';
  $('d-date').textContent    = p.reportDate || '—';
  $('d-company').textContent = p.company    || '—';

  // Project edit inputs
  setVal('e-name',    p.name);
  setVal('e-address', p.address);
  setVal('e-date',    p.reportDate);
  setVal('e-company', p.company);

  // Measurement inputs
  setVal('m-total-area',    m.totalArea);
  setVal('m-total-squares', m.totalSquares);
  setVal('m-pitch',         m.predominantPitch);
  setVal('m-waste',         m.wasteFactor);
  setVal('m-ridges',        m.ridges);
  setVal('m-hips',          m.hips);
  setVal('m-valleys',       m.valleys);
  setVal('m-rakes',         m.rakes);
  setVal('m-eaves',         m.eaves);
  setVal('m-flashing',      m.flashing);
  setVal('m-step-flashing', m.stepFlashing);

  // Keep area and squares in sync as user edits
  $('m-total-area').oninput = () => {
    const a = parseFloat($('m-total-area').value);
    if (!isNaN(a)) setVal('m-total-squares', (a / 100).toFixed(2));
  };
  $('m-total-squares').oninput = () => {
    const sq = parseFloat($('m-total-squares').value);
    if (!isNaN(sq)) setVal('m-total-area', (sq * 100).toFixed(0));
  };

  // Area-by-pitch table
  if (m.pitchAreas && Object.keys(m.pitchAreas).length) {
    const tbody = $('pitch-areas-table').querySelector('tbody');
    tbody.innerHTML = '';
    for (const [pitch, area] of Object.entries(m.pitchAreas)) {
      const tr = document.createElement('tr');
      tr.innerHTML = `<td>${pitch}</td><td>${area.toLocaleString()}</td><td>${(area / 100).toFixed(2)}</td>`;
      tbody.appendChild(tr);
    }
    show('pitch-areas-wrap');
  } else {
    hide('pitch-areas-wrap');
  }

  // Warnings
  const warnDiv = $('parse-warnings');
  warnDiv.innerHTML = '';
  warnings.forEach(w => {
    const d = document.createElement('div');
    d.className = 'alert alert-warn';
    d.textContent = w;
    warnDiv.appendChild(d);
  });

  $('parse-source-badge').textContent = source === 'demo' ? 'Demo Data' : `Parsed from: ${source}`;

  goToStep(2);
}

// ─────────────────────────────────────────────────────────────────────────
//  PROJECT EDIT
// ─────────────────────────────────────────────────────────────────────────
function setupProjectEdit() {
  $('btn-edit-project').addEventListener('click', () => { show('project-edit'); hide('project-display'); });
  $('btn-cancel-project').addEventListener('click', () => { hide('project-edit'); show('project-display'); });
  $('btn-save-project').addEventListener('click', () => {
    $('d-name').textContent    = val('e-name')    || '—';
    $('d-address').textContent = val('e-address') || '—';
    $('d-date').textContent    = val('e-date')    || '—';
    $('d-company').textContent = val('e-company') || '—';
    hide('project-edit'); show('project-display');
  });
}

// ─────────────────────────────────────────────────────────────────────────
//  NAVIGATION
// ─────────────────────────────────────────────────────────────────────────
function setupNav() {
  $('btn-back-upload').addEventListener('click', () => goToStep(1));
  $('btn-back-review').addEventListener('click', () => goToStep(2));
  $('btn-new-project').addEventListener('click', () => {
    currentParseResult = null;
    $('file-input').value = '';
    clearError('upload-error');
    clearError('calc-error');
    goToStep(1);
  });
}

// ─────────────────────────────────────────────────────────────────────────
//  CALCULATE
// ─────────────────────────────────────────────────────────────────────────
function gatherMeasurements() {
  return {
    totalArea:        numVal('m-total-area'),
    totalSquares:     numVal('m-total-squares'),
    predominantPitch: val('m-pitch') || null,
    ridges:           numVal('m-ridges'),
    hips:             numVal('m-hips'),
    valleys:          numVal('m-valleys'),
    rakes:            numVal('m-rakes'),
    eaves:            numVal('m-eaves'),
    flashing:         numVal('m-flashing'),
    stepFlashing:     numVal('m-step-flashing'),
    wasteFactor:      numVal('m-waste'),
    pitchAreas:       currentParseResult?.measurements?.pitchAreas ?? null,
  };
}

function gatherOptions() {
  return {
    wasteOverride:    val('a-waste') || null,
    pitchMult:        $('a-pitch-mult').value || null,
    shingleType:      $('a-shingle-type').value,
    underlayment:     $('a-underlayment').value,
    iceWaterEavesFt:  numVal('a-iw-eaves') ?? 3,
  };
}

$('btn-calculate').addEventListener('click', () => {
  clearError('calc-error');
  try {
    const result = calcMaterials(gatherMeasurements(), gatherOptions());
    renderResults(result);
    goToStep(3);
  } catch (e) {
    showError('calc-error', e.message);
  }
});

// ─────────────────────────────────────────────────────────────────────────
//  RENDER RESULTS
// ─────────────────────────────────────────────────────────────────────────
function renderResults(calc) {
  const p = currentParseResult?.project;
  $('results-meta').textContent = [p?.name, p?.address].filter(Boolean).join('  ·  ');

  // Notes banner
  const notesDiv = $('results-notes');
  if (calc.notes.length) {
    notesDiv.innerHTML = '<ul>' + calc.notes.map(n => `<li>${n}</li>`).join('') + '</ul>';
    show('results-notes');
  } else {
    hide('results-notes');
  }

  // Group lines by category
  const groups = {};
  for (const ln of calc.lines) {
    if (!groups[ln.cat]) groups[ln.cat] = [];
    groups[ln.cat].push(ln);
  }

  const tablesDiv = $('results-tables');
  tablesDiv.innerHTML = '';

  for (const [cat, lines] of Object.entries(groups)) {
    const wrap = document.createElement('div');
    wrap.className = 'mat-category';
    wrap.innerHTML = `
      <h3>${cat}</h3>
      <table class="mat-table">
        <thead>
          <tr>
            <th style="width:36%">Item</th>
            <th style="width:12%">Qty</th>
            <th style="width:12%">Unit</th>
            <th>Calculation</th>
          </tr>
        </thead>
        <tbody>
          ${lines.map(l => `
            <tr>
              <td>${l.item}</td>
              <td class="qty">${l.qty}</td>
              <td class="unit">${l.unit}</td>
              <td class="note">${l.note}</td>
            </tr>`).join('')}
        </tbody>
      </table>`;
    tablesDiv.appendChild(wrap);
  }

  $('results-squares').textContent = `${calc.squares} sq`;
}

// ─────────────────────────────────────────────────────────────────────────
//  INIT
// ─────────────────────────────────────────────────────────────────────────
setupUpload();
setupProjectEdit();
setupNav();
goToStep(1);
