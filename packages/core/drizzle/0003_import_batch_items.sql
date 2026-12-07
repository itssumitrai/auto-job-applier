ALTER TABLE `import_batches` ADD `status` text DEFAULT 'processing' NOT NULL;--> statement-breakpoint
ALTER TABLE `import_batches` ADD `items` text DEFAULT '[]' NOT NULL;