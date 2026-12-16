-- Cadastro exclusivamente do RDA; nao modifica usuarios, gerencias ou chamados GLPI.
USE glpi_tec;
CREATE TABLE IF NOT EXISTS rda_lotacoes (
    users_id INT UNSIGNED NOT NULL PRIMARY KEY,
    gerencia VARCHAR(255) NOT NULL,
    localizacao_fisica VARCHAR(255) NOT NULL,
    atualizado_em TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;
GRANT SELECT ON glpi_tec.rda_lotacoes TO 'report_tec'@'192.168.0.239';
