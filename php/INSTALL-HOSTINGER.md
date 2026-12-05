# PIXBN Café ERP on Hostinger

PIXBN is a normal PHP + MySQL website. On Hostinger, every café runs its own copy with its own database. Use **Premium or Business web hosting** (or higher); it includes free SSL, MySQL and PHP 8.

You need:
- **pixberry-hostinger.zip** (this package)
- **license_key.php** from your License Manager (your own file; never shared)
- 15 minutes

---

## 1. Connect your domain to Hostinger

**Domain bought at GoDaddy, hosting at Hostinger:**
1. In Hostinger **hPanel → Websites → Add website**, choose *"I already have a domain"* and enter `pixberry.in`. Hostinger shows two **nameservers** (like `ns1.dns-parking.com` and `ns2.dns-parking.com`).
2. In **GoDaddy → My Products → Domains → pixberry.in → DNS → Nameservers → Change → "I'll use my own nameservers"**, paste both and **Save**.
3. Wait until hPanel shows the domain as connected (usually 1–2 hours, at most 24).

*(Domain bought at Hostinger: it is connected already.)*

**For a café on a subdomain** (e.g. `budcafe.pixberry.in`): hPanel → Websites → Manage (pixberry.in) → **Domains → Subdomains** → create `budcafe`. It gets its own folder, `public_html/budcafe`. Do steps 2–6 for that folder.

## 2. Turn on SSL (https)

hPanel → Websites → Manage → **Security → SSL**. Install the free SSL for the domain (or subdomain) if it isn't already, and switch on **Force HTTPS**.
PIXBN needs https for guest location, printers and the offline backup. Its `.htaccess` also sends every visitor to https.
> If the site shows a security warning right after setup, the SSL is still being issued: wait 15–30 minutes.

## 3. PHP version

hPanel → Websites → Manage → **Advanced → PHP Configuration** → choose **PHP 8.2** (8.1–8.3 all work) → **Update**.
Under **PHP Extensions**, make sure **pdo_mysql, openssl, mbstring, gd** are ticked (they are by default).

## 4. Create the database

hPanel → Websites → Manage → **Databases → Management** (MySQL Databases):
1. **Database name:** e.g. `pixberry` → Hostinger makes it `u123456789_pixberry`.
2. **Username:** e.g. `pixberry` → becomes `u123456789_pixberry`.
3. **Password:** make a strong one. Write down all three.
4. **Create**. The MySQL host is **localhost**.

One database per café.

## 5. Upload PIXBN

All PIXBN files sit together in **one folder**: there are no sub-folders to get wrong.

1. hPanel → Websites → Manage → **Files → File Manager**. Open the website's folder: **public_html** for `pixberry.in`, or the subdomain's folder (for example `public_html/laberry` or `domains/pixberry.in/public_html/laberry`).
2. Delete everything already in that folder (Hostinger's `default.php`, old files).
3. **Upload** `pixberry-hostinger.zip` → right-click it → **Extract** → into **this same folder**. Then delete the zip.
   *(Or unzip on your computer, select **all** the files together and upload them.)*
4. Check the folder now holds files like `admin.php`, `admin.js`, `admin.css`, `api.php`, `install.php`, `menu.php`, `sw.js` side by side.
5. Upload **license_key.php** into the same folder.

If a file is missing, PIXBN shows a page listing exactly which one, instead of a blank screen.

## 6. Run the installer

1. Open **https://pixberry.in/install.php** (or your subdomain).
2. Enter: MySQL host **localhost**, database name, username and password from step 4.
3. Enter the café name, number of tables, the **admin** login for the café, and (for you, the software provider) a **developer** login.
4. **Install** → open `admin.php` and sign in.
5. In File Manager, **delete `install.php`**.

## 7. Set up the café

1. **Subscription:** paste a licence key made for this exact address (`pixberry.in` or `budcafe.pixberry.in`) in your License Manager.
2. **Setup:** stand inside the café → **Use my current location** → set the radius. Add UPI ID, GSTIN, address.
3. **Menu:** add dishes, or **Import data** from Petpooja / RenovaERP / Excel.
4. **QR codes:** add floors and tables → **Print all QR codes**.
5. **Printer setup** on each counter / kitchen device.
6. **Developer login → Customize:** set the developer passcode and your WhatsApp number.

---

## Moving from InfinityFree (keep your menu, bills and customers)

1. **InfinityFree** → Control Panel → **phpMyAdmin** → select your database → **Export** → **Go**. A `.sql` file downloads.
2. **Hostinger:** do steps 1–5 above, but **don't run the installer**.
3. hPanel → **Databases → phpMyAdmin** → open the new database → **Import** → choose the `.sql` file → **Go**.
4. In File Manager (public_html) create a file **config.php** with your new database details:

```php
<?php
const PB_DB_HOST = 'localhost';
const PB_DB_NAME = 'u123456789_pixberry';
const PB_DB_USER = 'u123456789_pixberry';
const PB_DB_PASS = 'your-database-password';
const PB_TZ = 'Asia/Kolkata';
```

5. Delete `install.php`, open `https://your-domain/admin.php` and sign in with your old logins. Everything is there.
6. **Licence:** activate a key made for the new address. **QR codes:** print them again: the old ones point to the InfinityFree address. **Table-cube hub / print bridge:** enter the new website address.

---

## Updating to a newer PIXBN version

File Manager → public_html → **Upload** the new zip → **Extract** → overwrite when asked → delete the zip and `install.php`.
Your `config.php`, `license_key.php`, database, photos and settings are kept. The database upgrades itself when you next open PIXBN.

**Don't delete the old files first.** Extracting over them is enough. Since 4.5.0 PIXBN keeps a safe copy of `config.php` and `license_key.php`
one folder up (outside the website files), so even if they get deleted, they come back by themselves. If the setup page still appears,
enter only the 4 MySQL details and press Install: your café, logins and bills are kept. Dish photos live in the `uploads` folder: don't delete it.

### New in 3.7.1
- **An activated licence stays activated after updates.** PIXBN remembers the licence-checking key in the database the first time a licence is activated, so a missing or replaced `license_key.php` can no longer send the café back to the trial. Fake keys are still refused.
- If a saved licence key can't be checked, the banner now says why instead of just showing "Free trial".

### New in 3.6
- **Real apps:** **PIXBN.exe** for Windows 10/11 and **PIXBN.apk** for Android, under Setup → **Download app**.
  - Both open the café's PIXBN full screen with their own icon. There's no browser, no address bar, and the address is never shown or typed.
  - The Windows download already has the café set inside it.
  - On Android, scan code ① to download, then code ② to connect the app to the café.
- The website zip now includes `PIXBN.exe` and `PIXBN.apk`. Upload the whole zip so the Download app page can offer them.

### New in 3.5
- **GST your way:**
  - **No GST:** Setup → Billing → untick **Charge GST on bills** for shops that aren't GST-registered. Bills then print with no GST lines and no GSTIN.
  - **Different rates:** Menu → Edit dish → **GST for this dish** (for example 18% for packaged drinks). Bills show CGST and SGST for each rate.
  - **One bill:** in POS, **GST for this bill** sets No GST, 5%, 12%, 18% or 28% for that bill only.
- **Download app** (Setup → Download app):
  - **Windows:** a one-click installer that adds a PIXBN desktop and Start-menu icon, opening in its own window.
  - **Android:** scan the code and tap **Install** in Chrome to get a real app.
  - The app opens straight into the café's own PIXBN without an address bar, and the address isn't printed anywhere.
- **Pop-ups close** when you move to another screen.

### New in 3.4
- **Split per person:** in **Settle → Split per person**, choose how many people.
  - **Split equally**, or **By what each ate**: tap 1, 2, 3 … next to each item.
  - Each person gets their share, which can include part of the discount and GST, and pays by their own method (Cash, UPI with their own QR, or Card). You can type each person's name.
  - Print each person's bill. The full bill shows who paid what.
- **Same guests or new guests?** When a table already has a bill and another QR order arrives, Table orders shows whether it came from the **same phone**, so it's likely the same guests, or a **different phone**, so the waiter should check at the table.
  - The waiter picks **Add to Bill #…** or **New guests: separate bill**. A table can now hold several bills (Group 1, Group 2…).
  - In POS, choose the bill for the table or start a separate one.
  - The table shows "needs cleaning" only after every group has paid.
- **Loud alert sounds:**
  - **Waiter devices** ring like a phone (with vibration) for every new QR order, repeating every 15 seconds until it's confirmed.
  - **Kitchen screens** play a ding-dong bell for every new KOT, repeating every 20 seconds until someone presses Start.
  - On/off, repeat and volume can be set on each device, with a **Test** button.
  - Tap the screen once after opening PIXBN; browsers only allow sound after a tap.

### New in 3.3
- **One folder, no sub-folders:** every PIXBN file now sits next to `admin.php`. Before, if the `assets` folder didn't upload, the screen stayed blank.
- **Missing-file check:** if a file is missing, the back office, guest menu and installer show a page listing exactly which one.
- **Updating from 3.2 or older:** extract the new zip over the old files. The old `assets` folder is no longer used, so you can delete it.

### New in 3.1
- **Remove staff:** Setup → Staff logins has a **Remove** button. That person is signed out at once and their past bills are kept. You can't remove your own login or the last admin.
- **Wi-Fi printers:** Printer setup → **Wi-Fi printer**; enter the printer's address, for example `192.168.1.50:9100`. Tickets are queued, and a print agent in the café sends them to the printer. The agent is either:
  - the **PIXBN hub** (update it with the new hub program), or
  - the **Windows print bridge**: download the two files from Printer setup and double-click the `.bat`.

  Both need normal paid hosting. Tickets nobody prints within 10 minutes are dropped.
- **Today's backup:** each device keeps a copy of today's orders: tables, customers, dishes, totals and paid / not paid. If the server or internet goes down, PIXBN opens **Today's backup** instead of an error, and you can print bills from it. The copy clears itself the next day. Your full history stays safe on the server for reports and GST.
- New files: `offline.html`, `sw.js`, `offline.js`, the print bridge files.

### New in 3.0: Printer setup
- **Printer setup** (left menu) is saved on each computer or tablet, so every counter and the kitchen can use its own printer.
- **Bill printer and KOT printer** are set separately, each in one of three ways:
  - **Browser print:** the normal print dialog; works with any printer.
  - **USB direct:** thermal ESC/POS printers print instantly with no dialog. Needs Chrome or Edge; works on Android tablets with a USB-OTG cable.
  - **USB serial (COM):** for printers that show up as a COM port.
- **Printer options:** 58 or 80 mm paper, copies, paper cut, opening the cash drawer for paid bills, a UPI QR on unpaid bills, and big KOT item text.
- **Automatic printing:** a KOT when items are sent from POS, a KOT when a QR order is confirmed, every new KOT on the kitchen computer (each printed once), and the bill after payment.
- **Print test** button. If a USB printer is unplugged, manual prints fall back to the normal print dialog.

### New in 2.9
- **Floors:** add floors or areas such as Ground floor, First floor or Rooftop in **QR codes → Floors & tables**. Each floor gets its own table letters (F1, F2 … or RT1, RT2 …), its own number of tables and its own QR codes, with a **Print** button per floor.
- **Tables screen:** a tab for each floor shows how many of its tables are busy; *All floors* shows each floor under its own heading.
- **POS and guest menu:** the POS table list is grouped by floor, and guests see the floor name on the QR menu.
- **Your existing tables** move to *Ground floor* with the same names and QR codes, so printed QR codes keep working.

### New in 2.8
- **Bill & KOT printing (developer → Customize → Bills & KOT printing):**
  - **Paper:** 58 mm, 80 mm, A5, A4 or a custom width, plus margins.
  - **Look:** Classic, Modern or Compact theme, text size, and a title (e.g. *TAX INVOICE*).
  - **Items:** in columns or on two lines. GST as CGST + SGST or as one line.
  - **KOT:** bigger item text, with or without prices.
  - **Sections:** tick which parts print and arrange their order with the arrows.
  - **Preview:** a live preview and a **Print test** button.

### New in 2.7
- **Table orders:** guest QR orders no longer go straight to the kitchen. They wait in **Table orders** (with a chime) until a waiter presses **Confirm**. Then they become a KOT and join that table's bill.
- **Second guest at a table:** each order round is its own kitchen ticket. A second guest's order no longer makes the first one look cancelled, and each guest sees only their own order.
- **Takeaway QR = pay online first:** the guest pays by UPI and types the UPI transaction ID; there's no cash on delivery. Staff check the payment arrived before confirming. Table QR pages no longer show a payment button.
- **Waiter role:** takes orders, confirms QR orders, sees tables and the kitchen. Can't take payments, give discounts or see bills.
- **Needs cleaning:** after a table pays it shows 🧹 until a waiter marks it clean.
- **Home screen:** app-style buttons, tables available / occupied / to clean, QR orders waiting, and top 5 products. Phones get a bottom tab bar.
- **Pending bills:** open bills from any day (Home → Pending bills).
- **Import data:** bring menus and customers from Petpooja, RenovaERP or any Excel/CSV file. Nothing is deleted.
- **Developer login:** for the software provider. The **Customize** screen can rename, hide, reorder or role-hide screens, choose the home buttons, add link buttons, switch features on and off, set payment methods and download a full backup. Admins can't see or change developer logins.
- **New table QR codes** need the developer passcode. Staff can request it on WhatsApp from the same screen.
- **After updating:** add a developer login once in **Setup → Staff logins** (role *Developer*). Only the first one can be made by an admin. Then sign in as the developer, open **Customize**, and set the passcode and your WhatsApp number.

### New in 2.6: table cubes + hub
- **Table cubes + hub (ESP32 call buttons):** guests press a cube on the table to call a waiter, or hold it for the bill. Cubes talk by radio to one **hub**, and only the hub uses Wi-Fi. The **Tables** screen chimes and shows 🔔 / 🧾; tap the table to answer. Set them up in **QR codes → Table cubes**. The full guide is in `devices/README.md`.
  The hub needs a **paid host**: InfinityFree blocks devices that aren't web browsers.

### Earlier in 2.x
- **New design:** sidebar app with a **Dashboard** (today's sales vs yesterday, 7-day chart, busy hours, best sellers, low stock) and light/dark mode.
- **New bill (POS):** fast staff billing for dine-in, takeaway and delivery. It has dish search (press `/`, Enter adds), photo tiles, per-dish notes, discount (% or ₹) and customer phone lookup.
- **Running table bills:** add more items any time; each round is a numbered **KOT** for the kitchen. Guests ordering by QR at the same table join the same bill.
- **Settle:** Cash (with change), **UPI with a scan-to-pay QR** for the exact amount (no gateway fees), Card, or **split** between them.
- **Printing:** 80 mm thermal-printer bills (with GSTIN, CGST/SGST and a UPI QR on unpaid bills) and KOT slips. Bills can also be shared on **WhatsApp**.
- **Tables:** a live map: free / occupied / food ready / bill requested.
- **Bills & history:** search by bill number, phone or name. Reprint, settle or cancel.
- **Stock:** track only the dishes that run out. Sales deduct automatically; a dish marks itself sold out at zero.
- **Customers:** saved automatically from bills, with visits, spend and loyalty points. One tap to WhatsApp them.
- **Reports:** any date range: sales by day, dish, category, payment method, order type and hour; GST split; **CSV export** for your accountant.
- **Menu import:** paste your whole menu from Excel or Sheets.
- **Ctrl + K:** jump to any screen, table or bill.
- **Guests:** can pay by UPI from their phone and leave their number for WhatsApp bills and points.

## Subscription (licence key)
PIXBN runs a **14-day free trial**, then needs a licence key from your software provider:
1. Make sure **`license_key.php`** (from your provider) is in `htdocs`, next to `admin.php`.
2. Open `admin.php` → **Setup → Subscription**, paste the licence key → **Activate key**.
3. Renewal: you get a reminder 30 days before the end date. Paste the renewal key in the same place.
   After the end date there are 7 grace days; then billing and QR ordering pause until a renewal key is activated. No data is lost.

## Good to know on Hostinger

- **Email:** hPanel → Emails lets you make `support@pixberry.in` for customers.
- **Backups:** Hostinger keeps automatic backups (hPanel → Files → Backups). PIXBN's developer **Customize → Download full backup** gives you your own copy too.
- **Table-cube hub and Wi-Fi print bridge** work on Hostinger (they don't on free hosts).
- **Caching:** PIXBN tells the server never to cache its pages, so LiteSpeed / CDN settings can stay as they are. If staff ever see old screens after an update, press Ctrl + F5 once.
