// Explorar Nexo (Fase 1, pasos 2-3 del plan aprobado): busqueda
// estructurada por intencion sobre las 4 capas de catalogo que ya
// existen en este codigo -- inventario propio, catalogo de proveedor
// propio, Catalogo Maestro Nexo y catalogo de fabricante. Ninguna IA
// todavia -- eso es una fase posterior, ver el diseno aprobado
// (Artifact "Explorar Nexo").
//
// Principio que gobierna este archivo: IA interpreta -> Base de datos
// verifica -> Nexo muestra. Aqui solo vive la parte de "Base de datos
// verifica": el texto que escribe el empleado se compara tal cual
// contra 4 fuentes reales via pg_trgm (mismo patron ya usado en
// catalog-server.js "CAT2", market-server.js y
// ia-server.js:buscarCandidatosPorTerminos) -- nunca se inventa un
// producto que ninguna fuente confirme.
const { responderError } = require("./error-utils");
const { identidadPorCodigo } = require("./catalogo-maestro-reconciliacion");
const {
    normalizarBusqueda,
    LIMITE_POR_FUENTE,
    umbralAdmisionPara,
    nivelDeCoincidencia,
    consultarConUmbralPalabra,
    ordenPorAfinidadInicial,
    existeCoincidenciaPorPalabra,
    minimoCoincidenciasPara
} = require("./busqueda-inteligente");

async function negocioActual(req, pool) {
    const negocioId = req.negocioDispositivo?.negocio_id ?? req.negocioAutenticado?.negocio_id;

    if (!negocioId) {
        const error = new Error("Este equipo no esta vinculado a ningun negocio");
        error.httpStatus = 401;
        throw error;
    }

    const resultado = await pool.query(`SELECT id, slug FROM public.negocios WHERE id = $1 LIMIT 1`, [negocioId]);

    if (resultado.rows.length === 0) {
        const error = new Error("Negocio no encontrado");
        error.httpStatus = 404;
        throw error;
    }

    return resultado.rows[0];
}

function numeroONull(valor) {
    return valor === null || valor === undefined ? null : Number(valor);
}

// Fuente 1: inventario propio -- mismo patron exacto que
// ia-server.js:buscarCandidatosPorTerminos y CAT2.
async function buscarEnInventario(pool, negocioId, termino) {
    const resultado = await consultarConUmbralPalabra(pool, umbralAdmisionPara(termino),
        `SELECT id, codigo, nombre, marca, categoria, precio_publico, stock,
                GREATEST(similarity(nombre, $2), word_similarity($2, nombre)) AS similitud,
                ${ordenPorAfinidadInicial("nombre", 2)} AS afinidad_inicial
         FROM public.productos
         WHERE negocio_id = $1 AND (nombre % $2 OR $2 <% nombre) AND ${existeCoincidenciaPorPalabra("nombre", 2, minimoCoincidenciasPara(termino))}
         ORDER BY afinidad_inicial DESC, similitud DESC
         LIMIT ${LIMITE_POR_FUENTE}`,
        [negocioId, termino]
    );

    return resultado.rows.map(fila => ({
        fuente: "inventario",
        productoId: fila.id,
        codigo: fila.codigo,
        nombre: fila.nombre,
        marca: fila.marca,
        categoria: fila.categoria,
        precio: numeroONull(fila.precio_publico),
        stock: numeroONull(fila.stock),
        similitud: Number(fila.similitud),
        nivel: nivelDeCoincidencia(Number(fila.similitud))
    }));
}

// Fuente 2: catalogo de proveedor propio (ej. Diprofer) -- misma
// tabla y mismo indice de trigrama que ya usa CAT2 para vincular,
// aqui como consulta de lectura bajo demanda, no de vinculacion.
async function buscarEnCatalogoProveedor(pool, negocioId, termino) {
    const resultado = await consultarConUmbralPalabra(pool, umbralAdmisionPara(termino),
        `SELECT cp.id, cp.codigo_proveedor, cp.nombre_proveedor, cp.marca,
                cp.precio_distribuidor, cp.precio_medio_mayoreo, cp.precio_publico,
                cat.proveedor AS proveedor_nombre,
                GREATEST(similarity(cp.nombre_proveedor, $2), word_similarity($2, cp.nombre_proveedor)) AS similitud,
                ${ordenPorAfinidadInicial("cp.nombre_proveedor", 2)} AS afinidad_inicial
         FROM public.catalogo_productos cp
         JOIN public.catalogos_proveedor cat ON cat.id = cp.catalogo_id
         WHERE cp.negocio_id = $1 AND (cp.nombre_proveedor % $2 OR $2 <% cp.nombre_proveedor) AND ${existeCoincidenciaPorPalabra("cp.nombre_proveedor", 2, minimoCoincidenciasPara(termino))}
         ORDER BY afinidad_inicial DESC, similitud DESC
         LIMIT ${LIMITE_POR_FUENTE}`,
        [negocioId, termino]
    );

    return resultado.rows.map(fila => ({
        fuente: "proveedor",
        catalogoProductoId: fila.id,
        codigo: fila.codigo_proveedor,
        nombre: fila.nombre_proveedor,
        marca: fila.marca,
        proveedor: fila.proveedor_nombre,
        precioDistribuidor: numeroONull(fila.precio_distribuidor),
        precioMedioMayoreo: numeroONull(fila.precio_medio_mayoreo),
        precioPublico: numeroONull(fila.precio_publico),
        similitud: Number(fila.similitud),
        nivel: nivelDeCoincidencia(Number(fila.similitud))
    }));
}

// Fuente 3: Catalogo Maestro Nexo -- global, nunca precio propio.
// necesita_revision=false porque un conflicto sin resolver no se
// ofrece (mismo criterio que buscarEnCatalogoMaestro en
// catalog-server.js). El LEFT JOIN a precios de fabricante reusa
// exactamente el razonamiento ya documentado en identidadPorCodigo():
// el join va por codigo_fabricante, nunca por marca/fabricante.
// Un abarrotes no ve productos de ferreteria ni una ferreteria los de abarrotes. Sin giro marcado en el producto, los de fabricante cuentan como ferreteria.
// Un negocio "general" (o sin giros) ve todo.
function condicionDeGiro(giros) {
    const lista = Array.isArray(giros) && giros.length ? giros : ["ferreteria"];
    if (lista.includes("general")) return { filtrar: false, giros: lista };
    return { filtrar: true, giros: lista };
}

async function girosDelNegocio(pool, negocioId) {
    const r = await pool.query(`SELECT giro FROM public.negocio_giros WHERE negocio_id = $1 AND activo = true`, [negocioId]);
    return r.rows.length ? r.rows.map(f => f.giro) : ["ferreteria"];
}

async function buscarEnCatalogoMaestro(pool, termino, giros) {
    const { filtrar, giros: permitidos } = condicionDeGiro(giros);
    const resultado = await consultarConUmbralPalabra(pool, umbralAdmisionPara(termino),
        `SELECT m.id, m.codigo, m.marca, m.nombre, m.descripcion, m.fabricante, m.origen,
                m.codigo_fabricante, m.ean, m.clave,
                f.precio_mayoreo, f.precio_medio_mayoreo, f.precio_publico, f.precio_distribuidor,
                GREATEST(similarity(m.nombre, $1), word_similarity($1, m.nombre)) AS similitud,
                ${ordenPorAfinidadInicial("m.nombre", 1)} AS afinidad_inicial
         FROM public.catalogo_maestro_productos m
         LEFT JOIN public.catalogo_fabricante_productos f
                ON f.codigo = m.codigo_fabricante AND f.estado = 'activo'
         WHERE (m.nombre % $1 OR $1 <% m.nombre) AND m.necesita_revision = false AND ${existeCoincidenciaPorPalabra("m.nombre", 1, minimoCoincidenciasPara(termino))}
           AND ($2::boolean = false OR CASE WHEN m.giro <> '' THEN m.giro = ANY($3::text[])
                                            WHEN m.origen = 'fabricante' THEN 'ferreteria' = ANY($3::text[])
                                            WHEN m.origen = 'open_food_facts' THEN 'abarrotes' = ANY($3::text[])
                                            ELSE TRUE END)
         ORDER BY afinidad_inicial DESC, similitud DESC
         LIMIT ${LIMITE_POR_FUENTE}`,
        [termino, filtrar, permitidos]
    );

    return resultado.rows.map(fila => ({
        fuente: "catalogo_maestro",
        catalogoMaestroId: fila.id,
        codigo: fila.codigo,
        // Codigo con el que el FABRICANTE identifica el producto (Fase 1
        // de identidad multi-proveedor) -- para un producto GAFI, "codigo"
        // de arriba es el propio de GAFI, distinto de este. Se venia
        // leyendo del Maestro pero se perdia aqui mismo, antes de llegar
        // a la respuesta: la pantalla nunca podia mostrarlo.
        codigoFabricante: fila.codigo_fabricante || null,
        clave: fila.clave || null,
        nombre: fila.nombre,
        marca: fila.marca,
        descripcion: fila.descripcion,
        fabricante: fila.fabricante,
        origen: fila.origen || null,
        ean: fila.ean || null,
        precioListaMayoreo: numeroONull(fila.precio_mayoreo),
        precioListaMedioMayoreo: numeroONull(fila.precio_medio_mayoreo),
        precioListaPublico: numeroONull(fila.precio_publico),
        precioListaDistribuidor: numeroONull(fila.precio_distribuidor),
        similitud: Number(fila.similitud),
        nivel: nivelDeCoincidencia(Number(fila.similitud))
    }));
}

// Fuente 4: catalogo de fabricante (TRUPER hoy) -- por descripcion,
// nunca por codigo (eso ya lo resuelve identidadPorCodigo). Aviso
// honesto: solo una parte de las filas trae descripcion todavia (el
// bootstrap de lectura no esta completo), asi que esta fuente crece
// conforme avance el sincronizador, no es una limitacion del diseno.
async function buscarEnCatalogoFabricante(pool, termino, giros) {
    // El catalogo de fabricante (Truper...) es de ferreteria: un abarrotes no lo ve.
    const { filtrar, giros: permitidos } = condicionDeGiro(giros);
    if (filtrar && !permitidos.includes("ferreteria")) return [];

    const resultado = await consultarConUmbralPalabra(pool, umbralAdmisionPara(termino),
        `SELECT id, fabricante, codigo, clave, ean, descripcion, marca,
                precio_mayoreo, precio_medio_mayoreo, precio_publico, precio_distribuidor,
                GREATEST(similarity(descripcion, $1), word_similarity($1, descripcion)) AS similitud,
                ${ordenPorAfinidadInicial("descripcion", 1)} AS afinidad_inicial
         FROM public.catalogo_fabricante_productos
         WHERE (descripcion % $1 OR $1 <% descripcion) AND estado = 'activo' AND ${existeCoincidenciaPorPalabra("descripcion", 1, minimoCoincidenciasPara(termino))}
         ORDER BY afinidad_inicial DESC, similitud DESC
         LIMIT ${LIMITE_POR_FUENTE}`,
        [termino]
    );

    return resultado.rows.map(fila => ({
        fuente: "fabricante",
        catalogoFabricanteId: fila.id,
        codigo: fila.codigo,
        clave: fila.clave || null,
        nombre: fila.descripcion,
        marca: fila.marca,
        fabricante: fila.fabricante,
        ean: fila.ean || null,
        precioListaMayoreo: numeroONull(fila.precio_mayoreo),
        precioListaMedioMayoreo: numeroONull(fila.precio_medio_mayoreo),
        precioListaPublico: numeroONull(fila.precio_publico),
        precioListaDistribuidor: numeroONull(fila.precio_distribuidor),
        similitud: Number(fila.similitud),
        nivel: nivelDeCoincidencia(Number(fila.similitud))
    }));
}

// Orquestador: las 4 fuentes en paralelo, mas un intento de identidad
// exacta (por si el empleado escaneo o tecleo un codigo/EAN completo
// en vez de escribir una frase -- identidadPorCodigo() ya existe y
// hace un lookup indexado barato; sobre una frase de varias palabras
// simplemente no encuentra nada, sin costo real). Sin IA todavia.
// La identidad exacta (identidadPorCodigo) viene con nombres de columna
// crudos (snake_case) porque tambien la usa codigo de servidor que
// habla directo con la base -- aqui se traduce a la misma forma que ya
// usan los items de "catalogo_maestro" (camelCase) para poder pintarla
// con exactamente la misma funcion de ficha, sin una segunda copia.
function coincidenciaPorCodigoDesdeIdentidad(identidad) {
    if (!identidad || identidad.necesita_revision) return null;

    return {
        fuente: "catalogo_maestro",
        catalogoMaestroId: identidad.id,
        codigo: identidad.codigo,
        codigoFabricante: identidad.codigo_fabricante || null,
        clave: identidad.clave || null,
        ean: identidad.ean || null,
        nombre: identidad.nombre,
        marca: identidad.marca,
        fabricante: identidad.fabricante,
        precioListaMayoreo: numeroONull(identidad.precio_mayoreo),
        precioListaMedioMayoreo: numeroONull(identidad.precio_medio_mayoreo),
        precioListaPublico: numeroONull(identidad.precio_publico),
        precioListaDistribuidor: numeroONull(identidad.precio_distribuidor),
        nivel: "fuerte"
    };
}

async function buscarExplorarNexo(pool, negocioId, textoBusqueda) {
    const termino = normalizarBusqueda(textoBusqueda);

    if (!termino) {
        return { termino: "", inventario: [], proveedor: [], catalogoMaestro: [], fabricante: [], coincidenciaPorCodigo: null };
    }

    // identidadPorCodigo compara el valor TAL CUAL quedo guardado (un
    // Alterno de fabricante puede traer letras, ej. "R5-45") -- pasarle
    // el termino ya normalizado (normalizarBusqueda pone todo en
    // minusculas, para que el trigrama de las otras 4 fuentes no
    // distinga mayusculas de un nombre) rompia el match exacto para
    // cualquier codigo con letras. Aqui solo se recorta espacios, igual
    // que hace identidadPorCodigo por su cuenta.
    const terminoTalCual = String(textoBusqueda || "").trim().slice(0, 120);

    const giros = await girosDelNegocio(pool, negocioId);

    const [inventario, proveedor, catalogoMaestro, fabricante, identidad] = await Promise.all([
        buscarEnInventario(pool, negocioId, termino),
        buscarEnCatalogoProveedor(pool, negocioId, termino),
        buscarEnCatalogoMaestro(pool, termino, giros),
        buscarEnCatalogoFabricante(pool, termino, giros),
        identidadPorCodigo(pool, terminoTalCual).catch(() => null)
    ]);

    return { termino, inventario, proveedor, catalogoMaestro, fabricante, coincidenciaPorCodigo: coincidenciaPorCodigoDesdeIdentidad(identidad) };
}

// Misma foto que ya usan el POS (Banco de Nexo) y la ficha publica de
// Nexo Market -- nunca una copia nueva. Primero la principal curada
// (banco_imagenes_producto, subida por el admin); si no hay, la que
// el propio fabricante publica (banco-fotos-fabricante.js -> TRUPER),
// resuelta bajo demanda y cacheada ahi 30 dias. A proposito SIN el
// candado de plan Pro que usa /banco-imagenes-existe/:codigo -- esa
// ruta es para las herramientas de curar el banco (accion del dueno);
// aqui es solo mostrar una foto que ya existe, mismo criterio que
// Market ya aplica en su ficha publica (tampoco gatea por plan).
async function resolverFotoPrincipal(pool, codigoCrudo) {
    const { normalizarCodigoFoto, firmarTokenBancoImagen } = require("./banco-imagenes-server");
    const codigo = normalizarCodigoFoto(codigoCrudo);
    if (!codigo) return null;

    try {
        const banco = await pool.query(
            `SELECT actualizado_at FROM public.banco_imagenes_producto WHERE codigo = $1`,
            [codigo]
        );
        if (banco.rows.length) {
            const version = new Date(banco.rows[0].actualizado_at).getTime();
            return `/banco-imagenes/${encodeURIComponent(codigo)}/principal?v=${version}&token=${firmarTokenBancoImagen(codigo)}`;
        }

        const { fotosDeProducto } = require("./banco-fotos-fabricante");
        const delFabricante = await fotosDeProducto(pool, codigoCrudo);
        return delFabricante.fotos[0]?.url || null;
    } catch (error) {
        // Una foto que no se pudo resolver (fabricante inalcanzable,
        // codigo raro) nunca debe tumbar la busqueda -- se queda sin
        // foto, no es un error.
        return null;
    }
}

module.exports = (app, pool, requerirAccesoNegocio) => {
    // Las direcciones de muchas fotos del Banco en una sola consulta, ya en tamaño chico (para las listas del celular).
    app.get("/explorar-nexo/fotos", requerirAccesoNegocio, async (req, res) => {
        try {
            const { normalizarCodigoFoto, firmarTokenBancoImagen } = require("./banco-imagenes-server");
            const pedidos = String(req.query.codigos || "").split(",").slice(0, 200).filter(Boolean);
            const porNormal = new Map(pedidos.map(c => [normalizarCodigoFoto(c), c]).filter(([n]) => n));
            const filas = (await pool.query(
                `SELECT codigo, actualizado_at FROM public.banco_imagenes_producto WHERE codigo = ANY($1)`,
                [[...porNormal.keys()]]
            )).rows;
            const fotos = {};
            filas.forEach(f => {
                fotos[porNormal.get(f.codigo)] = `/banco-imagenes/${encodeURIComponent(f.codigo)}/principal?v=${new Date(f.actualizado_at).getTime()}&mini=1&token=${firmarTokenBancoImagen(f.codigo)}`;
            });
            res.json({ ok: true, fotos });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.get("/explorar-nexo/foto/:codigo", requerirAccesoNegocio, async (req, res) => {
        const url = await resolverFotoPrincipal(pool, req.params.codigo);
        res.json({ ok: true, url });
    });

    // Todas las fotos de un producto (no solo la principal) -- Ver
    // detalles, Recepcion Inteligente y Pantalla del cliente la usan
    // para mostrar la galeria completa en vez de una sola foto.
    app.get("/explorar-nexo/galeria/:codigo", requerirAccesoNegocio, async (req, res) => {
        const { galeriaBancoOFabricante } = require("./producto-galeria");
        const fotos = await galeriaBancoOFabricante(pool, req.params.codigo);
        res.json({ ok: true, fotos });
    });

    app.get("/explorar-nexo/buscar", requerirAccesoNegocio, async (req, res) => {
        try {
            const negocio = await negocioActual(req, pool);
            const texto = String(req.query.q || "");

            if (!texto.trim()) {
                res.json({ ok: true, termino: "", inventario: [], proveedor: [], catalogoMaestro: [], fabricante: [], coincidenciaPorCodigo: null });
                return;
            }

            const resultado = await buscarExplorarNexo(pool, negocio.id, texto);
            res.json({ ok: true, ...resultado });
        } catch (error) {
            responderError(res, error);
        }
    });
};

// Exportado aparte para pruebas directas sin pasar por HTTP, mismo
// criterio que buscarCandidatosPorTerminos en ia-server.js. Las 4
// fuentes individuales tambien se exponen -- Recepcion Inteligente
// (recepcion-inteligente-matching.js) las reutiliza como sub-rutinas
// en vez de duplicar las consultas.
module.exports.buscarExplorarNexo = buscarExplorarNexo;
module.exports.normalizarBusqueda = normalizarBusqueda;
module.exports.nivelDeCoincidencia = nivelDeCoincidencia;
module.exports.resolverFotoPrincipal = resolverFotoPrincipal;
module.exports.buscarEnInventario = buscarEnInventario;
module.exports.buscarEnCatalogoProveedor = buscarEnCatalogoProveedor;
module.exports.buscarEnCatalogoMaestro = buscarEnCatalogoMaestro;
module.exports.buscarEnCatalogoFabricante = buscarEnCatalogoFabricante;
module.exports.numeroONull = numeroONull;
module.exports.coincidenciaPorCodigoDesdeIdentidad = coincidenciaPorCodigoDesdeIdentidad;
