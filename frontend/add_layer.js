// =====================================================================
// Add Output Layer page logic
// =====================================================================

requireAuth();

(function renderUserChip() {
  const student = getStudent();
  if (!student) return;
  const initials = student.full_name.split(" ").map(w => w[0]).slice(0, 2).join("").toUpperCase();
  document.getElementById("userAvatar").textContent = initials || "?";
  document.getElementById("userNameLabel").textContent = student.full_name;
  document.getElementById("userRegLabel").textContent = student.registration_no;
  document.getElementById("logoutBtn").addEventListener("click", logout);
})();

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

const dissertationSelect = document.getElementById("dissertationSelect");
const noDissertations = document.getElementById("noDissertations");
const layerForm = document.getElementById("layerForm");
const alertBox = document.getElementById("formAlert");
const submitBtn = document.getElementById("submitBtn");

function showAlert(type, message) {
  alertBox.className = `alert alert-${type}`;
  alertBox.textContent = message;
  alertBox.style.display = "block";
  alertBox.scrollIntoView({ behavior: "smooth", block: "start" });
}

// ---- Load the student's own dissertations ----
(async function loadMyDissertations() {
  try {
    const res = await apiFetch("/my-dissertations");
    const rows = await res.json();

    if (rows.length === 0) {
      noDissertations.style.display = "block";
      layerForm.style.display = "none";
      return;
    }

    // Preselect from ?dissertation_id= in the URL, if present
    const params = new URLSearchParams(window.location.search);
    const preselect = params.get("dissertation_id");

    rows.forEach(d => {
      const opt = document.createElement("option");
      opt.value = d.dissertation_id;
      opt.textContent = `${d.title} (${d.publication_year})`;
      if (preselect && String(d.dissertation_id) === preselect) opt.selected = true;
      dissertationSelect.appendChild(opt);
    });
  } catch (err) {
    console.error("Could not load your dissertations:", err);
  }
})();

// ---- Toggle raster/vector file fields ----
const rasterField = document.getElementById("rasterField");
const vectorField = document.getElementById("vectorField");
document.querySelectorAll('input[name="data_type"]').forEach(radio => {
  radio.addEventListener("change", () => {
    const isRaster = document.getElementById("typeRaster").checked;
    rasterField.style.display = isRaster ? "block" : "none";
    vectorField.style.display = isRaster ? "none" : "block";
  });
});

// ---- Submit ----
layerForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  alertBox.style.display = "none";

  const dissertationId = dissertationSelect.value;
  const dataType = document.querySelector('input[name="data_type"]:checked').value;
  const file = dataType === "raster"
    ? document.getElementById("rasterFile").files[0]
    : document.getElementById("vectorFile").files[0];

  if (!file) {
    showAlert("danger", dataType === "raster" ? "Please attach a .tif file." : "Please attach a .zip shapefile.");
    return;
  }

  const formData = new FormData();
  formData.append("output_name", document.getElementById("output_name").value.trim());
  formData.append("category", document.getElementById("category").value.trim());
  formData.append("capture_year", document.getElementById("capture_year").value);
  formData.append("data_type", dataType);
  formData.append("description", document.getElementById("description").value.trim());
  formData.append("file", file);

  submitBtn.disabled = true;
  submitBtn.innerHTML = `<span class="spinner-border spinner-border-sm me-2"></span> Adding…`;

  try {
    const res = await apiFetchForm(`/dissertations/${dissertationId}/outputs`, formData);
    const data = await res.json();

    if (!res.ok) {
      showAlert("danger", data.error || "Could not add the layer.");
      submitBtn.disabled = false;
      submitBtn.innerHTML = `<i class="bi bi-plus-circle me-1"></i> Add Layer`;
      return;
    }

    showAlert("success", "Layer added successfully! Redirecting to the Map Dashboard…");
    setTimeout(() => { window.location.href = "map.html"; }, 1500);
  } catch (err) {
    showAlert("danger", "Could not reach the server. Is the Flask backend running?");
    console.error(err);
    submitBtn.disabled = false;
    submitBtn.innerHTML = `<i class="bi bi-plus-circle me-1"></i> Add Layer`;
  }
});
