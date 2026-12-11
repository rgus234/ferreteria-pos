-- Cancelacion de facturas CFDI. Una cancelacion que el cliente todavia no acepta se queda como
-- estado = 'timbrada' con cancelacion_solicitada_at; al confirmarse pasa a 'cancelada'.
ALTER TABLE public.facturas_cfdi
    ADD COLUMN IF NOT EXISTS cancelacion_motivo TEXT,
    ADD COLUMN IF NOT EXISTS cancelacion_solicitada_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS cancelada_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS cancelada_por TEXT,
    ADD COLUMN IF NOT EXISTS acuse_cancelacion TEXT;
