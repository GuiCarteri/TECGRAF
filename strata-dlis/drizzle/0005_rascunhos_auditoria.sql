-- Rascunhos de publicação (status "draft"): lista rápida por dono/status.
CREATE INDEX IF NOT EXISTS `files_owner_status_idx` ON `files` (`owner_id`,`status`);--> statement-breakpoint
-- Trilha de auditoria de ações administrativas.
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
