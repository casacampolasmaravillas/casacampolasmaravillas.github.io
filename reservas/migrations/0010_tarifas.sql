-- Historial de cambios de tarifas (cada guardado desde el panel queda con fecha, autor, nota y la configuración completa).
-- La configuración vigente vive en config (clave "tarifas"). Las reservas guardan su importe: nunca se recalculan.
CREATE TABLE tarifas_historial (
  id       INTEGER PRIMARY KEY AUTOINCREMENT,
  fecha    TEXT NOT NULL,
  por      TEXT,
  nota     TEXT,
  tarifas  TEXT NOT NULL
);
