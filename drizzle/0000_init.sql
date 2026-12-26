CREATE TABLE `absences` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`batch_id` text(36) NOT NULL,
	`teacher_id` integer NOT NULL,
	`date` text NOT NULL,
	`period_from` integer NOT NULL,
	`period_to` integer NOT NULL,
	`type` text(20) NOT NULL,
	`reason` text,
	`created_by` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`teacher_id`) REFERENCES `teachers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `absences_date` ON `absences` (`date`);--> statement-breakpoint
CREATE INDEX `absences_teacher` ON `absences` (`teacher_id`);--> statement-breakpoint
CREATE TABLE `change_bundles` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text(20) NOT NULL,
	`summary` text NOT NULL,
	`note` text,
	`status` text(12) DEFAULT 'confirmed' NOT NULL,
	`created_by` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`cancelled_at` integer,
	`forced` integer DEFAULT false NOT NULL,
	`warnings` text DEFAULT '[]' NOT NULL,
	`absence_type` text(20),
	`absence_batch_id` text(36),
	`notified` integer DEFAULT true NOT NULL,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `change_requests` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`requested_by` integer NOT NULL,
	`teacher_id` integer NOT NULL,
	`lesson_id` integer NOT NULL,
	`date` text NOT NULL,
	`kind` text(20) NOT NULL,
	`ops` text NOT NULL,
	`summary` text NOT NULL,
	`merits` text DEFAULT '[]' NOT NULL,
	`warnings` text DEFAULT '[]' NOT NULL,
	`absence_type` text(20),
	`absence_batch_id` text(36),
	`reason` text,
	`status` text(12) DEFAULT 'pending' NOT NULL,
	`admin_comment` text,
	`decided_by` integer,
	`decided_at` integer,
	`bundle_id` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`requested_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`teacher_id`) REFERENCES `teachers`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`lesson_id`) REFERENCES `lessons`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`decided_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`bundle_id`) REFERENCES `change_bundles`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `requests_status` ON `change_requests` (`status`);--> statement-breakpoint
CREATE INDEX `requests_teacher` ON `change_requests` (`teacher_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `requests_open_occurrence` ON `change_requests` (`lesson_id`,`date`) WHERE status in ('pending', 'approved');--> statement-breakpoint
CREATE TABLE `classes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`grade` integer NOT NULL,
	`number` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `classes_grade_number` ON `classes` (`grade`,`number`);--> statement-breakpoint
CREATE TABLE `day_plans` (
	`date` text PRIMARY KEY NOT NULL,
	`weekday` integer NOT NULL,
	`created_by` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text(30) NOT NULL,
	`date_from` text NOT NULL,
	`date_to` text NOT NULL,
	`periods` text DEFAULT '[]' NOT NULL,
	`scope` text(10) DEFAULT 'all' NOT NULL,
	`grades` text DEFAULT '[]' NOT NULL,
	`class_ids` text DEFAULT '[]' NOT NULL,
	`cancels_lessons` integer DEFAULT false NOT NULL,
	`locks_swaps` integer DEFAULT false NOT NULL,
	`skips` text DEFAULT '[]' NOT NULL,
	`note` text,
	`created_by` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`updated_at` integer,
	`cancelled_at` integer,
	`cancelled_by` integer,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`cancelled_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `events_range` ON `events` (`date_from`,`date_to`);--> statement-breakpoint
CREATE TABLE `lesson_classes` (
	`lesson_id` integer NOT NULL,
	`class_id` integer NOT NULL,
	PRIMARY KEY(`lesson_id`, `class_id`),
	FOREIGN KEY (`lesson_id`) REFERENCES `lessons`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`class_id`) REFERENCES `classes`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `lesson_overrides` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`bundle_id` integer NOT NULL,
	`lesson_id` integer NOT NULL,
	`date` text NOT NULL,
	`target_date` text,
	`target_period` integer,
	`teacher_id` integer,
	`subject_id` integer,
	`room_id` integer,
	`status` text(12) DEFAULT 'normal' NOT NULL,
	`removed` integer DEFAULT false NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`replaced_by` integer,
	FOREIGN KEY (`bundle_id`) REFERENCES `change_bundles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`lesson_id`) REFERENCES `lessons`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`teacher_id`) REFERENCES `teachers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`subject_id`) REFERENCES `subjects`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`replaced_by`) REFERENCES `change_bundles`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `overrides_date` ON `lesson_overrides` (`date`);--> statement-breakpoint
CREATE INDEX `overrides_target_date` ON `lesson_overrides` (`target_date`);--> statement-breakpoint
CREATE INDEX `overrides_bundle` ON `lesson_overrides` (`bundle_id`);--> statement-breakpoint
CREATE INDEX `overrides_replaced_by` ON `lesson_overrides` (`replaced_by`);--> statement-breakpoint
CREATE UNIQUE INDEX `overrides_active_occurrence` ON `lesson_overrides` (`lesson_id`,`date`) WHERE active;--> statement-breakpoint
CREATE TABLE `lessons` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`weekday` integer NOT NULL,
	`period` integer NOT NULL,
	`subject_id` integer NOT NULL,
	`teacher_id` integer NOT NULL,
	`room_id` integer,
	`group_name` text(50),
	`display_class_id` integer,
	`valid_from` text,
	`valid_to` text,
	FOREIGN KEY (`subject_id`) REFERENCES `subjects`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`teacher_id`) REFERENCES `teachers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`room_id`) REFERENCES `rooms`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`display_class_id`) REFERENCES `classes`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `lessons_slot` ON `lessons` (`weekday`,`period`);--> statement-breakpoint
CREATE INDEX `lessons_teacher` ON `lessons` (`teacher_id`);--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`title` text NOT NULL,
	`body` text NOT NULL,
	`url` text,
	`read_at` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `notifications_user` ON `notifications` (`user_id`);--> statement-breakpoint
CREATE TABLE `notify_tokens` (
	`user_id` integer PRIMARY KEY NOT NULL,
	`token_hash` text(64) NOT NULL,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	`last_seen_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notify_tokens_hash` ON `notify_tokens` (`token_hash`);--> statement-breakpoint
CREATE TABLE `periods` (
	`number` integer PRIMARY KEY NOT NULL,
	`start_time` text(5) NOT NULL,
	`end_time` text(5) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `rooms` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text(50) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `sessions` (
	`id` text(64) PRIMARY KEY NOT NULL,
	`user_id` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`shared` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `settings` (
	`id` integer PRIMARY KEY DEFAULT 1 NOT NULL,
	`school_name` text(100) DEFAULT '우리고등학교' NOT NULL,
	`term_start` text,
	`term_end` text,
	`past_terms` text DEFAULT '[]' NOT NULL,
	`periods_per_day` text DEFAULT '[7,7,7,7,7]' NOT NULL,
	`max_daily_lessons` integer DEFAULT 5 NOT NULL,
	`max_consecutive_lessons` integer DEFAULT 3 NOT NULL,
	`school_level` text(10) DEFAULT 'high' NOT NULL,
	`lesson_minutes` integer DEFAULT 50 NOT NULL,
	`logo` text,
	`allow_extra_slots` integer DEFAULT false NOT NULL,
	`show_absence_type` integer DEFAULT true NOT NULL,
	`approval_line` text DEFAULT '["담당","교무부장","교감","교장"]' NOT NULL,
	`auto_apply` integer DEFAULT true NOT NULL,
	`public_key` text(40),
	`board_show_teachers` integer DEFAULT true NOT NULL,
	`last_backup_at` integer
);
--> statement-breakpoint
CREATE TABLE `subjects` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text(50) NOT NULL,
	`short_name` text(10),
	`is_creative` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE `teacher_blocks` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`teacher_id` integer NOT NULL,
	`weekday` integer NOT NULL,
	`period` integer NOT NULL,
	`label` text(30),
	FOREIGN KEY (`teacher_id`) REFERENCES `teachers`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `teacher_blocks_slot` ON `teacher_blocks` (`teacher_id`,`weekday`,`period`);--> statement-breakpoint
CREATE TABLE `teachers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text(50) NOT NULL,
	`department` text(50),
	`active` integer DEFAULT true NOT NULL,
	`homeroom_class_id` integer,
	`note` text,
	`sort_order` integer,
	FOREIGN KEY (`homeroom_class_id`) REFERENCES `classes`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`login_id` text(50) NOT NULL,
	`name` text(50) NOT NULL,
	`password_hash` text NOT NULL,
	`role` text(10) DEFAULT 'teacher' NOT NULL,
	`can_manage_events` integer DEFAULT false NOT NULL,
	`must_change_password` integer DEFAULT false NOT NULL,
	`teacher_id` integer,
	`created_at` integer DEFAULT (cast(unixepoch('subsec') * 1000 as integer)) NOT NULL,
	FOREIGN KEY (`teacher_id`) REFERENCES `teachers`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_login_id_unique` ON `users` (`login_id`);