-- Revisada: a fonte de verdade e exclusivamente o cadastro de usuarios do GLPI.
-- Executar mesmo se a versao anterior desta migracao tiver sido aplicada.
USE glpi_tec;
GRANT SELECT ON glpi_tec.glpi_locations TO 'report_tec'@'192.168.0.239';
-- A gerencia nativa ja tem GRANT SELECT na migracao 003.
-- Nenhuma tabela de lotacao do RDA e criada. Nao remover dados antigos sem backup.
