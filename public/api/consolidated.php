<?php
require_once __DIR__ . '/auth.php';
require_once __DIR__ . '/db.php';
require_once __DIR__ . '/report_data.php';
require_once __DIR__ . '/consolidated_data.php';
$actor = report_actor($pdo);
$scope = rda_group_scope($actor);
$lock = null;
try {
    if ($_SERVER['REQUEST_METHOD'] === 'GET') {
        if (isset($_GET['code'])) {
            $record = rda_group_find($pdo, rda_code($_GET['code']));
            if (!$record) report_error(404, 'Consolidado nao encontrado.');
            rda_group_authorize($pdo, $actor, $record);
            if (isset($_GET['individual_code'])) {
                $individualCode = rda_code($_GET['individual_code']);
                $linked = null;
                foreach ($record['snapshot']['items'] as $item) {
                    if ($item['code'] === $individualCode) { $linked = $item; break; }
                }
                if (!$linked) report_error(403, 'RDA nao pertence a este consolidado.');
                $individual = rda_find($pdo, $individualCode);
                if (!hash_equals($linked['sha256'], $individual['sha256'])) report_error(409, 'Integridade individual divergente.');
                echo json_encode($individual, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
                exit;
            }
            echo json_encode($record, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
            exit;
        }
        $filtered = ($_GET['filter_mode'] ?? '') === '1';
        $management = $filtered ? rda_filter_value($_GET['management'] ?? '') : '';
        $building = $filtered ? rda_filter_value($_GET['building'] ?? '') : '';
        $group = filter_var($_GET['group_id'] ?? 0, FILTER_VALIDATE_INT, ['options'=>['min_range'=>0]]);
        if ($group === false) report_error(400, 'Gerencia invalida.');
        if ($filtered && $group !== 0) report_error(400, 'Selecione a lotacao do RDA ou a gerencia GLPI.');
        $scope = $filtered ? rda_filter_scope($management,$building) : rda_group_effective_scope($actor, $group);
        if (isset($_GET['history'])) {
            $period = is_string($_GET['period'] ?? null) ? $_GET['period'] : '';
            if ((!isset($_GET['group_id']) && !$filtered) || !$period) report_error(400, 'Informe gerencia e competencia.');
            $page = filter_var($_GET['page'] ?? 1,FILTER_VALIDATE_INT,['options'=>['min_range'=>1,'max_range'=>100000]]);
            if (!$page) report_error(400,'Pagina invalida.');
            $offset = ($page-1)*20;
            // Inclui emissoes globais e parciais antigas sem alterar seus escopos.
            $allHistory = $filtered && ($_GET['history_all'] ?? '') === '1';
            $exact = $filtered && !$allHistory && $scope !== 'ALL';
            $where = $allHistory ? '1=1' : ($exact ? 'escopo = ?' : "escopo NOT LIKE 'RDA:%'");
            // Historico de todos os filtros inclui tambem gerencias GLPI antigas por ID,
            // mesmo quando todos os colaboradores foram transferidos para novos cadastros.
            $groupFilter = $allHistory ? '' : 'gerencia_id=? AND ';
            $stmt = $pdo->prepare("SELECT codigo, emitido_em_utc, id FROM rda_consolidados WHERE $groupFilter competencia=? AND $where ORDER BY id DESC LIMIT 21 OFFSET $offset");
            $stmt->execute($allHistory ? [$period] : ($exact ? [$group,$period,$scope] : [$group,$period]));
            $rows=$stmt->fetchAll();
            $items=[];
            foreach (array_slice($rows,0,20) as $row) {
                $r=rda_group_find($pdo,$row['codigo']);
                // O acesso ao historico exige perfil global autorizado.
                if(rda_group_can_read($pdo,$actor,$r)) $items[]=['code'=>$row['codigo'],'issued_at'=>$r['snapshot']['issued_at'],'revision'=>$r['revision'],'latest_revision'=>$r['latest_revision'],'count'=>count($r['snapshot']['items']),'group_name'=>$r['snapshot']['group_name'],'building_name'=>$r['snapshot']['building_name'] ?? '', 'partial'=>$r['snapshot']['scope']!=='ALL' && !str_starts_with($r['snapshot']['scope'],'RDA:')];
            }
            echo json_encode(['items'=>$items,'has_more'=>count($rows)>20]);
            exit;
        }
        if ($filtered) {
            $rows = rda_filtered_members($pdo,$actor,$management,$building);
            echo json_encode(array_map(fn($r)=>['id'=>(int)$r['id'],'name'=>$r['name'],'active'=>(bool)$r['is_active'],'gerencia'=>$r['gerencia'],'localizacao_fisica'=>$r['localizacao_fisica']],$rows),JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        } elseif (isset($_GET['group_id'])) {
            $rows = rda_consolidated_members($pdo, $actor, $group);
            echo json_encode(array_map(fn($r)=>['id'=>(int)$r['id'],'name'=>$r['name'],'active'=>(bool)$r['is_active']],$rows),JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        } else {
            $rows = rda_group_members($pdo, $actor);
            $groups=[];
            // A lista vem do dropdown nativo e inclui gerencias atualmente sem pessoas,
            // para que os seus consolidados antigos continuem consultaveis.
            $registered=$pdo->query('SELECT id,name FROM glpi_plugin_fields_gerencialotaofielddropdowns WHERE id > 0 ORDER BY name,id')->fetchAll();
            foreach($registered as $g) {
                $id=(int)$g['id'];
                $groups[$id]=['id'=>$id,'name'=>$g['name'],'count'=>0];
            }
            foreach($rows as $r) {
                $id=(int)$r['group_id'];
                if(!isset($groups[$id])) $groups[$id]=['id'=>$id,'name'=>$r['group_name'],'count'=>0];
                $groups[$id]['count']++;
            }
            $all = ['id'=>0,'name'=>'Todas as gerências','count'=>count(rda_all_members($pdo,$actor))];
            echo json_encode(array_merge([$all],array_values($groups)),JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
        }
        exit;
    }
    report_method('POST');
    if (strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0])) !== 'application/json') report_error(415, 'Envie JSON.');
    $input=json_decode(file_get_contents('php://input'),true);
    if(!is_array($input)) report_error(400,'Solicitacao invalida.');
    if(($input['action'] ?? '') === 'reprint') {
        $r=rda_group_find($pdo,rda_code($input['code'] ?? null));
        if(!$r) report_error(404,'Consolidado nao encontrado.');
        rda_group_authorize($pdo,$actor,$r);
        rda_group_event($pdo,$actor,$r['snapshot']['code'],'REIMPRESSAO_SOLICITADA');
        echo json_encode(['ok'=>true]);
        exit;
    }
    $group=filter_var($input['group_id'] ?? -1,FILTER_VALIDATE_INT,['options'=>['min_range'=>0]]);
    $period=is_string($input['period'] ?? null)?trim($input['period']):'';
    $codes=$input['codes'] ?? null;
    if($group === false || !$period || strlen($period)>255 || !is_array($codes)) report_error(400,'Gerencia, competencia e emissoes obrigatorias.');
    $filtered = ($input['filter_mode'] ?? false) === true || $group === 0;
    $management = $filtered ? rda_filter_value($input['management'] ?? '') : '';
    $building = $filtered ? rda_filter_value($input['building'] ?? '') : '';
    if ($filtered && $group !== 0) report_error(400, 'Filtro de lotacao invalido.');
    $scope = $filtered ? rda_filter_scope($management,$building) : rda_group_effective_scope($actor, $group);
    $stmt=$pdo->prepare('SELECT periodo FROM calendario WHERE periodo=? ORDER BY data LIMIT 1');
    $stmt->execute([$period]);
    $period=$stmt->fetchColumn();
    if(!$period) report_error(400,'Competencia inexistente.');
    $name=hash('sha256','rda-group:'.$group.':'.$period.':'.$scope);
    $stmt=$pdo->prepare('SELECT GET_LOCK(?,10)');
    $stmt->execute([$name]);
    if((int)$stmt->fetchColumn()!==1) report_error(503,'Consolidacao em andamento.');
    $lock=$name;
    $pdo->beginTransaction();
    $members=$filtered ? rda_filtered_members($pdo,$actor,$management,$building) : rda_consolidated_members($pdo,$actor,$group);
    if(!$members || count($codes)!==count($members)) report_error(409,'A composicao da gerencia mudou. Gere novamente.');
    $items=[];
    $stmt=$pdo->prepare('SELECT codigo FROM rda_emissoes WHERE colaborador_id=? AND competencia=? ORDER BY id DESC LIMIT 1');
    foreach($members as $member) {
        $id=(int)$member['id'];
        if($group === 0 && !report_can_view($pdo,$actor,$id)) report_error(403,'Acesso negado ao colaborador.');
        $code=rda_code($codes[(string)$id] ?? null);
        $stmt->execute([$id,$period]);
        if($stmt->fetchColumn()!==$code) report_error(409,'Existe uma emissao individual mais recente. Gere novamente.');
        $r=rda_find($pdo,$code);
        if((int)$r['snapshot']['user']['id']!==$id || $r['snapshot']['period']!==$period) report_error(409,'Emissao individual incompativel.');
        if ($filtered && (($r['snapshot']['user']['gerencia'] ?? '') !== $member['gerencia'] ||
            ($r['snapshot']['user']['localizacao_fisica'] ?? null) !== $member['localizacao_fisica'])) {
            report_error(409,'A lotacao do colaborador mudou. Gere novamente.');
        }
        $item=['user_id'=>$id,'name'=>$r['snapshot']['user']['name'],'code'=>$code,'sha256'=>$r['sha256'],'revision'=>$r['revision'],'ticket_count'=>count($r['snapshot']['tickets'])];
        if ($group === 0) $item['gerencia'] = $r['snapshot']['user']['gerencia'] ?? '';
        if ($filtered) $item['localizacao_fisica'] = $r['snapshot']['user']['localizacao_fisica'] ?? '';
        $items[]=$item;
    }
    $content=['contract'=>RDA_CONTRACT,'group_id'=>$group,'group_name'=>($group === 0 ? 'Todas as gerências' : $members[0]['group_name']),'period'=>$period,'scope'=>$scope,'items'=>$items];
    if ($filtered) {
        $content['group_name'] = rda_filter_label($management, 'Todas as gerências');
        $content['management_filter'] = $management;
        $content['building_filter'] = $building;
        $content['building_name'] = rda_filter_label($building, 'Todas as localizações');
    }
    $hash=hash('sha256',json_encode(rda_canonical($content),JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR));
    $stmt=$pdo->prepare('SELECT codigo, hash_conteudo FROM rda_consolidados WHERE gerencia_id=? AND competencia=? AND escopo=? ORDER BY id DESC LIMIT 1');
    $stmt->execute([$group,$period,$scope]);
    $latest=$stmt->fetch();
    if($latest && hash_equals($latest['hash_conteudo'],$hash)) {
        $r=rda_group_find($pdo,$latest['codigo']);
        rda_group_event($pdo,$actor,$latest['codigo'],'REUTILIZACAO');
        $pdo->commit();
        echo json_encode($r+['reused'=>true],JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR);
        return;
    }
    $issuer=rda_person($pdo,(int)$actor['id']);
    $now=new DateTimeImmutable('now',new DateTimeZone('UTC'));
    $s=$content+['code'=>strtoupper(bin2hex(random_bytes(16))),'issued_at'=>$now->format('Y-m-d\TH:i:s\Z'),'issuer'=>['name'=>$issuer['name'],'username'=>$issuer['username'],'profile'=>$actor['profile']],'version'=>1];
    $json=json_encode($s,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES|JSON_THROW_ON_ERROR);
    $stmt=$pdo->prepare('INSERT INTO rda_consolidados (codigo,gerencia_id,competencia,escopo,emitido_em_utc,emissor_id,snapshot_json,sha256,hash_conteudo) VALUES (?,?,?,?,?,?,?,?,?)');
    $stmt->execute([$s['code'],$group,$period,$scope,$now->format('Y-m-d H:i:s'),$actor['id'],$json,hash('sha256',$json),$hash]);
    $batch=$pdo->lastInsertId();
    $stmt=$pdo->prepare('INSERT INTO rda_consolidados_itens (consolidado_id,ordem,colaborador_id,codigo_individual,sha256_individual) VALUES (?,?,?,?,?)');
    foreach($items as $i=>$item) $stmt->execute([$batch,$i+1,$item['user_id'],$item['code'],$item['sha256']]);
    rda_group_event($pdo,$actor,$s['code'],'EMISSAO');
    $r=rda_group_find($pdo,$s['code']);
    $pdo->commit();
    http_response_code(201);
    echo json_encode($r+['reused'=>false],JSON_UNESCAPED_UNICODE|JSON_THROW_ON_ERROR);
} catch(Throwable $e) {
    if($pdo->inTransaction()) $pdo->rollBack();
    error_log('RDA Tec: falha no consolidado: '.get_class($e));
    http_response_code(500);
    echo json_encode(['error'=>'Nao foi possivel processar o consolidado.']);
} finally {
    if($lock!==null) {
        $stmt=$pdo->prepare('SELECT RELEASE_LOCK(?)');
        $stmt->execute([$lock]);
    }
}

