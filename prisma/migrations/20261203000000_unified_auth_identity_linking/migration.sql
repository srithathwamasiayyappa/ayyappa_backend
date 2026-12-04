-- Additive migration: Unified Auth, Mobile/Email Verification & Password Metadata
ALTER TABLE `app_users`
  ADD COLUMN `mobile_verified` BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN `email_verified` BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN `password_algo` VARCHAR(30) NULL,
  ADD COLUMN `password_updated_at` DATETIME(3) NULL,
  ADD COLUMN `apple_id` VARCHAR(150) NULL;

CREATE UNIQUE INDEX `app_users_apple_id_key` ON `app_users`(`apple_id`);

-- Backfill verification flags for existing active accounts
UPDATE `app_users`
SET `mobile_verified` = TRUE
WHERE `phone_number` IS NOT NULL AND `phone_number` <> '' AND `phone_number` NOT LIKE '%@%';

UPDATE `app_users`
SET `email_verified` = TRUE
WHERE `email` IS NOT NULL AND `email` <> '' AND `google_id` IS NOT NULL AND `google_id` <> '';
