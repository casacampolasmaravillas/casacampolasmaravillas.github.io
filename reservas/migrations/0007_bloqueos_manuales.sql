-- Bloqueos MANUALES del calendario (reservas recibidas por Booking o Airbnb, o uso personal), cargados desde el panel.
-- Ocupan las fechas al instante en nuestra web, sin esperar la sincronización iCal. Nunca se borran solos.
CREATE TABLE bloqueos_manuales (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  desde         TEXT NOT NULL,              -- primera noche (fecha de ingreso)
  hasta         TEXT NOT NULL,              -- fecha de salida (esa noche queda libre)
  origen        TEXT NOT NULL CHECK (origen IN ('booking', 'airbnb', 'personal')),
  nota          TEXT,
  estado        TEXT NOT NULL DEFAULT 'activo' CHECK (estado IN ('activo', 'liberado')),
  creado        TEXT NOT NULL,
  creado_por    TEXT,
  actualizado   TEXT,
  liberado      TEXT,
  liberado_por  TEXT
);
-- Una fila por noche bloqueada: la clave primaria impide dos bloqueos manuales sobre la misma noche (concurrencia).
CREATE TABLE noches_manuales (
  fecha       TEXT PRIMARY KEY,
  bloqueo_id  INTEGER NOT NULL REFERENCES bloqueos_manuales (id)
);
CREATE INDEX idx_noches_manuales_bloqueo ON noches_manuales (bloqueo_id);
-- Registro de auditoría: quién creó, editó o liberó cada bloqueo.
CREATE TABLE auditoria_bloqueos (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  bloqueo_id  INTEGER,
  fecha       TEXT NOT NULL,
  accion      TEXT NOT NULL,
  por         TEXT,
  detalle     TEXT
);
-- Ninguna reserva de la web (real o de prueba "P:") puede tomar una noche bloqueada a mano: la base la rechaza,
-- aunque dos operaciones ocurran al mismo tiempo.
CREATE TRIGGER noches_respetan_bloqueo_manual BEFORE INSERT ON noches
WHEN EXISTS (SELECT 1 FROM noches_manuales WHERE fecha = CASE WHEN NEW.fecha LIKE 'P:%' THEN substr(NEW.fecha, 3) ELSE NEW.fecha END)
BEGIN
  SELECT RAISE(ABORT, 'constraint failed: noche bloqueada manualmente');
END;
