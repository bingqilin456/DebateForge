GRANT SELECT, INSERT ON `siyige_demo`.`users` TO 'siyige_demo_app'@'%';
GRANT SELECT, INSERT, DELETE ON `siyige_demo`.`auth_sessions` TO 'siyige_demo_app'@'%';
GRANT SELECT ON `siyige_demo`.`topics` TO 'siyige_demo_app'@'%';
GRANT SELECT, INSERT, UPDATE ON `siyige_demo`.`debates` TO 'siyige_demo_app'@'%';
GRANT SELECT, INSERT, UPDATE ON `siyige_demo`.`debate_turns` TO 'siyige_demo_app'@'%';
GRANT SELECT, INSERT ON `siyige_demo`.`messages` TO 'siyige_demo_app'@'%';
GRANT SELECT, INSERT, UPDATE ON `siyige_demo`.`debate_summaries` TO 'siyige_demo_app'@'%';
GRANT SELECT, INSERT, UPDATE ON `siyige_demo`.`debate_strategies` TO 'siyige_demo_app'@'%';

-- Neon 五页面与训练赛使用的批注、训练、裁决和社区表。
GRANT SELECT, INSERT, UPDATE ON `siyige_demo`.`turn_annotations` TO 'siyige_demo_app'@'%';
GRANT SELECT, INSERT, UPDATE ON `siyige_demo`.`debate_reviews` TO 'siyige_demo_app'@'%';
GRANT SELECT, INSERT ON `siyige_demo`.`debate_steps` TO 'siyige_demo_app'@'%';
GRANT SELECT, INSERT, UPDATE ON `siyige_demo`.`debate_step_claims` TO 'siyige_demo_app'@'%';
GRANT SELECT, INSERT, UPDATE ON `siyige_demo`.`training_annotations` TO 'siyige_demo_app'@'%';
GRANT SELECT, INSERT, UPDATE ON `siyige_demo`.`training_issue_states` TO 'siyige_demo_app'@'%';
GRANT SELECT, INSERT, UPDATE ON `siyige_demo`.`training_repractice_states` TO 'siyige_demo_app'@'%';
GRANT SELECT, INSERT, UPDATE ON `siyige_demo`.`neon_judges` TO 'siyige_demo_app'@'%';
GRANT SELECT, INSERT, UPDATE ON `siyige_demo`.`neon_cup_players` TO 'siyige_demo_app'@'%';
GRANT SELECT, INSERT ON `siyige_demo`.`neon_elo_entries` TO 'siyige_demo_app'@'%';
GRANT SELECT, INSERT, UPDATE ON `siyige_demo`.`neon_verdicts` TO 'siyige_demo_app'@'%';
GRANT SELECT, INSERT, UPDATE ON `siyige_demo`.`neon_topics` TO 'siyige_demo_app'@'%';
GRANT SELECT, INSERT, UPDATE ON `siyige_demo`.`neon_opponents` TO 'siyige_demo_app'@'%';
GRANT SELECT, INSERT, UPDATE ON `siyige_demo`.`neon_public_reports` TO 'siyige_demo_app'@'%';
GRANT SELECT, INSERT, UPDATE ON `siyige_demo`.`neon_dojo_attempts` TO 'siyige_demo_app'@'%';
GRANT SELECT, INSERT, UPDATE ON `siyige_demo`.`neon_profiles` TO 'siyige_demo_app'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON `siyige_demo`.`user_model_settings` TO 'siyige_demo_app'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON `siyige_demo`.`neon_judge_models` TO 'siyige_demo_app'@'%';
