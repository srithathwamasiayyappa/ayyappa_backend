-- Rollback for M4 Pooja Services & Advance Booking Engine
-- (20261202030000_m4_pooja_services_and_bookings)

DROP TABLE IF EXISTS `pooja_booking_status_history`;
DROP TABLE IF EXISTS `pooja_booking_participants`;
DROP TABLE IF EXISTS `pooja_bookings`;
DROP TABLE IF EXISTS `temple_pooja_slots`;
DROP TABLE IF EXISTS `temple_pooja_schedule_exceptions`;
DROP TABLE IF EXISTS `temple_pooja_schedules`;
DROP TABLE IF EXISTS `temple_pooja_services`;
DROP TABLE IF EXISTS `pooja_service_templates`;
DROP TABLE IF EXISTS `pooja_service_categories`;
