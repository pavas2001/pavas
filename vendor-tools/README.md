# Pixberry License Manager (for you, the software provider)

`license-manager.html` is your private tool for selling Pixberry as a yearly subscription.
Keep it, and the backup it creates, on **your own computer**. Never upload them to a café's website.

## One-time setup
1. Double-click `license-manager.html` to open it in Chrome or Edge.
2. **1. Your signing key → Create my signing key.**
3. Click **Back up key & customer list** and keep the backup file somewhere safe and private (a USB drive or a private Google Drive folder).
   - If you lose it, you can't renew existing cafés.
   - Anyone who gets it can create licences.
4. Click **Download license_key.php**. This file is safe to share: it can only check keys, not create them.

## For each café
1. Upload `license_key.php` into the café's `htdocs` folder, next to `admin.php`. Do this once per website.
2. In the License Manager, fill in **2. Create or renew a licence**:
   - Café name and the exact website (e.g. `pixberryerp.rf.gd`).
   - Plan and length (1 year).
   - Phone and amount received (optional).
3. Press **Create licence key**, then **Copy message for WhatsApp** or **Send on WhatsApp**.
4. The café owner opens `admin.php` → **Setup → Subscription**, pastes the key and presses **Activate key**.

## Renewing
In **3. Your cafés**, press **Renew** next to the café. The new year starts the day after the current end date, so renewing early doesn't lose days. Send the new key; the café pastes it in **Setup → Subscription**.
The list shows days left for every café, which cafés are due within 30 days, which have ended, and what you've received this year.

## What the café sees
- **New install:** 14-day free trial, with a banner counting down.
- **30 days before expiry:** a reminder banner for staff.
- **After expiry:** 7 grace days with a red banner.
- **After that:** the back office shows only the activation screen, and guests scanning a table QR see "Online ordering is paused". Their menu, orders and reports are kept and come back as soon as a new key is activated.

## Using it on another computer
Open `license-manager.html` there and use **Restore backup** with your backup file.

## Limits
- **Checks happen offline:** licences are checked without any internet connection to you. The website address is locked into each key, so one key can't be reused on another site, and the expiry date can't be changed without breaking the signature.
- **Not tamper-proof against a determined café:** someone with access to the café's hosting files and database could, in theory, edit the program to skip the check. This is the same for any self-hosted software. If you host the cafés' websites on your own InfinityFree account, they have no access to the files.
