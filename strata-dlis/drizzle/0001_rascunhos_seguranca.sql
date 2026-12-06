-- Rascunhos: lista rápida por dono/status (status "draft" não exige alteração de esquema).
CREATE INDEX IF NOT EXISTS `files_owner_status_idx` ON `files` (`owner_id`,`status`);--> statement-breakpoint
-- Limite de tentativas (login, cadastro, recuperação, uploads).
CREATE TABLE IF NOT EXISTS `rate_limits` (
	`key` text PRIMARY KEY NOT NULL,
	`window_start` integer NOT NULL,
	`count` integer NOT NULL
);--> statement-breakpoint
-- Trilha de auditoria de ações administrativas e exclusões.
CREATE TABLE IF NOT EXISTS `audit_log` (
	`id` text PRIMARY KEY NOT NULL,
	`actor_id` text NOT NULL,
	`action` text NOT NULL,
	`target` text,
	`detail` text,
	`request_id` text,
	`created_at` text NOT NULL
);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `audit_log_created_idx` ON `audit_log` (`created_at`);
