# Shine Sign Makers Quotation Maker

Makes Shine Sign Makers quotations in the Shine green theme. Each quotation has a Cover, an Introduction, an Estimate, a Mockup page and a Thank-you page. You can change every word, item, price and image, and save the result as a PDF.

It works the same way as the Signbay Quotation Maker in `../quotation`, but its design and storage are separate. Shine quotations and their numbers never mix with Signbay ones.

## How to open it

Open `shine-quotation.html` in Chrome or Edge. It is one web page with the fonts, logo and PDF maker inside, so it works offline and you can copy it anywhere.

`index.html` also works, as long as the whole `shine` folder stays together. If you change `app.js`, `styles.css` or the images, run `python3 build-single.py` to rebuild `shine-quotation.html`.

## Before the first quotation

1. Open **Thank-you page** and fill in your **phone, email and address**.
2. Open **Introduction page** and check the "About us" text and the two figures. They are `1970` and `{years}+`, and `{years}` counts the years since 1970 by itself.
3. Open **Settings** and choose **Save wording as default**. Every new quotation then starts with this wording.
4. Optionally, under **Settings ▸ Quotation numbers**, set a prefix and the next number. By default numbering starts at 1001.

## Making a quotation

1. Click **＋ New**. It gets the next quotation number and today's date.
2. Type the client name. It appears on the cover and in the introduction.
3. Add the items and prices. The total adds itself up, with GST and discount if you set them.
4. Upload mockup images on the **Mockup page**.
5. Click **⬇ Save as PDF** to download `PROPOSAL to <CLIENT> <No>.pdf`, or click **🖨 Print**.

You can click any text on the preview to edit it there. In the introduction and "About us" text, `{client}` puts in the client name and `**text**` makes text bold.

## Design

- The colours come from the logo: dark green `#123b3d`, mid greens `#1d5552` and `#2f6f66`, and a mint accent `#9fd3c3`.
- The pages are drawn in HTML and CSS, so they need no background images.
- `assets/logo-badge.png` is the full green round logo. `logo-white.png` and `logo-green.png` are the same artwork in one colour, for placing on green or white pages.
- The fonts are Montserrat for text and Kaushan Script for the script headings. They are bundled in `assets/fonts` under the SIL Open Font License.

## Android app

The same quotation maker is also an Android app, in `../shine-app`. Download it from https://github.com/pavas2001/pavas/releases/download/shine-latest/Shine-Quotation.apk
