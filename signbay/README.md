# SIGNBAY app (Android)

One app for SIGNBAY's tools. The home screen lists the **projects**; tap one to open it.
Everything is inside the app, so it works **offline**, and your work is saved on the phone.

| Project | What it does |
| --- | --- |
| 🧾 Quotation Maker | Cover, introduction, estimate, mockup and thank-you pages. **Save as PDF** saves it to *Documents/SIGNBAY* and opens Android's share sheet (WhatsApp, Gmail, Drive…). **🧮 Convert to invoice** opens the Invoice Maker with this quotation made into a new invoice. |
| 🔠 Letter Calculator | Prices sign letters: letters × height (inch) × rate per inch for each letter type, plus metal frame (sq.ft), SMPS, fitting, transport, discount and GST. Shows a preview of the sign. **Add to quotation** puts every line into a new or existing quotation in the Quotation Maker. **Copy** gives a text summary for WhatsApp. The rates under *Letter rates* are examples: set your own once and they stay on the phone. Source: `projects-src/letter-calculator.html`. |
| 🎨 CDR Viewer | Opens CorelDRAW `.cdr` files on the phone, offline. Shows the drawing (the preview CorelDRAW saves inside the file), each page, the CorelDRAW version, designer, dates and the **fonts used**. **Add to quotation as mockup** puts the drawing on the Mockup page of a new or existing quotation. **Save image (PNG)** and **Copy details** for WhatsApp. Also recognises `.cdr` files that are really PDF, SVG or images (**Save as PDF/SVG…** gives them the right name) and phone-system call logs (table + **Save as Excel / CSV**). The preview is usually small (about 256–500 px), so for full detail open the file in CorelDRAW or in [CDR Studio](../cdr-studio/README.md) on a computer. Source: `projects-src/cdr-viewer.html`. |
| 🧮 Invoice Maker | Tax invoices, estimates and proforma invoices in the SIGNBAY look. Price each line per piece/set, per sq ft (width × height) or per running ft. **With GST** (CGST + SGST in Kerala, IGST for other states, HSN-wise) or **GST not included**. Advance, discount, round-off, amount in words, warranty and terms. **🧾 From quotation** lists the quotations saved in the Quotation Maker and turns the one you pick into a new invoice (client, items, rates, discount, GST and the orange note; the quotation number is shown on the invoice). The quotation is not changed, and the list marks quotations that are already invoiced. Invoice numbers go up by themselves (SB/26-27/001). **Save as PDF** saves a one-page A4 PDF to *Documents/SIGNBAY* and opens the share sheet. Works offline. Past invoices stay on the phone under 📂 Saved. Source: `projects-src/invoice-maker.html`. Update it with `npm run add-project -- projects-src/invoice-maker.html "Invoice Maker" "…" "🧮"`. |

Android's back button goes back to the project list. The ⌂ **Home** button in each project does the same.

## Get the app (no Android Studio needed)

1. Push any change under `signbay/`, or go to **Actions › SIGNBAY Android app › Run workflow** on GitHub.
2. When it finishes, open the run and download **signbay-android**. It contains `SIGNBAY.apk`.
3. Copy `SIGNBAY.apk` to the phone and open it (allow "Install unknown apps" for your file manager or browser once).

For Google Play, add the four `SIGNBAY_KEY…` signing secrets listed at the top of
[`.github/workflows/signbay-android.yml`](../.github/workflows/signbay-android.yml); the run then also gives a signed `SIGNBAY.aab`.
Keep the same key forever: Play only accepts updates signed with it.

## Add a future project

A project is one web page (a single self-contained `.html` file works best, so it runs offline).

```bash
cd signbay
npm install
npm run add-project -- ~/Downloads/rate-card.html "Rate Card" "Board and letter rates per sq. ft." "📐"
```

This copies the page into `www/projects/`, connects it to the app (PDF/file saving, Home button) and lists it on
the home screen. Run the same command again to update a project. Commit and push, and GitHub builds the new APK.

To show a project before it is ready, add an entry with `"status": "soon"` in `www/projects/projects.js`;
it appears greyed out as *Coming soon*.

### Updating the Quotation Maker

The Quotation Maker is the same page as the *Signbay Quotation* web page. After changing that page, save it as
an `.html` file and run:

```bash
npm run add-project -- ~/Downloads/quotation.html "Quotation Maker" "Make SIGNBAY quotations with cover, estimate, mockups and thank-you pages. Save as PDF and send on WhatsApp." "🧾"
```

Quotations already saved on phones are kept. The app's copy (`www/projects/quotation.html`) has a **🧮 Convert to invoice** button that the web page does not: add it again after updating (button `#btnInvoice`, which opens `invoice-maker.html?fromQuote=<quotation id>`).

## Notes

- Quotations are stored on each phone. Use **Settings › Backup** in the Quotation Maker to move them to another phone.
- Printing is not available inside an Android app: use **Save as PDF**, then print the PDF.
- On a computer, Android Studio: `npm install && npm run android`.
