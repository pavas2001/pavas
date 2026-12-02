<?php
if (PHP_VERSION_ID < 80100) { exit('Pixberry needs PHP 8.1 or newer. Hostinger: hPanel → Advanced → PHP Configuration → choose PHP 8.2 or 8.3.'); }
require __DIR__ . '/lib.php';
header('Location: admin.php');
