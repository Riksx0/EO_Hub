<?php
/**
 * eve-characters.php — CRUD de personajes ESI vinculados a un usuario de la app.
 *
 * GET  /api/eve-characters.php?app_user_id=1         → listar personajes
 * POST /api/eve-characters.php  { action: "delete", app_user_id: 1, character_id: 123 }
 *                               { action: "update_label", app_user_id: 1, character_id: 123, label: "Main" }
 */
header("Access-Control-Allow-Origin: *");
header("Access-Control-Allow-Methods: GET, POST, OPTIONS");
header("Access-Control-Allow-Headers: Content-Type");
header("Content-Type: application/json");

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') { exit(0); }

require_once __DIR__ . '/db.php';

try {
    $pdo = getDB();
} catch (Exception $e) {
    http_response_code(500);
    echo json_encode(["status" => "error", "message" => "Error de BD: " . $e->getMessage()]);
    exit;
}

// ── GET: listar personajes de un usuario ──────────────────────────────────────
if ($_SERVER['REQUEST_METHOD'] === 'GET') {
    $appUserId = (int)($_GET['app_user_id'] ?? 0);
    if (!$appUserId) {
        http_response_code(400);
        echo json_encode(["status" => "error", "message" => "app_user_id requerido."]);
        exit;
    }

    $stmt = $pdo->prepare("
        SELECT
            character_id,
            character_name,
            account_label,
            token_expires,
            scopes,
            created_at
        FROM eve_characters
        WHERE app_user_id = ?
        ORDER BY account_label = 'Main' DESC, created_at ASC
    ");
    $stmt->execute([$appUserId]);
    $characters = $stmt->fetchAll(PDO::FETCH_ASSOC);

    // Convertir character_id a número y añadir portrait URL pública
    $result = array_map(function($char) {
        $cid = (int)$char['character_id'];
        return [
            'character_id'   => $cid,
            'character_name' => $char['character_name'],
            'account_label'  => $char['account_label'],
            'token_expires'  => $char['token_expires'],
            'portrait_url'   => "https://images.evetech.net/characters/{$cid}/portrait?size=128",
            'created_at'     => $char['created_at'],
        ];
    }, $characters);

    echo json_encode(["status" => "success", "characters" => $result]);
    exit;
}

// ── POST: acciones sobre personajes ──────────────────────────────────────────
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $data      = json_decode(file_get_contents("php://input"), true);
    $action    = $data['action']      ?? '';
    $appUserId = (int)($data['app_user_id'] ?? 0);
    $charId    = (int)($data['character_id'] ?? 0);

    if (!$appUserId || !$charId) {
        http_response_code(400);
        echo json_encode(["status" => "error", "message" => "app_user_id y character_id requeridos."]);
        exit;
    }

    if ($action === 'delete') {
        $stmt = $pdo->prepare("DELETE FROM eve_characters WHERE app_user_id = ? AND character_id = ?");
        $stmt->execute([$appUserId, $charId]);
        echo json_encode(["status" => "success", "message" => "Personaje eliminado."]);
        exit;
    }

    if ($action === 'update_label') {
        $label = trim($data['label'] ?? 'Alt');
        $stmt  = $pdo->prepare("UPDATE eve_characters SET account_label = ? WHERE app_user_id = ? AND character_id = ?");
        $stmt->execute([$label, $appUserId, $charId]);
        echo json_encode(["status" => "success", "message" => "Label actualizado."]);
        exit;
    }

    http_response_code(400);
    echo json_encode(["status" => "error", "message" => "Acción desconocida: $action"]);
    exit;
}

http_response_code(405);
echo json_encode(["status" => "error", "message" => "Método no permitido."]);
?>

