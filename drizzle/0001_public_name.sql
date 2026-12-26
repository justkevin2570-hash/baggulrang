ALTER TABLE `teachers` ADD `public_name` text(20);--> statement-breakpoint
ALTER TABLE `teachers` ADD `public_name_auto` integer DEFAULT true NOT NULL;