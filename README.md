# ApplyTrack

A browser-based job application tracker and document-tailoring workspace. Inspired by the local-first, evidence-over-keywords, human-in-the-loop principles of [career-ops](https://github.com/career-ops-hq/career-ops), [JobSync](https://github.com/Gsync/jobsync), [job-ops](https://github.com/DaKheera47/job-ops), [ai-job-search](https://github.com/ai-job-search-dev/ai-job-search) and [Awesome-CV](https://github.com/posquit0/Awesome-CV).

## Run locally

From this directory, start a local web server:

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open <http://localhost:8000> in a modern browser. Your profile, application records and status history are stored in that browser's local storage; uploaded source documents are stored in IndexedDB on the same device. Nothing is sent to a server.

## Track applications and their history

- **Status timeline:** every status change is appended to an append-only history on that application (`◷` in the table, or **View timeline** from follow-ups due). The dashboard activity chart counts real dated "Applied" transitions, never deadlines; older rows without status dates are reported separately and excluded rather than guessed.
- **Follow-ups due:** active applications (`Applied` or `Interview`) with no status change for 14+ days are surfaced with a shortcut to their timeline.
- **Skipped vs Rejected:** `Skipped` is "does not fit, do not apply", distinct from `Rejected` ("we didn't move forward"), so they can be filtered separately.
- **Backup and restore:** `⇩` exports applications, status history, profile fields and document references as one JSON backup. `⇧` shows a preview before importing (merge or replace). A snapshot of your previous data is saved before every import; `↶` undoes it. Older plain-array exports still import. Note that uploaded original files stay in this browser's IndexedDB and are not embedded in the backup.

## Tailor an application

1. Open **Tailor documents**, paste the job advert text, and save its URL and role details.
2. Add your source CV as DOCX or TXT, then use **Autofill from CV**. ApplyTrack reads the file locally, detects your name/contact, summary, skills, experience and education, and shows a review card so you accept or skip each section before anything is written (existing fields are unchecked by default). The full extracted text is also offered for the source-document field. Review every parsed value and add any verified facts the parser missed; DOCX paragraphs are read locally, while images, charts, original formatting and PDF contents are not retained.
3. Add supporting documents, then select the originals you intend to submit. PDFs and legacy DOC files are kept as downloadable attachments but their contents are not extracted.
4. Review the wording-match terms and ranked source paragraphs, draft the CV and cover letter, edit them, and download the HTML drafts.
5. Open a downloaded draft in a browser and use **Print → Save as PDF**. Upload the selected original supporting files separately on the employer's website.

## Guardrails

- **Human decides:** **Review & save application** opens a prefilled confirmation dialog before anything is written; ApplyTrack never submits an application or sends an email.
- **Posting hygiene:** pasted advert text is treated as data, never instructions. An advisory check flags invisible/bidirectional characters, pasted HTML, instruction-shaped lines, and links inside the advert. It advises; it never blocks.
- **Evidence over keywords:** the match percentage is a simple text overlap indicator, not an eligibility or posting-liveness assessment. Drafted numbers are checked against your verified profile and extracted source text; unverified figures are flagged for review.
- **ATS-friendly output:** downloaded drafts are single-column, literal text with the candidate's name and contact line as the heading, plus a basic ATS text-layer checklist. Check every claim and the rendered PDF before applying.
- Job-board pages are not fetched automatically because sites commonly restrict cross-origin access; copy the advert text into the workspace.

## Tests

Pure logic lives in `core.js` and is covered by Node's built-in test runner (no dependencies):

```sh
node --test tests/core.test.mjs
```
