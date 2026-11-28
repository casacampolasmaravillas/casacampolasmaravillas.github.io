-- Operación para producción: interruptor de emergencia sin redeploy y devoluciones ejecutadas en Mercado Pago con seguimiento.
-- Solo agrega una tabla y columnas: no modifica datos existentes.

CREATE TABLE config (
  clave        TEXT PRIMARY KEY,     -- ej. 'pausa_reservas' ('1' = reservas automáticas reales en pausa)
  valor        TEXT NOT NULL,
  actualizada  TEXT NOT NULL,
  por          TEXT
);

ALTER TABLE devoluciones ADD COLUMN ejecutada_en TEXT;     -- cuándo Mercado Pago CONFIRMÓ el reintegro (no cuándo se pidió)
ALTER TABLE devoluciones ADD COLUMN intentos INTEGER NOT NULL DEFAULT 0;
ALTER TABLE devoluciones ADD COLUMN ultimo_error TEXT;
ALTER TABLE devoluciones ADD COLUMN avisada_en TEXT;       -- último recordatorio por Telegram
