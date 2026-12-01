-- +goose Up
ALTER TABLE debates
    ADD COLUMN pro_speaks_first TINYINT(1) NOT NULL DEFAULT 1,
    ADD COLUMN opening_status VARCHAR(16) NOT NULL DEFAULT 'not_required',
    ADD COLUMN opening_content TEXT NULL,
    ADD COLUMN opening_model_name VARCHAR(255) NULL,
    ADD CONSTRAINT ck_debates_opening_status
        CHECK (opening_status IN ('not_required', 'pending', 'generating', 'completed', 'failed'));

-- +goose Down
ALTER TABLE debates
    DROP CHECK ck_debates_opening_status,
    DROP COLUMN opening_model_name,
    DROP COLUMN opening_content,
    DROP COLUMN opening_status,
    DROP COLUMN pro_speaks_first;
