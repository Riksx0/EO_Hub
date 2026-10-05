<?php
/**
 * eve-callback.php — Recibe el código de EVE OAuth, intercambia por tokens
 * y guarda el personaje en la BD. Luego redirige al frontend con el resultado.
 *
 * EVE redirige aquí: GET /api/eve-callback.php?code=...&state=...
 */
require_once __DIR__ . '/db.php';

// ── Misma config que eve-auth.php ─────────────────────────────────────────────
define('EVE_CLIENT_ID',     'REDACTED_EVE_CLIENT_ID');
define('EVE_CLIENT_SECRET', 'REDACTED_EVE_CLIENT_SECRET');
define('EVE_CALLBACK_URL',  'http://localhost/api/eve-callback.php');
// URL del frontend Angular para redirigir al terminar
define('FRONTEND_URL',      'http://localhost:4200/tabs/characters');

// ── Función: intercambiar code por tokens ─────────────────────────────────────
function exchangeCode(string $code): ?array {
    $credentials = base64_encode(EVE_CLIENT_ID . ':' . EVE_CLIENT_SECRET);

    $ch = curl_init('https://login.eveonline.com/v2/oauth/token');
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST           => true,
        CURLOPT_POSTFIELDS     => http_build_query([
            'grant_type'   => 'authorization_code',
            'code'         => $code,
            'redirect_uri' => EVE_CALLBACK_URL,
        ]),
        CURLOPT_HTTPHEADER     => [
            "Authorization: Basic $credentials",
            "Content-Type: application/x-www-form-urlencoded",
            "Host: login.eveonline.com",
        ],
    ]);

    $response = curl_exec($ch);
    $httpCode = curl_getinfo($ch, CURLINFO_HTTP_CODE);
    curl_close($ch);

    if ($httpCode !== 200) return null;
    return json_decode($response, true);
}

// ── Función: decodificar el JWT del access_token para obtener el personaje ────
// El endpoint /verify/ fue deprecado por CCP. El access_token es ahora un JWT
// cuyo payload (segmento central) contiene CharacterID y CharacterName.
function verifyToken(string $accessToken): ?array {
    // El JWT tiene formato: header.payload.signature
    $parts = explode('.', $accessToken);
    if (count($parts) !== 3) return null;

    // Decodificar el payload (base64url → base64 → JSON)
    $payload = $parts[1];
    // base64url usa - y _ en lugar de + y /
    $payload = str_replace(['-', '_'], ['+', '/'], $payload);
    // Añadir padding si hace falta
    $padding = strlen($payload) % 4;
    if ($padding) {
        $payload .= str_repeat('=', 4 - $padding);
    }

    $decoded = json_decode(base64_decode($payload), true);
    if (!$decoded) return null;

    // El campo "sub" tiene formato "CHARACTER:EVE:123456789"
    $sub = $decoded['sub'] ?? '';
    if (!preg_match('/CHARACTER:EVE:(\d+)/', $sub, $m)) return null;

    return [
        'CharacterID'   => (int)$m[1],
        'CharacterName' => $decoded['name'] ?? 'Desconocido',
    ];
}

// ── Main ──────────────────────────────────────────────────────────────────────
$code  = $_GET['code']  ?? '';
$state = $_GET['state'] ?? '';

if (!$code || !$state) {
    redirectWithError('Código o estado inválido.');
}

// Decodificar state para obtener app_user_id
$stateData = json_decode(base64_decode($state), true);
$appUserId = (int)($stateData['uid'] ?? 0);

if (!$appUserId) {
    redirectWithError('Estado OAuth corrupto.');
}

// Intercambiar code por tokens
$tokens = exchangeCode($code);
if (!$tokens || empty($tokens['access_token'])) {
    redirectWithError('No se pudo obtener el token de EVE.');
}

$accessToken  = $tokens['access_token'];
$refreshToken = $tokens['refresh_token'];
$expiresIn    = (int)($tokens['expires_in'] ?? 1200);
$tokenExpires = date('Y-m-d H:i:s', time() + $expiresIn);
$scopes       = $tokens['scope'] ?? '';

// Verificar el token para obtener el character_id y nombre
$charInfo = verifyToken($accessToken);
if (!$charInfo || empty($charInfo['CharacterID'])) {
    redirectWithError('No se pudo verificar el personaje.');
}

$characterId   = (int)$charInfo['CharacterID'];
$characterName = $charInfo['CharacterName'] ?? 'Desconocido';

// Guardar/actualizar en la BD
try {
    $pdo = getDB();

    // Determinar label: si es el primero del usuario es "Main", si no "Alt"
    $countStmt = $pdo->prepare("SELECT COUNT(*) FROM eve_characters WHERE app_user_id = ?");
    $countStmt->execute([$appUserId]);
    $count = (int)$countStmt->fetchColumn();
    $label = $count === 0 ? 'Main' : 'Alt';

    $stmt = $pdo->prepare("
        INSERT INTO eve_characters
            (app_user_id, character_id, character_name, account_label, access_token, refresh_token, token_expires, scopes)
        VALUES
            (:uid, :cid, :cname, :label, :at, :rt, :exp, :scopes)
        ON DUPLICATE KEY UPDATE
            character_name = VALUES(character_name),
            access_token   = VALUES(access_token),
            refresh_token  = VALUES(refresh_token),
            token_expires  = VALUES(token_expires),
            scopes         = VALUES(scopes)
    ");

    $stmt->execute([
        ':uid'    => $appUserId,
        ':cid'    => $characterId,
        ':cname'  => $characterName,
        ':label'  => $label,
        ':at'     => $accessToken,
        ':rt'     => $refreshToken,
        ':exp'    => $tokenExpires,
        ':scopes' => $scopes,
    ]);

    // Redirigir al frontend con éxito
    header("Location: " . FRONTEND_URL . "?eve_added=1&char=" . urlencode($characterName));
    exit;

} catch (Exception $e) {
    redirectWithError('Error al guardar personaje: ' . $e->getMessage());
}

function redirectWithError(string $msg): never {
    header("Location: " . FRONTEND_URL . "?eve_error=" . urlencode($msg));
    exit;
}
?>

