-- M4 Temple Pooja Services, Pricing, Schedules, Slots & Advance Booking Engine
-- (20261202030000_m4_pooja_services_and_bookings)
-- Do NOT execute until M7 consolidated migration.

CREATE TABLE IF NOT EXISTS `pooja_service_categories` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `code` VARCHAR(60) NOT NULL,
  `slug` VARCHAR(100) NOT NULL,
  `name` VARCHAR(150) NOT NULL,
  `description` VARCHAR(500) NULL,
  `display_order` INT NOT NULL DEFAULT 0,
  `is_active` BOOLEAN NOT NULL DEFAULT TRUE,
  `translations_json` TEXT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `pooja_service_categories_code_key` (`code`),
  UNIQUE INDEX `pooja_service_categories_slug_key` (`slug`)
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `pooja_service_templates` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `category_id` INT NOT NULL,
  `slug` VARCHAR(120) NOT NULL,
  `name` VARCHAR(200) NOT NULL,
  `deity_name` VARCHAR(100) NULL,
  `default_duration_min` INT NOT NULL DEFAULT 30,
  `default_delivery_type` VARCHAR(40) NOT NULL DEFAULT 'IN_PERSON_POOJA',
  `description` TEXT NULL,
  `significance` TEXT NULL,
  `is_active` BOOLEAN NOT NULL DEFAULT TRUE,
  `translations_json` TEXT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `pooja_service_templates_slug_key` (`slug`),
  INDEX `pooja_service_templates_category_id_is_active_idx` (`category_id`, `is_active`),
  CONSTRAINT `pooja_service_templates_category_id_fkey`
    FOREIGN KEY (`category_id`) REFERENCES `pooja_service_categories`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `temple_pooja_services` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `temple_id` INT NOT NULL,
  `category_id` INT NOT NULL,
  `template_id` INT NULL,
  `slug` VARCHAR(150) NOT NULL,
  `name` VARCHAR(200) NOT NULL,
  `deity_name` VARCHAR(100) NULL,
  `short_description` VARCHAR(500) NULL,
  `description` TEXT NULL,
  `significance` TEXT NULL,
  `image_url` VARCHAR(500) NULL,
  `delivery_type` VARCHAR(40) NOT NULL DEFAULT 'IN_PERSON_POOJA',
  `pricing_model` VARCHAR(30) NOT NULL DEFAULT 'FIXED',
  `base_price_inr` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  `additional_charges_inr` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  `tax_rate_percent` DECIMAL(5,2) NOT NULL DEFAULT 0.00,
  `duration_minutes` INT NOT NULL DEFAULT 30,
  `min_participants` INT NOT NULL DEFAULT 1,
  `max_participants` INT NOT NULL DEFAULT 5,
  `reporting_time_minutes` INT NOT NULL DEFAULT 15,
  `arrival_instructions` TEXT NULL,
  `dress_code` VARCHAR(300) NULL,
  `materials_included` TEXT NULL,
  `materials_required` TEXT NULL,
  `requires_gotram` BOOLEAN NOT NULL DEFAULT FALSE,
  `requires_nakshatram` BOOLEAN NOT NULL DEFAULT FALSE,
  `cancellation_policy` TEXT NULL,
  `rescheduling_policy` TEXT NULL,
  `requires_approval` BOOLEAN NOT NULL DEFAULT TRUE,
  `status` VARCHAR(30) NOT NULL DEFAULT 'DRAFT',
  `translations_json` TEXT NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `temple_pooja_services_temple_id_slug_key` (`temple_id`, `slug`),
  INDEX `temple_pooja_services_temple_id_status_idx` (`temple_id`, `status`),
  INDEX `temple_pooja_services_category_id_idx` (`category_id`),
  CONSTRAINT `temple_pooja_services_temple_id_fkey`
    FOREIGN KEY (`temple_id`) REFERENCES `temples`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `temple_pooja_services_category_id_fkey`
    FOREIGN KEY (`category_id`) REFERENCES `pooja_service_categories`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `temple_pooja_services_template_id_fkey`
    FOREIGN KEY (`template_id`) REFERENCES `pooja_service_templates`(`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `temple_pooja_schedules` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `service_id` INT NOT NULL,
  `temple_id` INT NOT NULL,
  `schedule_type` VARCHAR(40) NOT NULL DEFAULT 'RECURRING_DAILY',
  `days_of_week_json` VARCHAR(120) NULL,
  `start_date` DATETIME(3) NOT NULL,
  `end_date` DATETIME(3) NULL,
  `start_time` VARCHAR(10) NOT NULL,
  `end_time` VARCHAR(10) NOT NULL,
  `slot_duration_min` INT NOT NULL DEFAULT 30,
  `max_bookings_per_slot` INT NOT NULL DEFAULT 1,
  `max_participants_per_slot` INT NOT NULL DEFAULT 5,
  `exclusive_slot` BOOLEAN NOT NULL DEFAULT FALSE,
  `advance_min_hours` INT NOT NULL DEFAULT 2,
  `advance_max_days` INT NOT NULL DEFAULT 60,
  `cutoff_minutes_before` INT NOT NULL DEFAULT 60,
  `special_price_inr` DECIMAL(10,2) NULL,
  `timezone` VARCHAR(60) NOT NULL DEFAULT 'Asia/Kolkata',
  `is_active` BOOLEAN NOT NULL DEFAULT TRUE,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `temple_pooja_schedules_service_id_is_active_idx` (`service_id`, `is_active`),
  CONSTRAINT `temple_pooja_schedules_service_id_fkey`
    FOREIGN KEY (`service_id`) REFERENCES `temple_pooja_services`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `temple_pooja_schedule_exceptions` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `service_id` INT NOT NULL,
  `temple_id` INT NOT NULL,
  `exception_date` DATETIME(3) NOT NULL,
  `exception_type` VARCHAR(40) NOT NULL DEFAULT 'CLOSURE',
  `blocked_slot_time` VARCHAR(20) NULL,
  `reason` VARCHAR(300) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `temple_pooja_schedule_exceptions_service_id_exception_date_idx` (`service_id`, `exception_date`),
  CONSTRAINT `temple_pooja_schedule_exceptions_service_id_fkey`
    FOREIGN KEY (`service_id`) REFERENCES `temple_pooja_services`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `temple_pooja_slots` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `service_id` INT NOT NULL,
  `temple_id` INT NOT NULL,
  `schedule_id` INT NULL,
  `slot_date` DATETIME(3) NOT NULL,
  `start_time` VARCHAR(10) NOT NULL,
  `end_time` VARCHAR(10) NOT NULL,
  `start_at` DATETIME(3) NOT NULL,
  `end_at` DATETIME(3) NOT NULL,
  `booking_capacity` INT NOT NULL DEFAULT 1,
  `participant_capacity` INT NOT NULL DEFAULT 5,
  `reserved_bookings` INT NOT NULL DEFAULT 0,
  `reserved_participants` INT NOT NULL DEFAULT 0,
  `confirmed_bookings` INT NOT NULL DEFAULT 0,
  `confirmed_participants` INT NOT NULL DEFAULT 0,
  `assigned_membership_id` INT NULL,
  `status` VARCHAR(30) NOT NULL DEFAULT 'AVAILABLE',
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `temple_pooja_slots_service_id_slot_date_start_time_key` (`service_id`, `slot_date`, `start_time`),
  INDEX `temple_pooja_slots_temple_id_slot_date_status_idx` (`temple_id`, `slot_date`, `status`),
  CONSTRAINT `temple_pooja_slots_service_id_fkey`
    FOREIGN KEY (`service_id`) REFERENCES `temple_pooja_services`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `temple_pooja_slots_schedule_id_fkey`
    FOREIGN KEY (`schedule_id`) REFERENCES `temple_pooja_schedules`(`id`) ON DELETE SET NULL ON UPDATE CASCADE,
  CONSTRAINT `temple_pooja_slots_assigned_membership_id_fkey`
    FOREIGN KEY (`assigned_membership_id`) REFERENCES `temple_memberships`(`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `pooja_bookings` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `booking_reference` VARCHAR(50) NOT NULL,
  `idempotency_key` VARCHAR(100) NOT NULL,
  `user_id` INT NOT NULL,
  `temple_id` INT NOT NULL,
  `service_id` INT NOT NULL,
  `slot_id` INT NOT NULL,
  `booking_date` DATETIME(3) NOT NULL,
  `slot_time_label` VARCHAR(40) NOT NULL,
  `participant_count` INT NOT NULL DEFAULT 1,
  `pricing_model` VARCHAR(30) NOT NULL,
  `service_name_snapshot` VARCHAR(200) NOT NULL,
  `base_price_inr` DECIMAL(10,2) NOT NULL,
  `additional_charges_inr` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  `discount_inr` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  `tax_inr` DECIMAL(10,2) NOT NULL DEFAULT 0.00,
  `total_amount_inr` DECIMAL(10,2) NOT NULL,
  `currency` VARCHAR(10) NOT NULL DEFAULT 'INR',
  `is_free_service` BOOLEAN NOT NULL DEFAULT FALSE,
  `status` VARCHAR(40) NOT NULL DEFAULT 'SLOT_HELD',
  `payment_status` VARCHAR(40) NOT NULL DEFAULT 'UNPAID_PENDING_M5',
  `hold_expires_at` DATETIME(3) NULL,
  `assigned_membership_id` INT NULL,
  `sankalpam_note` VARCHAR(500) NULL,
  `special_instructions` VARCHAR(500) NULL,
  `cancellation_reason` VARCHAR(500) NULL,
  `rejection_reason` VARCHAR(500) NULL,
  `terms_accepted_at` DATETIME(3) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  UNIQUE INDEX `pooja_bookings_booking_reference_key` (`booking_reference`),
  UNIQUE INDEX `pooja_bookings_idempotency_key_key` (`idempotency_key`),
  INDEX `pooja_bookings_user_id_status_idx` (`user_id`, `status`),
  INDEX `pooja_bookings_temple_id_booking_date_status_idx` (`temple_id`, `booking_date`, `status`),
  INDEX `pooja_bookings_status_hold_expires_at_idx` (`status`, `hold_expires_at`),
  CONSTRAINT `pooja_bookings_user_id_fkey`
    FOREIGN KEY (`user_id`) REFERENCES `app_users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `pooja_bookings_temple_id_fkey`
    FOREIGN KEY (`temple_id`) REFERENCES `temples`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT `pooja_bookings_service_id_fkey`
    FOREIGN KEY (`service_id`) REFERENCES `temple_pooja_services`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `pooja_bookings_slot_id_fkey`
    FOREIGN KEY (`slot_id`) REFERENCES `temple_pooja_slots`(`id`) ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT `pooja_bookings_assigned_membership_id_fkey`
    FOREIGN KEY (`assigned_membership_id`) REFERENCES `temple_memberships`(`id`) ON DELETE SET NULL ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `pooja_booking_participants` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `booking_id` INT NOT NULL,
  `full_name` VARCHAR(150) NOT NULL,
  `phone_number` VARCHAR(25) NULL,
  `email` VARCHAR(150) NULL,
  `gotram` VARCHAR(100) NULL,
  `nakshatram` VARCHAR(100) NULL,
  `rashi` VARCHAR(100) NULL,
  `is_primary` BOOLEAN NOT NULL DEFAULT FALSE,
  PRIMARY KEY (`id`),
  INDEX `pooja_booking_participants_booking_id_idx` (`booking_id`),
  CONSTRAINT `pooja_booking_participants_booking_id_fkey`
    FOREIGN KEY (`booking_id`) REFERENCES `pooja_bookings`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;

CREATE TABLE IF NOT EXISTS `pooja_booking_status_history` (
  `id` INT NOT NULL AUTO_INCREMENT,
  `booking_id` INT NOT NULL,
  `from_status` VARCHAR(40) NULL,
  `to_status` VARCHAR(40) NOT NULL,
  `actor_user_id` INT NULL,
  `actor_admin_id` INT NULL,
  `actor_role` VARCHAR(40) NOT NULL,
  `reason` VARCHAR(500) NULL,
  `created_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
  PRIMARY KEY (`id`),
  INDEX `pooja_booking_status_history_booking_id_created_at_idx` (`booking_id`, `created_at`),
  CONSTRAINT `pooja_booking_status_history_booking_id_fkey`
    FOREIGN KEY (`booking_id`) REFERENCES `pooja_bookings`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
