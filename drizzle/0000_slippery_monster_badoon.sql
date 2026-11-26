CREATE TABLE `daily_inventory` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`item_id` integer NOT NULL,
	`date` text NOT NULL,
	`supplier` text DEFAULT '' NOT NULL,
	`required` integer DEFAULT 0 NOT NULL,
	`current` integer DEFAULT 0 NOT NULL,
	`unit` text DEFAULT '個' NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `items`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `daily_inventory_item_date_unique` ON `daily_inventory` (`item_id`,`date`);--> statement-breakpoint
CREATE INDEX `daily_inventory_item_date_idx` ON `daily_inventory` (`item_id`,`date`);--> statement-breakpoint
CREATE INDEX `daily_inventory_date_idx` ON `daily_inventory` (`date`);--> statement-breakpoint
CREATE TABLE `items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`created_on` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `items_name_unique` ON `items` (`name`);