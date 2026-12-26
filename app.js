const STORAGE_KEY = "applytrack-applications";

const seedApplications = [
  { id: crypto.randomUUID(), company: "Northstar Labs", role: "Product Designer", status: "Interview", deadline: "2026-12-28", link: "", notes: "Portfolio review" },
  { id: crypto.randomUUID(), company: "Atlas Systems", role: "UX Designer", status: "Applied", deadline: "2026-12-30", link: "", notes: "" },
  { id: crypto.randomUUID(), company: "Brightworks", role: "Junior Product Designer", status: "Saved", deadline: "2027-01-05", link: "", notes: "" },
  { id: crypto.randomUUID(), company: "Canvas & Co.", role: "UI/UX Designer", status: "Rejected", deadline: "2026-12-20", link: "", notes: "" },
  { id: crypto.randomUUID(), company: "Meridian Health", role: "Product Designer", status: "Offer", deadline: "2026-12-27", link: "", notes: "Offer review" }
];

let applications = loadApplications();

const els = {
  dialog: document.querySelector("#applicationDialog"),
  form: document.querySelector("#applicationForm"),
  table: document.querySelector("#applicationsTable"),
  emptyState: document.querySelector("#emptyState"),
  stats: document.querySelector("#statsGrid"),
  upcoming: document.querySelector("#upcomingList"),
  chart: document.querySelector("#activityChart"),
  search: document.querySelector("#searchInput"),
  statusFilter: document.querySelector("#statusFilter"),
  title: document.querySelector("#pageTitle")
};

function loadApplications() {
  const stored = localStorage.getItem(STORAGE_KEY);
  if (stored) {
    try { return JSON.parse(stored); } catch { /* fall through */ }
  }
  return seedApplications;
}

function saveApplications() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(applications));
}

function escapeHtml(value) {
  const span = document.createElement("span");
  span.textContent = value ?? "";
  return span.innerHTML;
}

function formatDate(dateString) {
  if (!dateString) return "No deadline";
  const date = new Date(`${dateString}T12:00:00`);
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(date);
}

function statusClass(status) {
  return `status-${status.toLowerCase()}`;
}

function switchView(viewName) {
  document.querySelectorAll(".view").forEach(view => view.classList.remove("active"));
  document.querySelectorAll(".nav-item").forEach(item => item.classList.remove("active"));
  document.querySelector(`#${viewName}View`).classList.add("active");
  const navItem = document.querySelector(`[data-view="${viewName}"]`);
  if (navItem) navItem.classList.add("active");
  els.title.textContent = viewName === "dashboard" ? "Dashboard" : "Applications";
  if (viewName === "dashboard") renderDashboard();
  if (viewName === "applications") renderTable();
}

function renderDashboard() {
  const counts = {
    All: applications.length,
    Applied: applications.filter(item => item.status === "Applied").length,
    Interview: applications.filter(item => item.status === "Interview").length,
    Offer: applications.filter(item => item.status === "Offer").length
  };

  els.stats.innerHTML = [
    ["Total applications", counts.All],
    ["Applied", counts.Applied],
    ["Interviews", counts.Interview],
    ["Offers", counts.Offer]
  ].map(([label, value]) => `
    <article class="stat-card">
      <div class="stat-card-label">${label}</div>
      <div class="stat-card-value">${value}</div>
    </article>
  `).join("");

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const upcoming = applications
    .filter(item => item.deadline)
    .filter(item => new Date(`${item.deadline}T12:00:00`) >= today)
    .sort((a, b) => a.deadline.localeCompare(b.deadline))
    .slice(0, 4);

  els.upcoming.innerHTML = upcoming.length ? upcoming.map(item => {
    const date = new Date(`${item.deadline}T12:00:00`);
    return `
      <div class="upcoming-item">
        <div class="date-box">${date.toLocaleDateString("en", { month: "short" })}<strong>${date.getDate()}</strong></div>
        <div>
          <div class="upcoming-name">${escapeHtml(item.company)}</div>
          <div class="upcoming-role">${escapeHtml(item.role)}</div>
        </div>
      </div>
    `;
  }).join("") : `<p class="empty-copy">No upcoming deadlines.</p>`;

  const labels = [];
  const activity = [];
  for (let offset = 6; offset >= 0; offset--) {
    const date = new Date(today);
    date.setDate(today.getDate() - (offset * 7));
    labels.push(date.toLocaleDateString("en", { month: "short", day: "numeric" }));
    const start = new Date(date);
    start.setHours(0, 0, 0, 0);
    const end = new Date(date);
    end.setDate(end.getDate() + 7);
    activity.push(applications.filter(item => {
      if (!item.deadline) return false;
      const deadline = new Date(`${item.deadline}T12:00:00`);
      return deadline >= start && deadline < end;
    }).length);
  }
  const max = Math.max(...activity, 4);
  els.chart.innerHTML = activity.map((value, index) => `
    <div class="chart-bar-wrap">
      <div class="chart-bar" style="height:${Math.max((value / max) * 170, 3)}px" title="${value} applications"></div>
      <span class="chart-label">${escapeHtml(labels[index])}</span>
    </div>
  `).join("");
}

function renderTable() {
  const query = els.search.value.trim().toLowerCase();
  const status = els.statusFilter.value;
  const filtered = applications.filter(item => {
    const matchesQuery = `${item.company} ${item.role}`.toLowerCase().includes(query);
    const matchesStatus = status === "All" || item.status === status;
    return matchesQuery && matchesStatus;
  });

  els.table.innerHTML = filtered.map(item => `
    <tr>
      <td class="company-cell">${escapeHtml(item.company)}</td>
      <td class="role-cell">${escapeHtml(item.role)}</td>
      <td><span class="status ${statusClass(item.status)}">${escapeHtml(item.status)}</span></td>
      <td>${formatDate(item.deadline)}</td>
      <td>
        <div class="row-actions">
          ${item.link ? `<a class="row-button" href="${escapeHtml(item.link)}" target="_blank" rel="noopener" title="Open job link">↗</a>` : ""}
          <button class="row-button" data-action="edit" data-id="${item.id}" title="Edit">✎</button>
          <button class="row-button" data-action="delete" data-id="${item.id}" title="Delete">×</button>
        </div>
      </td>
    </tr>
  `).join("");

  els.emptyState.hidden = filtered.length !== 0;
  document.querySelector("table").style.display = filtered.length ? "table" : "none";
}

function openDialog(application = null) {
  els.form.reset();
  document.querySelector("#applicationId").value = application?.id ?? "";
  document.querySelector("#dialogTitle").textContent = application ? "Edit application" : "New application";
  document.querySelector("#companyInput").value = application?.company ?? "";
  document.querySelector("#roleInput").value = application?.role ?? "";
  document.querySelector("#statusInput").value = application?.status ?? "Saved";
  document.querySelector("#deadlineInput").value = application?.deadline ?? "";
  document.querySelector("#linkInput").value = application?.link ?? "";
  document.querySelector("#notesInput").value = application?.notes ?? "";
  els.dialog.showModal();
  document.querySelector("#companyInput").focus();
}

function closeDialog() {
  els.dialog.close();
}

els.form.addEventListener("submit", event => {
  event.preventDefault();
  const id = document.querySelector("#applicationId").value;
  const data = {
    id: id || crypto.randomUUID(),
    company: document.querySelector("#companyInput").value.trim(),
    role: document.querySelector("#roleInput").value.trim(),
    status: document.querySelector("#statusInput").value,
    deadline: document.querySelector("#deadlineInput").value,
    link: document.querySelector("#linkInput").value.trim(),
    notes: document.querySelector("#notesInput").value.trim()
  };
  if (id) {
    applications = applications.map(item => item.id === id ? data : item);
  } else {
    applications.unshift(data);
  }
  saveApplications();
  closeDialog();
  renderDashboard();
  renderTable();
});

document.querySelectorAll(".nav-item").forEach(item => {
  item.addEventListener("click", () => switchView(item.dataset.view));
});
document.querySelector("#brandButton").addEventListener("click", () => switchView("dashboard"));
document.querySelector("#newApplication").addEventListener("click", () => openDialog());
document.querySelector("#emptyAddButton").addEventListener("click", () => openDialog());
document.querySelector("#closeDialog").addEventListener("click", closeDialog);
document.querySelector("#cancelButton").addEventListener("click", closeDialog);
els.search.addEventListener("input", renderTable);
els.statusFilter.addEventListener("change", renderTable);

els.table.addEventListener("click", event => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const item = applications.find(application => application.id === button.dataset.id);
  if (button.dataset.action === "edit" && item) openDialog(item);
  if (button.dataset.action === "delete" && item && confirm(`Delete ${item.company}?`)) {
    applications = applications.filter(application => application.id !== item.id);
    saveApplications();
    renderDashboard();
    renderTable();
  }
});

document.querySelector("#exportButton").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(applications, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "applytrack-applications.json";
  anchor.click();
  URL.revokeObjectURL(url);
});

renderDashboard();
renderTable();
