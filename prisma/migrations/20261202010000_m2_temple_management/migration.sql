-- M2 Temple Management Migration (20261202010000_m2_temple_management)
-- Additive & idempotent schema extensions for Temple facilities, visitor info,
-- special opening hours, announcements, and FAQs.

ALTER TABLE `temples`
  ADD COLUMN IF NOT EXISTS `trust_name` VARCHAR(200) NULL,
  ADD COLUMN IF NOT EXISTS `verification_notes` VARCHAR(500) NULL,
  ADD COLUMN IF NOT EXISTS `facilities_json` TEXT NULL,
  ADD COLUMN IF NOT EXISTS `visitor_info_json` TEXT NULL;

ALTER TABLE `temple_timings`
  ADD COLUMN IF NOT EXISTS `is_special_hours` BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS `special_date` DATETIME(3) NULL,
  ADD COLUMN IF NOT EXISTS `day_of_week` VARCHAR(30) NULL;

CREATE TABLE IF NOT EXISTS `temple_announcements` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `temple_id` INT NOT NULL,
  `title` VARCHAR(200) NOT NULL,
  `content` TEXT NOT NULL,
  `priority` VARCHAR(20) NOT NULL DEFAULT 'NORMAL',
  `is_pinned` BOOLEAN NOT NULL DEFAULT FALSE,
  `starts_at` DATETIME(3) NULL,
  `ends_at` DATETIME(3) NULL,
  `status` VARCHAR(30) NOT NULL DEFAULT 'PUBLISHED',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `temple_announcements_temple_id_status_idx` (`temple_id`, `status`),
  CONSTRAINT `temple_announcements_temple_id_fkey`
    FOREIGN KEY (`temple_id`) REFERENCES `temples`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `temple_faqs` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `temple_id` INT NOT NULL,
  `question` VARCHAR(300) NOT NULL,
  `answer` TEXT NOT NULL,
  `category` VARCHAR(50) NOT NULL DEFAULT 'GENERAL',
  `sort_order` INT NOT NULL DEFAULT 0,
  `is_published` BOOLEAN NOT NULL DEFAULT TRUE,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `temple_faqs_temple_id_is_published_idx` (`temple_id`, `is_published`),
  CONSTRAINT `temple_faqs_temple_id_fkey`
    FOREIGN KEY (`temple_id`) REFERENCES `temples`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
