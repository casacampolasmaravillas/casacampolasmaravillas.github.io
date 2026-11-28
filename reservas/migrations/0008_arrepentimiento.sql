-- Botón de arrepentimiento (Ley 24.240 art. 34, CCyC arts. 1110 y ss., Disp. SSDCyLC 954/2025 y DNDCyAC 3/2026).
-- Cada solicitud queda registrada con fecha y hora, número de gestión y la evaluación de los dueños.
CREATE TABLE arrepentimientos (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  gestion         TEXT NOT NULL UNIQUE,          -- número de gestión entregado al huésped (ARR-AAMMDD-XXXX)
  creada          TEXT NOT NULL,                 -- fecha y hora de la solicitud (UTC)
  nombre          TEXT NOT NULL,
  email           TEXT NOT NULL,
  telefono        TEXT,
  numero_reserva  TEXT,
  mensaje         TEXT,
  reserva_id      TEXT,                          -- reserva identificada (número + correo o teléfono coinciden)
  verificada      INTEGER NOT NULL DEFAULT 0,
  dentro_plazo    INTEGER,                       -- 10 días corridos desde la contratación
  antelacion_ok   INTEGER,                       -- al menos 24 h antes del ingreso
  sugerencia      TEXT,                          -- evaluación automática preliminar (no reemplaza la de los dueños)
  estado          TEXT NOT NULL DEFAULT 'recibida' CHECK (estado IN ('recibida', 'aceptada', 'rechazada')),
  respuesta       TEXT,                          -- respuesta que ve el huésped al consultar su gestión
  evaluada_en     TEXT,
  evaluada_por    TEXT,
  devolucion_id   INTEGER,
  recordada_en    TEXT,
  ip_hash         TEXT
);
CREATE INDEX idx_arrep_estado ON arrepentimientos (estado, creada);
