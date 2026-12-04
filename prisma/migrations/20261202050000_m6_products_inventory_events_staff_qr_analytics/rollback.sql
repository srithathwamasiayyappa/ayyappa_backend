-- Rollback for Milestone M6 (NOT EXECUTED)
DROP TABLE IF EXISTS `support_ticket_messages`;
DROP TABLE IF EXISTS `temple_reviews`;
DROP TABLE IF EXISTS `temple_access_passes`;
DROP TABLE IF EXISTS `temple_staff_schedules`;
DROP TABLE IF EXISTS `temple_event_registrations`;
DROP TABLE IF EXISTS `product_reservations`;
DROP TABLE IF EXISTS `temple_inventory_movements`;
DROP TABLE IF EXISTS `temple_inventory_batches`;
DROP TABLE IF EXISTS `temple_products`;
DROP TABLE IF EXISTS `product_categories`;

ALTER TABLE `support_tickets`
  DROP COLUMN `assigned_to_user_id`,
  DROP COLUMN `resource_id`,
  DROP COLUMN `resource_type`,
  DROP COLUMN `temple_id`;

ALTER TABLE `temple_events`
  DROP COLUMN `translations_json`,
  DROP COLUMN `is_paid_event`,
  DROP COLUMN `max_per_registration`,
  DROP COLUMN `reserved_attendees`,
  DROP COLUMN `max_attendees`,
  DROP COLUMN `registration_close_at`,
  DROP COLUMN `registration_open_at`,
  DROP COLUMN `registration_required`,
  DROP COLUMN `category`;

ALTER TABLE `temple_memberships`
  DROP COLUMN `permissions_json`;
