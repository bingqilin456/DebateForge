-- +goose Up
CREATE TABLE neon_usage_logs (
    id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
    user_id BIGINT UNSIGNED NOT NULL,
    provider VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    model VARCHAR(128) NOT NULL,
    scene VARCHAR(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
    input_tokens INT UNSIGNED NOT NULL DEFAULT 0,
    output_tokens INT UNSIGNED NOT NULL DEFAULT 0,
    estimated_cost_cny DECIMAL(10, 6) NOT NULL DEFAULT 0,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (id),
    INDEX idx_neon_usage_user_created (user_id, created_at),
    INDEX idx_neon_usage_user_scene (user_id, scene),
    CONSTRAINT fk_neon_usage_user FOREIGN KEY (user_id) REFERENCES users (id) ON DELETE CASCADE,
    CONSTRAINT ck_neon_usage_scene CHECK (scene IN ('debate', 'annotation', 'verdict', 'summary', 'arena_assist', 'dojo', 'repractice'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- +goose Down
DROP TABLE neon_usage_logs;
