-- Revisada: gerencia e localizacao fisica da gerencia sao campos dinamicos do GLPI (Fields).
-- Executar mesmo se uma versao anterior desta migracao tiver sido aplicada.
USE glpi_tec;
GRANT SELECT ON glpi_tec.glpi_plugin_fields_localizacofisicagerenciafielddropdowns TO 'report_tec'@'192.168.0.239';
-- A gerencia e o agrupamento ja possuem SELECT nas migracoes anteriores.
-- Nao consultar glpi_users.locations_id; nenhum cadastro paralelo e criado ou alterado.
