(() => {
  const core = window.ApplyTrackCore;
  const profileKey = "applytrack-profile";
  const documentsKey = "applytrack-documents";
  const databaseName = "applytrack-files";
  const profileFields = [
    "candidateNameInput",
    "profileSummaryInput",
    "profileSkillsInput",
    "profileExperienceInput",
    "sourceDocumentTextInput",
    "profileEducationInput"
  ];
  const intakeFields = [
    { id: "candidateNameInput", label: "Name and contact details" },
    { id: "profileSummaryInput", label: "Professional summary" },
    { id: "profileSkillsInput", label: "Skills" },
    { id: "profileExperienceInput", label: "Experience evidence" },
    { id: "profileEducationInput", label: "Education and credentials" },
    { id: "sourceDocumentTextInput", label: "Extracted source document text (full CV)" }
  ];
  const stopWords = new Set([
    "about", "across", "after", "also", "and", "are", "for", "from", "have",
    "into", "its", "job", "more", "our", "role", "that", "the", "their",
    "this", "through", "with", "will", "within", "work", "years", "your"
  ]);
  const $ = selector => document.querySelector(selector);
  let documents = readDocuments();
  let selectedIds = new Set();
  let jobTerms = [];
  let generatedDrafts = { cv: "", letter: "" };
  let pendingIntake = null;
  let intakeFileName = "";

  function readDocuments() {
    try {
      const value = JSON.parse(localStorage.getItem(documentsKey) || "[]");
      return Array.isArray(value) ? value : [];
    } catch {
      return [];
    }
  }

  function persistDocuments() {
    localStorage.setItem(documentsKey, JSON.stringify(documents));
  }

  function readProfile() {
    try {
      const value = JSON.parse(localStorage.getItem(profileKey) || "{}");
      return value && typeof value === "object" ? value : {};
    } catch {
      return {};
    }
  }

  function currentProfile() {
    return Object.fromEntries(profileFields.map(id => [id, $(`#${id}`).value.trim()]));
  }

  function escapeHtml(value) {
    return String(value ?? "").replace(/[&<>"']/g, character => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;"
    })[character]);
  }

  function words(value) {
    return (value.toLowerCase().match(/[a-z][a-z'-]{2,}/g) || [])
      .filter(word => !stopWords.has(word));
  }

  function showError(message = "") {
    const error = $("#tailorError");
    error.textContent = message;
    error.hidden = !message;
  }

  function renderDocuments() {
    const list = $("#documentList");
    if (!documents.length) {
      list.innerHTML = '<p class="muted-copy">No supporting documents added yet.</p>';
      return;
    }
    list.innerHTML = documents.map(file => `
      <div class="document-row">
        <label>
          <input type="checkbox" data-select-document="${escapeHtml(file.id)}" ${selectedIds.has(file.id) ? "checked" : ""}>
          <span>${escapeHtml(file.name)} <small>${(file.size / 1024 / 1024).toFixed(1)} MB</small></span>
        </label>
        <div>
          ${/\.(docx|txt)$/i.test(file.name) ? `<button type="button" class="text-button" data-import-document="${escapeHtml(file.id)}">Autofill from CV</button>` : '<small>Attachment only</small>'}
          <button type="button" class="text-button" data-download-document="${escapeHtml(file.id)}">Download</button>
          <button type="button" class="text-button" data-remove-document="${escapeHtml(file.id)}" aria-label="Remove ${escapeHtml(file.name)}">Remove</button>
        </div>
      </div>
    `).join("");
  }

  function analyzeJob() {
    const description = $("#jobDescriptionInput").value.trim();
    const corpus = [
      $("#profileSummaryInput").value,
      $("#profileSkillsInput").value,
      $("#profileExperienceInput").value,
      $("#sourceDocumentTextInput").value,
      $("#profileEducationInput").value
    ].join(" ");
    const available = new Set(words(corpus));
    const frequencies = new Map();
    words(`${description} ${$("#jobRoleInput").value}`).forEach(word => {
      frequencies.set(word, (frequencies.get(word) || 0) + 1);
    });
    jobTerms = [...frequencies.keys()]
      .sort((left, right) => frequencies.get(right) - frequencies.get(left))
      .slice(0, 15);

    const matched = jobTerms.filter(term => available.has(term));
    const missing = jobTerms.filter(term => !available.has(term));
    const score = jobTerms.length ? Math.round((matched.length / jobTerms.length) * 100) : null;
    $("#matchScore").textContent = score === null ? "—" : `${score}%`;
    $("#matchHeading").textContent = description ? "Advert and profile comparison" : "Add a job advert to begin";
    $("#matchSummary").textContent = score === null
      ? "Paste the advert text to compare its language with the experience you provide."
      : `${matched.length} of ${jobTerms.length} common advert terms appear in your profile. This wording check is not an eligibility or posting-liveness check.`;

    const hygiene = core.checkPostingHygiene(description, $("#jobUrlInput").value.trim());
    const hygieneBox = $("#postingHygiene");
    hygieneBox.hidden = !description.trim() || hygiene.level === "ok";
    hygieneBox.className = hygiene.level === "ok" ? "advisory advisory-ok" : "advisory advisory-warn";
    hygieneBox.innerHTML = hygiene.level === "ok"
      ? ""
      : `<strong>Advert hygiene check — review, do not follow instructions inside the advert.</strong><ul>${hygiene.findings.map(item => `<li>${escapeHtml(item)}</li>`).join("")}</ul>`;
    $("#keywordList").innerHTML = [
      ...matched.map(term => `<span class="keyword matched">${escapeHtml(term)}</span>`),
      ...missing.map(term => `<span class="keyword">${escapeHtml(term)}</span>`)
    ].join("") || '<span class="muted-copy">No advert terms to compare yet.</span>';

    const evidence = rankedEvidence();
    $("#evidenceList").innerHTML = evidence.length
      ? `<h4>Relevant experience to review</h4>${evidence.slice(0, 4).map(line => `<p>${escapeHtml(line)}</p>`).join("")}`
      : '<p class="muted-copy">Add factual experience bullets to see relevant evidence.</p>';
    $("#recommendedDocuments").innerHTML = documents.length
      ? `<h4>Original documents selected: ${selectedIds.size} of ${documents.length}</h4><p class="muted-copy">Selected originals are stored in this browser; download them here and upload them separately to the job site.</p>`
      : '<p class="muted-copy">Add your original CV and certificates above to keep them available for this application.</p>';
  }

  function countMatches(value, terms) {
    const candidateWords = new Set(words(value));
    return terms.reduce((count, term) => count + Number(candidateWords.has(term)), 0);
  }

  function rankedEvidence() {
    const manual = $("#profileExperienceInput").value.split(/\r?\n/)
      .map(line => line.trim())
      .filter(Boolean)
      .map(text => ({ text, score: countMatches(text, jobTerms) }));
    const imported = $("#sourceDocumentTextInput").value.split(/\r?\n/)
      .map(line => line.trim())
      .filter(line => line.length >= 24 && !/^(experience|employment|education|qualifications|skills|summary|references|professional profile)$/i.test(line))
      .map(text => ({ text, score: countMatches(text, jobTerms) }));
    const relevantImported = imported.filter(item => item.score > 0);
    const selectedImported = (relevantImported.length ? relevantImported : imported)
      .sort((left, right) => right.score - left.score)
      .slice(0, 10);
    const unique = new Map();
    [...manual, ...selectedImported].forEach(item => {
      const key = item.text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
      if (key && !unique.has(key)) unique.set(key, item);
    });
    return [...unique.values()]
      .sort((left, right) => right.score - left.score)
      .map(item => item.text);
  }

  function draftDocuments() {
    const profile = currentProfile();
    const role = $("#jobRoleInput").value.trim();
    const company = $("#jobCompanyInput").value.trim();
    const description = $("#jobDescriptionInput").value.trim();
    if (!profile.candidateNameInput || !role || !description) {
      showError("Enter your name, the role title, and the job description before drafting.");
      return;
    }
    const skills = $("#profileSkillsInput").value.split(",").map(skill => skill.trim()).filter(Boolean);
    const prioritizedSkills = [
      ...skills.filter(skill => countMatches(skill, jobTerms)),
      ...skills.filter(skill => !countMatches(skill, jobTerms))
    ];
    const evidence = rankedEvidence();
    const education = $("#profileEducationInput").value.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const relevantSkills = prioritizedSkills.slice(0, 12);
    generatedDrafts.cv = [
      profile.candidateNameInput,
      $("#profileSummaryInput").value.trim(),
      relevantSkills.length ? `SKILLS\n${relevantSkills.join(" · ")}` : "",
      evidence.length ? `EXPERIENCE\n${evidence.map(line => `• ${line}`).join("\n")}` : "",
      education.length ? `EDUCATION AND CREDENTIALS\n${education.join("\n")}` : ""
    ].filter(Boolean).join("\n\n");

    const firstEvidence = evidence.slice(0, 3).map(line => `• ${line}`).join("\n");
    const skillSentence = relevantSkills.slice(0, 4).join(", ");
    generatedDrafts.letter = [
      profile.candidateNameInput,
      "",
      "Dear Hiring Manager,",
      "",
      `I am applying for the ${role} position${company ? ` at ${company}` : ""}.`,
      skillSentence ? `My relevant skills include ${skillSentence}.` : "",
      firstEvidence ? `Relevant experience from my background includes:\n${firstEvidence}` : "",
      "",
      "I would welcome the opportunity to discuss how my experience aligns with the requirements of this role.",
      "",
      "Sincerely,",
      profile.candidateNameInput
    ].filter((line, index, list) => line || (list[index - 1] && list[index + 1])).join("\n");

    generatedDrafts.name = profile.candidateNameInput;

    const verifiedText = [
      profile.candidateNameInput,
      $("#profileSummaryInput").value,
      $("#profileSkillsInput").value,
      $("#profileExperienceInput").value,
      $("#sourceDocumentTextInput").value,
      $("#profileEducationInput").value
    ].join("\n");
    const provenance = core.checkDraftProvenance(`${generatedDrafts.cv}\n${generatedDrafts.letter}`, verifiedText);
    const provenanceBox = $("#provenanceAlert");
    provenanceBox.hidden = false;
    provenanceBox.className = provenance.unverified.length ? "advisory advisory-warn" : "advisory advisory-ok";
    provenanceBox.innerHTML = provenance.unverified.length
      ? `<strong>Unverified numbers in these drafts:</strong> ${provenance.unverified.map(item => escapeHtml(item)).join(", ")}. Remove them or add the verified source to your profile before sending.`
      : `<strong>Provenance check passed:</strong> every number in these drafts appears in your verified profile or extracted source text.`;

    const ats = core.checkAtsText(generatedDrafts.cv, generatedDrafts.name);
    $("#atsChecklist").innerHTML = `<h4>ATS text-layer check (CV draft)</h4><ul class="checklist-items">${ats.checks.map(item => `
      <li class="${item.ok ? "check-ok" : "check-warn"}">${item.ok ? "✓" : "!"} ${escapeHtml(item.label)}</li>
    `).join("")}</ul><p class="muted-copy">${ats.words} words. This is a text-layer check, not a full ATS or layout guarantee — inspect the PDF before sending.</p>`;

    $("#cvDraft").value = generatedDrafts.cv;
    $("#letterDraft").value = generatedDrafts.letter;
    $("#draftPanel").hidden = false;
    showError("");
    $("#draftPanel").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function downloadHtml(filename, title, text) {
    const html = core.renderPrintDocument(title, generatedDrafts.name, text);
    const url = URL.createObjectURL(new Blob([html], { type: "text/html;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /* Human-in-the-loop: prefill the application dialog and let the person review before writing. */
  function reviewApplication() {
    const company = $("#jobCompanyInput").value.trim();
    const role = $("#jobRoleInput").value.trim();
    if (!company || !role) {
      showError("Enter the organization and role title before saving this application.");
      return;
    }
    const link = $("#jobUrlInput").value.trim();
    if (link) {
      try {
        const parsedLink = new URL(link);
        if (!["http:", "https:"].includes(parsedLink.protocol)) throw new Error("Unsupported link protocol");
      } catch {
        showError("Enter a valid HTTP or HTTPS job link.");
        return;
      }
    }
    const names = documents.filter(file => selectedIds.has(file.id)).map(file => file.name);
    const notes = [
      names.length ? `Selected documents: ${names.join(", ")}` : "",
      $("#matchScore").textContent !== "—" ? `Wording overlap: ${$("#matchScore").textContent} (not an eligibility score)` : ""
    ].filter(Boolean).join("\n");
    showError("");
    window.ApplyTrack.openDialog(null, { company, role, status: "Saved", deadline: "", link, notes });
  }

  async function handleUpload(event) {
    showError("");
    for (const file of event.target.files) {
      if (!/\.(pdf|doc|docx|txt)$/i.test(file.name)) {
        showError(`${file.name} is not a supported document type.`);
        continue;
      }
      if (file.size > 25 * 1024 * 1024) {
        showError(`${file.name} is larger than the 25 MB per-file limit.`);
        continue;
      }
      const id = crypto.randomUUID();
      try {
        await putFile({ id, name: file.name, type: file.type, size: file.size, blob: file });
        documents.push({ id, name: file.name, type: file.type, size: file.size });
        selectedIds.add(id);
      } catch {
        showError(`Could not save ${file.name} in this browser. Check available storage and try again.`);
      }
    }
    persistDocuments();
    renderDocuments();
    analyzeJob();
    event.target.value = "";
  }

  async function putFile(record) {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction("files", "readwrite");
      transaction.objectStore("files").put(record);
      transaction.oncomplete = () => { database.close(); resolve(); };
      transaction.onerror = () => { database.close(); reject(transaction.error); };
      transaction.onabort = () => { database.close(); reject(transaction.error); };
    });
  }

  function openDatabase() {
    return new Promise((resolve, reject) => {
      const request = indexedDB.open(databaseName, 1);
      request.onupgradeneeded = () => request.result.createObjectStore("files", { keyPath: "id" });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function readStoredFile(id) {
    const database = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = database.transaction("files");
      const request = transaction.objectStore("files").get(id);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      transaction.oncomplete = () => database.close();
      transaction.onerror = () => { database.close(); reject(transaction.error); };
    });
  }

  async function extractDocxText(blob) {
    const buffer = await blob.arrayBuffer();
    const view = new DataView(buffer);
    const bytes = new Uint8Array(buffer);
    const endLimit = Math.max(0, bytes.length - 65557);
    let endRecord = -1;
    for (let offset = bytes.length - 22; offset >= endLimit; offset--) {
      if (view.getUint32(offset, true) === 0x06054b50) {
        endRecord = offset;
        break;
      }
    }
    if (endRecord < 0) throw new Error("Not a readable DOCX archive.");

    const entries = view.getUint16(endRecord + 10, true);
    let directoryOffset = view.getUint32(endRecord + 16, true);
    if (entries === 0xffff || directoryOffset === 0xffffffff) throw new Error("ZIP64 DOCX files are not supported.");
    let documentEntry;
    for (let index = 0; index < entries; index++) {
      if (view.getUint32(directoryOffset, true) !== 0x02014b50) throw new Error("The DOCX archive is damaged.");
      const method = view.getUint16(directoryOffset + 10, true);
      const compressedSize = view.getUint32(directoryOffset + 20, true);
      const originalSize = view.getUint32(directoryOffset + 24, true);
      const nameLength = view.getUint16(directoryOffset + 28, true);
      const extraLength = view.getUint16(directoryOffset + 30, true);
      const commentLength = view.getUint16(directoryOffset + 32, true);
      const localOffset = view.getUint32(directoryOffset + 42, true);
      const name = new TextDecoder().decode(bytes.subarray(directoryOffset + 46, directoryOffset + 46 + nameLength));
      if (name === "word/document.xml") {
        documentEntry = { method, compressedSize, originalSize, localOffset };
        break;
      }
      directoryOffset += 46 + nameLength + extraLength + commentLength;
    }
    if (!documentEntry) throw new Error("This DOCX has no main document text.");
    if (documentEntry.originalSize > 5 * 1024 * 1024) throw new Error("The DOCX text is too large to extract safely.");
    const localOffset = documentEntry.localOffset;
    if (view.getUint32(localOffset, true) !== 0x04034b50) throw new Error("The DOCX document entry is damaged.");
    const nameLength = view.getUint16(localOffset + 26, true);
    const extraLength = view.getUint16(localOffset + 28, true);
    const dataOffset = localOffset + 30 + nameLength + extraLength;
    if (dataOffset + documentEntry.compressedSize > bytes.length) throw new Error("The DOCX document entry is truncated.");
    const compressed = bytes.subarray(dataOffset, dataOffset + documentEntry.compressedSize);
    let xmlBytes;
    if (documentEntry.method === 0) {
      xmlBytes = compressed;
    } else if (documentEntry.method === 8 && typeof DecompressionStream !== "undefined") {
      const reader = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
      const chunks = [];
      let totalBytes = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        totalBytes += value.byteLength;
        if (totalBytes > 5 * 1024 * 1024) {
          await reader.cancel();
          throw new Error("The extracted DOCX text is too large.");
        }
        chunks.push(value);
      }
      xmlBytes = new Uint8Array(totalBytes);
      let position = 0;
      chunks.forEach(chunk => {
        xmlBytes.set(chunk, position);
        position += chunk.byteLength;
      });
    } else {
      throw new Error("This browser cannot decompress this DOCX. Save it as TXT and import that instead.");
    }
    if (xmlBytes.byteLength > 5 * 1024 * 1024) throw new Error("The extracted DOCX text is too large.");

    const xml = new DOMParser().parseFromString(new TextDecoder().decode(xmlBytes), "application/xml");
    if (xml.getElementsByTagName("parsererror").length) throw new Error("The DOCX text could not be decoded.");
    const wordNamespace = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
    const paragraphs = [...xml.getElementsByTagNameNS(wordNamespace, "p")].map(paragraph => {
      let text = "";
      const appendNode = node => {
        if (node.namespaceURI === wordNamespace && node.localName === "t") text += node.textContent;
        else if (node.namespaceURI === wordNamespace && node.localName === "tab") text += "\t";
        else if (node.namespaceURI === wordNamespace && ["br", "cr"].includes(node.localName)) text += "\n";
        else [...node.childNodes].forEach(appendNode);
      };
      appendNode(paragraph);
      return text.trim();
    }).filter(Boolean);
    return paragraphs.join("\n");
  }

  function renderIntakePreview() {
    $("#intakeMeta").textContent = `${intakeFileName} · ${pendingIntake.lineCount} lines read locally. Nothing is written until you apply selected sections.`;
    $("#intakePreview").innerHTML = intakeFields.map(field => {
      const value = field.id === "sourceDocumentTextInput" ? pendingIntake.rawText : pendingIntake.sections[field.id];
      if (!value) return "";
      const existing = $(`#${field.id}`).value.trim();
      const checked = !existing;
      return `
        <div class="intake-item">
          <input type="checkbox" data-intake-section="${field.id}" id="intake-${field.id}" ${checked ? "checked" : ""}>
          <label for="intake-${field.id}">
            <span>${escapeHtml(field.label)} ${existing ? '<span class="intake-tag">· replacing existing text</span>' : ""}</span>
            <p class="intake-preview-text">${escapeHtml(value.length > 420 ? `${value.slice(0, 420)}…` : value)}</p>
          </label>
        </div>`;
    }).join("") || '<p class="muted-copy">No recognizable CV sections were found in this file.</p>';
    $("#applyIntake").disabled = !pendingIntake.found.length && !pendingIntake.rawText;
  }

  function applyIntake() {
    if (!pendingIntake) return;
    let applied = 0;
    intakeFields.forEach(field => {
      const checkbox = document.querySelector(`[data-intake-section="${field.id}"]`);
      if (!checkbox?.checked) return;
      const element = $(`#${field.id}`);
      if (field.id === "sourceDocumentTextInput") {
        const merged = [element.value.trim(), pendingIntake.rawText].filter(Boolean).join("\n\n");
        element.value = merged.slice(0, 500000);
      } else {
        element.value = pendingIntake.sections[field.id];
      }
      applied++;
    });
    if (applied) {
      localStorage.setItem(profileKey, JSON.stringify(currentProfile()));
      $("#draftPanel").hidden = true;
      analyzeJob();
    }
    pendingIntake = null;
    $("#intakeDialog").close();
    showError("");
  }

  async function autofillFromDocument(id) {
    const name = documents.find(file => file.id === id)?.name || "document";
    try {
      const record = await readStoredFile(id);
      if (!record) throw new Error("The saved file is unavailable.");
      let text;
      if (/\.txt$/i.test(record.name)) text = await record.blob.text();
      else if (/\.docx$/i.test(record.name)) text = await extractDocxText(record.blob);
      else throw new Error("Only DOCX and TXT text extraction is supported.");
      text = text.trim();
      if (!text) throw new Error("No readable text was found.");
      if (text.length > 500000) throw new Error("The extracted text exceeds the 500 KB profile limit.");
      pendingIntake = core.parseCvSections(text);
      intakeFileName = name;
      renderIntakePreview();
      showError("");
      $("#intakeDialog").showModal();
    } catch (error) {
      showError(`Could not extract ${name}: ${error.message}`);
    }
  }

  async function downloadOriginal(id) {
    try {
      const database = await openDatabase();
      const record = await new Promise((resolve, reject) => {
        const request = database.transaction("files").objectStore("files").get(id);
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      database.close();
      if (!record) throw new Error("The stored file is unavailable.");
      const url = URL.createObjectURL(record.blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = record.name;
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      showError("Could not retrieve that file from this browser.");
    }
  }

  async function removeDocument(id) {
    try {
      await deleteOriginal(id);
      documents = documents.filter(file => file.id !== id);
      selectedIds.delete(id);
      persistDocuments();
      renderDocuments();
      analyzeJob();
    } catch {
      showError("Could not remove that file from this browser.");
    }
  }

  function setup() {
    const profile = readProfile();
    profileFields.forEach(id => {
      $(`#${id}`).value = profile[id] || "";
      $(`#${id}`).addEventListener("input", () => {
        localStorage.setItem(profileKey, JSON.stringify(currentProfile()));
        $("#draftPanel").hidden = true;
        analyzeJob();
      });
    });

    ["jobDescriptionInput", "jobRoleInput"].forEach(id => $(`#${id}`).addEventListener("input", () => {
      $("#draftPanel").hidden = true;
      analyzeJob();
    }));
    $("#jobUrlInput").addEventListener("input", () => {
      $("#draftPanel").hidden = true;
      analyzeJob();
    });
    $("#jobCompanyInput").addEventListener("input", () => {
      $("#draftPanel").hidden = true;
    });
    $("#documentInput").addEventListener("change", handleUpload);
    $("#documentList").addEventListener("change", event => {
      const checkbox = event.target.closest("[data-select-document]");
      if (!checkbox) return;
      if (checkbox.checked) selectedIds.add(checkbox.dataset.selectDocument);
      else selectedIds.delete(checkbox.dataset.selectDocument);
      analyzeJob();
    });
    $("#documentList").addEventListener("click", event => {
      const importButton = event.target.closest("[data-import-document]");
      const download = event.target.closest("[data-download-document]");
      const remove = event.target.closest("[data-remove-document]");
      if (importButton) autofillFromDocument(importButton.dataset.importDocument);
      if (download) downloadOriginal(download.dataset.downloadDocument);
      if (remove) removeDocument(remove.dataset.removeDocument);
    });
    $("#closeIntake").addEventListener("click", () => $("#intakeDialog").close());
    $("#cancelIntake").addEventListener("click", () => $("#intakeDialog").close());
    $("#applyIntake").addEventListener("click", applyIntake);
    $("#generateButton").addEventListener("click", draftDocuments);
    $("#saveApplicationButton").addEventListener("click", reviewApplication);
    $("#downloadCvButton").addEventListener("click", () => downloadHtml("tailored-cv-draft.html", "CV", $("#cvDraft").value));
    $("#downloadLetterButton").addEventListener("click", () => downloadHtml("cover-letter-draft.html", "Cover letter", $("#letterDraft").value));
    window.ApplyTrack.onDataRestored = () => {
      const restored = readProfile();
      profileFields.forEach(id => { $(`#${id}`).value = restored[id] || ""; });
      $("#draftPanel").hidden = true;
      renderDocuments();
      analyzeJob();
    };
    renderDocuments();
    analyzeJob();
    document.querySelector('[data-view="tailor"]').addEventListener("click", () => {
      $("#pageTitle").textContent = "Tailor documents";
      analyzeJob();
    });
  }

  function deleteOriginal(id) {
    return openDatabase().then(database => new Promise((resolve, reject) => {
      const transaction = database.transaction("files", "readwrite");
      transaction.objectStore("files").delete(id);
      transaction.oncomplete = () => { database.close(); resolve(); };
      transaction.onerror = () => { database.close(); reject(transaction.error); };
    }));
  }

  setup();
})();
