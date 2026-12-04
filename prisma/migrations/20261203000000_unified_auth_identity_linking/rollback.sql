DROP INDEX `app_users_apple_id_key` ON `app_users`;

ALTER TABLE `app_users`
  DROP COLUMN `apple_id`,
  DROP COLUMN `password_updated_at`,
  DROP COLUMN `password_algo`,
  DROP COLUMN `email_verified`,
  DROP COLUMN `mobile_verified`;
