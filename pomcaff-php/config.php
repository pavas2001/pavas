<?php
// PomCaff settings. Fill these in with your own keys, then upload this file.
// This file cannot be opened from a browser (see .htaccess).
return [
    // WhatsApp login codes (Meta WhatsApp Cloud API). Used first when these three are filled in.
    // whatsapp_template is the name of your approved "Authentication" template (with a Copy code button).
    // If neither WhatsApp nor SMS is set up, the site runs in TEST MODE: codes are shown on screen,
    // so anyone can log in as any number. Fill these before real launch.
    'whatsapp_token' => '',
    'whatsapp_phone_number_id' => '',
    'whatsapp_template' => '',
    'whatsapp_template_lang' => 'en',
    'whatsapp_api_version' => 'v23.0',

    // Optional: Twilio SMS. Used when WhatsApp is not set up, or as a backup if a WhatsApp send fails.
    'twilio_account_sid' => '',
    'twilio_auth_token' => '',
    'twilio_from' => '',

    // How cafés contact you to get listed (shown in "Contact us" on the home page).
    // Café owners cannot sign up on the site: you add each café in the admin page (Cafés tab).
    // contact_whatsapp: your WhatsApp number, e.g. '98765 43210'. Leave any of these empty to hide it.
    'contact_whatsapp' => '',
    'contact_phone' => '',
    'contact_email' => '',

    // Spin & win (the developer's defaults). The website admin can change each of these in the
    // admin page (Spin & draw tab); the admin's value wins. Coupons are never given away free:
    // a diner earns a spin only with a QR order of at least spin_min_order rupees.
    'spin_min_order' => 1000,     // ₹ a QR order must reach to earn one spin
    'spin_win_rate' => 40,        // % of spins that win one of the café's coupons
    'spins_per_day' => 5,         // spins one diner can use in 24 hours
    'spin_window_hours' => 48,    // hours after ordering that the spin can be used
    'code_valid_days' => 7,       // days a won code lasts if the coupon does not say

    // Café web addresses. Each café gets its own page at /c/<name> on this site. If you also
    // point a wildcard subdomain (*.osbo.info) at this same folder, each café opens at
    // <name>.osbo.info. Leave empty to show only the /c/<name> addresses.
    'cafe_domain' => 'osbo.info',
    // Optional: the main address of this site, used in QR codes (e.g. 'https://pomcaff.pixberry.in').
    // Leave empty to use the address the café owner is on.
    'site_url' => '',

    // Sample cafés and offers (tagged "Sample"). Set to false to remove them.
    'seed_samples' => true,

    // Website admin login at https://your-site/admin
    // The admin page stays locked until you set a password here (at least 10 characters).
    'admin_username' => 'admin',
    'admin_password' => '',
];
