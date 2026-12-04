-- Milestone M6: Products, Prasadam, Inventory Ledger, Event Registrations, Staff Schedules, QR Passes, Reviews & Support Messages
-- Status: PREPARED ONLY (NOT EXECUTED - deferred to M7)
-- Dependencies: M1..M5 (20261202040000_m5_kyc_payment_accounts_reconciliation)

ALTER TABLE `temple_memberships`
  ADD COLUMN `permissions_json` TEXT NULL;

ALTER TABLE `temple_events`
  ADD COLUMN `category` VARCHAR(60) NULL DEFAULT 'TEMPLE_EVENT',
  ADD COLUMN `registration_required` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `registration_open_at` DATETIME(3) NULL,
  ADD COLUMN `registration_close_at` DATETIME(3) NULL,
  ADD COLUMN `max_attendees` INT NULL,
  ADD COLUMN `reserved_attendees` INT NOT NULL DEFAULT 0,
  ADD COLUMN `max_per_registration` INT NOT NULL DEFAULT 5,
  ADD COLUMN `is_paid_event` BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN `translations_json` TEXT NULL;

ALTER TABLE `support_tickets`
  ADD COLUMN `temple_id` INT NULL,
  ADD COLUMN `resource_type` VARCHAR(50) NULL,
  ADD COLUMN `resource_id` INT NULL,
  ADD COLUMN `assigned_to_user_id` INT NULL;

CREATE TABLE `product_categories` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `code` VARCHAR(60) NOT NULL,
  `slug` VARCHAR(100) NOT NULL,
  `name` VARCHAR(150) NOT NULL,
  `parent_id` INT NULL,
  `description` VARCHAR(500) NULL,
  `image_url` VARCHAR(500) NULL,
  `display_order` INT NOT NULL DEFAULT 0,
  `is_active` BOOLEAN NOT NULL DEFAULT true,
  `translations_json` TEXT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `product_categories_code_key` (`code`),
  UNIQUE INDEX `product_categories_slug_key` (`slug`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `temple_products` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `temple_id` INT NOT NULL,
  `category_id` INT NOT NULL,
  `slug` VARCHAR(150) NOT NULL,
  `sku` VARCHAR(80) NULL,
  `name` VARCHAR(200) NOT NULL,
  `description` TEXT NULL,
  `image_url` VARCHAR(500) NULL,
  `product_type` VARCHAR(40) NOT NULL DEFAULT 'PHYSICAL_PRODUCT',
  `unit` VARCHAR(30) NOT NULL DEFAULT 'PIECE',
  `pricing_model` VARCHAR(30) NOT NULL DEFAULT 'FIXED',
  `price_inr` DECIMAL(10, 2) NOT NULL DEFAULT 0.00,
  `max_quantity_per_devotee` INT NOT NULL DEFAULT 5,
  `available_stock` INT NOT NULL DEFAULT 0,
  `reserved_stock` INT NOT NULL DEFAULT 0,
  `low_stock_threshold` INT NOT NULL DEFAULT 5,
  `is_prasadam` BOOLEAN NOT NULL DEFAULT false,
  `ingredients` TEXT NULL,
  `allergens` VARCHAR(400) NULL,
  `pickup_instructions` TEXT NULL,
  `availability_mode` VARCHAR(40) NOT NULL DEFAULT 'DAILY',
  `status` VARCHAR(30) NOT NULL DEFAULT 'DRAFT',
  `translations_json` TEXT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `temple_products_temple_id_slug_key` (`temple_id`, `slug`),
  INDEX `temple_products_temple_id_status_idx` (`temple_id`, `status`),
  CONSTRAINT `fk_tp_category` FOREIGN KEY (`category_id`) REFERENCES `product_categories`(`id`) ON DELETE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `temple_inventory_batches` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `temple_id` INT NOT NULL,
  `product_id` INT NOT NULL,
  `batch_code` VARCHAR(80) NOT NULL,
  `prepared_at` DATETIME(3) NULL,
  `expires_at` DATETIME(3) NULL,
  `initial_qty` INT NOT NULL,
  `remaining_qty` INT NOT NULL,
  `status` VARCHAR(30) NOT NULL DEFAULT 'ACTIVE',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `temple_inventory_batches_product_id_status_expires_at_idx` (`product_id`, `status`, `expires_at`),
  CONSTRAINT `fk_tib_product` FOREIGN KEY (`product_id`) REFERENCES `temple_products`(`id`) ON DELETE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `temple_inventory_movements` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `temple_id` INT NOT NULL,
  `product_id` INT NOT NULL,
  `batch_id` INT NULL,
  `movement_type` VARCHAR(40) NOT NULL,
  `quantity_delta` INT NOT NULL,
  `previous_stock` INT NOT NULL,
  `resulting_stock` INT NOT NULL,
  `reference_type` VARCHAR(40) NULL,
  `reference_id` INT NULL,
  `actor_user_id` INT NULL,
  `reason` VARCHAR(300) NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `temple_inventory_movements_temple_id_product_id_created_at_idx` (`temple_id`, `product_id`, `created_at`),
  CONSTRAINT `fk_tim_product` FOREIGN KEY (`product_id`) REFERENCES `temple_products`(`id`) ON DELETE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `product_reservations` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `reservation_reference` VARCHAR(50) NOT NULL,
  `idempotency_key` VARCHAR(100) NOT NULL,
  `user_id` INT NOT NULL,
  `temple_id` INT NOT NULL,
  `product_id` INT NOT NULL,
  `batch_id` INT NULL,
  `quantity` INT NOT NULL,
  `unit_price_inr` DECIMAL(10, 2) NOT NULL,
  `total_amount_inr` DECIMAL(10, 2) NOT NULL,
  `is_free_reservation` BOOLEAN NOT NULL DEFAULT false,
  `pickup_date` VARCHAR(20) NOT NULL,
  `pickup_window` VARCHAR(60) NULL,
  `status` VARCHAR(40) NOT NULL DEFAULT 'REQUEST_SUBMITTED',
  `payment_status` VARCHAR(40) NOT NULL DEFAULT 'NOT_REQUIRED',
  `hold_expires_at` DATETIME(3) NULL,
  `collected_at` DATETIME(3) NULL,
  `cancellation_reason` VARCHAR(500) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `product_reservations_reservation_reference_key` (`reservation_reference`),
  UNIQUE INDEX `product_reservations_idempotency_key_key` (`idempotency_key`),
  INDEX `product_reservations_user_id_status_idx` (`user_id`, `status`),
  INDEX `product_reservations_temple_id_status_idx` (`temple_id`, `status`),
  CONSTRAINT `fk_pr_product` FOREIGN KEY (`product_id`) REFERENCES `temple_products`(`id`) ON DELETE RESTRICT
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `temple_event_registrations` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `registration_reference` VARCHAR(50) NOT NULL,
  `idempotency_key` VARCHAR(100) NOT NULL,
  `event_id` INT NOT NULL,
  `temple_id` INT NOT NULL,
  `user_id` INT NOT NULL,
  `participant_count` INT NOT NULL DEFAULT 1,
  `participants_json` TEXT NULL,
  `status` VARCHAR(30) NOT NULL DEFAULT 'CONFIRMED',
  `checked_in_at` DATETIME(3) NULL,
  `cancellation_reason` VARCHAR(400) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE INDEX `temple_event_registrations_registration_reference_key` (`registration_reference`),
  UNIQUE INDEX `temple_event_registrations_idempotency_key_key` (`idempotency_key`),
  INDEX `temple_event_registrations_event_id_status_idx` (`event_id`, `status`),
  INDEX `temple_event_registrations_user_id_status_idx` (`user_id`, `status`),
  CONSTRAINT `fk_ter_event` FOREIGN KEY (`event_id`) REFERENCES `temple_events`(`id`) ON DELETE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `temple_staff_schedules` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `temple_id` INT NOT NULL,
  `membership_id` INT NOT NULL,
  `schedule_date` VARCHAR(20) NOT NULL,
  `start_time` VARCHAR(10) NOT NULL,
  `end_time` VARCHAR(10) NOT NULL,
  `start_at` DATETIME(3) NOT NULL,
  `end_at` DATETIME(3) NOT NULL,
  `schedule_type` VARCHAR(30) NOT NULL DEFAULT 'SHIFT',
  `note` VARCHAR(300) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `temple_staff_schedules_temple_id_membership_id_schedule_date_idx` (`temple_id`, `membership_id`, `schedule_date`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `temple_access_passes` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `pass_code` VARCHAR(60) NOT NULL,
  `token_hash` VARCHAR(64) NOT NULL,
  `resource_type` VARCHAR(40) NOT NULL,
  `resource_id` INT NOT NULL,
  `temple_id` INT NOT NULL,
  `user_id` INT NOT NULL,
  `status` VARCHAR(30) NOT NULL DEFAULT 'ACTIVE',
  `valid_from` DATETIME(3) NOT NULL,
  `valid_until` DATETIME(3) NOT NULL,
  `checked_in_at` DATETIME(3) NULL,
  `checked_in_by_user_id` INT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `temple_access_passes_pass_code_key` (`pass_code`),
  UNIQUE INDEX `temple_access_passes_token_hash_key` (`token_hash`),
  UNIQUE INDEX `temple_access_passes_resource_type_resource_id_key` (`resource_type`, `resource_id`),
  INDEX `temple_access_passes_temple_id_status_idx` (`temple_id`, `status`),
  INDEX `temple_access_passes_user_id_status_idx` (`user_id`, `status`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `temple_reviews` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `temple_id` INT NOT NULL,
  `user_id` INT NOT NULL,
  `resource_type` VARCHAR(40) NOT NULL DEFAULT 'TEMPLE',
  `resource_id` INT NULL,
  `is_verified_interaction` BOOLEAN NOT NULL DEFAULT false,
  `rating` INT NOT NULL,
  `comment` TEXT NOT NULL,
  `status` VARCHAR(30) NOT NULL DEFAULT 'PENDING',
  `report_count` INT NOT NULL DEFAULT 0,
  `moderated_by_admin_id` INT NULL,
  `moderation_reason` VARCHAR(400) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL,
  PRIMARY KEY (`id`),
  INDEX `temple_reviews_temple_id_status_idx` (`temple_id`, `status`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE `support_ticket_messages` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `ticket_id` INT NOT NULL,
  `sender_user_id` INT NULL,
  `sender_admin_id` INT NULL,
  `sender_role` VARCHAR(40) NOT NULL,
  `message` TEXT NOT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `support_ticket_messages_ticket_id_created_at_idx` (`ticket_id`, `created_at`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
