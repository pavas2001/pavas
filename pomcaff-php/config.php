<?php
// PomCaff settings. Fill these in with your own keys, then upload this file.
// This file cannot be opened from a browser (see .htaccess).
return [
    // Claude API key for "Write my offer" and "Picked for you". Leave empty to use simple rules instead.
    'anthropic_api_key' => '',
    'ai_model' => 'claude-opus-5-5',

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

    // Sample cafés and offers written by AI (tagged "Sample"). Set to false to remove them.
    'seed_samples' => true,

    // Website admin login at https://your-site/admin
    // The admin page stays locked until you set a password here (at least 10 characters).
    'admin_username' => 'admin',
    'admin_password' => '',
];
