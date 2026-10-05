<?php
/**
 * eve-refresh.php — Renueva el access_token usando el refresh_token.
 * Uso interno: llamado por eve-characters.php y futuros endpoints que necesiten token fresco.
 *
 * POST /api/eve-refresh.php  { "character_id": 123456, "app_user_id": 1 }
 * Retorna: { "status": "success", "access_token": "...", "expires": "..." }
 */
header("Access-Control-Allow-Origin: *");
header("Access-Control-Allow-Methods: POST, OPTIONS");
header("Access-Control-Allow-Headers: Content-Type");
header("Content-Type: application/json");

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') { exit(0); }

require_once __DIR__ . '/db.php';

define('EVE_CLIENT_ID',     'REDACTED_EVE_CLIENT_ID');
define('EVE_CLIENT_SECRET', 'REDACTED_EVE_CLIENT_SECRET');

function refreshAccessToken(string $refreshToken): ?array {
    $credentials = base64_encode(EVE_CLIENT_ID . ':' . EVE_CLIENT_SECRET);

    $ch = curl_init('https://login.eveonline.com/v2/oauth/token');
    curl_setopt_array($ch, [
        CURLOPT_RETURNTRANSFER => true,
        CURLOPT_POST           => true,
        CURLOPT_POSTFIELDS     => http_build_query([
            'grant_type'    => 'refresh_token',
            'refresh_token' => $refreshToken,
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

$data        = json_decode(file_get_contents("php://input"), true);
$characterId = (int)($data['character_id'] ?? 0);
$appUserId   = (int)($data['app_user_id']  ?? 0);

if (!$characterId || !$appUserId) {
    http_response_code(400);
    echo json_encode(["status" => "error", "message" => "character_id y app_user_id requeridos."]);
    exit;
}

try {
    $pdo  = getDB();
    $stmt = $pdo->prepare("SELECT refresh_token FROM eve_characters WHERE character_id = ? AND app_user_id = ?");
    $stmt->execute([$characterId, $appUserId]);
    $row  = $stmt->fetch(PDO::FETCH_ASSOC);

    if (!$row) {
        echo json_encode(["status" => "error", "message" => "Personaje no encontrado."]);
        exit;
    }

    $newTokens = refreshAccessToken($row['refresh_token']);
    if (!$newTokens || empty($newTokens['access_token'])) {
        echo json_encode(["status" => "error", "message" => "No se pudo renovar el token. Re-autoriza el personaje."]);
        exit;
    }

    $newAccessToken  = $newTokens['access_token'];
    $newRefreshToken = $newTokens['refresh_token'] ?? $row['refresh_token'];
    $expiresIn       = (int)($newTokens['expires_in'] ?? 1200);
    $tokenExpires    = date('Y-m-d H:i:s', time() + $expiresIn);

    // Actualizar tokens en la BD
    $upd = $pdo->prepare("
        UPDATE eve_characters
        SET access_token = ?, refresh_token = ?, token_expires = ?
        WHERE character_id = ? AND app_user_id = ?
    ");
    $upd->execute([$newAccessToken, $newRefreshToken, $tokenExpires, $characterId, $appUserId]);

    echo json_encode([
        "status"       => "success",
        "access_token" => $newAccessToken,
        "expires"      => $tokenExpires,
    ]);

} catch (Exception $e) {
    http_response_code(500);
    echo json_encode(["status" => "error", "message" => $e->getMessage()]);
}
?>

