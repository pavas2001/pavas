# CDR Studio

View and convert CorelDRAW `.cdr` files without CorelDRAW.

- **View:** open several files at once, zoom and pan, flip through pages, crop to the artwork, and switch between checkerboard, white and dark backgrounds.
- **Inspect:** see the CorelDRAW version that saved the file, the title, author, dates, the fonts it uses, and the preview images stored inside it.
- **Convert:** SVG, PDF (all pages), PNG, JPG, WebP, TIFF, GIF, BMP, EPS, EMF, WMF and ODG (editable in LibreOffice Draw). You can export a single page as SVG or as PNG at 1×–8× scale.
- **Batch:** convert whole folders from the command line.
- **Private:** everything runs on your computer. Files are never uploaded anywhere.

It also handles two other things people find in `.cdr` files:

- **Files that aren't really CorelDRAW.** Many `.cdr` files online are SVG, PDF or PNG files with the wrong extension. CDR Studio detects the real format and opens them anyway.
- **Call Detail Records.** Phone systems such as Asterisk also write call logs as `.cdr`. These open as a searchable table and export to CSV, TSV, JSON or Excel (`.xlsx`).

## Supported files

| File | Versions | Notes |
| --- | --- | --- |
| `.cdr` drawings | CorelDRAW 7 to 2025 | Files from versions 3–6 open with limited support. |
| `.cdt` templates, `.cmx` exchange files | All | |
| `.cdr` call logs | Asterisk `Master.csv` layout, or any CSV/TSV/semicolon file with a header row | |

Drawings are rendered by [libcdr](https://wiki.documentfoundation.org/DLP/Libraries/libcdr), through LibreOffice. This is the same import that LibreOffice Draw and Inkscape use. A few effects (some lenses, mesh fills, certain blends) can look different from CorelDRAW. Text uses the fonts installed on your computer; the Details panel lists the fonts the drawing needs.

## Install

1. Install **Node.js 22 or newer**: <https://nodejs.org/>
2. Install **LibreOffice** (free): <https://www.libreoffice.org/download/>
   - Windows and macOS: use the normal installer. CDR Studio finds it in the default location.
   - Linux: `sudo apt install libreoffice-draw` (or your distribution's package).
   - If it is installed somewhere unusual, set `CDR_STUDIO_SOFFICE` to the full path of `soffice`.
3. Check the setup:

   ```bash
   node cdr-studio/bin/cdr-studio.js doctor
   ```

There are no npm packages to install.

Without LibreOffice you still get the file details and the preview images saved inside the file, but not the full drawing or conversions.

## Use the viewer

```bash
cd cdr-studio
npm start
```

Your browser opens at <http://127.0.0.1:5178>. Drag `.cdr` files onto the window, or click **Open files…**.

On Windows you can double-click **`CDR Studio.cmd`** instead.

| Action | How |
| --- | --- |
| Zoom | Mouse wheel, `+` / `-`, or the toolbar buttons |
| Fit to window / actual size | `0` / `1`, or double-click the drawing to fit |
| Pan | Drag the drawing |
| Change page | `←` `→` or `PageUp` `PageDown` |
| Convert the whole file | Choose a format under **Convert**, then **Download** |
| Export just this page | **Convert › This page only › SVG / PNG** |

Options: `--port 8080`, `--host 0.0.0.0` (to reach it from other devices on your network), `--no-open` (don't open a browser).

## Use the command line

```bash
# Details of one or more files (add --json for machine-readable output)
node bin/cdr-studio.js info logo.cdr

# Convert to PDF next to the original
node bin/cdr-studio.js convert logo.cdr --to pdf

# Several formats, into another folder
node bin/cdr-studio.js convert logo.cdr --to svg,pdf,png --out exports

# PNG 2000 pixels wide (height follows the page proportions)
node bin/cdr-studio.js convert logo.cdr --to png --width 2000

# Convert every .cdr in a folder (and its subfolders)
node bin/cdr-studio.js convert ./designs --to pdf --out ./pdf

# Save the preview images stored inside the file (no LibreOffice needed)
node bin/cdr-studio.js preview logo.cdr

# Call logs to Excel
node bin/cdr-studio.js convert Master.cdr --to xlsx
```

After `npm link` (or `npm install -g .`) inside `cdr-studio`, you can run `cdr-studio` instead of `node bin/cdr-studio.js`.

SVG, PDF and ODG keep every page. Image formats (PNG, JPG, …) and EPS/EMF/WMF contain the first page; to export other pages as images, use **This page only** in the viewer.

## How it works

| Part | File |
| --- | --- |
| Reads the file: real format, version, metadata, embedded previews (ZIP container for X4 and later, RIFF for older files) | `src/cdr.js`, `src/zip.js` |
| Call Detail Record parsing and CSV/JSON/XLSX export | `src/records.js` |
| Rendering and conversion with LibreOffice in headless mode | `src/convert.js` |
| Local web server and API | `src/server.js` |
| Viewer | `public/` |
| Command line | `bin/cdr-studio.js` |

The server only listens on `127.0.0.1` unless you pass `--host`. Opened files are kept in a temporary folder and deleted when you close them or stop the server. Uploads are limited to 500 MB (`CDR_STUDIO_MAX_MB` changes this).

## Tests

```bash
npm test
```

The conversion test runs only when LibreOffice is installed.
