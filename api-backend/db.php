<?php
/**
 * db.php — Helper de conexión PDO reutilizable en todos los endpoints ESI
 */
function getDB(): PDO {
    $host     = getenv('MYSQLHOST')     ?: 'localhost';
    $user     = getenv('MYSQLUSER')     ?: 'root';
    $password = getenv('MYSQLPASSWORD') ?: '';
    $dbname   = getenv('MYSQLDATABASE') ?: 'app_db';
    $port     = getenv('MYSQLPORT')     ?: '3306';

    $pdo = new PDO("mysql:host=$host;port=$port;dbname=$dbname;charset=utf8", $user, $password);
    $pdo->setAttribute(PDO::ATTR_ERRMODE, PDO::ERRMODE_EXCEPTION);
    return $pdo;
}

