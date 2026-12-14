// Catalogos en la tienda: se entra por proveedor -> sus marcas -> categorias -> productos, con lo que hay disponible primero
// y lo demas "por encargo". Solo lee, salvo el dato de que marcas surte cada proveedor (proveedor_marcas, marca_id "cat:<Marca>").
//   GET /catalogos-tienda/inicio                       proveedores con sus marcas y las marcas del catalogo
//   GET /catalogos-tienda/productos                    ?marca=&proveedor=&depto=&q=&pagina=  (propios=1: lo suyo de ese proveedor)
//   GET /catalogos-tienda/pintura                      colores de PintoLux con existencia por medida
//   PUT /catalogos-tienda/proveedor/:id/marcas         { marcas: [] }
//   PUT /catalogos-tienda/precios/regla                { marca, publico: { tipo, valor }, medio: { tipo, valor } }
//   PUT /catalogos-tienda/precios/producto             { marca, codigo, publico, medio }
// Con ?cliente=1 (pantalla tactil del cliente) las tres lecturas devuelven solo lo que el cliente puede ver: precio al
// publico y si hay; ni costos, ni proveedores, ni existencias.
// Precios propios (tabla catalogo_precios_propios, por negocio): "lista:<Marca>" = lo que cuesta como distribuidor
// {codigo: precio}; "regla:<Marca>" = lo que se le gana (% o pesos); "cod:<Marca>|<llave>" = precio puesto a mano.
const { responderError } = require("./error-utils");
const { normalizarCodigoFoto } = require("./llave-foto");
const { agregarFotos } = require("./fotos-lugar");
const { asegurarTabla, plano } = require("./proveedores-marca");
const { PERMISOS, requerirPermiso } = require("./rbac");
const pintura = require("./catalogo-pintura-pintolux.json");
const { construirIndice, buscar } = require("./buscador-catalogo");

const POR_PAGINA = 60;
const CATALOGO = "m.giro = 'ferreteria' AND m.necesita_revision IS NOT TRUE AND COALESCE(m.marca, '') <> ''";

const BLOQUE_FOTOS = 6 * 3600 * 1000;

// Precio de venta a partir del de distribuidor: +% o +pesos, subido al peso.
function conGanancia(base, ganancia) {
    if (!base || !ganancia) return null;
    const valor = ganancia.tipo === "monto" ? base + ganancia.valor : base * (1 + ganancia.valor / 100);
    return Math.ceil(valor - 0.001);
}

module.exports = (app, pool, requerirAccesoNegocio, firmarTokenImagen) => {
    let catalogo = null, leyendo = null;
    function leerCatalogo() {
        if (!leyendo) leyendo = Promise.all([
            pool.query(`SELECT m.id, m.codigo, m.ean, m.clave, m.nombre, m.marca, cn.departamento FROM public.catalogo_maestro_productos m
                          LEFT JOIN public.categorias_nexo cn ON cn.id = m.categoria_nexo_id WHERE ${CATALOGO} ORDER BY m.marca, m.codigo`),
            pool.query(`SELECT codigo, actualizado_at FROM public.banco_imagenes_producto`)
        ]).then(([p, f]) => {
            catalogo = { cuando: Date.now(), indice: construirIndice(p.rows), fotos: new Map(f.rows.map(x => [x.codigo, new Date(x.actualizado_at).getTime()])) };
            return catalogo;
        }).finally(() => { leyendo = null; });
        return leyendo;
    }
    async function elCatalogo() {
        if (!catalogo) return leerCatalogo();
        if (Date.now() - catalogo.cuando > 1800000) leerCatalogo().catch(e => console.error("catalogos: no se pudo renovar", e.message));
        return catalogo;
    }

    // Inventario y permiso de fotos se recuerdan unos segundos: al teclear no se vuelven a leer en cada letra.
    const recientes = new Map();
    function recordar(llave, ms, leer) {
        const ya = recientes.get(llave);
        if (ya && ya.hasta > Date.now()) return ya.valor;
        const valor = leer().catch(error => { recientes.delete(llave); throw error; });
        recientes.set(llave, { hasta: Date.now() + ms, valor });
        if (recientes.size > 500) recientes.delete(recientes.keys().next().value);
        return valor;
    }

    function negocioDe(req) {
        const id = req.negocioDispositivo?.negocio_id ?? req.negocioAutenticado?.negocio_id;
        if (!id) { const e = new Error("Este equipo no esta vinculado a ningun negocio"); e.httpStatus = 401; throw e; }
        return id;
    }

    // Todo el inventario del negocio indexado por codigo (principal y alternos) y por producto del catalogo.
    const inventario = negocioId => recordar("inv:" + negocioId, 8000, () => leerInventario(negocioId));

    async function leerInventario(negocioId) {
        const filas = (await pool.query(`
            SELECT p.id, p.nombre, p.codigo, p.stock, COALESCE(NULLIF(p.precio_publico, 0), p.precio) AS precio, p.precio_mayoreo, p.precio_distribuidor, p.unidad_venta,
                   p.catalogo_maestro_id, p.proveedor, p.proveedor_id, p.marca,
                   COALESCE(a.alternos, '{}') AS alternos
              FROM public.productos p
              LEFT JOIN (SELECT producto_id, array_agg(codigo) AS alternos FROM public.producto_codigos WHERE negocio_id = $1 GROUP BY producto_id) a ON a.producto_id = p.id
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

    const numero = v => Number(v) > 0 ? Number(v) : null;
    const preciosDe = p => ({ publico: numero(p.precio), medio: numero(p.precio_mayoreo), distribuidor: numero(p.precio_distribuidor) });

    let tablaPrecios = null;
    const asegurarPrecios = () => tablaPrecios || (tablaPrecios = pool.query(`CREATE TABLE IF NOT EXISTS public.catalogo_precios_propios (
            negocio_id INTEGER NOT NULL, llave TEXT NOT NULL, datos JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            PRIMARY KEY (negocio_id, llave))`).catch(error => { tablaPrecios = null; throw error; }));
    async function guardarPropio(negocioId, llave, datos) {
        await asegurarPrecios();
        if (!datos) await pool.query(`DELETE FROM public.catalogo_precios_propios WHERE negocio_id = $1 AND llave = $2`, [negocioId, llave]);
        else await pool.query(`INSERT INTO public.catalogo_precios_propios (negocio_id, llave, datos) VALUES ($1, $2, $3)
                               ON CONFLICT (negocio_id, llave) DO UPDATE SET datos = EXCLUDED.datos, updated_at = NOW()`, [negocioId, llave, JSON.stringify(datos)]);
        recientes.delete("lista:" + negocioId);
    }

    // Lo que no esta en el inventario toma el precio de la lista del proveedor que surte esa marca (la que el negocio
    // importo, solo de ese proveedor: los codigos de otra lista pueden ser de otra cosa) o los precios propios.
    const preciosDeLista = negocioId => recordar("lista:" + negocioId, 600000, () => leerListas(negocioId));
    async function leerListas(negocioId) {
        const listas = new Map(), distribuidor = new Map(), aMano = new Map(), reglas = new Map();
        const proveedorDe = new Map();
        try {
            for (const f of (await pool.query(
                `SELECT pm.marca_id, p.nombre FROM public.proveedor_marcas pm JOIN public.proveedores p ON p.id = pm.proveedor_id AND p.negocio_id = pm.negocio_id
                  WHERE pm.negocio_id = $1 AND pm.marca_id LIKE 'cat:%'`, [negocioId])).rows) proveedorDe.set(f.marca_id.slice(4), plano(f.nombre));
            await asegurarPrecios();
            for (const f of (await pool.query(`SELECT llave, datos FROM public.catalogo_precios_propios WHERE negocio_id = $1`, [negocioId])).rows) {
                const [tipo, ...resto] = f.llave.split(":"), de = resto.join(":");
                if (tipo === "regla") reglas.set(de, f.datos);
                else if (tipo === "cod") aMano.set(de, f.datos);
                else if (tipo === "lista") for (const [codigo, precio] of Object.entries(f.datos)) distribuidor.set(de + "|" + normalizarCodigoFoto(codigo), Number(precio));
            }
        } catch (error) { console.error("catalogos: sin precios propios", error.message); }
        try {
            if (proveedorDe.size) for (const f of (await pool.query(
                `SELECT x.proveedor, c.codigo_proveedor, c.precio_publico, c.precio_medio_mayoreo, c.precio_distribuidor
                   FROM public.catalogo_productos c JOIN public.catalogos_proveedor x ON x.id = c.catalogo_id AND x.negocio_id = c.negocio_id
                  WHERE c.negocio_id = $1 AND c.precio_publico > 0 ORDER BY c.updated_at`, [negocioId])).rows)
                listas.set(plano(f.proveedor) + "|" + normalizarCodigoFoto(f.codigo_proveedor),
                    { publico: numero(f.precio_publico), medio: numero(f.precio_medio_mayoreo), distribuidor: numero(f.precio_distribuidor) });
        } catch (error) { console.error("catalogos: sin precios de lista", error.message); }

        const de = fila => {
            const llave = fila.marca + "|" + normalizarCodigoFoto(fila.codigo);
            const base = listas.get(proveedorDe.get(fila.marca) + "|" + normalizarCodigoFoto(fila.codigo))
                || (distribuidor.get(llave) ? { publico: null, medio: null, distribuidor: distribuidor.get(llave) } : null);
            const mio = aMano.get(llave), regla = reglas.get(fila.marca);
            if (!base && !mio) return null;
            return {
                publico: numero(mio?.publico) ?? base?.publico ?? conGanancia(base?.distribuidor, regla?.publico),
                medio: numero(mio?.medio) ?? base?.medio ?? conGanancia(base?.distribuidor, regla?.medio),
                distribuidor: base?.distribuidor ?? null
            };
        };
        de.regla = marca => reglas.get(marca) || null;
        de.conLista = marca => [...distribuidor.keys()].some(k => k.startsWith(marca + "|"));
        return de;
    }

    async function fotosDeBanco(negocioId, indice) {
        const banco = require("./banco-imagenes-server");
        if (!(await recordar("plan:" + negocioId, 300000, () => banco.planPermiteBancoImagenes(pool, negocioId)))) return () => null;
        const vence = (Math.floor(Date.now() / BLOQUE_FOTOS) + 2) * BLOQUE_FOTOS;
        return codigo => {
            const llave = normalizarCodigoFoto(codigo), version = indice.fotos.get(llave);
            return version ? `/banco-imagenes/${llave}/principal?v=${version}&token=${banco.firmarTokenBancoImagen(llave, vence)}` : null;
        };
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
            if (req.query.cliente === "1") {
                const [marcas, ligadas, negocio] = await Promise.all([
                    marcasDelCatalogo(), marcasPorProveedor(negocioId),
                    pool.query(`SELECT nombre FROM public.negocios WHERE id = $1`, [negocioId]).then(r => r.rows[0]?.nombre || "").catch(() => "")
                ]);
                const suyas = new Set(ligadas.map(l => l.marca));
                elCatalogo().catch(e => console.error("catalogos: no se pudo leer", e.message));
                res.json({ ok: true, negocio, marcas: marcas.filter(m => suyas.has(m.marca)).map(m => ({ marca: m.marca })) });
                return;
            }
            // Aqui solo se cuenta lo propio de cada proveedor; no hace falta leer codigos ni existencias.
            const [marcas, filas] = await Promise.all([
                marcasDelCatalogo(),
                pool.query(`SELECT proveedor, proveedor_id FROM public.productos WHERE negocio_id = $1 AND visible_pos IS DISTINCT FROM false`, [negocioId]).then(r => r.rows)
            ]);
            const inv = { filas };
            elCatalogo().catch(e => console.error("catalogos: no se pudo leer", e.message));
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
            items: conFoto.map(p => ({ codigo: p.codigo, nombre: p.nombre, marca: p.marca || "", foto: p.imagenUrl, productoId: p.id, stock: Number(p.stock || 0), precio: Number(p.precio || 0), precios: preciosDe(p), unidad: p.unidad_venta }))
        };
    }

    app.get("/catalogos-tienda/productos", requerirAccesoNegocio, async (req, res) => {
        try {
            const negocioId = negocioDe(req);
            const cliente = req.query.cliente === "1";
            const pagina = Math.max(1, parseInt(req.query.pagina, 10) || 1);
            const q = String(req.query.q || "").trim().slice(0, 80);
            const proveedorId = cliente ? 0 : parseInt(req.query.proveedor, 10) || 0;
            const inv = await inventario(negocioId);

            if (req.query.propios && proveedorId) {
                res.json({ ok: true, departamentos: [], ...(await propiosDe(negocioId, inv, proveedorId, q, pagina)) });
                return;
            }

            const marca = String(req.query.marca || "").trim();
            const cat = await elCatalogo();
            const filas = cat.indice.filas;
            const grupo = !marca && proveedorId ? (await recordar("prov:" + negocioId + ":" + proveedorId, 5000, () => proveedores(negocioId, inv))).find(p => p.ids.includes(proveedorId)) : null;
            const marcas = marca ? new Set([marca]) : proveedorId ? new Set(grupo?.marcas || []) : null;

            // Con busqueda: en orden de parecido. Sin busqueda: el orden del catalogo.
            const hallados = q ? buscar(cat.indice, q) : filas.map((_, i) => ({ i, puntos: 0, completo: true }));
            // Al cliente se le ensena lo que la tienda tiene o puede pedir.
            const surte = cliente && !marca ? new Set((await recordar("ligadas:" + negocioId, 60000, () => marcasPorProveedor(negocioId))).map(l => l.marca)) : null;
            const lista = [];
            for (const h of hallados) {
                const f = filas[h.i];
                if (marcas && !marcas.has(f.marca)) continue;
                if (surte && !surte.has(f.marca) && !inv.de(f).length) continue;
                lista.push({ f, puntos: h.puntos, completo: h.completo, productos: inv.de(f) });
            }

            // Lo que la tienda tiene y no viene en ningun catalogo (cemento, mallas...) tambien se encuentra.
            if (q && !marca) {
                const enCatalogo = new Set(lista.flatMap(x => x.productos.map(p => p.id)));
                const mios = (grupo ? grupo.propios : inv.filas).filter(p => !enCatalogo.has(p.id));
                const propio = construirIndice(mios.map(p => ({ nombre: p.nombre, marca: p.marca, codigo: p.codigo })));
                for (const h of buscar(propio, q)) lista.push({ mio: mios[h.i], puntos: h.puntos, completo: h.completo, productos: [mios[h.i]] });
            }

            const hay = x => Number(x.productos[0]?.stock || 0) > 0 ? 1 : 0;
            const manejo = x => x.productos.length ? 1 : 0;
            // Primero lo que trae todo lo pedido; dentro de eso lo disponible, luego lo que mas se parece.
            lista.sort((x, y) => y.completo - x.completo || hay(y) - hay(x) || y.puntos - x.puntos || manejo(y) - manejo(x));

            const cuenta = new Map();
            for (const x of lista) if (x.f?.departamento) cuenta.set(x.f.departamento, (cuenta.get(x.f.departamento) || 0) + 1);
            const departamentos = [...cuenta].map(([nombre, total]) => ({ nombre, total })).sort((x, y) => y.total - x.total);

            const depto = String(req.query.depto || "").trim();
            const visibles = depto ? lista.filter(x => x.f?.departamento === depto) : lista;
            const pedazo = visibles.slice((pagina - 1) * POR_PAGINA, pagina * POR_PAGINA);
            const [foto, deLista] = await Promise.all([fotosDeBanco(negocioId, cat), preciosDeLista(negocioId)]);
            const sueltos = new Map((await agregarFotos(pool, negocioId, pedazo.filter(x => x.mio).map(x => x.mio), firmarTokenImagen)).map(p => [p.id, p.imagenUrl]));

            const respuesta = {
                ok: true,
                departamentos,
                total: visibles.length,
                items: pedazo.map(x => {
                    const p = x.productos[0], de = x.f || x.mio;
                    const lista = !p && x.f ? deLista(x.f) : null;
                    return {
                        precios: p ? preciosDe(p) : lista,
                        deLista: Boolean(lista),
                        codigo: de.codigo, nombre: de.nombre, marca: de.marca || "",
                        foto: x.f ? foto(x.f.codigo) : sueltos.get(x.mio.id) || null,
                        productoId: p?.id || null,
                        stock: Number(p?.stock || 0),
                        precio: p ? Number(p.precio || 0) : null,
                        unidad: p?.unidad_venta || null
                    };
                })
            };
            if (cliente) respuesta.items = respuesta.items.map(x => ({ codigo: x.codigo, nombre: x.nombre, marca: x.marca, foto: x.foto, precio: x.precios?.publico || null, disponible: x.stock > 0 }));
            res.json(respuesta);
        } catch (error) { responderError(res, error); }
    });

    const puedeEditar = requerirPermiso(PERMISOS.MODIFICAR_INVENTARIO);
    const marcaDe = v => String(v || "").trim().slice(0, 60);
    const cantidad = v => { const n = Number(v); return Number.isFinite(n) && n > 0 && n < 10000000 ? Math.round(n * 100) / 100 : null; };

    app.put("/catalogos-tienda/precios/regla", requerirAccesoNegocio, puedeEditar, async (req, res) => {
        try {
            const marca = marcaDe(req.body?.marca);
            const una = g => cantidad(g?.valor) ? { tipo: g.tipo === "monto" ? "monto" : "porcentaje", valor: cantidad(g.valor) } : null;
            const regla = { publico: una(req.body?.publico), medio: una(req.body?.medio) };
            if (!marca) { res.status(400).json({ ok: false, error: "Falta la marca." }); return; }
            await guardarPropio(negocioDe(req), "regla:" + marca, regla.publico || regla.medio ? regla : null);
            res.json({ ok: true, regla });
        } catch (error) { responderError(res, error); }
    });

    app.put("/catalogos-tienda/precios/producto", requerirAccesoNegocio, puedeEditar, async (req, res) => {
        try {
            const marca = marcaDe(req.body?.marca), codigo = normalizarCodigoFoto(req.body?.codigo);
            const datos = { publico: cantidad(req.body?.publico), medio: cantidad(req.body?.medio) };
            if (!marca || !codigo) { res.status(400).json({ ok: false, error: "Ese producto no tiene código." }); return; }
            await guardarPropio(negocioDe(req), "cod:" + marca + "|" + codigo, datos.publico || datos.medio ? datos : null);
            res.json({ ok: true });
        } catch (error) { responderError(res, error); }
    });

    app.get("/catalogos-tienda/pintura", requerirAccesoNegocio, async (req, res) => {
        try {
            const negocioId = negocioDe(req);
            const [inv, deLista] = await Promise.all([inventario(negocioId), preciosDeLista(negocioId)]);
            if (req.query.cliente === "1") {
                res.json({ ok: true, lineas: pintura.lineas.map(l => ({ linea: l.linea, foto: l.foto, colores: l.colores.map(c => ({
                    clave: c.clave, nombre: c.nombre, hex: c.hex, acabado: c.acabado,
                    medidas: c.medidas.map(m => {
                        const p = inv.de({ codigo: m.codigo })[0];
                        const publico = p ? preciosDe(p).publico : deLista({ marca: "PintoLux", codigo: m.codigo })?.publico;
                        return { codigo: m.codigo, medida: m.medida, precio: publico || null, disponible: Number(p?.stock || 0) > 0 };
                    })
                })) })) });
                return;
            }
            res.json({
                ok: true,
                conLista: deLista.conLista("PintoLux"),
                regla: deLista.regla("PintoLux"),
                lineas: pintura.lineas.map(l => ({
                    ...l,
                    colores: l.colores.map(c => ({
                        ...c,
                        medidas: c.medidas.map(m => {
                            const p = inv.de({ codigo: m.codigo })[0];
                            const lista = p ? null : deLista({ marca: "PintoLux", codigo: m.codigo });
                            return { ...m, productoId: p?.id || null, stock: Number(p?.stock || 0), precio: p ? Number(p.precio || 0) : null, precios: p ? preciosDe(p) : lista, deLista: Boolean(lista) };
                        })
                    }))
                }))
            });
        } catch (error) { responderError(res, error); }
    });
};
