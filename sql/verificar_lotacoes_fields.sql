-- Diagnostico somente leitura: mesma fonte/universo usados pelo lote RDA.
USE glpi_tec;
SHOW COLUMNS FROM glpi_plugin_fields_useragrupamentos LIKE 'plugin_fields_localizacofisicagerenciafielddropdowns_id';
SHOW COLUMNS FROM glpi_plugin_fields_localizacofisicagerenciafielddropdowns LIKE 'name';
SELECT COALESCE(NULLIF(TRIM(g.name), ''), 'Não informada') AS gerencia,
       COALESCE(NULLIF(TRIM(loc.name), ''), 'Não informada') AS localizacao_fisica,
       COUNT(*) AS colaboradores
FROM glpi_users u
LEFT JOIN glpi_plugin_fields_useragrupamentos p ON p.id = (
    SELECT MAX(a.id) FROM glpi_plugin_fields_useragrupamentos a
    WHERE a.items_id = u.id AND a.itemtype = 'User')
LEFT JOIN glpi_plugin_fields_gerencialotaofielddropdowns g
    ON g.id = p.plugin_fields_gerencialotaofielddropdowns_id AND g.id > 0
LEFT JOIN glpi_plugin_fields_localizacofisicagerenciafielddropdowns loc
    ON loc.id = p.plugin_fields_localizacofisicagerenciafielddropdowns_id AND loc.id > 0
WHERE u.id > 0 AND u.is_deleted = 0
  AND (g.id IS NOT NULL OR EXISTS (
    SELECT 1 FROM glpi_profiles_users pu WHERE pu.users_id = u.id AND pu.profiles_id IN (6,10,11)))
GROUP BY gerencia, localizacao_fisica
ORDER BY gerencia, localizacao_fisica;
