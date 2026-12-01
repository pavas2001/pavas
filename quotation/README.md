# Signbay Quotation Maker

Makes Signbay proposals in the same 5-page design: Cover, Introduction, Estimate, Mockup and Thank-you. You can change every word, item, price and image, and save the result as a PDF.

## How to open it

**Easiest:** open `signbay-quotation.html` in Chrome or Edge. It is one single web page with everything inside (fonts, backgrounds, logo), so you can copy it to any computer, pen drive or website. It works offline.

You can also open `index.html` instead, but then you have to keep the whole `quotation` folder together. After changing `app.js`, `styles.css` or the images, run `python3 build-single.py` to rebuild `signbay-quotation.html`.

On claude.ai, the same page saves quotations to your account and has a **⬇ Download PDF** button instead of the print dialog.

## Making a quotation

1. Click **＋ New**. It gets the next quotation number and today's date by itself. (**⧉ Duplicate** also gets a new number.)
   - A number is never given out twice, even after a quotation is deleted. If you type a number that is already used, the app warns you. **↻ Give next number** gives the open quotation a fresh number.
   - Under **Settings ▸ Quotation numbers** you can add a prefix (for example `SB-`) and choose the next number.
2. Type the client name. It fills in the cover and the introduction.
3. In **Items & prices**, add each item: name, small note, second line, qty, unit, and rate. The amount is qty × rate unless you type your own. The sub total and total add up by themselves.
   - **GST**: choose "Not included" (shows "GST Not Included") or "Add GST to total" (adds a GST row at the % you set).
   - **Discount**: an amount taken off the sub total.
4. **Mockup page ▸ Add images**: upload your mockups and drawings. If they don't fit on one page, the rest go on another mockup page.
5. Click **⬇ Save as PDF**. It downloads `PROPOSAL to <CLIENT> <No>.pdf` straight away, even offline.
   - **🖨 Print** opens the normal print dialog. If you choose "Save as PDF" there instead (with *Margins: None* and *Background graphics* on), the PDF keeps real, selectable text.

## Editing anything

- **Click any text on the page preview** to edit it right there (headings, labels, item names, terms, warranty, contact details…). Clicking also shows that field in the left panel.
- Everything is also in the left panel, grouped by page. Lists (projects, warranty, terms) have ▲ ▼ to reorder and ✕ to remove.
- In the introduction and "About us" text, `{client}` puts in the client name and `**text**` makes text bold.
- Turn whole pages on or off under **Quotation details**.
- If there are too many items for one Estimate page, the table carries on to the next page by itself.

## Saving and backup

- Your work saves by itself in this browser. **📂 Quotations** lists every saved quotation, with search, open and delete.
- **⧉ Duplicate** copies the open quotation under a new number. It's a quick way to start from an old one.
- **Settings ▸ Save wording as default** makes the current wording (terms, warranty, about us, contact…) the starting point for every new quotation.
- **Settings ▸ Backup all quotations** downloads one file with everything. **Import / restore** loads it on another computer or browser. Make backups now and then, because clearing the browser's data deletes saved quotations.

## Design files

The page backgrounds and logo are in `assets/` (`bg1.jpg` … `bg5.jpg`, `logo.png`). They come from the original CorelDRAW proposal. To change the artwork, replace these images with new ones of the same size (A4, 1240 × 1753 px). The Barlow font is bundled in `assets/fonts` under the SIL Open Font License.
