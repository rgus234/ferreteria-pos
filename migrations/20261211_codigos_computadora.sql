-- Codigos de 6 numeros para conectar otra computadora (computadoras-server.js la crea sola si falta).
CREATE TABLE IF NOT EXISTS public.codigos_computadora (
    id SERIAL PRIMARY KEY,
    negocio_id INTEGER NOT NULL,
    codigo_hash TEXT NOT NULL,
    expira_at TIMESTAMPTZ NOT NULL,
    usado_at TIMESTAMPTZ,
    dispositivo_id INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
