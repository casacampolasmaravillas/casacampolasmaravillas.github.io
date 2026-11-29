-- Transferencias a Naranja X con comprobante, datos del titular y operación del panel.
-- Solo AGREGA columnas y una tabla: no modifica reservas, importes ni bloqueos existentes.
ALTER TABLE reservas ADD COLUMN dni TEXT;                    -- DNI del TITULAR (solo panel; nunca en URLs, Telegram, WhatsApp ni comprobantes)
ALTER TABLE reservas ADD COLUMN mayor_edad INTEGER;          -- 1 = el titular declaró tener 18 años o más
ALTER TABLE reservas ADD COLUMN comprobante_en TEXT;         -- primer comprobante de transferencia recibido
ALTER TABLE reservas ADD COLUMN revision_limite TEXT;        -- comprobante + 12 h (pasado ese momento: alerta, NUNCA se liberan las fechas solas)
ALTER TABLE reservas ADD COLUMN alerta_revision_en TEXT;     -- último aviso por revisión demorada
ALTER TABLE reservas ADD COLUMN costo_procesamiento INTEGER NOT NULL DEFAULT 0; -- costo interno estimado (Mercado Pago); transferencia = 0
ALTER TABLE reservas ADD COLUMN monto_recibido INTEGER;      -- importe que el administrador verificó en Naranja X
ALTER TABLE reservas ADD COLUMN vivo_revisado_en TEXT;       -- última revisión de Booking/Airbnb durante la retención
ALTER TABLE reservas ADD COLUMN saldo_cobrado_en TEXT;       -- saldo cobrado al ingresar (medio y quién: en eventos)
ALTER TABLE reservas ADD COLUMN no_show_en TEXT;             -- ausencia registrada (las fechas NO se liberan)

CREATE TABLE comprobantes (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  reserva_id  TEXT NOT NULL REFERENCES reservas (id),
  creado      TEXT NOT NULL,
  tipo        TEXT NOT NULL CHECK (tipo IN ('image/jpeg', 'image/png')),
  tamano      INTEGER NOT NULL,
  sha256      TEXT NOT NULL,
  datos       BLOB NOT NULL                                  -- privado: solo se entrega por el panel (Cloudflare Access)
);
CREATE INDEX idx_comprobantes_reserva ON comprobantes (reserva_id);
CREATE UNIQUE INDEX idx_comprobantes_hash ON comprobantes (reserva_id, sha256);
CREATE INDEX idx_reservas_dni ON reservas (dni);
