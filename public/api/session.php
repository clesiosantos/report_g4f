<?php
require_once __DIR__ . '/auth.php';
report_method('GET');
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/report_data.php';
$actor = report_actor($pdo);
// Atualiza a lotacao atual do usuario sem alterar o perfil autenticado da sessao.
$person = rda_person($pdo, (int)$actor['id']);
$actor['gerencia'] = $person['gerencia'];
$actor['localizacao_fisica'] = $person['localizacao_fisica'];
echo json_encode($actor);
