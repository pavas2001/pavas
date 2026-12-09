# Signage Work Manager

Software to run a signage business: every job from first enquiry to installation and final payment, in one place.

It comes in two editions with the same screens and features:

| Edition | Folder | Runs on |
| --- | --- | --- |
| **Web hosting (PHP)** | `web/`, ready-made as **`signage-web.zip`** | Any normal web hosting: Hostinger, cPanel, GoDaddy, Bluehost and others. Upload the files and it works. |
| Node.js server | `server/`, `public/` | Your own PC or server, Docker, Railway |

## Put it on your web hosting (PHP edition)

**You need:** hosting with **PHP 7.4 or newer (8.2+ recommended)** and the **SQLite** extension (`pdo_sqlite`). Nearly every host has this switched on. There's no MySQL database to create.

1. Download **`signage-web.zip`**.
2. In your hosting control panel, open **File Manager** and go to `public_html`. To put it on a subdomain such as `work.yourdomain.com`, or in a folder such as `yourdomain.com/work`, open that folder instead.
3. **Upload** `signage-web.zip`, then right-click it and choose **Extract**. You should see these 9 files directly in the folder: `index.html`, `app.js`, `style.css`, `xlsx.full.min.js`, `xlsx.LICENSE.txt`, `api.php`, `api-core.php`, `check.php` and `.htaccess`. There are no subfolders. If extracting doesn't work, unzip on your computer and upload the 9 files.
4. The app creates its private **`data`** folder itself on first use. If it reports that it can't, create a folder named `data` next to `index.html` and set its permissions to **755** (or **775**).
5. Open your website address. The first time, it asks for your **business name, admin username and password**. After that, it's ready to use.
6. Add your staff under **Settings › Staff & logins**. They sign in from any phone or computer.

**Keep it safe:**
- Turn on the free **SSL certificate** (https) in your hosting panel. The included `.htaccess` then redirects visitors to https.
- Your data lives in `data/` in a randomly named `.sqlite` file. The `.htaccess` files block it from being downloaded.
- **Back up** by downloading the `data` folder from File Manager now and then, or by using **Excel import / export › Download Excel**.

**Updating to a newer version:** upload the new zip and extract it over the old files. Keep your `data` folder, which the zip never contains, so your records stay.

**If something goes wrong:** open **`yoursite/check.php`**. It checks the PHP version, SQLite, folder permissions and app files, and says exactly what to change. You can delete it once everything is green.

On **Hostinger**, the settings are in hPanel › Websites › Dashboard › Advanced › **PHP Configuration**:
- **PHP version:** choose 8.2 or newer.
- **PHP extensions:** tick `pdo_sqlite` and `sqlite3`.

Common messages:
- *"Server error 500"* or a blank page: in the hosting panel's PHP settings, choose **PHP 8.x** and enable the **pdo_sqlite** / **sqlite3** extensions.
- *"The data folder is not writable"*: set the `data` folder's permissions to 755 or 775.
- *A page shows a list of files instead of the app:* `index.html` is in a subfolder. Move the files up one level.

To build the zip yourself after changing files in `web/`, run `sh scripts/build-web.sh`.

**Updating from an older zip** that had `app/` and `data/` folders: extract the new zip over it. Keep `data/`, which holds your records. The old `app/` folder is no longer used and can be deleted.

It runs on Node.js (22.13 or newer) with its built-in SQLite database. There is no separate database server to install.

```bash
cd signage
npm install
npm run seed      # optional: demo clients, jobs, rate card and staff
npm start         # http://localhost:3100
```

On first start the server creates the user **admin** and prints its password (or set it with `ADMIN_PASSWORD=...`). The demo staff logins are `manager`, `biju` and `sanjay`, all with password `signage123`.

## What it does

| Screen | What it's for |
| --- | --- |
| **Dashboard** | Open jobs, enquiries and quotes, money to collect, collections and expenses this month, today's tasks, overdue jobs, jobs due this week, biggest balances. |
| **Jobs** | Search by job no., client, phone, work or site. Filter by stage, staff member, overdue, or balance due. |
| **Job page** | Client with call and WhatsApp links, a one-click stage bar, items with measurements, payments, schedule, job expenses with profit, and an activity log with notes. You can also duplicate or delete a job. |
| **Work board** | Kanban view of every open job by stage. Drag a card to move it to another stage. |
| **Schedule** | Site visits, measurement, design, printing, fabrication, installation and delivery tasks by date and by person. Tick tasks off as they're done. |
| **Clients** | Each client's jobs, total billed and balance. |
| **Payments / Expenses** | Lists for any date range, with totals by payment mode and by expense category. Expenses can belong to a job or be general shop costs. |
| **Rate card** | Your standard prices (per sq.ft, per running ft, per piece, or lump sum). Pick from it when adding items to a job. |
| **Reports** | Jobs booked and completed, sq.ft produced, collections against expenses month by month, work by sign type, and outstanding balance by client. |
| **Print** | Quotation, GST invoice (CGST/SGST split), work order for the workshop (no prices) and payment receipt. Use the browser's *Save as PDF* to send them. |
| **Excel import / export** | Export everything to one .xlsx file. Import your existing register in any column layout (see below). |
| **Settings** | Business details, GST %, job number prefix, bank/UPI details, quotation terms, your sign types, staff logins and roles. |

**Job stages:** Enquiry → Site visit → Quoted → Approved → Design → Production → Installation → Completed. A job can also be On hold or Cancelled.

**Measurements:** enter width × height in ft, in, cm, mm or m. Sq.ft is worked out for you. Amount = sq.ft × qty × rate, or running ft × qty × rate, or qty × rate per piece, or a lump sum. Totals apply the discount and then GST.

**Roles:**
- **Admin** can do everything.
- **Manager** can do everything except change settings and logins.
- **Staff** work with jobs, clients, the schedule and expenses. They can't see reports or the payments list, and can't delete records.

## Importing your Excel register

The PHP edition also reads old **.xls** and **.ods** files directly.


1. Save the workbook as **.xlsx** or **.csv**. From OneDrive or Excel online, use *File › Save a copy / Download*. For an old .xls file, use *Save As .xlsx*.
2. Go to **Excel import / export**, choose the file, and pick the sheet.
3. The app matches your headings automatically. For example, *Party Name / Customer* becomes the client, *Mobile* the phone, *Particulars / Work* the description, *Size* (such as `10x4`, `120*48 in`) the size, and *Adv / Advance* the amount paid. Check and correct each match.
4. Choose a default stage, GST % and size unit for rows that leave them blank, then press **Import**.

Rows that share a job number become one job with several items. Advance or paid amounts become payments. If the sheet only has a balance column, the amount paid is worked out as amount minus balance. Rows whose job number already exists are skipped, so importing the same file again is safe.

## Running the Node.js edition for the whole team

- **Docker / Railway:** build `signage/Dockerfile` and mount a persistent volume at `/data`, which holds the database.
- **Settings:** `PORT` (default 3100), `SIGNAGE_DB` (database file path), `ADMIN_PASSWORD`, and `TRUST_PROXY=1` when running behind a proxy.
- **Backups:** copy the database file, or use **Download Excel** regularly.

## Tests

```bash
npm test     # Node edition, plus the PHP edition when php is installed
```
