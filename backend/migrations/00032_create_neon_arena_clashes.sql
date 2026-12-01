-- +goose Up
CREATE TABLE neon_arena_clashes (
    debate_id BIGINT UNSIGNED NOT NULL,
    round_no INT UNSIGNED NOT NULL,
    clash_title VARCHAR(96) NOT NULL,
    user_point VARCHAR(384) NOT NULL,
    assistant_point VARCHAR(384) NOT NULL,
    clash_status VARCHAR(16) NOT NULL,
    model_name VARCHAR(255) NULL,
    created_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    updated_at DATETIME(6) NOT NULL DEFAULT CURRENT_TIMESTAMP(6),
    PRIMARY KEY (debate_id, round_no),
    CONSTRAINT fk_neon_arena_clash_debate FOREIGN KEY (debate_id) REFERENCES debates (id) ON DELETE CASCADE,
    CONSTRAINT ck_neon_arena_clash_round CHECK (round_no >= 1),
    CONSTRAINT ck_neon_arena_clash_title CHECK (CHAR_LENGTH(clash_title) BETWEEN 1 AND 24),
    CONSTRAINT ck_neon_arena_clash_user CHECK (CHAR_LENGTH(user_point) BETWEEN 1 AND 90),
    CONSTRAINT ck_neon_arena_clash_assistant CHECK (CHAR_LENGTH(assistant_point) BETWEEN 1 AND 90),
    CONSTRAINT ck_neon_arena_clash_status CHECK (clash_status IN ('激烈胶着', '正方占优', '反方占优', '势均力敌'))
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_0900_ai_ci;

-- +goose Down
DROP TABLE neon_arena_clashes;
