// "¿Es alguno de estos?": cuando en un abarrotes se guarda un codigo nuevo eligiendo un producto de la lista del proveedor,
// ese codigo queda en el Catalogo Maestro con su nombre, marca y foto, y en el banco de fotos. Nunca pisa lo que ya existe.
const fs = require("fs");
const path = require("path");
const { LISTA_BIMBO } = require("./public/js/lista-bimbo.js");
const { eanValido } = require("./catalogo-maestro-reconciliacion");
const { contribuirOEnlazarCatalogoMaestro } = require("./catalogo-maestro-resolver");

async function aprenderDeLista(pool, negocioId, codigo, numero) {
    const limpio = String(codigo || "").trim();
    const item = LISTA_BIMBO.find(p => p.n === Number(numero));
    if (!item || !eanValido(limpio)) return { ok: false, motivo: "dato_invalido" };

    // Solo se aprende de un producto que el negocio de verdad guardo con ese codigo.
    const suyo = await pool.query("SELECT 1 FROM public.productos WHERE negocio_id = $1 AND codigo = $2 LIMIT 1", [negocioId, limpio]);
    if (!suyo.rows.length) return { ok: false, motivo: "sin_producto" };

    const conocido = await pool.query(
        `SELECT 1 FROM public.catalogo_maestro_productos WHERE codigo = $1 OR ean = $1
         UNION ALL SELECT 1 FROM public.catalogo_maestro_identificadores WHERE valor = $1 LIMIT 1`, [limpio]);
    if (conocido.rows.length) return { ok: true, nuevo: false };

    const imagen = item.foto ? fs.readFileSync(path.join(__dirname, "public", item.foto)) : null;
    const id = await contribuirOEnlazarCatalogoMaestro(pool, negocioId, {
        codigo: limpio, ean: limpio, nombre: item.nombre, marca: item.marca,
        imagen, imagenTipo: imagen ? "image/jpeg" : null, imagenFuente: "catalogo_proveedor", fuente: "lista_bimbo"
    });
    if (imagen) {
        await pool.query(
            `INSERT INTO public.banco_imagenes_producto (codigo, marca, imagen_principal, imagen_principal_tipo, imagen_principal_ancho, imagen_principal_alto, origen, actualizado_at)
             VALUES ($1, $2, $3, 'image/jpeg', 500, 500, 'catalogo_proveedor', NOW()) ON CONFLICT (codigo) DO NOTHING`, [limpio, item.marca, imagen]);
    }
    return { ok: true, nuevo: Boolean(id) };
}

function registrarRutasListasProveedor(app, pool, { requerirAccesoNegocio, requerirPermiso, permisoInventario, negocioActual }) {
    app.post("/listas-proveedor/aprender", requerirAccesoNegocio, requerirPermiso(permisoInventario), async (req, res) => {
        try {
            const negocio = await negocioActual(req);
            if (!await require("./marcas-catalogo").esNegocioDeAbarrotes(pool, negocio.id)) return res.status(403).json({ ok: false });
            const resultado = await aprenderDeLista(pool, negocio.id, req.body?.codigo, req.body?.numero);
            res.status(resultado.ok ? 200 : 400).json(resultado);
        } catch (error) {
            console.error("No se pudo aprender el codigo de la lista", error.message);
            res.status(500).json({ ok: false });
        }
    });
}

module.exports = { registrarRutasListasProveedor, aprenderDeLista };
