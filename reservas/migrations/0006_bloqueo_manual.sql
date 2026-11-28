-- Modelo de calendarios MANUAL (sin gestor de canales): después de acreditarse la seña, los dueños bloquean las fechas
-- en Booking y Airbnb y lo marcan en el panel. Recién con los dos bloqueos se puede confirmar la reserva en forma definitiva.
ALTER TABLE reservas ADD COLUMN bloqueado_booking_en TEXT;
ALTER TABLE reservas ADD COLUMN bloqueado_booking_por TEXT;
ALTER TABLE reservas ADD COLUMN bloqueado_airbnb_en TEXT;
ALTER TABLE reservas ADD COLUMN bloqueado_airbnb_por TEXT;
ALTER TABLE reservas ADD COLUMN aviso_bloqueo_en TEXT;      -- último aviso/recordatorio por Telegram entregado
ALTER TABLE reservas ADD COLUMN acreditada_en TEXT;         -- cuándo se verificó la seña (para los plazos de atención)
ALTER TABLE reservas ADD COLUMN verificacion_vivo TEXT;     -- resultado de la consulta iCal al acreditarse (informativo)
