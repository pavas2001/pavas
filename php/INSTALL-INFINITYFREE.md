# Pixberry Café: PHP edition on InfinityFree

## Already installed? Updating to the new version
1. File manager → **pixberryerp.rf.gd → htdocs** (your site's htdocs).
2. **Upload → Zip & Extract** → choose the new **pixberry-infinityfree.zip** → overwrite when asked.
   Your `config.php`, database, menu, orders and photos are **kept**.
3. Open `https://yoursite/admin.php` and sign in. The database upgrades itself on first load.
4. If `install.php` came back with the zip, delete it again.
5. **Setup → Billing & payments:** add your **UPI ID**, address, phone and GSTIN so they print on bills.

### New in 3.1
- **Remove staff:** Setup → Staff logins has a **Remove** button. That person is signed out at once and their past bills are kept. You can't remove your own login or the last admin.
- **Wi-Fi printers:** Printer setup → **Wi-Fi printer**; enter the printer's address, for example `192.168.1.50:9100`. Tickets are queued, and a print agent in the café sends them to the printer. The agent is either:
  - the **Pixberry hub** (update it with the new hub program), or
  - the **Windows print bridge**: download the two files from Printer setup and double-click the `.bat`.

  Both need normal paid hosting. Tickets nobody prints within 10 minutes are dropped.
- **Today's backup:** each device keeps a copy of today's orders: tables, customers, dishes, totals and paid / not paid. If the server or internet goes down, Pixberry opens **Today's backup** instead of an error, and you can print bills from it. The copy clears itself the next day. Your full history stays safe on the server for reports and GST.
- New files: `offline.html`, `sw.js`, `assets/offline.js`, `assets/print-bridge/`.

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
Pixberry runs a **14-day free trial**, then needs a licence key from your software provider:
1. Make sure **`license_key.php`** (from your provider) is in `htdocs`, next to `admin.php`.
2. Open `admin.php` → **Setup → Subscription**, paste the licence key → **Activate key**.
3. Renewal: you get a reminder 30 days before the end date. Paste the renewal key in the same place.
   After the end date there are 7 grace days; then billing and QR ordering pause until a renewal key is activated. No data is lost.

## Fresh install

This version runs on free PHP + MySQL hosting such as InfinityFree. It includes:
- **Guest QR menu:** photos, cart, notes, order status, and "call waiter" / "ask for bill" buttons.
- **Café distance check, enforced by the server:** orders from outside your radius are refused.
- **Back office:** kitchen screen, counter & bills (Cash / UPI / Card), menu with photo upload, table QR codes (printable), daily sales, setup and staff logins.

## 1. Create the database
InfinityFree **Control Panel → MySQL Databases** → create a database, e.g. `pixberry`.
Write down these four details shown on that page:
- **MySQL host name**, e.g. `sql123.infinityfree.com`
- **Database name**, e.g. `if0_12345678_pixberry`
- **MySQL username**, e.g. `if0_12345678`
- **Password**: your hosting account password (Control Panel → Account → *Show password*)

## 2. Upload the files
1. Control Panel → **Online File Manager** → open the **`htdocs`** folder. Delete the default `index2.html` if it's there.
2. Upload **pixberry-infinityfree.zip** into `htdocs`, then right-click it → **Extract**.
   Files like `admin.php`, `menu.php` and `api.php` must sit **directly in `htdocs`** (not in a subfolder).
   *If your file manager can't extract zips, unzip on your computer and upload the files with FileZilla (FTP details are in the Control Panel).*

## 3. Turn on HTTPS (required for location)
Control Panel → **Free SSL Certificates** → request one for your domain → follow the steps → **Install**.
Guests' phones only share their location on `https://` links, so the radius check won't work without this.

## 4. Run the installer
Open `https://yourdomain/install.php`, enter the four database details from step 1, your café name, the number of tables and an admin password → **Install**.
Then **delete `install.php`** in the File Manager.

## 5. Set up the café
Open `https://yourdomain/admin.php` and sign in.
1. **Setup:** stand inside the café → **Use my current location** → set the radius (100–150 m) → **Save setup** → **Test from where I am** (it should say *accepted*). Upload your logo and edit the welcome text.
2. **Menu:** add your dishes. After saving a dish, choose its photo.
3. **Tables & QR codes:** **Print QR codes** and put one on each table.
4. **Setup → Staff logins:** add your cashier and kitchen staff.
5. Test: scan a table QR **inside the café** and order. It appears on the **Kitchen** tab within ~8 seconds.

## Good to know (InfinityFree limits)
- The kitchen and counter screens refresh every 8 seconds, and only while the screen is visible. InfinityFree allows about 50,000 page hits a day, which is plenty for a café. Close the kitchen screen at night.
- Free hosting can be slow or briefly offline. For a busy café, move to paid hosting later; the same files work on any PHP 8.1+ hosting with MySQL.
- Back up: Control Panel → **MySQL Databases → phpMyAdmin → Export**.
