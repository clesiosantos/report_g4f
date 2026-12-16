<?php
require_once __DIR__ . '/../public/api/auth.php';
require_once __DIR__ . '/../public/api/consolidated_data.php';

function check_lot(bool $condition, string $message): void {
    if (!$condition) throw new RuntimeException($message);
}
check_lot(rda_filter_scope('', '') === 'ALL', 'Escopo geral');
$one = rda_filter_scope('GIO/EXEMPLO','PRÉDIO A');
check_lot(strlen($one) === 64 && str_starts_with($one,'RDA:'), 'Formato do escopo');
check_lot($one === rda_filter_scope('GIO/EXEMPLO','PRÉDIO A'), 'Escopo determinístico');
check_lot($one !== rda_filter_scope('GIO/EXEMPLO','PRÉDIO B'), 'Prédios distintos');
check_lot($one !== rda_filter_scope('GIO/EXEMPLO',''), 'Escopo de gerência distinto de prédio');
check_lot($one !== rda_filter_scope('','PRÉDIO A'), 'Escopo de prédio distinto de gerência');
check_lot(rda_filter_scope('A/B','C') !== rda_filter_scope('A','B/C'), 'Sem colisão por separadores');
check_lot(rda_filter_matches('TECAB','TECAB'), 'Local exato');
check_lot(!rda_filter_matches('TECAB 2','TECAB'), 'Não admite substring');
check_lot(rda_filter_matches('', ''), 'Sem filtro inclui não cadastrados');
check_lot(rda_filter_matches('', RDA_UNASSIGNED), 'Filtro não informada');
check_lot(!rda_filter_matches('TECAB', RDA_UNASSIGNED), 'Não inclui local preenchido');
foreach ([4,11,3,6,8,10] as $profile) {
    check_lot(report_has_global_rda_access(['profile_id'=>$profile]) === in_array($profile,[4,11],true), 'Permissão incorreta');
}
echo "Filtros de lotação do RDA OK\n";
