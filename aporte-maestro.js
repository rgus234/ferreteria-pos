// Lo que el propietario captura completo (de la lista de su proveedor) pasa al Catalogo Maestro, para que al escanearlo
// ya salga nombre, marca y foto. Solo AGREGA: lo que ya existe en el maestro o en el banco de fotos no se toca.
// Sin precios. La foto solo pasa si es de estudio (elegida de la galeria), nunca la tomada con la camara.
const { eanValido } = require("./catalogo-maestro-reconciliacion");

// Los negocios del propietario: lo que capture otro cliente no entra solo al catalogo que ven todos.
const APORTAN = new Set([1, 31521]);
const FUENTE = "captura_propietario";

async function aportarAlMaestro(pool, negocioId, productoId, fotoDeEstudio) {
    const hecho = { nombre: false, foto: false };
    if (!APORTAN.has(Number(negocioId))) return hecho;
    const p = (await pool.query(
        `SELECT p.codigo, p.nombre, p.marca, n.giro, f.imagen_principal AS imagen, f.imagen_principal_tipo AS tipo
         FROM public.productos p JOIN public.negocios n ON n.id = p.negocio_id
         LEFT JOIN public.fotos_producto f ON f.negocio_id = p.negocio_id AND f.codigo = p.codigo
         WHERE p.id = $1 AND p.negocio_id = $2`,
        [productoId, negocioId]
    )).rows[0];
    const codigo = String(p?.codigo || "");
    if (!p || !/^(\d{8}|\d{12}|\d{13})$/.test(codigo) || !eanValido(codigo)) return hecho;

    const giro = String(p.giro || "").toLowerCase().startsWith("ferre") ? "ferreteria" : String(p.giro || "").toLowerCase().startsWith("abarr") ? "abarrotes" : "";
    const nuevo = await pool.query(
        `INSERT INTO public.catalogo_maestro_productos (codigo, ean, nombre, marca, origen, fuente_identidad, fuente_fecha, giro)
         VALUES ($1, $1, $2, $3, 'negocio', $4, NOW(), $5) ON CONFLICT (codigo) DO NOTHING`,
        [codigo, p.nombre, p.marca || "", FUENTE, giro]
    );
    hecho.nombre = nuevo.rowCount > 0;
    await pool.query(
        `INSERT INTO public.catalogo_maestro_identificadores (producto_maestro_id, tipo, valor, fuente, fuente_fecha)
         SELECT id, 'ean', codigo, $2, NOW() FROM public.catalogo_maestro_productos WHERE codigo = $1 ON CONFLICT (tipo, valor) DO NOTHING`,
        [codigo, FUENTE]
    );

    if (fotoDeEstudio && p.imagen) {
        await pool.query(
            `UPDATE public.catalogo_maestro_productos SET imagen = $2, imagen_tipo = $3, imagen_fuente = 'catalogo_proveedor', imagen_actualizada_en = NOW()
             WHERE codigo = $1 AND imagen IS NULL`,
            [codigo, p.imagen, p.tipo || "image/jpeg"]
        );
        const banco = await pool.query(
            `INSERT INTO public.banco_imagenes_producto (codigo, marca, imagen_principal, imagen_principal_tipo, origen, actualizado_at)
             VALUES ($1, $2, $3, $4, $5, NOW()) ON CONFLICT (codigo) DO NOTHING`,
            [codigo, p.marca || "", p.imagen, p.tipo || "image/jpeg", FUENTE]
        );
        hecho.foto = banco.rowCount > 0;
    }
    return hecho;
}

module.exports = { aportarAlMaestro };
