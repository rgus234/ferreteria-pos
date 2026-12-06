-- Etiquetas de bascula (codigo de barras que imprime la bascula con peso o importe): que producto es cada codigo de 6 digitos.
-- formato 'peso'    = la etiqueta trae el peso (centesimas de kg); el precio sale del precio por kilo del producto.
-- formato 'importe' = la etiqueta trae el importe (centavos).
CREATE TABLE IF NOT EXISTS public.bascula_etiquetas (
    id SERIAL PRIMARY KEY,
    negocio_id INTEGER NOT NULL REFERENCES public.negocios(id) ON DELETE CASCADE,
    formato TEXT NOT NULL CHECK (formato IN ('peso', 'importe')),
    clave TEXT NOT NULL CHECK (clave ~ '^[0-9]{6}$'),
    producto_id INTEGER NOT NULL REFERENCES public.productos(id) ON DELETE CASCADE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (negocio_id, formato, clave)
);
