# ApplyTrack

A browser-based job application tracker and document-tailoring workspace.

## Run locally

From this directory, start a local web server:

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open <http://localhost:8000> in a modern browser. Your profile and application records are stored in that browser's local storage; uploaded source documents are stored in IndexedDB on the same device.

## Tailor an application

1. Open **Tailor documents**, paste the job advert text, and save its URL and role details.
2. Add your source CV as DOCX or TXT, then use **Extract to profile**. Review the extracted text and add any verified skills or facts the extractor missed. DOCX paragraphs are read locally; images, charts, and original formatting are not retained.
3. Add supporting documents, then select the originals you intend to submit. PDFs and legacy DOC files are kept as downloadable attachments but their contents are not extracted.
4. Review the wording-match terms and ranked source paragraphs, draft the CV and cover letter, edit them, and download the HTML drafts.
5. Open a downloaded draft in a browser and use **Print → Save as PDF**. Upload the selected original supporting files separately on the employer's website.

The match score is a simple text overlap indicator, not an eligibility assessment. DOCX/TXT text extraction and tailoring run in the browser; output is print-ready HTML, not a reformatted copy of the original file. Job-board pages are not fetched automatically because sites commonly restrict cross-origin access; copy the advert text into the workspace. ApplyTrack does not submit applications or send profile information to a server.
