<?php
// PomCaff settings. Fill these in with your own keys, then upload this file.
// This file cannot be opened from a browser (see .htaccess).
return [
    // Claude API key for "Write my offer" and "Picked for you". Leave empty to use simple rules instead.
    'anthropic_api_key' => '',
    'ai_model' => 'claude-opus-5-5',

    // Twilio SMS for login codes. Until all three are filled in, the site runs in TEST MODE:
    // codes are shown on screen, so anyone can log in as any number. Fill these before real launch.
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
