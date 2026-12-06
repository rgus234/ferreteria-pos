-- "Cambios y devoluciones": un cambio puede llevar VARIOS productos que regresan y VARIOS que se llevan,
-- en un solo registro (cambios_producto solo cabe un par). El servidor tambien la crea sola si falta.
CREATE TABLE IF NOT EXISTS public.cambios_venta (
    id SERIAL PRIMARY KEY,
    negocio_id INTEGER NOT NULL REFERENCES public.negocios(id) ON DELETE CASCADE,
    historial_id INTEGER NOT NULL REFERENCES public.historial_ventas(id) ON DELETE CASCADE,
    folio TEXT NOT NULL,
    devueltos JSONB NOT NULL DEFAULT '[]',
    nuevos JSONB NOT NULL DEFAULT '[]',
    diferencia NUMERIC(12,2) NOT NULL DEFAULT 0,
    metodo_pago TEXT NOT NULL DEFAULT 'efectivo',
    turno_id INTEGER,
    usuario_nombre TEXT NOT NULL DEFAULT '',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_cambios_venta_historial
    ON public.cambios_venta (historial_id, created_at DESC);
