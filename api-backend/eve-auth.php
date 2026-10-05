<?php
/**
 * eve-auth.php — Genera la URL de autorización OAuth 2.0 de EVE ESI.
 * El frontend llama este endpoint y recibe la URL a la que debe redirigir al usuario.
 *
 * GET /api/eve-auth.php?app_user_id=<id>
 */
header("Access-Control-Allow-Origin: *");
header("Access-Control-Allow-Methods: GET, OPTIONS");
header("Access-Control-Allow-Headers: Content-Type");
header("Content-Type: application/json");

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') { exit(0); }

// ── Configuración de la app ESI ───────────────────────────────────────────────
define('EVE_CLIENT_ID',     'REDACTED_EVE_CLIENT_ID');
define('EVE_CLIENT_SECRET', 'REDACTED_EVE_CLIENT_SECRET');
// Callback que XAMPP recibe: ajusta el puerto si `ng serve` corre en otro
define('EVE_CALLBACK_URL',  'http://localhost/api/eve-callback.php');

// Scopes necesarios para wallet journal (farmeo)
define('EVE_SCOPES', implode(' ', [
    'esi-wallet.read_character_wallet.v1',
    'esi-characters.read_notifications.v1',
]));

// ── Validación ────────────────────────────────────────────────────────────────
$appUserId = isset($_GET['app_user_id']) ? (int)$_GET['app_user_id'] : 0;
if (!$appUserId) {
    http_response_code(400);
    echo json_encode(["status" => "error", "message" => "app_user_id requerido."]);
    exit;
}

// state = base64(app_user_id + timestamp) para validar al regresar
$state = base64_encode(json_encode([
    'uid' => $appUserId,
    'ts'  => time()
]));

$params = http_build_query([
    'response_type' => 'code',
    'redirect_uri'  => EVE_CALLBACK_URL,
    'client_id'     => EVE_CLIENT_ID,
    'scope'         => EVE_SCOPES,
    'state'         => $state,
]);

$authUrl = "https://login.eveonline.com/v2/oauth/authorize?{$params}";

echo json_encode([
    "status"   => "success",
    "auth_url" => $authUrl,
    "state"    => $state
]);
?>

