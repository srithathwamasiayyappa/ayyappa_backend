-- M3 Geographic Discovery, Favorites & M2 Verification Documents Migration
-- (20261202020000_m3_discovery_and_favorites)
-- Additive & idempotent. Do NOT execute until M7 consolidated migration.

ALTER TABLE `temples`
  ADD COLUMN IF NOT EXISTS `is_featured` BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS `temple_type` VARCHAR(80) NULL,
  ADD COLUMN IF NOT EXISTS `coordinate_verified` BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS `translations_json` TEXT NULL;

CREATE INDEX IF NOT EXISTS `temples_status_is_verified_idx` ON `temples` (`status`, `is_verified`);
CREATE INDEX IF NOT EXISTS `temples_latitude_longitude_idx` ON `temples` (`latitude`, `longitude`);
CREATE INDEX IF NOT EXISTS `temples_city_state_idx` ON `temples` (`city`, `state`);

CREATE TABLE IF NOT EXISTS `temple_verification_documents` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `temple_id` INT NOT NULL,
  `uploaded_by_id` INT NOT NULL,
  `doc_type` VARCHAR(60) NOT NULL DEFAULT 'AUTHORIZATION_LETTER',
  `file_name` VARCHAR(255) NOT NULL,
  `storage_path` VARCHAR(500) NOT NULL,
  `mime_type` VARCHAR(100) NOT NULL,
  `status` VARCHAR(30) NOT NULL DEFAULT 'PENDING',
  `review_notes` VARCHAR(500) NULL,
  `reviewed_by` VARCHAR(120) NULL,
  `reviewed_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `temple_verification_documents_temple_id_status_idx` (`temple_id`, `status`),
  CONSTRAINT `temple_verification_documents_temple_id_fkey`
    FOREIGN KEY (`temple_id`) REFERENCES `temples`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `temple_verification_documents_uploaded_by_id_fkey`
    FOREIGN KEY (`uploaded_by_id`) REFERENCES `app_users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `temple_favorites` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `user_id` INT NOT NULL,
  `temple_id` INT NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `temple_favorites_user_id_temple_id_key` (`user_id`, `temple_id`),
  INDEX `temple_favorites_user_id_idx` (`user_id`),
  CONSTRAINT `temple_favorites_user_id_fkey`
    FOREIGN KEY (`user_id`) REFERENCES `app_users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `temple_favorites_temple_id_fkey`
    FOREIGN KEY (`temple_id`) REFERENCES `temples`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
