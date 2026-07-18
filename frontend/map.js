// =====================================================================
// Dissertation WebGIS — dashboard logic (Bootstrap 5 shell)
// API_BASE, getToken/getStudent/apiFetch/logout come from auth.js
// =====================================================================

requireAuth();

// ---- User chip in navbar ----
(function renderUserChip() {
  const student = getStudent();
  if (!student) return;
  const initials = student.full_name.split(" ").map(w => w[0]).slice(0, 2).join("").toUpperCase();
  document.getElementById("userAvatar").textContent = initials || "?";
  document.getElementById("userNameLabel").textContent = student.full_name;
  document.getElementById("userRegLabel").textContent = student.registration_no;
  document.getElementById("logoutBtn").addEventListener("click", logout);
})();

// ---- Sidebar toggle (mobile) ----
const dashSidebar = document.getElementById("dashSidebar");
const dashScrim = document.getElementById("dashScrim");
document.getElementById("sidebarToggle").addEventListener("click", () => {
  dashSidebar.classList.toggle("open");
  dashScrim.classList.toggle("show");
});
dashScrim.addEventListener("click", () => {
  dashSidebar.classList.remove("open");
  dashScrim.classList.remove("show");
});

// ---- Output layer visualization state ----
const activeOutputLayers = {};   // output_id -> Leaflet layer currently shown on the map
let compareSlotA = null;         // { output_id, output_name, data_type, category }
let compareSlotB = null;
let sideBySideControl = null;

const CATEGORY_COLORS = {
  ndvi: "#3E7C3E", lulc: "#2E7D32", dem: "#8D6E63", slope: "#6A4C93"
};
function categoryColor(category) {
  const key = (category || "").toLowerCase();
  return CATEGORY_COLORS[key] || "#B8863B";
}

// Red -> Yellow -> Green ramp; treats the category as NDVI (-1..1) when
// its name contains "ndvi", otherwise scales using the raster's own min/max.
function makeRasterColorFn(georaster, category) {
  const isNDVI = /ndvi/i.test(category || "");
  const min = (georaster.mins && georaster.mins[0]) ?? 0;
  const max = (georaster.maxs && georaster.maxs[0]) ?? 255;
  return (values) => {
    const v = values[0];
    if (v === null || v === undefined || Number.isNaN(v)) return null;
    let t = isNDVI ? (v + 1) / 2 : (v - min) / ((max - min) || 1);
    t = Math.max(0, Math.min(1, t));
    const r = t < 0.5 ? 255 : Math.round(255 * (1 - (t - 0.5) * 2));
    const g = t < 0.5 ? Math.round(255 * (t * 2)) : 255;
    return `rgb(${r},${g},40)`;
  };
}

async function buildOutputLayer(output) {
  if (output.data_type === "raster") {
    const res = await apiFetch(`/outputs/${output.output_id}/raster`);
    const arrayBuffer = await res.arrayBuffer();
    const georaster = await parseGeoraster(arrayBuffer);
    return new GeoRasterLayer({
      georaster,
      opacity: 0.82,
      pixelValuesToColorFn: makeRasterColorFn(georaster, output.category),
      resolution: 128
    });
  } else {
    const res = await apiFetch(`/outputs/${output.output_id}/geojson`);
    const geojson = await res.json();
    const color = categoryColor(output.category);
    return L.geoJSON(geojson, {
      style: () => ({ color, weight: 1.5, fillColor: color, fillOpacity: 0.45 }),
      onEachFeature: (feature, layer) => {
        const props = feature.properties || {};
        const rows = Object.entries(props).slice(0, 8).map(([k, v]) =>
          `<div class="meta-row"><span>${escapeHtml(String(k))}</span><strong>${escapeHtml(String(v))}</strong></div>`
        ).join("");
        layer.bindPopup(`<div class="popup-title">${escapeHtml(output.output_name)}</div>${rows}`);
      }
    });
  }
}

async function ensureOutputLayerLoaded(output) {
  if (activeOutputLayers[output.output_id]) return activeOutputLayers[output.output_id];
  const layer = await buildOutputLayer(output);
  activeOutputLayers[output.output_id] = layer;
  return layer;
}

window.toggleOutputLayer = async function (btnEl, outputJson) {
  const output = JSON.parse(outputJson);
  const existing = activeOutputLayers[output.output_id];

  if (existing) {
    map.removeLayer(existing);
    delete activeOutputLayers[output.output_id];
    btnEl.innerHTML = `<i class="bi bi-eye"></i> View`;
    btnEl.classList.remove("btn-brass");
    btnEl.classList.add("btn-outline-secondary");
    return;
  }

  btnEl.innerHTML = `<span class="spinner-border spinner-border-sm"></span>`;
  try {
    const layer = await ensureOutputLayerLoaded(output);
    layer.addTo(map);
    btnEl.innerHTML = `<i class="bi bi-eye-slash"></i> Hide`;
    btnEl.classList.remove("btn-outline-secondary");
    btnEl.classList.add("btn-brass");
  } catch (err) {
    btnEl.innerHTML = `<i class="bi bi-eye"></i> View`;
    alert("Could not load this layer: " + err.message);
    console.error(err);
  }
};

window.setCompareSlot = function (slot, outputJson) {
  const output = JSON.parse(outputJson);
  if (slot === "A") compareSlotA = output; else compareSlotB = output;
  renderComparePanel();
};

function renderComparePanel() {
  const panel = document.getElementById("comparePanel");
  if (!panel) return;
  if (!compareSlotA && !compareSlotB) { panel.style.display = "none"; return; }
  panel.style.display = "flex";
  document.getElementById("compareLabelA").textContent = compareSlotA ? compareSlotA.output_name : "Not set";
  document.getElementById("compareLabelB").textContent = compareSlotB ? compareSlotB.output_name : "Not set";
  document.getElementById("compareStartBtn").disabled = !(compareSlotA && compareSlotB);
}

async function startCompare() {
  if (!compareSlotA || !compareSlotB) return;
  const startBtn = document.getElementById("compareStartBtn");
  startBtn.innerHTML = `<span class="spinner-border spinner-border-sm"></span>`;
  try {
    const layerA = await ensureOutputLayerLoaded(compareSlotA);
    const layerB = await ensureOutputLayerLoaded(compareSlotB);
    layerA.addTo(map);
    layerB.addTo(map);
    if (sideBySideControl) map.removeControl(sideBySideControl);
    sideBySideControl = L.control.sideBySide(layerA, layerB).addTo(map);
    document.getElementById("compareStopBtn").style.display = "inline-block";
  } catch (err) {
    alert("Could not start comparison: " + err.message);
    console.error(err);
  } finally {
    startBtn.innerHTML = `<i class="bi bi-arrows"></i> Compare`;
  }
}

function stopCompare() {
  if (sideBySideControl) { map.removeControl(sideBySideControl); sideBySideControl = null; }
  compareSlotA = null;
  compareSlotB = null;
  document.getElementById("compareStopBtn").style.display = "none";
  renderComparePanel();
}


const streetLayer = L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19,
  attribution: "&copy; OpenStreetMap contributors"
});
const satelliteLayer = L.tileLayer(
  "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
  { maxZoom: 19, attribution: "Tiles &copy; Esri" }
);

// ---- Map setup ----
const map = L.map("map", { zoomControl: false, layers: [streetLayer] }).setView([-6.7735, 39.2083], 12);
L.control.zoom({ position: "bottomright" }).addTo(map);
L.control.layers({ "Street": streetLayer, "Satellite": satelliteLayer }, null, { position: "topright", collapsed: true }).addTo(map);

// Fix Leaflet sizing inside a Bootstrap card (card renders before layout settles)
setTimeout(() => map.invalidateSize(), 200);
window.addEventListener("resize", () => map.invalidateSize());

// ---- Marker cluster group ----
const markerCluster = L.markerClusterGroup({
  maxClusterRadius: 45,
  iconCreateFunction: function (cluster) {
    return L.divIcon({
      html: `<div class="cluster-icon"><span>${cluster.getChildCount()}</span></div>`,
      className: "",
      iconSize: L.point(38, 38)
    });
  }
});

const geoLayer = L.geoJSON(null, {
  pointToLayer: (feature, latlng) =>
    L.marker(latlng, {
      icon: L.divIcon({
        className: "",
        html: `<div class="pin-icon"><svg viewBox="0 0 24 24" width="26" height="26"><path d="M12 2C7.6 2 4 5.6 4 10c0 6 8 12 8 12s8-6 8-12c0-4.4-3.6-8-8-8z" fill="#B8863B" stroke="#16332B" stroke-width="1.5"/><circle cx="12" cy="10" r="3" fill="#F6F2E9"/></svg></div>`,
        iconSize: [26, 34],
        iconAnchor: [13, 34],
        popupAnchor: [0, -30]
      })
    }),
  onEachFeature: (feature, layer) => {
    const p = feature.properties;
    layer.bindPopup(`
      <div class="popup-title">${escapeHtml(p.title)}</div>
      <div class="popup-meta">${escapeHtml(p.author)} &middot; ${p.publication_year}</div>
      <div class="popup-meta">${escapeHtml(p.area_name)}, ${escapeHtml(p.district)}</div>
      <button class="popup-btn" onclick="openDetail(${p.dissertation_id})">View details</button>
    `);
  }
}).addTo(markerCluster);

map.addLayer(markerCluster);

// ---- DOM refs ----
const searchInput = document.getElementById("searchInput");
const departmentFilter = document.getElementById("departmentFilter");
const yearFrom = document.getElementById("yearFrom");
const yearTo = document.getElementById("yearTo");
const searchBtn = document.getElementById("searchBtn");
const resetBtn = document.getElementById("resetBtn");
const resultsList = document.getElementById("resultsList");
const resultsCount = document.getElementById("resultsCount");
const filterChips = document.getElementById("filterChips");
const statTotal = document.getElementById("statTotal");
const statDepartments = document.getElementById("statDepartments");
const statLatestYear = document.getElementById("statLatestYear");

const detailOffcanvasEl = document.getElementById("detailOffcanvas");
const detailOffcanvas = new bootstrap.Offcanvas(detailOffcanvasEl);
const detailContent = document.getElementById("detailContent");

let allDepartments = [];

// ---- Load department filter options ----
async function loadDepartments() {
  try {
    const res = await apiFetch(`/departments`);
    allDepartments = await res.json();
    allDepartments.forEach(name => {
      const opt = document.createElement("option");
      opt.value = name;
      opt.textContent = name;
      departmentFilter.appendChild(opt);
    });
    statDepartments.textContent = allDepartments.length;
  } catch (err) {
    console.error("Could not load departments:", err);
  }
}

// ---- Active filter chips ----
function renderFilterChips() {
  const chips = [];
  if (searchInput.value.trim()) chips.push({ key: "q", label: `"${searchInput.value.trim()}"` });
  if (departmentFilter.value) chips.push({ key: "dept", label: departmentFilter.value });
  if (yearFrom.value) chips.push({ key: "yf", label: `From ${yearFrom.value}` });
  if (yearTo.value) chips.push({ key: "yt", label: `To ${yearTo.value}` });

  filterChips.innerHTML = chips.map(c => `
    <span class="chip" data-key="${c.key}">${escapeHtml(c.label)}
      <button class="chip-x" data-key="${c.key}" aria-label="Remove filter">&times;</button>
    </span>
  `).join("");

  filterChips.querySelectorAll(".chip-x").forEach(btn => {
    btn.addEventListener("click", () => {
      const key = btn.dataset.key;
      if (key === "q") searchInput.value = "";
      if (key === "dept") departmentFilter.value = "";
      if (key === "yf") yearFrom.value = "";
      if (key === "yt") yearTo.value = "";
      loadDissertations();
    });
  });
}

// ---- Fetch dissertations and render ----
let searchDebounce;
async function loadDissertations() {
  resultsList.innerHTML = `<div class="skeleton-card"></div><div class="skeleton-card"></div><div class="skeleton-card"></div>`;
  renderFilterChips();

  const params = new URLSearchParams();
  if (searchInput.value.trim()) params.append("q", searchInput.value.trim());
  if (departmentFilter.value) params.append("department", departmentFilter.value);
  if (yearFrom.value) params.append("year_from", yearFrom.value);
  if (yearTo.value) params.append("year_to", yearTo.value);

  try {
    const res = await apiFetch(`/dissertations?${params.toString()}`);
    const geojson = await res.json();

    markerCluster.clearLayers();
    geoLayer.clearLayers();
    geoLayer.addData(geojson);
    markerCluster.addLayer(geoLayer);

    renderResultsList(geojson.features);
    resultsCount.textContent = geojson.features.length;
    statTotal.textContent = geojson.features.length;

    const years = geojson.features.map(f => f.properties.publication_year).filter(Boolean);
    statLatestYear.textContent = years.length ? Math.max(...years) : "—";

    if (geojson.features.length > 0) {
      const bounds = markerCluster.getBounds();
      if (bounds.isValid()) map.fitBounds(bounds, { padding: [50, 50], maxZoom: 15 });
    }
  } catch (err) {
    resultsList.innerHTML = `<p class="text-secondary small">Could not reach the API. Is the Flask backend running on port 5000?</p>`;
    console.error(err);
  }
}

function renderResultsList(features) {
  if (features.length === 0) {
    resultsList.innerHTML = `
      <div class="text-center text-secondary py-4">
        <i class="bi bi-search fs-2 d-block mb-2"></i>
        <p class="small mb-2">No dissertations match your search.</p>
        <button class="btn btn-outline-secondary btn-sm" onclick="document.getElementById('resetBtn').click()">Clear filters</button>
      </div>`;
    return;
  }
  resultsList.innerHTML = "";
  features.forEach(f => {
    const p = f.properties;
    const card = document.createElement("div");
    card.className = "result-item";
    card.innerHTML = `
      <h6>${escapeHtml(p.title)}</h6>
      <p class="muted mb-1">${escapeHtml(p.author)} &middot; ${p.publication_year}</p>
      <p class="muted mb-2"><i class="bi bi-geo-alt"></i> ${escapeHtml(p.area_name)}, ${escapeHtml(p.district)}</p>
      <span class="badge" style="background:#E9EEEA; color: var(--forest-2); font-weight:600;">${escapeHtml(p.department || "Unassigned")}</span>
    `;
    card.addEventListener("click", () => {
      openDetail(p.dissertation_id);
      if (f.geometry) {
        const [lng, lat] = f.geometry.type === "Point" ? f.geometry.coordinates : centroidOf(f.geometry);
        map.flyTo([lat, lng], 16, { duration: 0.8 });
      }
    });
    resultsList.appendChild(card);
  });
}

function centroidOf(geometry) {
  const coords = geometry.coordinates[0];
  let x = 0, y = 0;
  coords.forEach(([lng, lat]) => { x += lng; y += lat; });
  return [x / coords.length, y / coords.length];
}

// ---- Detail offcanvas ----
async function openDetail(id) {
  detailContent.innerHTML = `<div class="skeleton-card"></div><div class="skeleton-card"></div>`;
  detailOffcanvas.show();

  try {
    const res = await apiFetch(`/dissertations/${id}`);
    const data = await res.json();
    const d = data.dissertation;

    const studyAreasHtml = data.study_areas.map(sa => `
      <div class="meta-row"><span>${escapeHtml(sa.area_name)}</span><strong>${escapeHtml(sa.region)}, ${escapeHtml(sa.district)}</strong></div>
    `).join("") || `<p class="text-secondary small">No study area recorded.</p>`;

    const metadataHtml = data.metadata.map(m => `
      <div class="meta-row"><span>CRS</span><strong>${escapeHtml(m.crs)} (SRID ${m.srid ?? "—"})</strong></div>
      <div class="meta-row"><span>Data source</span><strong>${escapeHtml(m.data_source)}</strong></div>
      <div class="meta-row"><span>Collection date</span><strong>${escapeHtml(m.collection_date)}</strong></div>
      <div class="meta-row"><span>License</span><strong>${escapeHtml(m.license || "—")}</strong></div>
      ${m.methodology_description ? `<p class="mt-2 small">${escapeHtml(m.methodology_description)}</p>` : ""}
    `).join("<hr style='border:none;border-top:1px dashed var(--line);margin:12px 0;'>") || `<p class="text-secondary small">No metadata records.</p>`;

    const rawDatasetsHtml = data.raw_datasets.map(ds => `
      <div class="dataset-row d-flex justify-content-between align-items-center">
        <span>${escapeHtml(ds.file_name)} &mdash; <em>${escapeHtml(ds.file_format)}</em></span>
        <button class="btn btn-sm btn-outline-secondary" onclick="downloadDatasetFile(${d.dissertation_id}, ${ds.dataset_id}, '${escapeHtml(ds.file_name).replace(/'/g, "\\'")}')">
          <i class="bi bi-download"></i>
        </button>
      </div>
    `).join("") || `<p class="text-secondary small">No linked raw datasets.</p>`;

    const outputsHtml = data.outputs.map(o => {
      const icon = o.data_type === "raster" ? "bi-image" : "bi-vector-pen";
      return `
      <div class="dataset-row">
        <div class="d-flex justify-content-between align-items-start">
          <div>
            <strong><i class="bi ${icon}"></i> ${escapeHtml(o.output_name)}</strong><br>
            <span class="text-secondary small">${escapeHtml(o.category || "")} ${o.capture_year ? "&middot; " + o.capture_year : ""} &middot; ${escapeHtml(o.data_type)}</span>
          </div>
        </div>
        <div class="d-flex gap-2 mt-2">
          <button class="btn btn-sm btn-outline-secondary" onclick='toggleOutputLayer(this, ${JSON.stringify(JSON.stringify(o))})'><i class="bi bi-eye"></i> View</button>
          <button class="btn btn-sm btn-outline-secondary" onclick='setCompareSlot("A", ${JSON.stringify(JSON.stringify(o))})' title="Set as Compare A">A</button>
          <button class="btn btn-sm btn-outline-secondary" onclick='setCompareSlot("B", ${JSON.stringify(JSON.stringify(o))})' title="Set as Compare B">B</button>
        </div>
      </div>
    `;
    }).join("") || `<p class="text-secondary small">No outputs recorded.</p>`;

    const isOwner = getStudent() && d.uploaded_by === getStudent().student_id;
    const addLayerBtnHtml = isOwner
      ? `<a href="add_layer.html?dissertation_id=${d.dissertation_id}" class="btn btn-sm btn-brass mb-2"><i class="bi bi-plus-circle"></i> Add Output Layer</a>`
      : "";

    const lineageHtml = data.data_lineage.map(l => `
      <div class="dataset-row">${escapeHtml(l.process_description)} <br><span class="text-secondary">Software: ${escapeHtml(l.software_used)}</span></div>
    `).join("") || `<p class="text-secondary small">No processing lineage recorded.</p>`;

    const reportsHtml = data.reports.map(r => `
      <div class="dataset-row d-flex justify-content-between align-items-center">
        <span><i class="bi bi-file-earmark-pdf text-danger"></i> ${r.file_size_mb ? `${r.file_size_mb} MB` : "PDF Report"}</span>
        <button class="btn btn-sm btn-brass" onclick="downloadReportFile(${d.dissertation_id})">
          <i class="bi bi-download"></i> Download
        </button>
      </div>
    `).join("") || `<p class="text-secondary small">No report file linked yet.</p>`;

    const layersHtml = data.layers.map(l => `
      <div class="dataset-row">${escapeHtml(l.layer_name)} &mdash; <em>${escapeHtml(l.geometry_type)}</em> ${l.is_visible ? "" : "<span class='text-brass'>(hidden)</span>"}</div>
    `).join("") || `<p class="text-secondary small">No GIS layers cataloged.</p>`;

    detailContent.innerHTML = `
      <h5 style="font-family: var(--font-display); color: var(--forest);">${escapeHtml(d.title)}</h5>
      <p class="text-secondary small mb-4">${escapeHtml(d.author)} &middot; ${d.publication_year}<br>${escapeHtml(d.department)}</p>

      <div class="detail-section"><h4>Abstract</h4><p class="small">${escapeHtml(d.abstract)}</p></div>
      <div class="detail-section"><h4>Study Area</h4>${studyAreasHtml}</div>
      <div class="detail-section"><h4>Metadata</h4>${metadataHtml}</div>
      <div class="detail-section"><h4>Raw Datasets</h4>${rawDatasetsHtml}</div>
      <div class="detail-section"><h4>Outputs</h4>${addLayerBtnHtml}${outputsHtml}</div>
      <div class="detail-section"><h4>Data Lineage</h4>${lineageHtml}</div>
      <div class="detail-section"><h4>Dissertation Report</h4>${reportsHtml}</div>
      <div class="detail-section"><h4>GIS Layers</h4>${layersHtml}</div>
    `;
  } catch (err) {
    detailContent.innerHTML = `<p class="text-secondary small">Could not load details.</p>`;
    console.error(err);
  }
}
window.openDetail = openDetail; // needed for the inline popup button

window.downloadReportFile = async function (dissertationId) {
  try {
    await downloadFile(`/dissertations/${dissertationId}/report/download`, `dissertation_${dissertationId}_report.pdf`);
  } catch (err) {
    alert("Could not download the report: " + err.message);
  }
};

window.downloadDatasetFile = async function (dissertationId, datasetId, filename) {
  try {
    await downloadFile(`/dissertations/${dissertationId}/datasets/${datasetId}/download`, filename);
  } catch (err) {
    alert("Could not download the dataset: " + err.message);
  }
};

// ---- Search controls ----
searchBtn.addEventListener("click", loadDissertations);
resetBtn.addEventListener("click", () => {
  searchInput.value = "";
  departmentFilter.value = "";
  yearFrom.value = "";
  yearTo.value = "";
  loadDissertations();
});
searchInput.addEventListener("input", () => {
  clearTimeout(searchDebounce);
  searchDebounce = setTimeout(loadDissertations, 400);
});
searchInput.addEventListener("keypress", e => { if (e.key === "Enter") { clearTimeout(searchDebounce); loadDissertations(); } });
departmentFilter.addEventListener("change", loadDissertations);
yearFrom.addEventListener("change", loadDissertations);
yearTo.addEventListener("change", loadDissertations);

function escapeHtml(str) {
  if (str === null || str === undefined) return "";
  return String(str)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#039;");
}

// ---- Init ----
document.getElementById("compareStartBtn").addEventListener("click", startCompare);
document.getElementById("compareStopBtn").addEventListener("click", stopCompare);

loadDepartments();
loadDissertations();
