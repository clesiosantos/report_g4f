<?php
// Teste de regressao: os dois campos dinamicos do cadastro GLPI sao a fonte unica.
$root=dirname(__DIR__);
$paths=['report_data.php','consolidated_data.php','subordinates.php','login.php'];
foreach ($paths as $path) {
    $sql=file_get_contents($root.'/public/api/'.$path);
    foreach (['glpi_users','glpi_plugin_fields_useragrupamentos','glpi_plugin_fields_gerencialotaofielddropdowns',
        'glpi_plugin_fields_localizacofisicagerenciafielddropdowns','p.plugin_fields_localizacofisicagerenciafielddropdowns_id'] as $expected) {
        if (!str_contains($sql,$expected)) throw new RuntimeException("$path nao consulta $expected");
    }
    foreach (['rda_lotacoes','glpi_locations','u.locations_id'] as $wrong) {
        if (str_contains($sql,$wrong)) throw new RuntimeException("$path utiliza fonte incorreta: $wrong");
    }
}
$migration=file_get_contents($root.'/sql/004_rda_lotacoes.sql');
if (!str_contains($migration,'GRANT SELECT ON glpi_tec.glpi_plugin_fields_localizacofisicagerenciafielddropdowns') ||
    preg_match('/CREATE\s+TABLE/i',$migration)) throw new RuntimeException('Migracao incorreta');
$api=file_get_contents($root.'/public/api/consolidated.php');
if (!str_contains($api,"'lotacao_source'=>'glpi_fields'") ||
    !str_contains($api,"Atualize a pagina do RDA. Novas emissoes usam os filtros")) throw new RuntimeException('API de lotacao inconsistente');
echo "Campos dinamicos GLPI OK\n";
