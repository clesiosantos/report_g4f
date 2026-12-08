<?php
require_once __DIR__ . '/../public/api/auth.php';
require_once __DIR__ . '/../public/api/consolidated_data.php';
foreach ([4, 11, 10, 6, 8, 3, 0] as $id) {
    $expected = in_array($id, [4, 11], true);
    if (report_has_global_rda_access(['profile_id' => $id]) !== $expected) {
        throw new RuntimeException('Acesso global incorreto para perfil ' . $id);
    }
}
foreach ([4, 11] as $id) {
    foreach ([0, 1] as $group) {
        if (rda_group_effective_scope(['profile_id' => $id, 'id' => 99], $group) !== 'ALL') {
            throw new RuntimeException('Escopo consolidado incorreto');
        }
    }
}
echo "Permissoes globais RDA OK\n";
