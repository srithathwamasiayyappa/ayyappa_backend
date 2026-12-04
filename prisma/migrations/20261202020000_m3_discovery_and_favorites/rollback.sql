-- Rollback for M3 Geographic Discovery, Favorites & Verification Documents
-- (20261202020000_m3_discovery_and_favorites)

DROP TABLE IF EXISTS `temple_favorites`;
DROP TABLE IF EXISTS `temple_verification_documents`;

DROP INDEX IF EXISTS `temples_city_state_idx` ON `temples`;
DROP INDEX IF EXISTS `temples_latitude_longitude_idx` ON `temples`;
DROP INDEX IF EXISTS `temples_status_is_verified_idx` ON `temples`;

ALTER TABLE `temples`
  DROP COLUMN IF EXISTS `translations_json`,
  DROP COLUMN IF EXISTS `coordinate_verified`,
  DROP COLUMN IF EXISTS `temple_type`,
  DROP COLUMN IF EXISTS `is_featured`;
