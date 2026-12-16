<?php
// Teste de regressao da fonte de verdade: o RDA nao depende de tabela paralela.
$root=dirname(__DIR__);
$paths=['report_data.php','consolidated_data.php','subordinates.php','login.php'];
foreach ($paths as $path) {
    $sql=file_get_contents($root.'/public/api/'.$path);
    foreach (['glpi_users','glpi_plugin_fields_useragrupamentos','glpi_plugin_fields_gerencialotaofielddropdowns','glpi_locations','u.locations_id'] as $expected) {
        if (!str_contains($sql,$expected)) throw new RuntimeException("$path nao consulta $expected");
    }
    if (str_contains($sql,'rda_lotacoes')) throw new RuntimeException("$path depende de tabela paralela");
}
$migration=file_get_contents($root.'/sql/004_rda_lotacoes.sql');
if (!str_contains($migration,'GRANT SELECT ON glpi_tec.glpi_locations') ||
    preg_match('/CREATE\s+TABLE/i',$migration)) throw new RuntimeException('Migracao incorreta');
echo "Fonte nativa GLPI OK\n";
