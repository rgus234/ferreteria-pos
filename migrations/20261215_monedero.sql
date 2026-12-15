-- Monedero electronico: el negocio regala un porcentaje de cada compra como saldo para el cliente.
-- Apagado por defecto. El saldo de un cliente es la suma de sus movimientos (nunca se edita un saldo a mano).
CREATE TABLE IF NOT EXISTS public.monedero_config (
    negocio_id INTEGER PRIMARY KEY REFERENCES public.negocios(id) ON DELETE CASCADE,
    activo BOOLEAN NOT NULL DEFAULT false,
    porcentaje NUMERIC(5,2) NOT NULL DEFAULT 1,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.monedero_movimientos (
    id SERIAL PRIMARY KEY,
    negocio_id INTEGER NOT NULL REFERENCES public.negocios(id) ON DELETE CASCADE,
    cliente_id INTEGER NOT NULL REFERENCES public.clientes_credito(id) ON DELETE CASCADE,
    historial_id INTEGER,
    tipo TEXT NOT NULL CHECK (tipo IN ('ganado', 'gastado', 'reverso')),
    monto NUMERIC(12,2) NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_monedero_mov_cliente ON public.monedero_movimientos (negocio_id, cliente_id);
CREATE INDEX IF NOT EXISTS idx_monedero_mov_venta ON public.monedero_movimientos (historial_id);
