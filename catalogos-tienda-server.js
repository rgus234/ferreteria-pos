// Catalogos en la tienda: se entra por proveedor -> sus marcas -> categorias -> productos, con lo que hay disponible primero
// y lo demas "por encargo". Solo lee, salvo el dato de que marcas surte cada proveedor (proveedor_marcas, marca_id "cat:<Marca>").
//   GET /catalogos-tienda/inicio                       proveedores con sus marcas y las marcas del catalogo
//   GET /catalogos-tienda/productos                    ?marca=&proveedor=&depto=&q=&pagina=  (propios=1: lo suyo de ese proveedor)
//   GET /catalogos-tienda/pintura                      colores de PintoLux con existencia por medida
//   PUT /catalogos-tienda/proveedor/:id/marcas         { marcas: [] }
const { responderError } = require("./error-utils");
const { normalizarCodigoFoto } = require("./llave-foto");
const { agregarFotos } = require("./fotos-lugar");
const { asegurarTabla, plano } = require("./proveedores-marca");
const pintura = require("./catalogo-pintura-pintolux.json");

const POR_PAGINA = 60;
const CATALOGO = "m.giro = 'ferreteria' AND m.necesita_revision IS NOT TRUE AND COALESCE(m.marca, '') <> ''";

module.exports = (app, pool, requerirAccesoNegocio, firmarTokenImagen) => {
    function negocioDe(req) {
        const id = req.negocioDispositivo?.negocio_id ?? req.negocioAutenticado?.negocio_id;
        if (!id) { const e = new Error("Este equipo no esta vinculado a ningun negocio"); e.httpStatus = 401; throw e; }
        return id;
    }

    // Todo el inventario del negocio indexado por codigo (principal y alternos) y por producto del catalogo.
    async function inventario(negocioId) {
        const filas = (await pool.query(`
            SELECT p.id, p.nombre, p.codigo, p.stock, COALESCE(NULLIF(p.precio_publico, 0), p.precio) AS precio, p.unidad_venta,
                   p.catalogo_maestro_id, p.proveedor, p.proveedor_id, p.marca,
                   ARRAY(SELECT pc.codigo FROM public.producto_codigos pc WHERE pc.producto_id = p.id AND pc.negocio_id = p.negocio_id) AS alternos
              FROM public.productos p
             WHERE p.negocio_id = $1 AND p.visible_pos IS DISTINCT FROM false`, [negocioId])).rows;
        const porCodigo = new Map(), porMaestro = new Map(), codigos = new Set();
        const meter = (mapa, llave, p) => { if (!llave) return; if (!mapa.has(llave)) mapa.set(llave, new Set()); mapa.get(llave).add(p); };

        for (const p of filas) {
            // Un alterno corto (el numero de color de una pintura) no sirve para reconocer el producto.
            for (const codigo of [p.codigo, ...p.alternos.filter(a => String(a).length >= 5)]) {
                meter(porCodigo, normalizarCodigoFoto(codigo), p);
                if (codigo) codigos.add(String(codigo));
            }
            meter(porMaestro, p.catalogo_maestro_id, p);
        }

        const de = fila => [...new Set([
            ...(porMaestro.get(fila.id) || []),
            ...(porCodigo.get(normalizarCodigoFoto(fila.codigo)) || []),
            ...(porCodigo.get(normalizarCodigoFoto(fila.ean)) || [])
        ])].sort((a, b) => Number(b.stock || 0) - Number(a.stock || 0));

        return { filas, de, codigos: [...codigos], maestros: [...porMaestro.keys()] };
    }

    async function fotosDeBanco(negocioId, codigos) {
        const banco = require("./banco-imagenes-server");
        if (!(await banco.planPermiteBancoImagenes(pool, negocioId))) return new Map();
        const llaves = codigos.map(normalizarCodigoFoto).filter(Boolean);
        const r = await pool.query(`SELECT codigo, actualizado_at FROM public.banco_imagenes_producto WHERE codigo = ANY($1)`, [llaves]);
        return new Map(r.rows.map(f => [f.codigo, `/banco-imagenes/${f.codigo}/principal?mini=1&v=${new Date(f.actualizado_at).getTime()}&token=${banco.firmarTokenBancoImagen(f.codigo)}`]));
    }

    async function marcasPorProveedor(negocioId) {
        await asegurarTabla(pool);
        return (await pool.query(`SELECT proveedor_id, marca_id FROM public.proveedor_marcas WHERE negocio_id = $1 AND marca_id LIKE 'cat:%'`, [negocioId]))
            .rows.map(f => ({ proveedorId: f.proveedor_id, marca: f.marca_id.slice(4) }));
    }

    // Proveedores con el mismo nombre (mayusculas, acentos) salen como uno solo.
    async function proveedores(negocioId, inv) {
        const filas = (await pool.query(`SELECT id, nombre FROM public.proveedores WHERE negocio_id = $1 AND activo = true ORDER BY id`, [negocioId])).rows;
        const grupos = new Map();
        for (const f of filas) {
            const llave = plano(f.nombre);
            if (!grupos.has(llave)) grupos.set(llave, { id: f.id, nombre: f.nombre, ids: [] });
            grupos.get(llave).ids.push(f.id);
        }
        const ligadas = await marcasPorProveedor(negocioId);
        return [...grupos.entries()].map(([llave, g]) => ({
            ...g,
            marcas: [...new Set(ligadas.filter(l => g.ids.includes(l.proveedorId)).map(l => l.marca))],
            propios: inv.filas.filter(p => g.ids.includes(p.proveedor_id) || plano(p.proveedor) === llave)
        }));
    }

    // El conteo por marca cambia muy poco: se guarda diez minutos.
    let marcasGuardadas = null;
    async function marcasDelCatalogo() {
        if (marcasGuardadas && Date.now() - marcasGuardadas.cuando < 600000) return marcasGuardadas.filas;
        // Las de pocos productos no salen como mosaico; se encuentran al buscar.
        const filas = (await pool.query(`SELECT m.marca, COUNT(*)::int AS total FROM public.catalogo_maestro_productos m WHERE ${CATALOGO} GROUP BY m.marca HAVING COUNT(*) >= 50 ORDER BY total DESC`)).rows;
        marcasGuardadas = { cuando: Date.now(), filas };
        return filas;
    }

    app.get("/catalogos-tienda/inicio", requerirAccesoNegocio, async (req, res) => {
        try {
            const negocioId = negocioDe(req);
            // Aqui solo se cuenta lo propio de cada proveedor; no hace falta leer codigos ni existencias.
            const [marcas, filas] = await Promise.all([
                marcasDelCatalogo(),
                pool.query(`SELECT proveedor, proveedor_id FROM public.productos WHERE negocio_id = $1 AND visible_pos IS DISTINCT FROM false`, [negocioId]).then(r => r.rows)
            ]);
            const inv = { filas };
            const lista = (await proveedores(negocioId, inv))
                .map(p => ({ id: p.id, nombre: p.nombre, marcas: p.marcas, propios: p.propios.length }))
                .filter(p => p.marcas.length || p.propios)
                .sort((a, b) => b.marcas.length - a.marcas.length || b.propios - a.propios);
            res.json({ ok: true, proveedores: lista, marcas });
        } catch (error) { responderError(res, error); }
    });

    app.put("/catalogos-tienda/proveedor/:id/marcas", requerirAccesoNegocio, async (req, res) => {
        try {
            const negocioId = negocioDe(req);
            const inv = { filas: [] };
            const grupo = (await proveedores(negocioId, inv)).find(p => p.ids.includes(Number(req.params.id)));
            if (!grupo) { res.status(404).json({ ok: false, error: "Ese proveedor no existe." }); return; }
            const marcas = [...new Set((Array.isArray(req.body?.marcas) ? req.body.marcas : []).map(m => String(m).trim()).filter(Boolean))].slice(0, 60);

            await pool.query(`DELETE FROM public.proveedor_marcas WHERE negocio_id = $1 AND proveedor_id = ANY($2::int[]) AND marca_id LIKE 'cat:%'`, [negocioId, grupo.ids]);
            for (const marca of marcas) {
                await pool.query(
                    `INSERT INTO public.proveedor_marcas (negocio_id, marca_id, proveedor_id) VALUES ($1, $2, $3)
                     ON CONFLICT (negocio_id, marca_id) DO UPDATE SET proveedor_id = EXCLUDED.proveedor_id, updated_at = NOW()`,
                    [negocioId, "cat:" + marca, grupo.id]);
            }
            res.json({ ok: true, marcas });
        } catch (error) { responderError(res, error); }
    });

    // Lo que el negocio ya tiene registrado de un proveedor (cemento, mallas...): no depende del catalogo.
    async function propiosDe(negocioId, inv, proveedorId, q, pagina) {
        const grupo = (await proveedores(negocioId, inv)).find(p => p.ids.includes(proveedorId));
        if (!grupo) return { total: 0, items: [] };
        const palabras = plano(q).split(" ").filter(Boolean);
        const filas = grupo.propios
            .filter(p => palabras.every(w => plano(`${p.nombre} ${p.codigo} ${p.marca || ""}`).includes(w)))
            .sort((a, b) => (Number(b.stock) > 0) - (Number(a.stock) > 0) || String(a.nombre).localeCompare(String(b.nombre), "es"));
        const conFoto = await agregarFotos(pool, negocioId, filas.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA), firmarTokenImagen);
        return {
            total: filas.length,
            items: conFoto.map(p => ({ codigo: p.codigo, nombre: p.nombre, marca: p.marca || "", foto: p.imagenUrl, productoId: p.id, stock: Number(p.stock || 0), precio: Number(p.precio || 0), unidad: p.unidad_venta }))
        };
    }

    app.get("/catalogos-tienda/productos", requerirAccesoNegocio, async (req, res) => {
        try {
            const negocioId = negocioDe(req);
            const inv = await inventario(negocioId);
            const pagina = Math.max(1, parseInt(req.query.pagina, 10) || 1);
            const q = String(req.query.q || "").trim().slice(0, 80);
            const proveedorId = parseInt(req.query.proveedor, 10) || 0;

            if (req.query.propios && proveedorId) {
                res.json({ ok: true, departamentos: [], ...(await propiosDe(negocioId, inv, proveedorId, q, pagina)) });
                return;
            }

            const valores = [], condiciones = [CATALOGO];
            const valor = v => "$" + valores.push(v);
            const marca = String(req.query.marca || "").trim();

            if (marca) condiciones.push(`m.marca = ${valor(marca)}`);
            else if (proveedorId) {
                const grupo = (await proveedores(negocioId, inv)).find(p => p.ids.includes(proveedorId));
                condiciones.push(`m.marca = ANY(${valor(grupo?.marcas || [])}::text[])`);
            }
            for (const palabra of plano(q).split(" ").filter(Boolean).slice(0, 6)) {
                const patron = valor("%" + palabra.replace(/[%_\\]/g, "") + "%");
                condiciones.push(`(translate(lower(m.nombre), 'áéíóúüñ', 'aeiouun') LIKE ${patron} OR lower(m.codigo) LIKE ${patron} OR lower(COALESCE(m.clave, '')) LIKE ${patron} OR COALESCE(m.ean, '') LIKE ${patron})`);
            }

            const desde = `FROM public.catalogo_maestro_productos m LEFT JOIN public.categorias_nexo cn ON cn.id = m.categoria_nexo_id`;
            const departamentos = (await pool.query(
                `SELECT cn.departamento AS nombre, COUNT(*)::int AS total ${desde} WHERE ${condiciones.join(" AND ")} AND cn.departamento IS NOT NULL GROUP BY 1 ORDER BY total DESC`, valores)).rows;

            const depto = String(req.query.depto || "").trim();
            if (depto) condiciones.push(`cn.departamento = ${valor(depto)}`);

            // Primero lo que el negocio maneja (lo disponible arriba); despues el resto del catalogo, por paginas.
            const base = valores.length;
            const mio = `(m.codigo = ANY($${base + 1}::text[]) OR m.ean = ANY($${base + 1}::text[]) OR m.id = ANY($${base + 2}::int[]))`;
            const propios = [inv.codigos, inv.maestros];
            const columnas = `SELECT m.id, m.codigo, m.ean, m.nombre, m.marca`;
            const conocidos = (await pool.query(`${columnas} ${desde} WHERE ${condiciones.join(" AND ")} AND ${mio} ORDER BY m.codigo`, [...valores, ...propios])).rows
                .map(f => ({ ...f, productos: inv.de(f) }))
                .sort((a, b) => (Number(b.productos[0]?.stock || 0) > 0) - (Number(a.productos[0]?.stock || 0) > 0));
            const resto = `${desde} WHERE ${condiciones.join(" AND ")} AND (${mio}) IS NOT TRUE`;
            const totalResto = (await pool.query(`SELECT COUNT(*)::int AS n ${resto}`, [...valores, ...propios])).rows[0].n;

            const inicio = (pagina - 1) * POR_PAGINA;
            const deMios = conocidos.slice(inicio, inicio + POR_PAGINA);
            const faltan = POR_PAGINA - deMios.length;
            const otros = faltan ? (await pool.query(
                `${columnas} ${resto} ORDER BY m.marca, m.codigo LIMIT ${faltan} OFFSET ${Math.max(0, inicio - conocidos.length)}`, [...valores, ...propios])).rows : [];
            const filas = [...deMios, ...otros.map(f => ({ ...f, productos: [] }))];
            const fotos = await fotosDeBanco(negocioId, filas.map(f => f.codigo));

            res.json({
                ok: true,
                departamentos,
                total: conocidos.length + totalResto,
                items: filas.map(f => {
                    const p = f.productos[0];
                    return {
                        codigo: f.codigo, nombre: f.nombre, marca: f.marca,
                        foto: fotos.get(normalizarCodigoFoto(f.codigo)) || null,
                        productoId: p?.id || null,
                        stock: Number(p?.stock || 0),
                        precio: p ? Number(p.precio || 0) : null,
                        unidad: p?.unidad_venta || null
                    };
                })
            });
        } catch (error) { responderError(res, error); }
    });

    app.get("/catalogos-tienda/pintura", requerirAccesoNegocio, async (req, res) => {
        try {
            const inv = await inventario(negocioDe(req));
            res.json({
                ok: true,
                lineas: pintura.lineas.map(l => ({
                    ...l,
                    colores: l.colores.map(c => ({
                        ...c,
                        medidas: c.medidas.map(m => {
                            const p = inv.de({ codigo: m.codigo })[0];
                            return { ...m, productoId: p?.id || null, stock: Number(p?.stock || 0), precio: p ? Number(p.precio || 0) : null };
                        })
                    }))
                }))
            });
        } catch (error) { responderError(res, error); }
    });
};
