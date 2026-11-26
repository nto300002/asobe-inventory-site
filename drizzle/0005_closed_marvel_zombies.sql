DROP INDEX `items_name_unique`;--> statement-breakpoint
ALTER TABLE `items` ADD `business_type` text DEFAULT 'シルク' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `items_business_name_unique` ON `items` (`business_type`,`name`);