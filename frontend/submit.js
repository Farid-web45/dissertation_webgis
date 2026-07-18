// =====================================================================
// Submit Dissertation page logic
// =====================================================================

requireAuth();

// ---- User chip ----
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

// ---- Prefill department suggestions ----
(async function loadDepartmentSuggestions() {
  try {
    const res = await apiFetch("/departments");
    const departments = await res.json();
    const datalist = document.getElementById("departmentOptions");
    departments.forEach(name => {
      const opt = document.createElement("option");
      opt.value = name;
      datalist.appendChild(opt);
    });
  } catch (err) {
    console.error("Could not load department suggestions:", err);
  }
})();

// ---- Form submission ----
const form = document.getElementById("submitForm");
const alertBox = document.getElementById("formAlert");
const submitBtn = document.getElementById("submitBtn");

function showAlert(type, message) {
  alertBox.className = `alert alert-${type}`;
  alertBox.textContent = message;
  alertBox.style.display = "block";
  alertBox.scrollIntoView({ behavior: "smooth", block: "start" });
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  alertBox.style.display = "none";

  const reportFile = document.getElementById("report_pdf").files[0];
  const shapefileZip = document.getElementById("study_area_zip").files[0];

  if (!reportFile) { showAlert("danger", "Please attach your dissertation report as a PDF."); return; }
  if (!shapefileZip) { showAlert("danger", "Please attach your study area shapefile as a .zip file."); return; }

  const formData = new FormData();
  formData.append("title", document.getElementById("title").value.trim());
  formData.append("abstract", document.getElementById("abstract").value.trim());
  formData.append("publication_year", document.getElementById("publication_year").value);
  formData.append("department", document.getElementById("department").value.trim());
  formData.append("area_name", document.getElementById("area_name").value.trim());
  formData.append("region", document.getElementById("region").value.trim());
  formData.append("district", document.getElementById("district").value.trim());
  formData.append("crs", document.getElementById("crs").value.trim());
  formData.append("data_source", document.getElementById("data_source").value.trim());
  formData.append("collection_date", document.getElementById("collection_date").value.trim());
  formData.append("spatial_extent", document.getElementById("spatial_extent").value.trim());
  formData.append("methodology_description", document.getElementById("methodology_description").value.trim());
  formData.append("keywords", document.getElementById("keywords").value.trim());
  formData.append("license", document.getElementById("license").value.trim());
  formData.append("report_pdf", reportFile);
  formData.append("study_area_zip", shapefileZip);

  const rawFiles = document.getElementById("raw_datasets").files;
  for (const f of rawFiles) formData.append("raw_datasets", f);

  submitBtn.disabled = true;
  submitBtn.innerHTML = `<span class="spinner-border spinner-border-sm me-2"></span> Submitting…`;

  try {
    const res = await apiFetchForm("/dissertations", formData);
    const data = await res.json();

    if (!res.ok) {
      showAlert("danger", data.error || "Submission failed. Please check your files and try again.");
      submitBtn.disabled = false;
      submitBtn.innerHTML = `<i class="bi bi-cloud-upload me-1"></i> Submit Dissertation`;
      return;
    }

    showAlert("success", "Dissertation submitted successfully! Redirecting to the Map Dashboard…");
    setTimeout(() => { window.location.href = "map.html"; }, 1800);
  } catch (err) {
    showAlert("danger", "Could not reach the server. Is the Flask backend running?");
    console.error(err);
    submitBtn.disabled = false;
    submitBtn.innerHTML = `<i class="bi bi-cloud-upload me-1"></i> Submit Dissertation`;
  }
});
