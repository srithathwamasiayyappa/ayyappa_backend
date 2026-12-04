-- Rollback for Milestone M5 (NOT EXECUTED)
DROP TABLE IF EXISTS `payment_disputes`;
DROP TABLE IF EXISTS `booking_refunds`;
DROP TABLE IF EXISTS `booking_receipts`;
DROP TABLE IF EXISTS `payment_status_history`;
DROP TABLE IF EXISTS `booking_payment_submissions`;
DROP TABLE IF EXISTS `pooja_booking_payments`;
DROP TABLE IF EXISTS `private_document_access_logs`;
DROP TABLE IF EXISTS `user_verification_documents`;
DROP TABLE IF EXISTS `user_identity_verifications`;
DROP TABLE IF EXISTS `verification_policies`;
DROP TABLE IF EXISTS `temple_payment_account_documents`;
DROP TABLE IF EXISTS `temple_payment_account_versions`;
DROP TABLE IF EXISTS `temple_payment_accounts`;

ALTER TABLE `pooja_bookings`
  DROP COLUMN `kyc_verification_id`,
  DROP COLUMN `payment_destination_snapshot_json`,
  DROP COLUMN `payment_account_version_id`,
  DROP COLUMN `review_deadline_at`,
  DROP COLUMN `payment_deadline_at`;
