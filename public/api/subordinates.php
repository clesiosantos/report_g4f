<?php
require_once __DIR__ . '/auth.php';
report_method('GET');
require_once __DIR__ . '/db.php';
$actor = report_actor($pdo);
$isAdmin = report_has_global_rda_access($actor);
$column = report_manager_column($actor);
if (!$isAdmin && $column === null) report_error(403, 'Acesso negado.');
$managerId = (int)$actor['id'];
if (isset($_GET['manager_id']) && filter_var($_GET['manager_id'], FILTER_VALIDATE_INT) !== $managerId) {
    report_error(403, 'Acesso negado.');
}

try {
    // Super-Admin e Preposto consultam todos os usuarios nao excluidos, inclusive inativos.
    // O Lider continua limitado ao vinculo registrado no GLPI.
    $scope = $isAdmin ? '' : "AND EXISTS (SELECT 1 FROM glpi_plugin_fields_useragrupamentos a WHERE a.items_id = u.id AND a.itemtype = 'User' AND a.$column = ?)";
    $excludeSelf = $isAdmin ? '' : 'AND u.id <> ?';
    $sql = "
        SELECT 
            u.id, 
            COALESCE(NULLIF(TRIM(CONCAT_WS(' ', u.firstname, u.realname)), ''), u.name) as name,
            u.name as username,
            MAX(p.chavecolaboradorfield) AS chave,
            MAX(pr.name) AS profile,
            MAX(e.email) AS email,
            MAX(en.name) AS entidade,
            COALESCE(TRIM(MAX(g.name)), '') AS gerencia,
            COALESCE(TRIM(MAX(loc.name)), '') AS localizacao_fisica,
            fc_leader_prepost(u.id, 1) AS lider,
            fc_leader_prepost(u.id, 2) AS preposto
        FROM glpi_users u
        LEFT JOIN glpi_useremails e ON (e.users_id = u.id AND e.is_default = 1)
        LEFT JOIN glpi_plugin_fields_useragrupamentos p ON p.id = (
            SELECT MAX(a.id) FROM glpi_plugin_fields_useragrupamentos a
            WHERE a.items_id = u.id AND a.itemtype = 'User')
        LEFT JOIN glpi_plugin_fields_gerencialotaofielddropdowns g ON g.id = p.plugin_fields_gerencialotaofielddropdowns_id AND g.id > 0
        LEFT JOIN glpi_plugin_fields_localizacofisicagerenciafielddropdowns loc ON loc.id = p.plugin_fields_localizacofisicagerenciafielddropdowns_id AND loc.id > 0
        LEFT JOIN glpi_profiles_users pu ON (pu.users_id = u.id)
        LEFT JOIN glpi_profiles pr ON (pr.id = pu.profiles_id)
        LEFT JOIN glpi_entities en ON (en.id = pu.entities_id)
        WHERE u.id > 0
        $scope
        $excludeSelf
        AND u.is_deleted = 0
        GROUP BY u.id, name, username, lider, preposto
        ORDER BY u.firstname ASC
    ";

    $stmt = $pdo->prepare($sql);
    $stmt->execute($isAdmin ? [] : [$managerId, $managerId]);
    $results = $stmt->fetchAll();
    foreach ($results as &$row) $row['id'] = (int)$row['id'];
    unset($row);

    echo json_encode($results);
} catch (Exception $e) {
    http_response_code(500);
    error_log('RDA Tec: falha ao consultar subordinados.');
    echo json_encode(['error' => 'Falha ao consultar subordinados.']);
}
?>
