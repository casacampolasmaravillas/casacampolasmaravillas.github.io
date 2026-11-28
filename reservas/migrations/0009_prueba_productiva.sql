-- Entorno de Mercado Pago de cada reserva. NULL = según el origen (prueba → cuenta de prueba; web → producción).
-- 'produccion' en una reserva de origen 'prueba' = PRUEBA PRODUCTIVA CONTROLADA: dinero real por un importe mínimo,
-- aislada del calendario público (noches "P:"), que nunca se confirma como estadía y se devuelve completa.
ALTER TABLE reservas ADD COLUMN mp_entorno TEXT;
