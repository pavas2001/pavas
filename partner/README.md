# Pixberry partner portal

One place for Pixberry and its resellers to see every PIXBN Plus café: licence end dates, renewals due, trial sites (leads), last check-in and PIXBN version.

- **Pixberry (owner login):** all cafés, all resellers, sales and commission by reseller, settings.
- **Resellers:** only their own cafés. They record a new sale or a renewal with the payment they collected; the licence key appears for them to send on WhatsApp.
- **Licence keys are still made only in the License Manager on your computer.** The portal only checks keys with your public key. Your signing key never goes online.

## Set up (once)
1. In Hostinger hPanel, create a subdomain such as **partner.pixberry.in** (keeps the login off your main website).
2. Create a MySQL database and user (hPanel → Databases).
3. Upload the files of this folder into the subdomain's folder.
4. Open `https://partner.pixberry.in/install.php`, enter the database details and your Pixberry login, then **delete install.php**.
5. Sign in → **Settings**:
   - **1. Public key:** paste the contents of `license_key.php` (from your License Manager).
   - **2. Sync code:** press **Make sync code**.
6. In the **License Manager** on your computer, open **4. Partner portal**, paste the portal address and the sync code, press **Sync**. All your cafés appear in the portal.
7. **Resellers** tab → **Add reseller** (name, area, commission %, username, password). Send them the portal link and their login.

## Every day
- Resellers: **Renew** on a café, or **+ New café sale**, with the amount and UPI reference.
- You: in the License Manager press **Sync**, then **Make key** on each waiting request and **Create licence key**. The key goes back to the portal by itself; the reseller sees **Key ready → Send key on WhatsApp**.
- Or paste a key into the request in the portal yourself.

## Café check-ins
Every PIXBN Plus website (4.9.0 or later) checks in once a day with its website, café name, version and licence status. Bills, customers and sales are never sent. By default it checks in with `https://partner.pixberry.in/api.php`. To use another address, add this line to the café's `config.php`:

    const PB_PARTNER_URL = 'https://your-portal-address/api.php';

Use `''` to switch check-ins off for that café.
