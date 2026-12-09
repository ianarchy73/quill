# Quill

A desktop writing studio for documents and books. It runs on macOS, and also builds for Windows and Linux.

## Install (Mac with Apple Silicon)

1. Unzip `Quill-mac-AppleSilicon.zip` and drag **Quill.app** into **Applications**.
2. Quill isn't signed with a paid Apple developer certificate, so macOS needs one approval. Open **Terminal** and paste this line:

   ```
   codesign --force --deep --sign - /Applications/Quill.app && xattr -dr com.apple.quarantine /Applications/Quill.app
   ```

   This signs the app on your own Mac using Apple's built-in `codesign` tool, then clears the "downloaded from the internet" flag. You only do this once.
3. Open Quill from Applications or Launchpad.

Your documents are saved in `~/Library/Application Support/Quill/Library`. To open that folder, choose **Quill → Show library in Finder**.

## Run from source

Requires Node.js 20 or newer.

```
npm install
npm start          # run the app
npm test           # end-to-end tests (needs a display; on Linux use xvfb-run)
node build/package.js darwin arm64   # build Quill.app (use x64 for Intel Macs)
```

The editor bundle in `app/vendor/tiptap.js` is pre-built. To rebuild it, run:
`npx esbuild build/tiptap-entry.js --bundle --format=iife --global-name=TT --minify --outfile=app/vendor/tiptap.js`

## Stack

- **Electron**: desktop shell, native menus, file dialogs, macOS spellcheck, PDF printing engine
- **TipTap / ProseMirror**: rich-text editor, with custom extensions for paragraph spacing, indents, page and section breaks, find and replace, and on-screen pagination
- **mammoth** and **JSZip**: DOCX import, plus extra passes for alignment, indents, fonts, sizes, page size, margins, headers, footers and page breaks
- **docx**: DOCX export
- **Chromium printToPDF**: PDF export with real line-by-line page flow, header and footer templates, and PDF bookmarks
- **pdf.js**: PDF viewing, text selection and text extraction
- **pdf-lib**: draws your annotations onto exported PDFs
- Custom RTF reader and writer, plus TXT and Markdown import
- UI follows the Presilda design system: Apple-style tokens, squircle corners, spring motion, light and dark modes

## What's fully implemented

- **Editor**: fonts, sizes, colours, highlight, bold, italic, underline, strikethrough, headings 1–4, quotations, bulleted and numbered lists (nested), alignment, line spacing, space before and after, left and first-line indents, tables (add or remove rows and columns, merge cells, header row), images (insert, paste, drag in, resize S/M/L/Full), links, dividers, page breaks, section breaks, undo and redo, find and replace (match case, replace all with undo), and macOS spellcheck with suggestions on right-click.
- **Pages**: paper sizes (Letter, A4, A5, 6×9, Legal, or custom from imports), margins, default font, size, spacing and indent, header and footer text, and page numbers in three styles and three positions.
- **Statistics**: word, character and paragraph counts, reading time, page count, a live count of selected words, and a heading outline you can click to jump.
- **Saving**: autosave about a second after you stop typing. A crash-recovery journal restores unsaved work, with an option to go back to the last saved version. Pending changes are saved before the app quits.
- **Books**: chapters and parts, drag-and-drop reordering, per-chapter and total word counts, a manuscript goal, a daily goal, a 14-day writing chart with streaks, focus mode (full screen), and export of the whole book as one document, with an optional title page and each chapter starting on a new page.
- **Library**: recent work, books, documents, imports, search inside text, folders (drag a card onto a folder), rename, duplicate, delete with undo, Recently deleted (kept 30 days), autosave status, and last-edited times.
- **Import**: DOCX, RTF, TXT, Markdown and PDF, via the Open dialog, by dragging files onto the window, or with "Open With → Quill" in Finder.
- **Export**: DOCX, PDF, RTF and TXT. You pick the file name and location.

## Known limitations

- **PDF editing.** PDFs open in a viewer where you can read, select and copy text, and add notes and highlights. Exporting draws your annotations onto a copy of the original pages. PDF text can't be rewritten in place. **Convert to editable** pulls the text into a normal Quill document and guesses headings and paragraphs, but the original layout (columns, positioning, images) doesn't come across. Scanned PDFs have no text, so there's nothing to convert.
- **DOCX import.** Imports keep headings, bold, italic, underline, strikethrough, fonts, sizes, alignment, indents, lists, tables, images, page breaks, page size, margins, header and footer text, and page numbers. Text colours, text boxes, footnote positions, columns, comments and tracked changes are not imported.
- **Pages on screen.** On-screen page breaks are an approximation: a paragraph moves whole to the next page rather than splitting partway. PDF export lays text out line by line, so its page count can differ slightly.
- **Section breaks.** These start a new page and a new Word section. All sections share the same header, footer and page numbering.
- **Old `.doc` files.** These aren't supported. Save them as `.docx` first.
- **Notes in exported PDFs.** These use a standard PDF font, so characters outside Western European alphabets are replaced with `?`.
