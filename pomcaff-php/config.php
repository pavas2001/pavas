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

    // Sample cafés and offers (tagged "Sample"). Set to false to remove them.
    'seed_samples' => true,

    // Website admin login at https://your-site/admin
    // The admin page stays locked until you set a password here (at least 10 characters).
    'admin_username' => 'admin',
    'admin_password' => '',
];
