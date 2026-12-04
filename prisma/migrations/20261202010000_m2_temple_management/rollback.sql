-- Rollback for M2 Temple Management Migration (20261202010000_m2_temple_management)

DROP TABLE IF EXISTS `temple_faqs`;
DROP TABLE IF EXISTS `temple_announcements`;

ALTER TABLE `temple_timings`
  DROP COLUMN IF EXISTS `day_of_week`,
  DROP COLUMN IF EXISTS `special_date`,
  DROP COLUMN IF EXISTS `is_special_hours`;

ALTER TABLE `temples`
  DROP COLUMN IF EXISTS `visitor_info_json`,
  DROP COLUMN IF EXISTS `facilities_json`,
  DROP COLUMN IF EXISTS `verification_notes`,
  DROP COLUMN IF EXISTS `trust_name`;
