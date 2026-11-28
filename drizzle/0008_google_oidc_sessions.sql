ALTER TABLE `app_sessions` ADD COLUMN `email` text NOT NULL DEFAULT '';
--> statement-breakpoint
ALTER TABLE `app_sessions` ADD COLUMN `display_name` text NOT NULL DEFAULT '';
--> statement-breakpoint
CREATE TABLE `oidc_auth_states` (
	`state_hash` text PRIMARY KEY NOT NULL,
	`nonce` text NOT NULL,
	`code_verifier` text NOT NULL,
	`return_to` text NOT NULL,
	`expires_at_ms` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `oidc_auth_states_expires_idx` ON `oidc_auth_states` (`expires_at_ms`);
