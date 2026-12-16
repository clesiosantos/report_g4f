<?php
// Acesso global ao RDA individual e consolidado: perfis 4 e 11.
function rda_group_scope(array $actor): string {
    if (report_has_global_rda_access($actor)) return 'ALL';
    report_error(403, 'Perfil nao autorizado para consolidacao.');
}

function rda_group_members(PDO $pdo, array $actor, int $group = 0): array {
    rda_group_scope($actor);
    $filter = $group > 0 ? ' AND g.id = ?' : '';
    $stmt = $pdo->prepare("SELECT DISTINCT g.id AS group_id, g.name AS group_name, u.id,
        COALESCE(NULLIF(TRIM(CONCAT_WS(' ', u.firstname, u.realname)), ''), u.name) AS name,
        u.is_active
        FROM glpi_plugin_fields_useragrupamentos p
        JOIN glpi_users u ON u.id = p.items_id
        JOIN glpi_plugin_fields_gerencialotaofielddropdowns g ON g.id = p.plugin_fields_gerencialotaofielddropdowns_id
        WHERE p.itemtype = 'User' AND u.is_deleted = 0 AND u.id > 0 AND g.id > 0
        AND p.id = (SELECT MAX(a.id) FROM glpi_plugin_fields_useragrupamentos a WHERE a.items_id = u.id AND a.itemtype = 'User')
        $filter ORDER BY g.name, name, u.id");
    $params = $group > 0 ? [$group] : [];
    $stmt->execute($params);
    return $stmt->fetchAll();
}


// A lotacao e a localizacao fisica sao lidas exclusivamente do usuario GLPI.
const RDA_UNASSIGNED = '__SEM_INFORMACAO__';

function rda_filter_value($value): string {
    if (!is_string($value) || strlen($value) > 1020) report_error(400, 'Filtro de lotacao invalido.');
    return trim($value);
}

function rda_filter_scope(string $management, string $building): string {
    if ($management === '' && $building === '') return 'ALL';
    // O escopo persistido distingue cada intersecao; mantem o formato de 64 caracteres.
    return 'RDA:' . substr(hash('sha256', json_encode([$management,$building], JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR)), 0, 60);
}

function rda_filter_matches(string $value, string $filter): bool {
    return $filter === '' || ($filter === RDA_UNASSIGNED ? $value === '' : $value === $filter);
}

function rda_filtered_members(PDO $pdo, array $actor, string $management, string $building): array {
    return array_values(array_filter(rda_all_members($pdo,$actor), fn($row) =>
        rda_filter_matches($row['gerencia'], $management) &&
        rda_filter_matches($row['localizacao_fisica'], $building)));
}

function rda_filter_label(string $value, string $all): string {
    return $value === '' ? $all : ($value === RDA_UNASSIGNED ? 'Não informada' : $value);
}

// ID zero representa o consolidado geral, sem limitar pela lotacao.
// Inclui o universo das gerencias e os perfis operacionais sem lotacao.
// EXISTS evita duplicar pessoas com mais de um vinculo ou perfil.
function rda_all_members(PDO $pdo, array $actor): array {
    rda_group_scope($actor);
    $stmt = $pdo->prepare("SELECT u.id,
        COALESCE(NULLIF(TRIM(CONCAT_WS(' ', u.firstname, u.realname)), ''), u.name) AS name,
        u.is_active,
        COALESCE(TRIM(g.name), '') AS gerencia,
        COALESCE(TRIM(loc.name), '') AS localizacao_fisica
        FROM glpi_users u
        LEFT JOIN glpi_plugin_fields_useragrupamentos p ON p.id = (
            SELECT MAX(a.id) FROM glpi_plugin_fields_useragrupamentos a
            WHERE a.items_id = u.id AND a.itemtype = 'User')
        LEFT JOIN glpi_plugin_fields_gerencialotaofielddropdowns g ON g.id = p.plugin_fields_gerencialotaofielddropdowns_id AND g.id > 0
        LEFT JOIN glpi_plugin_fields_localizacofisicagerenciafielddropdowns loc ON loc.id = p.plugin_fields_localizacofisicagerenciafielddropdowns_id AND loc.id > 0
        WHERE u.id > 0 AND u.is_deleted = 0
        AND (g.id IS NOT NULL OR EXISTS (SELECT 1 FROM glpi_profiles_users pu
              WHERE pu.users_id = u.id AND pu.profiles_id IN (6,10,11)))
        ORDER BY name, u.id");
    $stmt->execute();
    return $stmt->fetchAll();
}

function rda_consolidated_members(PDO $pdo, array $actor, int $group): array {
    return $group === 0 ? rda_all_members($pdo, $actor) : rda_group_members($pdo, $actor, $group);
}

function rda_group_find(PDO $pdo, string $code): ?array {
    $stmt = $pdo->prepare('SELECT id, codigo, gerencia_id, competencia, escopo, snapshot_json, sha256, hash_conteudo FROM rda_consolidados WHERE codigo = ?');
    $stmt->execute([$code]);
    $row = $stmt->fetch();
    if (!$row) return null;
    if (!hash_equals($row['sha256'], hash('sha256', $row['snapshot_json']))) report_error(409, 'Consolidado com divergencia de integridade.');
    $s = json_decode($row['snapshot_json'], true, 512, JSON_THROW_ON_ERROR);
    if ($s['code'] !== $code || (int)$s['group_id'] !== (int)$row['gerencia_id'] || $s['period'] !== $row['competencia'] || $s['scope'] !== $row['escopo']) report_error(409, 'Consolidado com divergencia de dados.');
    $stmt = $pdo->prepare('SELECT colaborador_id, codigo_individual, sha256_individual FROM rda_consolidados_itens WHERE consolidado_id = ? ORDER BY ordem');
    $stmt->execute([$row['id']]);
    $items = $stmt->fetchAll();
    if (count($items) !== count($s['items'])) report_error(409, 'Composicao do consolidado divergente.');
    // Valida os vinculos e os hashes dos snapshots individuais, sem expor dados na consulta publica.
    $check = $pdo->prepare('SELECT colaborador_id, competencia, sha256, SHA2(snapshot_json, 256) AS actual FROM rda_emissoes WHERE codigo = ?');
    foreach ($items as $i => $item) {
        $expected = $s['items'][$i];
        if ((int)$item['colaborador_id'] !== (int)$expected['user_id'] || $item['codigo_individual'] !== $expected['code'] || !hash_equals($item['sha256_individual'], $expected['sha256'])) report_error(409, 'Composicao do consolidado divergente.');
        $check->execute([$item['codigo_individual']]);
        $individual = $check->fetch();
        if (!$individual || (int)$individual['colaborador_id'] !== (int)$item['colaborador_id'] || $individual['competencia'] !== $s['period'] || !hash_equals($expected['sha256'], $individual['sha256']) || !hash_equals($individual['sha256'], $individual['actual'])) report_error(409, 'RDA individual com divergencia de integridade.');
    }
    $stmt = $pdo->prepare('SELECT COUNT(*) AS latest_revision, COALESCE(SUM(id <= ?),0) AS revision FROM rda_consolidados WHERE gerencia_id = ? AND competencia = ? AND escopo = ?');
    $stmt->execute([$row['id'], $row['gerencia_id'], $row['competencia'], $row['escopo']]);
    $v = $stmt->fetch();
    return ['snapshot'=>$s, 'sha256'=>$row['sha256'], 'hash_conteudo'=>$row['hash_conteudo'], 'revision'=>(int)$v['revision'], 'latest_revision'=>(int)$v['latest_revision']];
}

// Novas emissoes compartilham o escopo ALL, inclusive ID 0.
function rda_group_effective_scope(array $actor, int $group): string {
    return rda_group_scope($actor);
}

// Autoriza a emissao individual apenas dentro de uma gerencia real.
// Valida a associacao para emissoes em contexto de gerencia.
function rda_group_can_issue_member(PDO $pdo, array $actor, int $group, int $target): bool {
    if ($group <= 0 || !in_array((int)($actor['profile_id'] ?? 0), [4,11], true)) return false;
    $stmt = $pdo->prepare("SELECT 1 FROM glpi_plugin_fields_useragrupamentos p
        JOIN glpi_users u ON u.id = p.items_id
        JOIN glpi_plugin_fields_gerencialotaofielddropdowns g ON g.id = p.plugin_fields_gerencialotaofielddropdowns_id
        WHERE p.itemtype = 'User' AND u.is_deleted = 0 AND u.id = ? AND g.id = ?
          AND p.id = (SELECT MAX(a.id) FROM glpi_plugin_fields_useragrupamentos a WHERE a.items_id = u.id AND a.itemtype = 'User') LIMIT 1");
    $stmt->execute([$target, $group]);
    return (bool)$stmt->fetchColumn();
}

function rda_group_can_read(PDO $pdo, array $actor, array $record): bool {
    // A permissao global permite consultar snapshots historicos, inclusive parciais.
    // O escopo gravado e o hash permanecem intactos.
    rda_group_scope($actor);
    return true;
}

function rda_group_authorize(PDO $pdo, array $actor, array $record): void {
    if (!rda_group_can_read($pdo, $actor, $record)) report_error(403, 'Acesso negado ao consolidado.');
}
function rda_group_event(PDO $pdo, array $actor, string $code, string $event): void {
    $issuer = rda_person($pdo, (int)$actor['id']);
    $stmt = $pdo->prepare('INSERT INTO rda_consolidado_eventos (codigo, evento, ocorrido_em_utc, usuario_id, usuario_login, usuario_nome, perfil, ip, navegador) VALUES (?, ?, UTC_TIMESTAMP(6), ?, ?, ?, ?, ?, ?)');
    $stmt->execute([$code,$event,$actor['id'],$issuer['username'],$issuer['name'],$actor['profile'],$_SERVER['REMOTE_ADDR'] ?? '',mb_substr($_SERVER['HTTP_USER_AGENT'] ?? '',0,500)]);
}

