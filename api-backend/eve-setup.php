<?php
/**
 * eve-setup.php — Crea la tabla eve_characters en MySQL si no existe.
 * Ejecutar UNA SOLA VEZ desde el navegador: http://localhost/api/eve-setup.php
 */
header("Content-Type: application/json");
require_once __DIR__ . '/db.php';

try {
    $pdo = getDB();

    $pdo->exec("
        CREATE TABLE IF NOT EXISTS eve_characters (
            id              INT AUTO_INCREMENT PRIMARY KEY,
            app_user_id     INT NOT NULL,
            character_id    BIGINT NOT NULL,
            character_name  VARCHAR(100) NOT NULL,
            account_label   VARCHAR(50) DEFAULT 'Alt',
            access_token    TEXT,
            refresh_token   TEXT NOT NULL,
            token_expires   DATETIME,
            scopes          TEXT,
            created_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
            updated_at      TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
            UNIQUE KEY unique_char_per_user (app_user_id, character_id)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
    ");

    echo json_encode([
        "status"  => "success",
        "message" => "Tabla eve_characters creada (o ya existía). Todo listo."
    ]);
} catch (Exception $e) {
    echo json_encode(["status" => "error", "message" => $e->getMessage()]);
}
?>

