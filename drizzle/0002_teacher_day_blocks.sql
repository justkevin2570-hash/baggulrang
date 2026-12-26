CREATE TABLE `teacher_day_blocks` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`teacher_id` integer NOT NULL,
	`date` text NOT NULL,
	`period` integer NOT NULL,
	`label` text(30),
	FOREIGN KEY (`teacher_id`) REFERENCES `teachers`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `teacher_day_blocks_slot` ON `teacher_day_blocks` (`teacher_id`,`date`,`period`);