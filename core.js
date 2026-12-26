/* ApplyTrack core — pure, DOM-free logic shared by app.js and tailor.js.
 * Kept deterministic and local: no network, no AI, no side effects.
 */
(function (root, factory) {
  const api = factory();
  root.ApplyTrackCore = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const STATUSES = ["Saved", "Applied", "Interview", "Offer", "Rejected", "Skipped"];
  const ACTIVE_STATUSES = new Set(["Applied", "Interview"]);
  const INSTRUCTION_PATTERN = /ignore (all |any )?(previous|prior|above) instructions|you are (now )?an? (ai|assistant|agent)|system prompt|do not (tell|disclose|reveal)|send (an? )?(email|message)|click (here|the link)|apply (now|here) (at|via)|include (this|the) (link|url|code)|reveal (your|the) (cv|profile|data)/i;
  const INVISIBLE_PATTERN = /[\u00AD\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g;
  const NUMBER_PATTERN = /\b\d[\d,.]*(?:\s*%)?/g;

  function asText(value, limit = 5000) {
    return typeof value === "string" ? value.slice(0, limit) : "";
  }

  function asIsoTime(value) {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}/.test(value)) return "";
    return Number.isNaN(Date.parse(value)) ? "" : value;
  }

  function statusOrFallback(status) {
    return STATUSES.includes(status) ? status : "Saved";
  }

  function normalizeHistory(raw) {
    if (!Array.isArray(raw)) return [];
    return raw.slice(-500).map(event => {
      if (!event || typeof event !== "object") return null;
      const at = asIsoTime(event.at);
      if (!at) return null;
      return {
        at,
        from: event.from === null || STATUSES.includes(event.from) ? event.from : null,
        to: statusOrFallback(event.to),
        note: asText(event.note, 500)
      };
    }).filter(Boolean).sort((a, b) => a.at.localeCompare(b.at));
  }

  function normalizeApplication(raw, index = 0) {
    const source = raw && typeof raw === "object" ? raw : {};
    return {
      id: asText(source.id, 100) || `legacy-${index}`,
      company: asText(source.company, 120),
      role: asText(source.role, 160),
      status: statusOrFallback(source.status),
      deadline: /^\d{4}-\d{2}-\d{2}$/.test(source.deadline) ? source.deadline : "",
      link: asText(source.link, 1000),
      notes: asText(source.notes, 2000),
      createdAt: asIsoTime(source.createdAt),
      updatedAt: asIsoTime(source.updatedAt),
      history: normalizeHistory(source.history)
    };
  }

  function createApplication(data, at = new Date().toISOString()) {
    const clean = normalizeApplication(data);
    const time = asIsoTime(at) || new Date().toISOString();
    return {
      ...clean,
      id: clean.id.startsWith("legacy-") ? (typeof crypto !== "undefined" && crypto.randomUUID ? crypto.randomUUID() : `app-${Date.now()}-${Math.random()}`) : clean.id,
      createdAt: time,
      updatedAt: time,
      history: [{ at: time, from: null, to: clean.status, note: "" }]
    };
  }

  /* Append-only status ledger: status state lives on the row, transitions live in history. */
  function withStatusChange(application, nextStatus, options = {}) {
    const clean = normalizeApplication(application);
    const to = statusOrFallback(nextStatus);
    const at = asIsoTime(options.at) || new Date().toISOString();
    const note = asText(options.note, 500);
    if (to === clean.status && !note) return { ...clean, updatedAt: at };
    const event = { at, from: clean.status, to, note };
    return {
      ...clean,
      status: to,
      updatedAt: at,
      history: [...clean.history, event].slice(-500)
    };
  }

  function upsertApplication(applications, data, options = {}) {
    const id = asText(data.id, 100);
    const at = asIsoTime(options.at) || new Date().toISOString();
    const existingIndex = id ? applications.findIndex(item => item.id === id) : -1;
    if (existingIndex < 0) {
      const created = createApplication({ ...data, id: id || "" }, at);
      return { applications: [created, ...applications], created };
    }
    const current = applications[existingIndex];
    const merged = {
      ...current,
      company: data.company !== undefined ? asText(data.company, 120) : current.company,
      role: data.role !== undefined ? asText(data.role, 160) : current.role,
      deadline: data.deadline !== undefined ? ( /^\d{4}-\d{2}-\d{2}$/.test(data.deadline) ? data.deadline : "" ) : current.deadline,
      link: data.link !== undefined ? asText(data.link, 1000) : current.link,
      notes: data.notes !== undefined ? asText(data.notes, 2000) : current.notes
    };
    const updated = current.status === data.status
      ? { ...merged, updatedAt: at }
      : withStatusChange(merged, data.status, { at, note: asText(options.note, 500) });
    const next = applications.slice();
    next[existingIndex] = updated;
    return { applications: next, updated };
  }

  function weekStart(date) {
    const start = new Date(date);
    start.setHours(0, 0, 0, 0);
    start.setDate(start.getDate() - ((start.getDay() + 6) % 7));
    return start;
  }

  /* Counts real "Applied" transitions, never deadlines or guessed dates. */
  function appliedWeeklyActivity(applications, options = {}) {
    const weeks = options.weeks || 7;
    const now = options.now ? new Date(options.now) : new Date();
    const currentWeek = weekStart(now);
    const buckets = [];
    for (let offset = weeks - 1; offset >= 0; offset--) {
      const start = new Date(currentWeek);
      start.setDate(currentWeek.getDate() - offset * 7);
      const end = new Date(start);
      end.setDate(start.getDate() + 7);
      buckets.push({ start, end, label: start.toLocaleDateString("en", { month: "short", day: "numeric" }), count: 0 });
    }
    let undated = 0;
    for (const application of applications) {
      const events = (application.history || []).filter(event => event.to === "Applied");
      if (!events.length) {
        if (["Applied", "Interview", "Offer", "Rejected"].includes(application.status)) undated++;
        continue;
      }
      let counted = false;
      for (const event of events) {
        const time = Date.parse(event.at);
        if (Number.isNaN(time)) continue;
        const bucket = buckets.find(item => time >= item.start.getTime() && time < item.end.getTime());
        if (bucket) { bucket.count++; counted = true; }
      }
      if (!counted) undated++;
    }
    return { buckets, undated };
  }

  function followUpsDue(applications, options = {}) {
    const days = options.days || 14;
    const now = options.now ? new Date(options.now) : new Date();
    const due = [];
    for (const application of applications) {
      if (!ACTIVE_STATUSES.has(application.status)) continue;
      const history = application.history || [];
      if (!history.length) continue;
      const last = history[history.length - 1];
      const elapsed = Date.parse(last.at);
      if (Number.isNaN(elapsed)) continue;
      const daysWaiting = Math.floor((now.getTime() - elapsed) / 86400000);
      if (daysWaiting >= days) {
        due.push({
          id: application.id,
          company: application.company,
          role: application.role,
          status: application.status,
          daysWaiting,
          lastAt: last.at
        });
      }
    }
    return due.sort((a, b) => b.daysWaiting - a.daysWaiting);
  }

  function buildBackup({ applications, profile, documents }, now = new Date().toISOString()) {
    return {
      format: "applytrack-backup",
      version: 1,
      exportedAt: now,
      applications: applications.map(normalizeApplication),
      profile: profile && typeof profile === "object" ? profile : {},
      documents: Array.isArray(documents) ? documents.map(file => ({
        id: asText(file.id, 100),
        name: asText(file.name, 260),
        type: asText(file.type, 120),
        size: Number.isFinite(file.size) ? file.size : 0
      })) : []
    };
  }

  function validateBackup(payload) {
    if (Array.isArray(payload)) {
      payload = { format: "applytrack-backup", version: 1, applications: payload };
    }
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
      return { ok: false, error: "Backup must be a JSON object or an applications array." };
    }
    if (payload.format !== "applytrack-backup" || payload.version !== 1) {
      return { ok: false, error: "Unrecognized backup format or version." };
    }
    if (!Array.isArray(payload.applications)) {
      return { ok: false, error: "Backup is missing its applications list." };
    }
    if (payload.applications.length > 20000) {
      return { ok: false, error: "Backup has too many applications." };
    }
    const profile = payload.profile && typeof payload.profile === "object" && !Array.isArray(payload.profile) ? payload.profile : {};
    const documents = Array.isArray(payload.documents) ? payload.documents : [];
    const applications = payload.applications.map(normalizeApplication);
    const events = applications.reduce((total, item) => total + item.history.length, 0);
    return {
      ok: true,
      data: { applications, profile, documents },
      summary: {
        applications: applications.length,
        events,
        profileFields: Object.keys(profile).length,
        documents: documents.length
      }
    };
  }

  function parseBackupJson(text) {
    let payload;
    try { payload = JSON.parse(text); } catch {
      return { ok: false, error: "That file is not valid JSON." };
    }
    return validateBackup(payload);
  }

  function mergeApplications(current, incoming) {
    const byId = new Map(current.map(item => [item.id, item]));
    let added = 0;
    let updated = 0;
    for (const item of incoming) {
      const existing = byId.get(item.id);
      if (!existing) {
        byId.set(item.id, item);
        added++;
        continue;
      }
      const seen = new Set(existing.history.map(event => `${event.at}|${event.from}|${event.to}|${event.note}`));
      const history = existing.history.slice();
      for (const event of item.history) {
        const key = `${event.at}|${event.from}|${event.to}|${event.note}`;
        if (!seen.has(key)) { seen.add(key); history.push(event); }
      }
      history.sort((a, b) => a.at.localeCompare(b.at));
      const newer = (item.updatedAt || "") > (existing.updatedAt || "");
      byId.set(item.id, {
        ...(newer ? item : existing),
        history: history.slice(-500)
      });
      updated++;
    }
    return { applications: [...byId.values()], added, updated };
  }

  /* Deterministic CV intake: extracts verbatim sections, never invents claims. */
  const CV_HEADINGS = {
    profileSummaryInput: /^(?:professional\s+summary|executive\s+summary|personal\s+statement|professional\s+profile|summary|profile|objective|about(?:\s+me)?)$/i,
    profileSkillsInput: /^(?:technical\s+skills|core\s+competencies|key\s+skills|computer\s+skills|skills(?:\s+and\s+(?:tools|technologies|abilities))?|competencies|expertise|technologies|tools|technical\s+expertise)$/i,
    profileExperienceInput: /^(?:professional\s+experience|work\s+experience|relevant\s+experience|employment\s+history|career\s+history|work\s+history|experience|employment|positions\s+held)$/i,
    profileEducationInput: /^(?:education\s+and\s+(?:credentials|certifications|training)|education\s*(?:&|and)\s*certifications?|academic\s+background|education|qualifications|certifications?|credentials|licenses?(?:\s+and\s+certifications?)?)$/i
  };

  function stripBullet(line) {
    return line.replace(/^\s*(?:[•◦▪‣∙*-]|(?:\d+[.)]))\s+/, "").trim();
  }

  function cleanLine(line) {
    return line
      .replace(INVISIBLE_PATTERN, "")
      .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function parseCvSections(text) {
    const rawText = asText(text, 500000)
      .replace(/\r\n?/g, "\n")
      .split("\n")
      .map(cleanLine)
      .filter(Boolean)
      .join("\n");

    const buckets = {
      header: [],
      profileSummaryInput: [],
      profileSkillsInput: [],
      profileExperienceInput: [],
      profileEducationInput: []
    };
    let current = "header";
    for (const line of rawText.split("\n")) {
      const candidate = stripBullet(line).replace(/[:–—_=#|*]+$/g, "").trim();
      if (candidate.length <= 60 && !/\.$/.test(candidate)) {
        const heading = Object.keys(CV_HEADINGS).find(key => CV_HEADINGS[key].test(candidate));
        if (heading && !current.startsWith(heading)) {
          current = heading;
          continue;
        }
      }
      buckets[current].push(line);
    }

    const headerLines = buckets.header;
    const nameLine = headerLines.find(line =>
      line.length <= 100 && !/@|https?:\/\/|^\+?\d[\d\s().-]{7,}/.test(line) && /[A-Za-zÀ-ÿ]{2,}/.test(line)
    ) || "";
    const contactLines = headerLines.filter(line => line !== nameLine && !/^.{120,}$/.test(line));
    const candidateNameInput = [nameLine, ...contactLines]
      .map(line => line.replace(/^[|·•\s]+|[|·•\s]+$/g, ""))
      .filter(Boolean)
      .join(" · ");

    const profileSummaryInput = buckets.profileSummaryInput
      .map(stripBullet)
      .join(" ")
      .slice(0, 1200);

    const skills = [];
    for (const line of buckets.profileSkillsInput) {
      for (const token of stripBullet(line).split(/[,;|·•]+/)) {
        const skill = token.replace(/^[:\-–—\s]+|[:\-–—\s]+$/g, "").trim();
        if (skill && !skills.includes(skill)) skills.push(skill);
      }
    }
    const profileSkillsInput = skills.slice(0, 40).join(", ");

    const experienceLines = buckets.profileExperienceInput
      .map(stripBullet)
      .filter(line => line.length >= 15)
      .slice(0, 60);
    const educationLines = buckets.profileEducationInput
      .map(stripBullet)
      .filter(line => line.length >= 4)
      .slice(0, 20);

    const sections = {
      candidateNameInput,
      profileSummaryInput,
      profileSkillsInput,
      profileExperienceInput: experienceLines.join("\n"),
      profileEducationInput: educationLines.join("\n")
    };
    const found = Object.keys(sections).filter(key => sections[key]);
    return { sections, rawText, found, lineCount: rawText.split("\n").length };
  }

  /* Advisory check: posted text is data, never instructions. */
  function checkPostingHygiene(text, jobUrl = "") {
    const source = asText(text, 200000);
    const findings = [];
    const invisible = source.match(INVISIBLE_PATTERN) || [];
    if (invisible.length) {
      findings.push(`${invisible.length} invisible or bidirectional character${invisible.length === 1 ? "" : "s"} (hidden formatting).`);
    }
    const markup = source.match(/<\s*\/?\s*(script|iframe|img|a|style|div|span|font)\b[^>]*>/gi) || [];
    if (markup.length) findings.push(`${markup.length} HTML tag${markup.length === 1 ? "" : "s"} pasted with the advert.`);
    const lines = source.split(/\r?\n/).map(line => line.trim());
    const instructionLines = lines.filter(line => INSTRUCTION_PATTERN.test(line));
    if (instructionLines.length) findings.push(`${instructionLines.length} line${instructionLines.length === 1 ? "" : "s"} that look like instructions rather than job requirements.`);
    const allowed = asText(jobUrl, 1000).trim();
    const links = [...new Set(source.match(/https?:\/\/[^\s<>"']+/gi) || [])]
      .filter(link => link.replace(/[.,;)]+$/, "") !== allowed);
    if (links.length) findings.push(`${links.length} link${links.length === 1 ? "" : "s"} inside the advert text.`);
    return {
      level: findings.length ? "review" : "ok",
      findings,
      instructionLines: instructionLines.slice(0, 3),
      links: links.slice(0, 3),
      invisibleCount: invisible.length
    };
  }

  /* Deterministic provenance check: numbers in drafts must trace to verified input. */
  function checkDraftProvenance(draftText, verifiedText) {
    const normalize = item => item.trim().replace(/[.,]+$/, "");
    const corpus = new Set((asText(verifiedText, 600000).match(NUMBER_PATTERN) || []).map(normalize));
    const found = (asText(draftText, 200000).match(NUMBER_PATTERN) || []).map(normalize).filter(Boolean);
    const unverified = [...new Set(found.filter(number => !corpus.has(number)))];
    return { unverified, checked: found.length };
  }

  /* Basic ATS text-layer checklist for print-ready HTML output. */
  function checkAtsText(draftText, contactLine = "") {
    const text = asText(draftText, 200000);
    const control = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u200B-\u200F\u202A-\u202E\uFEFF]/.test(text);
    const columns = /\t| {4,}/.test(text);
    const htmlTags = /<\s*\/?\s*[a-z][^>]*>/i.test(text);
    const words = text.trim().split(/\s+/).filter(Boolean).length;
    const checks = [
      { id: "name", label: "Candidate name and contact details present", ok: Boolean(contactLine.trim()) },
      { id: "contact", label: "Contact line includes email or phone", ok: /@|\+?\d[\d\s().-]{7,}/.test(contactLine) },
      { id: "plain", label: "Plain text, no HTML or hidden characters", ok: !htmlTags && !control },
      { id: "single-column", label: "Single-column text layer (no tabs or column spacing)", ok: !columns },
      { id: "length", label: "Within a 1–2 page text budget (under 900 words)", ok: words <= 900 }
    ];
    return { checks, ok: checks.every(item => item.ok), words };
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
      "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
    })[character]);
  }

  function renderPrintDocument(title, name, text) {
    const heading = asText(name, 160).trim() || "Candidate";
    const paragraphs = asText(text, 200000).split(/\n{2,}/).map(part =>
      `<p>${part.split("\n").map(line => escapeHtml(line)).join("<br>")}</p>`
    ).join("\n");
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${escapeHtml(heading)} — ${escapeHtml(title)}</title><style>
@page { margin: 18mm; }
body { font: 11pt/1.5 Arial, Helvetica, sans-serif; max-width: 760px; margin: 24px auto; padding: 0 20px; color: #111; }
h1 { font-size: 18pt; margin: 0 0 12px; }
p { margin: 0 0 10px; white-space: normal; break-inside: avoid; }
@media print { body { margin: 0; padding: 0; max-width: none; } }
</style></head><body><h1>${escapeHtml(heading)}</h1>${paragraphs}</body></html>`;
  }

  return {
    STATUSES,
    normalizeApplication,
    normalizeHistory,
    createApplication,
    withStatusChange,
    upsertApplication,
    appliedWeeklyActivity,
    followUpsDue,
    buildBackup,
    validateBackup,
    parseBackupJson,
    mergeApplications,
    parseCvSections,
    checkPostingHygiene,
    checkDraftProvenance,
    checkAtsText,
    renderPrintDocument,
    escapeHtml
  };
});
