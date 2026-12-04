-- Rollback for 20261202000000_m1_identity_roles_sessions
DROP TABLE IF EXISTS `social_auth_accounts`;
DROP TABLE IF EXISTS `admin_sessions`;
DROP TABLE IF EXISTS `user_sessions`;
DROP TABLE IF EXISTS `user_roles`;
DROP TABLE IF EXISTS `roles`;
ALTER TABLE `app_users` DROP COLUMN `dharma_kartha_status`;
