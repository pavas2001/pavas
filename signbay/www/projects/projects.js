/* SIGNBAY projects shown on the app's home screen.
 *
 * To add a future project:
 *   npm run add-project -- path/to/page.html "Project name" "One-line description" "🔧"
 * or by hand:
 *   1. Put the page in www/projects/ (one self-contained .html file works best, so it runs offline).
 *   2. Add <script src="../signbay-native.js"></script> inside its <head> (PDF/file saving and the Home button).
 *   3. Add an entry below. "status": "soon" shows a greyed-out "Coming soon" card.
 */
window.SIGNBAY_PROJECTS = [
  {
    "id": "quotation",
    "name": "Quotation Maker",
    "description": "Make SIGNBAY quotations with cover, estimate, mockups and thank-you pages. Save as PDF and send on WhatsApp.",
    "icon": "🧾",
    "file": "quotation.html",
    "status": "ready"
  },
  {
    "id": "letter-calculator",
    "name": "Letter Calculator",
    "description": "Price sign letters by height and type: acrylic LED, SS, ACP and more. Add frame, SMPS and fitting, then send it to a quotation.",
    "icon": "🔠",
    "file": "letter-calculator.html",
    "status": "ready"
  },
  {
    "id": "cdr-viewer",
    "name": "CDR Viewer",
    "description": "Open CorelDRAW (.cdr) files: see the pages, version and fonts, and add the drawing to a quotation as a mockup.",
    "icon": "🎨",
    "file": "cdr-viewer.html",
    "status": "ready"
  },
  {
    "id": "invoice-maker",
    "name": "Invoice Maker",
    "description": "Make SIGNBAY invoices and estimates: sq ft, running ft or per set pricing, GST or GST not included. Save as PDF and send on WhatsApp.",
    "icon": "🧮",
    "file": "invoice-maker.html",
    "status": "ready"
  }
];
