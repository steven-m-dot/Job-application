const core = window.ApplyTrackCore;
const STORAGE_KEY = "applytrack-applications";
const SNAPSHOT_KEY = "applytrack-pre-import-backup";
const PROFILE_KEY = "applytrack-profile";
const DOCUMENTS_KEY = "applytrack-documents";

let applications = loadApplications();
let pendingImport = null;

const els = {
  dialog: document.querySelector("#applicationDialog"),
  form: document.querySelector("#applicationForm"),
  table: document.querySelector("#applicationsTable"),
  emptyState: document.querySelector("#emptyState"),
  stats: document.querySelector("#statsGrid"),
  upcoming: document.querySelector("#upcomingList"),
  followUps: document.querySelector("#followUpList"),
  chart: document.querySelector("#activityChart"),
  activityNote: document.querySelector("#activityNote"),
  search: document.querySelector("#searchInput"),
  statusFilter: document.querySelector("#statusFilter"),
  title: document.querySelector("#pageTitle"),
  timelineDialog: document.querySelector("#timelineDialog"),
  timelineTitle: document.querySelector("#timelineTitle"),
  timelineList: document.querySelector("#timelineList"),
  importDialog: document.querySelector("#importDialog"),
  importPreview: document.querySelector("#importPreview"),
  importMode: document.querySelector("#importMode"),
  confirmImport: document.querySelector("#confirmImport"),
  importInput: document.querySelector("#importInput"),
  undoImportButton: document.querySelector("#undoImportButton")
};

function readJsonStorage(key, fallback) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    return value ?? fallback;
  } catch {
    return fallback;
  }
}

function loadApplications() {
  const stored = readJsonStorage(STORAGE_KEY, []);
  return Array.isArray(stored) ? stored.map(core.normalizeApplication) : [];
}

function saveApplications() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(applications));
}

function escapeHtml(value) {
  return core.escapeHtml(value);
}

function formatDate(dateString) {
  if (!dateString) return "No deadline";
  const date = new Date(`${dateString}T12:00:00`);
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(date);
}

function formatTimestamp(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown date";
  return new Intl.DateTimeFormat("en", {
    month: "short", day: "numeric", year: "numeric", hour: "2-digit", minute: "2-digit"
  }).format(date);
}

function statusClass(status) {
  return `status-${status.toLowerCase()}`;
}

function statusBadge(status) {
  return `<span class="status ${statusClass(status)}">${escapeHtml(status)}</span>`;
}

function flash(button, message) {
  const original = button.dataset.originalLabel || button.textContent;
  button.dataset.originalLabel = original;
  button.textContent = message;
  setTimeout(() => { button.textContent = original; }, 1600);
}

function switchView(viewName) {
  document.querySelectorAll(".view").forEach(view => view.classList.remove("active"));
  document.querySelectorAll(".nav-item").forEach(item => item.classList.remove("active"));
  document.querySelector(`#${viewName}View`).classList.add("active");
  const navItem = document.querySelector(`[data-view="${viewName}"]`);
  if (navItem) navItem.classList.add("active");
  els.title.textContent = viewName === "dashboard" ? "Dashboard" : viewName === "applications" ? "Applications" : "Tailor documents";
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

  const activity = core.appliedWeeklyActivity(applications, { weeks: 7, now: today });
  const max = Math.max(...activity.buckets.map(item => item.count), 4);
  els.chart.innerHTML = activity.buckets.map(bucket => `
    <div class="chart-bar-wrap">
      <div class="chart-bar" style="height:${Math.max((bucket.count / max) * 170, 3)}px" title="${bucket.count} submitted applications"></div>
      <span class="chart-label">${escapeHtml(bucket.label)}</span>
    </div>
  `).join("");
  els.activityNote.textContent = activity.undated
    ? `Counted from dated “Applied” status changes only. ${activity.undated} older active application${activity.undated === 1 ? "" : "s"} have no recorded submission date and are excluded.`
    : "Counted from dated “Applied” status changes only — never from deadlines.";

  const due = core.followUpsDue(applications, { days: 14, now: today });
  els.followUps.innerHTML = due.length ? `<div class="followup-items">${due.map(item => `
    <div class="followup-item">
      <div>
        <div class="upcoming-name">${escapeHtml(item.company)}</div>
        <div class="upcoming-role">${escapeHtml(item.role)} · ${escapeHtml(item.status)} · ${item.daysWaiting} days since last change</div>
      </div>
      <button type="button" class="text-button" data-followup-history="${escapeHtml(item.id)}">View timeline →</button>
    </div>
  `).join("")}</div>` : '<p class="empty-copy">Nothing waiting for a follow-up right now.</p>';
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
      <td>${statusBadge(item.status)}</td>
      <td>${formatDate(item.deadline)}</td>
      <td>
        <div class="row-actions">
          ${item.link ? `<a class="row-button" href="${escapeHtml(item.link)}" target="_blank" rel="noopener" title="Open job link">↗</a>` : ""}
          <button class="row-button" data-action="history" data-id="${escapeHtml(item.id)}" title="Status timeline">◷</button>
          <button class="row-button" data-action="edit" data-id="${escapeHtml(item.id)}" title="Edit">✎</button>
          <button class="row-button" data-action="delete" data-id="${escapeHtml(item.id)}" title="Delete">×</button>
        </div>
      </td>
    </tr>
  `).join("");

  els.emptyState.hidden = filtered.length !== 0;
  document.querySelector("table").style.display = filtered.length ? "table" : "none";
}

function openDialog(application = null, prefill = null) {
  els.form.reset();
  const source = application || prefill;
  document.querySelector("#applicationId").value = application?.id ?? "";
  document.querySelector("#dialogTitle").textContent = application
    ? "Edit application"
    : prefill ? "Review & save application" : "New application";
  document.querySelector("#companyInput").value = source?.company ?? "";
  document.querySelector("#roleInput").value = source?.role ?? "";
  document.querySelector("#statusInput").value = source?.status ?? "Saved";
  document.querySelector("#deadlineInput").value = source?.deadline ?? "";
  document.querySelector("#linkInput").value = source?.link ?? "";
  document.querySelector("#notesInput").value = source?.notes ?? "";
  els.dialog.showModal();
  document.querySelector("#companyInput").focus();
}

function closeDialog() {
  els.dialog.close();
}

function openTimeline(id) {
  const item = applications.find(application => application.id === id);
  if (!item) return;
  els.timelineTitle.textContent = `${item.company} · ${item.role}`;
  const history = item.history || [];
  els.timelineList.innerHTML = history.length ? history.slice().reverse().map(event => `
    <div class="timeline-entry">
      <div class="timeline-meta">${escapeHtml(formatTimestamp(event.at))}</div>
      <div class="timeline-change">
        ${event.from ? statusBadge(event.from) : '<span class="muted-copy">Created</span>'}
        <span class="timeline-arrow">→</span>
        ${statusBadge(event.to)}
      </div>
      ${event.note ? `<div class="timeline-note">${escapeHtml(event.note)}</div>` : ""}
    </div>
  `).join("") : '<p class="empty-copy">No dated status changes recorded for this application. Older entries predate history tracking and are shown with their current status only.</p>';
  els.timelineDialog.showModal();
}

function readStorageBundle() {
  return core.buildBackup({
    applications,
    profile: readJsonStorage(PROFILE_KEY, {}),
    documents: readJsonStorage(DOCUMENTS_KEY, [])
  });
}

function downloadJson(filename, payload) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function exportBackup() {
  const date = new Date().toISOString().slice(0, 10);
  downloadJson(`applytrack-backup-${date}.json`, readStorageBundle());
  flash(document.querySelector("#exportButton"), "✓");
}

function renderImportPreview(result) {
  if (!result.ok) {
    els.importPreview.innerHTML = `<p class="error-message">${escapeHtml(result.error)}</p>`;
    els.confirmImport.disabled = true;
    return;
  }
  const { applications: count, events, profileFields, documents } = result.summary;
  els.importPreview.innerHTML = `
    <div class="preview-grid">
      <div><strong>${count}</strong><span>applications</span></div>
      <div><strong>${events}</strong><span>status events</span></div>
      <div><strong>${profileFields}</strong><span>profile fields</span></div>
      <div><strong>${documents}</strong><span>document references</span></div>
    </div>`;
  els.confirmImport.disabled = false;
}

async function handleImportFile(event) {
  const file = event.target.files?.[0];
  event.target.value = "";
  if (!file) return;
  try {
    pendingImport = core.parseBackupJson(await file.text());
  } catch {
    pendingImport = { ok: false, error: "Could not read that file." };
  }
  renderImportPreview(pendingImport);
  els.importDialog.showModal();
}

function applyImportedData(data, mode) {
  localStorage.setItem(SNAPSHOT_KEY, JSON.stringify(readStorageBundle()));
  els.undoImportButton.hidden = false;

  const currentProfile = readJsonStorage(PROFILE_KEY, {});
  const currentDocuments = readJsonStorage(DOCUMENTS_KEY, []);
  if (mode === "replace") {
    applications = data.applications;
    localStorage.setItem(PROFILE_KEY, JSON.stringify(data.profile));
    localStorage.setItem(DOCUMENTS_KEY, JSON.stringify(data.documents));
  } else {
    applications = core.mergeApplications(applications, data.applications).applications;
    localStorage.setItem(PROFILE_KEY, JSON.stringify({ ...currentProfile, ...data.profile }));
    const byId = new Map(currentDocuments.map(file => [file.id, file]));
    data.documents.forEach(file => { if (!byId.has(file.id)) byId.set(file.id, file); });
    localStorage.setItem(DOCUMENTS_KEY, JSON.stringify([...byId.values()]));
  }
  saveApplications();
  renderDashboard();
  renderTable();
  if (window.ApplyTrack?.onDataRestored) window.ApplyTrack.onDataRestored();
}

function undoImport() {
  const snapshot = readJsonStorage(SNAPSHOT_KEY, null);
  const parsed = core.validateBackup(snapshot);
  if (!parsed.ok) return;
  applications = parsed.data.applications;
  localStorage.setItem(PROFILE_KEY, JSON.stringify(parsed.data.profile));
  localStorage.setItem(DOCUMENTS_KEY, JSON.stringify(parsed.data.documents));
  saveApplications();
  localStorage.removeItem(SNAPSHOT_KEY);
  els.undoImportButton.hidden = true;
  renderDashboard();
  renderTable();
  if (window.ApplyTrack?.onDataRestored) window.ApplyTrack.onDataRestored();
  flash(els.undoImportButton, "✓");
}

els.form.addEventListener("submit", event => {
  event.preventDefault();
  const data = {
    id: document.querySelector("#applicationId").value,
    company: document.querySelector("#companyInput").value.trim(),
    role: document.querySelector("#roleInput").value.trim(),
    status: document.querySelector("#statusInput").value,
    deadline: document.querySelector("#deadlineInput").value,
    link: document.querySelector("#linkInput").value.trim(),
    notes: document.querySelector("#notesInput").value.trim()
  };
  applications = core.upsertApplication(applications, data).applications;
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
  if (!item) return;
  if (button.dataset.action === "history") openTimeline(item.id);
  if (button.dataset.action === "edit") openDialog(item);
  if (button.dataset.action === "delete" && confirm(`Delete ${item.company} · ${item.role}? Its status history will be removed too.`)) {
    applications = applications.filter(application => application.id !== item.id);
    saveApplications();
    renderDashboard();
    renderTable();
  }
});

els.followUps.addEventListener("click", event => {
  const button = event.target.closest("[data-followup-history]");
  if (button) openTimeline(button.dataset.followupHistory);
});

document.querySelector("#closeTimeline").addEventListener("click", () => els.timelineDialog.close());
document.querySelector("#dismissTimeline").addEventListener("click", () => els.timelineDialog.close());

document.querySelector("#exportButton").addEventListener("click", exportBackup);
document.querySelector("#importButton").addEventListener("click", () => els.importInput.click());
els.importInput.addEventListener("change", handleImportFile);
document.querySelector("#closeImport").addEventListener("click", () => els.importDialog.close());
document.querySelector("#cancelImport").addEventListener("click", () => els.importDialog.close());
els.confirmImport.addEventListener("click", () => {
  if (!pendingImport?.ok) return;
  applyImportedData(pendingImport.data, els.importMode.value);
  els.importDialog.close();
  flash(document.querySelector("#importButton"), "✓");
});
els.undoImportButton.addEventListener("click", undoImport);
els.undoImportButton.hidden = !localStorage.getItem(SNAPSHOT_KEY);

window.ApplyTrack = {
  openDialog,
  refresh() { renderDashboard(); renderTable(); },
  onDataRestored: null
};

renderDashboard();
renderTable();
