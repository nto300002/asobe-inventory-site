CREATE TABLE `shortage_requests` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`item_id` integer NOT NULL,
	`inventory_date` text NOT NULL,
	`supplier` text DEFAULT '' NOT NULL,
	`application_date` text DEFAULT '' NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shortage_requests_item_date_unique` ON `shortage_requests` (`item_id`,`inventory_date`);--> statement-breakpoint
CREATE INDEX `shortage_requests_date_idx` ON `shortage_requests` (`inventory_date`);