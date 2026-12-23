// Nexo Market -- buscador cruzado de productos entre negocios, servido
// en el dominio corporativo (nexoposoficial.com/market), separado del
// sitio de venta del software y de los sitios individuales de cada
// negocio ({slug}.nexoposoficial.com, que se quedan intactos).
//
// Cada resultado es un producto real de un negocio real (modelo
// Amazon/Mercado Libre) -- no se intenta emparejar "el mismo producto"
// entre negocios distintos. Reusa el mismo indice pg_trgm y el mismo
// gate de plan (funcionDelPlan) que ya usa el sitio de cada negocio,
// sin inventar un sistema nuevo.
//
// v2 (rediseno tipo marketplace): personalizacion por oficio (siempre
// desde la sesion del servidor, nunca un query param del cliente) +
// secciones reales de categorias/ofertas -- cada seccion solo se pinta
// si tiene contenido real, nunca un placeholder inventado.
//
// v3 (mockup tipo Amazon/Mercado Libre, marca propia): fotos reales de
// producto (reusa firmarTokenImagen tal cual, cross-tenant por diseño
// desde siempre), hero con foto real, picker de oficio inline, tira de
// categorias mas grande, carruseles, favoritos cruzados entre tiendas
// (100% cliente), y sidebar honesto donde no hay dato real (mapa,
// cronometro de oferta -- se avisa, nunca se inventa ni se oculta).

const { funcionDelPlan } = require("./plan-enforcement");
const { crearResolverSesionPersonaOpcional } = require("./personas-server");
const { OFICIOS_POR_GIRO } = require("./oficios-persona");
const { normalizarSlug } = require("./tenant");
const {
    normalizarBusqueda,
    umbralAdmisionPara,
    consultarConUmbralPalabra,
    ordenPorAfinidadInicial,
    existeCoincidenciaPorPalabra,
    minimoCoincidenciasPara
} = require("./busqueda-inteligente");
const {
    estilosPortalClienteHtml,
    ICONO_PORTAL_PEDIDOS,
    ICONO_PORTAL_CREDITO,
    ICONO_PORTAL_DIRECCION,
    ICONO_PORTAL_USUARIO,
    ICONO_PORTAL_PAGO,
    ICONO_PORTAL_TIENDA,
    ICONO_PORTAL_SALIR,
    columnaPrecioMultiTienda
} = require("./public-site-server");

// Con que precio publica CADA tienda en Market -- ya no siempre el
// publico (ver migrations/20260927_nivel_precio_market.sql: el dueno ya
// podia elegir esto para su propio sitio, {slug}.nexoposoficial.com,
// pero Market -- donde SI compiten tiendas distintas por el mismo
// producto buscado -- lo tenia fijo en precio_publico siempre, sin
// leer esa eleccion). Un CASE en SQL (no un valor resuelto en JS como
// columnaPrecioDeSitio) porque una sola consulta de Market mezcla
// productos de varias tiendas a la vez, cada una con su propio
// sitio_web_config.nivel_precio.
const PRECIO_MARKET = columnaPrecioMultiTienda("p.", "c.");

const CLAVE_FUNCION_SITIO_WEB = "sitio_web.pagina";
const PRODUCTOS_POR_PAGINA_MARKET = 24;

// Mismo patron de escape local usado en el resto de modulos del sitio
// publico (public-site-server.js, email.js) -- copiado, no importado.
function escaparHtml(valor) {
    return String(valor == null ? "" : valor)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

// Mismo normalizador que ya usa public-site-server.js para armar
// enlaces wa.me reales (contacto directo, no mensajeria automatica) --
// copiado, no importado, mismo criterio del resto del proyecto.
function normalizarTelefonoWhatsAppMarket(telefono) {
    const digitos = String(telefono || "").replace(/\D/g, "");
    if (!digitos) return null;
    if (digitos.length === 10) return `52${digitos}`;
    return digitos.length >= 10 ? digitos : null;
}

// Cache corto en memoria (mismo criterio que CACHE_FUNCIONES_PLAN en
// plan-enforcement.js) -- evita repetir el chequeo de plan por negocio
// en cada busqueda. A este volumen (unos pocos negocios), es barato de
// mantener correcto sin inline-ar la logica de plan_funciones en SQL.
let cacheTiendas = { negocios: null, expiraEn: 0 };
const CACHE_TIENDAS_TTL_MS = 60 * 1000;

let columnasMarketListas = false;

async function tiendasPermitidasMarket(pool) {
    if (cacheTiendas.negocios && cacheTiendas.expiraEn > Date.now()) {
        return cacheTiendas.negocios;
    }

    // Las tiendas que venden con "Vender en Market" solo salen cuando Nexo las aprueba (market_estado = 'aprobado').
    // Los negocios de siempre no tienen estado (NULL) y no cambian.
    if (!columnasMarketListas) {
        await pool.query(`ALTER TABLE public.negocios ADD COLUMN IF NOT EXISTS market_estado TEXT, ADD COLUMN IF NOT EXISTS funciones_beta JSONB NOT NULL DEFAULT '{}'::jsonb`);
        columnasMarketListas = true;
    }

    const candidatas = await pool.query(`
        SELECT n.id, n.slug, n.nombre, n.direccion, n.direccion_lat, n.direccion_lng, c.aceptar_solicitudes_credito AS acepta_credito,
               COALESCE(
                   (SELECT array_agg(ng.giro ORDER BY ng.giro) FROM public.negocio_giros ng WHERE ng.negocio_id = n.id AND ng.activo = true),
                   ARRAY[n.giro]
               ) AS giros
        FROM public.negocios n
        JOIN public.sitio_web_config c ON c.negocio_id = n.id
        WHERE n.estado = 'activo' AND c.activo = true AND n.visible_en_market = true
          AND (n.market_estado IS NULL OR n.market_estado = 'aprobado')
          AND (COALESCE(n.funciones_beta->>'vendedor_market', 'false') <> 'true' OR n.market_estado = 'aprobado')
        ORDER BY n.nombre
    `);

    const permitidas = [];
    for (const negocio of candidatas.rows) {
        const acceso = await funcionDelPlan(negocio.id, CLAVE_FUNCION_SITIO_WEB);
        if (acceso.incluido) {
            permitidas.push({
                id: negocio.id,
                slug: negocio.slug,
                nombre: negocio.nombre,
                // Giros reales del negocio (tabla negocio_giros, Fase 1 de
                // "Catalogo Maestro Nexo") -- un negocio puede tener mas
                // de uno activo a la vez. Cae a [negocios.giro] solo para
                // el negocio excepcional que no tenga fila todavia.
                giros: (negocio.giros || []).filter(Boolean),
                direccion: negocio.direccion,
                lat: negocio.direccion_lat,
                lng: negocio.direccion_lng,
                aceptaCredito: Boolean(negocio.acepta_credito)
            });
        }
    }

    cacheTiendas = { negocios: permitidas, expiraEn: Date.now() + CACHE_TIENDAS_TTL_MS };
    return permitidas;
}

// Mismas etiquetas que PLANTILLAS_GIRO_NEGOCIO (public/js/config-auth.js)
// -- Market es server-side, no puede requerir ese archivo del cliente,
// asi que se repite aqui solo la etiqueta de despliegue.
const ETIQUETAS_GIRO_MARKET = {
    ferreteria: "Ferreteria",
    abarrotes: "Abarrotes",
    papeleria: "Papeleria",
    vinateria: "Vinateria",
    general: "General"
};

function etiquetaGiroMarket(giro) {
    return ETIQUETAS_GIRO_MARKET[giro] || giro;
}

// Giros con al menos una tienda visible en Market -- fuente real para
// el selector de giro de primer nivel (Ferreteria/Abarrotes/
// Papeleria/..., al estilo "departamento" de Amazon/Mercado Libre).
// Nunca se calcula sobre p.categoria_nexo_id (muchos productos siguen
// sin clasificar): el giro es un dato de LA TIENDA, no del producto,
// asi que se deriva de negocio_giros via tiendasPermitidasMarket --
// tiendas con mas de un giro activo cuentan en cada uno.
async function girosMarket(pool) {
    const tiendas = await tiendasPermitidasMarket(pool);
    const conteo = new Map();
    tiendas.forEach(t => (t.giros || []).forEach(giro => conteo.set(giro, (conteo.get(giro) || 0) + 1)));
    return [...conteo.entries()]
        .map(([giro, total]) => ({ giro, tiendas: total }))
        .sort((a, b) => b.tiendas - a.tiendas);
}

// Cache corto de las categorias mas pobladas cruzando las tiendas
// permitidas -- mismo TTL/criterio que cacheTiendas. Una entrada por
// giro (mas "" para "todos") -- mismo patron ya usado esta sesion para
// el arbol de categorias_nexo por combinacion de giros
// (cacheCategoriasNexoPorGiros, ia-server.js/server.js).
const cacheCategoriasPorGiro = new Map();
const CACHE_CATEGORIAS_TTL_MS = 60 * 1000;

async function categoriasMarket(pool, giro = "") {
    const clave = giro || "";
    const entrada = cacheCategoriasPorGiro.get(clave);
    if (entrada && entrada.expiraEn > Date.now()) {
        return entrada.categorias;
    }

    const tiendas = await tiendasPermitidasMarket(pool);
    const tiendasFiltradas = giro ? tiendas.filter(t => (t.giros || []).includes(giro)) : tiendas;
    if (tiendasFiltradas.length === 0) return [];

    const idsPermitidos = tiendasFiltradas.map(t => t.id);
    // COALESCE(cn.departamento, p.categoria) en vez de p.categoria a
    // secas -- Fase 4 del plan "Catalogo Maestro Nexo": lee la
    // taxonomia estructurada cuando el producto la tiene
    // (categoria_nexo_id), con la columna de texto como fallback para
    // el resto (nunca UNION -- duplicaria filas). Hoy ambas fuentes
    // coinciden en la practica porque el servidor mantiene el texto
    // como espejo del departamento (ver Fase 3), pero esto deja de
    // depender de que ese espejo nunca se desincronice. El filtro de
    // giro ya redujo idsPermitidos a solo las tiendas de ese giro --
    // no hace falta repetir la condicion aqui.
    const resultado = await pool.query(
        `SELECT COALESCE(cn.departamento, p.categoria) AS categoria, COUNT(*) AS total
         FROM public.productos p
         LEFT JOIN public.categorias_nexo cn ON cn.id = p.categoria_nexo_id
         WHERE p.negocio_id = ANY($1::int[]) AND p.visible_market = true AND COALESCE(cn.departamento, p.categoria) <> ''
         GROUP BY COALESCE(cn.departamento, p.categoria)
         ORDER BY COUNT(*) DESC
         LIMIT 12`,
        [idsPermitidos]
    );

    const categorias = resultado.rows.map(f => ({ categoria: f.categoria, total: Number(f.total) }));
    cacheCategoriasPorGiro.set(clave, { categorias, expiraEn: Date.now() + CACHE_CATEGORIAS_TTL_MS });
    return categorias;
}

// Mismo shape de fila -> objeto de producto usado por las 4 consultas
// de productos de este archivo (buscar, recomendados, ofertas,
// favoritos) -- un solo lugar que decide como se mapea, sin duplicar.
// fotoUrl reusa firmarTokenImagen tal cual (server.js), el mismo
// mecanismo cross-tenant que ya sirven las fotos de cada sitio tenant
// -- sin foto real, fotoUrl queda en null, nunca se inventa una.
function mapearFilasProducto(rows, firmarTokenImagen) {
    return rows.map(fila => ({
        codigo: fila.codigo,
        nombre: fila.nombre,
        categoria: fila.categoria,
        marca: fila.marca,
        slug: fila.slug,
        tienda: fila.tienda,
        direccion: fila.direccion,
        precio: fila.precio !== null && fila.precio !== undefined ? Number(fila.precio) : null,
        precioOferta: fila.precio_oferta !== null && fila.precio_oferta !== undefined ? Number(fila.precio_oferta) : null,
        stock: fila.stock !== null && fila.stock !== undefined ? Number(fila.stock) : null,
        fotoUrl: (fila.foto_actualizado_at && typeof firmarTokenImagen === "function")
            ? `/fotos-producto/${encodeURIComponent(fila.codigo)}/principal?negocio=${encodeURIComponent(fila.slug)}&v=${new Date(fila.foto_actualizado_at).getTime()}&token=${firmarTokenImagen(fila.negocio_id, fila.codigo)}`
            : null,
        envioModo: fila.envio_modo,
        envioTarifa: fila.envio_tarifa !== null && fila.envio_tarifa !== undefined ? Number(fila.envio_tarifa) : null,
        envioNotas: fila.envio_notas
    }));
}

// Personalizacion por oficio -- si la persona no tiene sesion o no
// eligio oficio (o eligio "otro"), regresa [] sin consultar (mismo
// criterio de "nunca inventar/rellenar" ya usado en el resto del
// proyecto, ej. destacadosTenantHtml). El patron regex del oficio se
// manda como texto al operador ~* de Postgres (case-insensitive,
// mismo criterio que el regex de JS).
//
// Giro-consciente (plan "Nexo Market -- pregunta de bienvenida por
// giro"): el oficio se resuelve DENTRO de la lista del giro de la
// persona, y las tiendas candidatas se filtran a ese mismo giro. Sin
// el filtro de tiendas, un patron de abarrotes como "bebidas"
// (que incluye la palabra "agua") podria encontrar productos de
// ferreteria como "Bomba de agua" solo por coincidencia de texto --
// filtrar las tiendas candidatas por giro hace eso imposible sin
// importar el vocabulario de cada patron.
//
// giroEfectivo cae a "ferreteria" si la persona todavia no tiene giro
// guardado (cualquier persona que ya exista antes de este cambio,
// incluida cualquiera con oficio ya elegido) -- preserva exactamente
// el comportamiento de hoy para todas ellas en vez de apagarles las
// recomendaciones de golpe.
async function recomendadosMarket(pool, tiendas, claveOficio, claveGiro, firmarTokenImagen) {
    if (!claveOficio) return [];

    const giroEfectivo = claveGiro || "ferreteria";
    const idsDelGiro = tiendas.filter(t => (t.giros || []).includes(giroEfectivo)).map(t => t.id);
    if (idsDelGiro.length === 0) return [];

    const listaOficios = OFICIOS_POR_GIRO[giroEfectivo] || OFICIOS_POR_GIRO.ferreteria;
    const oficio = listaOficios.find(o => o.clave === claveOficio);
    if (!oficio || !oficio.patron) return [];

    const resultado = await pool.query(
        `SELECT p.codigo, p.nombre, p.categoria, p.marca, n.id AS negocio_id, n.slug, n.nombre AS tienda, n.direccion,
                CASE WHEN c.mostrar_precios THEN ${PRECIO_MARKET} END AS precio,
                CASE WHEN c.mostrar_precios THEN p.precio_oferta END AS precio_oferta,
                CASE WHEN c.mostrar_existencias THEN p.stock END AS stock,
                fp.actualizado_at AS foto_actualizado_at, c.envio_modo, c.envio_tarifa, c.envio_notas
         FROM public.productos p
         JOIN public.negocios n ON n.id = p.negocio_id
         JOIN public.sitio_web_config c ON c.negocio_id = n.id
         LEFT JOIN public.fotos_producto fp ON fp.negocio_id = p.negocio_id AND fp.codigo = p.codigo
         WHERE p.negocio_id = ANY($1::int[]) AND p.visible_market = true AND p.categoria ~* $2
         LIMIT 12`,
        [idsDelGiro, oficio.patron.source]
    );

    return mapearFilasProducto(resultado.rows, firmarTokenImagen);
}

// Mismo criterio de "oferta real" que ya usa servirCatalogoNegocio en
// public-site-server.js -- sin ofertas reales, regresa [] (el sidebar
// pinta un aviso honesto en vez de una tarjeta inventada).
async function ofertasMarket(pool, idsPermitidos, firmarTokenImagen) {
    if (idsPermitidos.length === 0) return [];

    const resultado = await pool.query(
        `SELECT p.codigo, p.nombre, p.categoria, p.marca, n.id AS negocio_id, n.slug, n.nombre AS tienda, n.direccion,
                CASE WHEN c.mostrar_precios THEN ${PRECIO_MARKET} END AS precio,
                CASE WHEN c.mostrar_precios THEN p.precio_oferta END AS precio_oferta,
                CASE WHEN c.mostrar_existencias THEN p.stock END AS stock,
                fp.actualizado_at AS foto_actualizado_at, c.envio_modo, c.envio_tarifa, c.envio_notas
         FROM public.productos p
         JOIN public.negocios n ON n.id = p.negocio_id
         JOIN public.sitio_web_config c ON c.negocio_id = n.id
         LEFT JOIN public.fotos_producto fp ON fp.negocio_id = p.negocio_id AND fp.codigo = p.codigo
         WHERE p.negocio_id = ANY($1::int[]) AND p.visible_market = true
           AND p.precio_oferta IS NOT NULL
           AND p.precio_oferta < COALESCE(p.precio_publico, p.precio)
         LIMIT 12`,
        [idsPermitidos]
    );

    return mapearFilasProducto(resultado.rows, firmarTokenImagen);
}

// Un producto real con foto para la imagen grande del hero -- rota al
// azar entre lo que de verdad existe. Si ningun negocio permitido
// tiene ningun producto con foto, regresa null y el hero cae a un
// fondo de gradiente (mismo fallback que ya usan los sitios tenant
// sin portada) en vez de una imagen inventada.
async function heroProductoMarket(pool, idsPermitidos, firmarTokenImagen) {
    if (idsPermitidos.length === 0 || typeof firmarTokenImagen !== "function") return null;

    const resultado = await pool.query(
        `SELECT p.codigo, p.nombre, n.id AS negocio_id, n.slug, n.nombre AS tienda, fp.actualizado_at AS foto_actualizado_at
         FROM public.productos p
         JOIN public.negocios n ON n.id = p.negocio_id
         JOIN public.fotos_producto fp ON fp.negocio_id = p.negocio_id AND fp.codigo = p.codigo
         WHERE p.negocio_id = ANY($1::int[]) AND p.visible_market = true
         ORDER BY RANDOM()
         LIMIT 1`,
        [idsPermitidos]
    );

    if (resultado.rows.length === 0) return null;
    const fila = resultado.rows[0];

    return {
        codigo: fila.codigo,
        nombre: fila.nombre,
        tienda: fila.tienda,
        fotoUrl: `/fotos-producto/${encodeURIComponent(fila.codigo)}/principal?negocio=${encodeURIComponent(fila.slug)}&v=${new Date(fila.foto_actualizado_at).getTime()}&token=${firmarTokenImagen(fila.negocio_id, fila.codigo)}`
    };
}

// Una foto real por categoria para las tarjetas de "Explora por
// categoria" (pagina /market/explora) -- un producto al azar de esa
// categoria que si tenga foto real subida. Sin ningun producto con foto
// en la categoria, fotoUrl queda null y la tarjeta cae al icono
// generico (mismo criterio de honestidad que heroProductoMarket: nunca
// una imagen inventada ni repetida a la fuerza).
async function categoriasConFotoMarket(pool, firmarTokenImagen) {
    const categorias = await categoriasMarket(pool);
    if (categorias.length === 0) return [];
    if (typeof firmarTokenImagen !== "function") return categorias.map(c => ({ nombre: c.categoria, total: c.total, fotoUrl: null }));

    const tiendas = await tiendasPermitidasMarket(pool);
    const idsPermitidos = tiendas.map(t => t.id);
    const nombresCategorias = categorias.map(c => c.categoria);

    const resultado = await pool.query(
        `SELECT DISTINCT ON (COALESCE(cn.departamento, p.categoria)) COALESCE(cn.departamento, p.categoria) AS categoria,
                p.codigo, n.id AS negocio_id, n.slug, fp.actualizado_at AS foto_actualizado_at
         FROM public.productos p
         LEFT JOIN public.categorias_nexo cn ON cn.id = p.categoria_nexo_id
         JOIN public.negocios n ON n.id = p.negocio_id
         JOIN public.fotos_producto fp ON fp.negocio_id = p.negocio_id AND fp.codigo = p.codigo
         WHERE p.negocio_id = ANY($1::int[]) AND p.visible_market = true AND COALESCE(cn.departamento, p.categoria) = ANY($2::text[])
         ORDER BY COALESCE(cn.departamento, p.categoria), RANDOM()`,
        [idsPermitidos, nombresCategorias]
    );

    const fotoPorCategoria = new Map(resultado.rows.map(fila => [
        fila.categoria,
        `/fotos-producto/${encodeURIComponent(fila.codigo)}/principal?negocio=${encodeURIComponent(fila.slug)}&v=${new Date(fila.foto_actualizado_at).getTime()}&token=${firmarTokenImagen(fila.negocio_id, fila.codigo)}`
    ]));

    return categorias.map(c => ({ nombre: c.categoria, total: c.total, fotoUrl: fotoPorCategoria.get(c.categoria) || null }));
}

// "Productos populares" para /market/explora. No existe ningun conteo
// real de vistas ni de ventas cruzado entre tiendas en el sistema (ver
// nota en marketTarjetaOfertaDelDia mas abajo, mismo criterio) -- inventar
// un numero de "popularidad" seria mentirle al comprador. En su lugar se
// prioriza lo unico real y honesto que existe: productos que el propio
// dueño de cada tienda marco como destacados en su catalogo (columna
// "destacado", ver Fase F9), y se completa con productos con foto real
// de cualquier tienda para que la seccion no se quede vacia si pocos
// dueños han marcado destacados todavia. Siempre requiere foto real
// (INNER JOIN) -- nunca un producto sin imagen en esta seccion.
async function popularesMarket(pool, idsPermitidos, firmarTokenImagen, limite = 10) {
    if (idsPermitidos.length === 0) return [];

    const resultado = await pool.query(
        `SELECT p.codigo, p.nombre, p.categoria, p.marca, n.id AS negocio_id, n.slug, n.nombre AS tienda, n.direccion,
                CASE WHEN c.mostrar_precios THEN ${PRECIO_MARKET} END AS precio,
                CASE WHEN c.mostrar_precios THEN p.precio_oferta END AS precio_oferta,
                CASE WHEN c.mostrar_existencias THEN p.stock END AS stock,
                fp.actualizado_at AS foto_actualizado_at, c.envio_modo, c.envio_tarifa, c.envio_notas
         FROM public.productos p
         JOIN public.negocios n ON n.id = p.negocio_id
         JOIN public.sitio_web_config c ON c.negocio_id = n.id
         JOIN public.fotos_producto fp ON fp.negocio_id = p.negocio_id AND fp.codigo = p.codigo
         WHERE p.negocio_id = ANY($1::int[]) AND p.visible_market = true
         ORDER BY p.destacado DESC, RANDOM()
         LIMIT $2`,
        [idsPermitidos, limite]
    );

    return mapearFilasProducto(resultado.rows, firmarTokenImagen);
}

// Busqueda/exploracion -- WHERE condicional (mismo patron que
// servirCatalogoNegocio): sin buscar ni categoria, lista todo
// paginado; con cualquiera de los dos, filtra. orden="recientes"
// (p.id DESC, proxy real de recencia -- productos no tiene columna de
// fecha de creacion) alimenta "Explora productos"/"Nuevos"; se ignora
// si hay texto de busqueda (la relevancia del texto manda).
async function buscarProductosMarket(pool, { buscar = "", categoria = "", subcategoria = "", ofertas = false, marcas = [], precioMin = null, precioMax = null, pagina = 1, orden = "relevancia", limite = PRODUCTOS_POR_PAGINA_MARKET, giro = "" } = {}, firmarTokenImagen) {
    const tiendas = await tiendasPermitidasMarket(pool);
    const tiendasFiltradas = giro ? tiendas.filter(t => (t.giros || []).includes(giro)) : tiendas;
    if (tiendasFiltradas.length === 0) return { productos: [], total: 0 };

    const idsPermitidos = tiendasFiltradas.map(t => t.id);
    const offset = Math.max(0, (pagina - 1) * limite);

    const condiciones = ["p.negocio_id = ANY($1::int[]) AND p.visible_market = true"];
    const parametros = [idsPermitidos];
    let ordenSql = orden === "recientes" ? "p.id DESC"
        : orden === "precio_asc" ? `COALESCE(p.precio_oferta, ${PRECIO_MARKET}) ASC NULLS LAST`
        : orden === "precio_desc" ? `COALESCE(p.precio_oferta, ${PRECIO_MARKET}) DESC NULLS LAST`
        : "p.nombre ASC";

    // Normalizado (acentos fuera, minusculas) con el mismo criterio que
    // Explorar Nexo -- "sumergible" debe encontrar "SUMÉRGIBLE".
    const buscarNormalizado = buscar ? normalizarBusqueda(buscar) : "";

    if (buscarNormalizado) {
        parametros.push(buscarNormalizado);
        const indiceBuscar = parametros.length;
        parametros.push(`%${buscarNormalizado}%`);
        const indiceIlike = parametros.length;
        // Mismo motor de busqueda por intencion que Explorar Nexo (ver
        // busqueda-inteligente.js): un codigo o marca exactos son una
        // senal fuerte por si solos y nunca pasan por el filtro de
        // palabras; el nombre en cambio exige que al menos N palabras con
        // contenido real de la busqueda encuentren alguna palabra parecida
        // dentro del nombre. Sin esto, un comprador real veia exactamente
        // los mismos falsos positivos ya encontrados con el personal:
        // "tinaco" ponia primero "tiner" (parecido de letras, no de
        // sentido), "llave de paso" se mezclaba con "llave de cruz" y
        // "llave para jardin" solo por compartir la palabra generica
        // "llave", y frases de 2 palabras normales ("cable electrico")
        // no encontraban nada aunque el producto si existiera.
        condiciones.push(`(
            p.codigo ILIKE $${indiceIlike} OR p.marca ILIKE $${indiceIlike}
            OR (
                (p.nombre % $${indiceBuscar} OR $${indiceBuscar} <% p.nombre OR p.nombre ILIKE $${indiceIlike})
                AND ${existeCoincidenciaPorPalabra("p.nombre", indiceBuscar, minimoCoincidenciasPara(buscarNormalizado))}
            )
        )`);
        if (orden === "relevancia") {
            ordenSql = `${ordenPorAfinidadInicial("p.nombre", indiceBuscar)} DESC, GREATEST(similarity(p.nombre, $${indiceBuscar}), word_similarity($${indiceBuscar}, p.nombre)) DESC`;
        }
    }

    if (categoria) {
        parametros.push(categoria);
        condiciones.push(`COALESCE(cn.departamento, p.categoria) = $${parametros.length}`);
    }

    // Subcategoria de Nexo (solo dentro de una categoria): es la misma lista controlada que usa el catalogo.
    if (categoria && subcategoria) {
        parametros.push(subcategoria);
        condiciones.push(`cn.nombre = $${parametros.length}`);
    }

    // Misma condicion real que ya usa ofertasMarket() -- nunca se
    // inventa una regla distinta de "producto en oferta".
    if (ofertas) {
        condiciones.push(`p.precio_oferta IS NOT NULL AND p.precio_oferta < COALESCE(p.precio_publico, p.precio)`);
    }

    if (marcas.length > 0) {
        parametros.push(marcas);
        condiciones.push(`p.marca = ANY($${parametros.length}::text[])`);
    }

    // Nunca se excluye un producto por precio si esa tienda oculta
    // precios (mostrar_precios=false) -- filtrar/ordenar por un dato
    // que no se muestra seria una fuga de informacion indirecta.
    if (precioMin !== null) {
        parametros.push(precioMin);
        condiciones.push(`(NOT c.mostrar_precios OR COALESCE(p.precio_oferta, ${PRECIO_MARKET}) >= $${parametros.length})`);
    }
    if (precioMax !== null) {
        parametros.push(precioMax);
        condiciones.push(`(NOT c.mostrar_precios OR COALESCE(p.precio_oferta, ${PRECIO_MARKET}) <= $${parametros.length})`);
    }

    parametros.push(limite);
    const indiceLimit = parametros.length;
    parametros.push(offset);
    const indiceOffset = parametros.length;

    const sql = `
        SELECT p.codigo, p.nombre, COALESCE(cn.departamento, p.categoria) AS categoria, p.marca, n.id AS negocio_id, n.slug, n.nombre AS tienda, n.direccion,
               CASE WHEN c.mostrar_precios THEN ${PRECIO_MARKET} END AS precio,
               CASE WHEN c.mostrar_precios THEN p.precio_oferta END AS precio_oferta,
               CASE WHEN c.mostrar_existencias THEN p.stock END AS stock,
               fp.actualizado_at AS foto_actualizado_at,
               c.envio_modo, c.envio_tarifa, c.envio_notas,
               COUNT(*) OVER() AS total
        FROM public.productos p
        JOIN public.negocios n ON n.id = p.negocio_id
        JOIN public.sitio_web_config c ON c.negocio_id = n.id
        LEFT JOIN public.fotos_producto fp ON fp.negocio_id = p.negocio_id AND fp.codigo = p.codigo
        LEFT JOIN public.categorias_nexo cn ON cn.id = p.categoria_nexo_id
        WHERE ${condiciones.join(" AND ")}
        ORDER BY ${ordenSql}
        LIMIT $${indiceLimit} OFFSET $${indiceOffset}
        `;

    // El operador <% depende de la GUC de sesion pg_trgm.word_similarity_threshold
    // (ver busqueda-inteligente.js) -- solo se necesita un cliente dedicado
    // cuando hay texto de busqueda; sin el, una consulta normal del pool basta.
    const resultado = buscarNormalizado
        ? await consultarConUmbralPalabra(pool, umbralAdmisionPara(buscarNormalizado), sql, parametros)
        : await pool.query(sql, parametros);

    return {
        productos: mapearFilasProducto(resultado.rows, firmarTokenImagen),
        total: resultado.rows.length > 0 ? Number(resultado.rows[0].total) : 0
    };
}

// Facetas reales (marcas con conteo + rango de precio) calculadas
// sobre buscar+categoria unicamente (no sobre marca/precio elegidos) --
// asi los checkboxes de marca no se autolimitan entre si, mismo criterio
// de faceted search estandar. Sin datos reales, regresa listas vacias
// (nunca se inventan marcas ni un rango de precio de relleno).
async function facetasMarket(pool, idsPermitidos, { buscar = "", categoria = "", subcategoria = "", ofertas = false } = {}) {
    if (idsPermitidos.length === 0) return { marcas: [], precioMin: null, precioMax: null, subcategorias: [] };

    const condiciones = ["p.negocio_id = ANY($1::int[]) AND p.visible_market = true"];
    const parametros = [idsPermitidos];

    const buscarNormalizado = buscar ? normalizarBusqueda(buscar) : "";

    if (buscarNormalizado) {
        parametros.push(buscarNormalizado);
        const indiceBuscar = parametros.length;
        parametros.push(`%${buscarNormalizado}%`);
        const indiceIlike = parametros.length;
        // Misma condicion exacta que buscarProductosMarket -- las marcas y
        // el rango de precio deben salir del mismo conjunto de productos
        // que en verdad se muestran, nunca de un filtro mas permisivo (un
        // checkbox de marca no debe ofrecerse si esa marca ya no aparece
        // en ningun resultado real).
        condiciones.push(`(
            p.codigo ILIKE $${indiceIlike} OR p.marca ILIKE $${indiceIlike}
            OR (
                (p.nombre % $${indiceBuscar} OR $${indiceBuscar} <% p.nombre OR p.nombre ILIKE $${indiceIlike})
                AND ${existeCoincidenciaPorPalabra("p.nombre", indiceBuscar, minimoCoincidenciasPara(buscarNormalizado))}
            )
        )`);
    }

    if (categoria) {
        parametros.push(categoria);
        condiciones.push(`COALESCE(cn.departamento, p.categoria) = $${parametros.length}`);
    }

    if (ofertas) {
        condiciones.push(`p.precio_oferta IS NOT NULL AND p.precio_oferta < COALESCE(p.precio_publico, p.precio)`);
    }

    // Las subcategorias se cuentan SIN el filtro de subcategoria, para poder ofrecer tambien las hermanas.
    const whereSinSub = condiciones.join(" AND ");
    const parametrosSinSub = parametros.slice();

    if (categoria && subcategoria) {
        parametros.push(subcategoria);
        condiciones.push(`cn.nombre = $${parametros.length}`);
    }

    const whereBase = condiciones.join(" AND ");

    const sqlMarcas = `SELECT p.marca, COUNT(*) AS total
             FROM public.productos p
             LEFT JOIN public.categorias_nexo cn ON cn.id = p.categoria_nexo_id
             WHERE ${whereBase} AND p.marca <> ''
             GROUP BY p.marca
             ORDER BY COUNT(*) DESC
             LIMIT 12`;
    const sqlPrecio = `SELECT MIN(COALESCE(p.precio_oferta, ${PRECIO_MARKET})) AS min,
                    MAX(COALESCE(p.precio_oferta, ${PRECIO_MARKET})) AS max
             FROM public.productos p
             JOIN public.sitio_web_config c ON c.negocio_id = p.negocio_id
             LEFT JOIN public.categorias_nexo cn ON cn.id = p.categoria_nexo_id
             WHERE ${whereBase} AND c.mostrar_precios = true`;

    const sqlSubs = `SELECT cn.nombre AS nombre, COUNT(*) AS total
             FROM public.productos p
             JOIN public.categorias_nexo cn ON cn.id = p.categoria_nexo_id
             WHERE ${whereSinSub}
             GROUP BY cn.nombre
             ORDER BY COUNT(*) DESC, cn.nombre
             LIMIT 30`;
    const subsRes = categoria
        ? (buscarNormalizado ? await consultarConUmbralPalabra(pool, umbralAdmisionPara(buscarNormalizado), sqlSubs, parametrosSinSub) : await pool.query(sqlSubs, parametrosSinSub))
        : { rows: [] };

    const [marcasRes, precioRes] = buscarNormalizado
        ? await Promise.all([
            consultarConUmbralPalabra(pool, umbralAdmisionPara(buscarNormalizado), sqlMarcas, parametros),
            consultarConUmbralPalabra(pool, umbralAdmisionPara(buscarNormalizado), sqlPrecio, parametros)
        ])
        : await Promise.all([pool.query(sqlMarcas, parametros), pool.query(sqlPrecio, parametros)]);

    return {
        marcas: marcasRes.rows.map(f => ({ marca: f.marca, total: Number(f.total) })),
        precioMin: precioRes.rows[0]?.min != null ? Number(precioRes.rows[0].min) : null,
        precioMax: precioRes.rows[0]?.max != null ? Number(precioRes.rows[0].max) : null,
        subcategorias: subsRes.rows.map(f => ({ nombre: f.nombre, total: Number(f.total) }))
    };
}

// GET /market/inicio-json -- secciones del inicio (hero, categorias,
// recomendados por oficio, ofertas reales, directorio de tiendas). La
// personalizacion se resuelve SIEMPRE desde la sesion del servidor
// (cookie de persona), nunca desde un query param del cliente.
async function inicioMarketJson(pool, req, res, firmarTokenImagen) {
    try {
        const resolverSesionOpcional = crearResolverSesionPersonaOpcional(pool);
        await new Promise(continuar => resolverSesionOpcional(req, res, continuar));

        const tiendas = await tiendasPermitidasMarket(pool);
        const idsPermitidos = tiendas.map(t => t.id);
        const claveOficio = req.persona?.oficio || null;
        const claveGiro = req.persona?.giro || null;

        const [categorias, categoriasConFoto, girosDisponibles, recomendados, ofertas, hero] = await Promise.all([
            categoriasMarket(pool),
            categoriasConFotoMarket(pool, firmarTokenImagen),
            girosMarket(pool),
            recomendadosMarket(pool, tiendas, claveOficio, claveGiro, firmarTokenImagen),
            ofertasMarket(pool, idsPermitidos, firmarTokenImagen),
            heroProductoMarket(pool, idsPermitidos, firmarTokenImagen)
        ]);

        res.json({
            ok: true,
            hero,
            categorias: categorias.map(c => c.categoria),
            categoriasConFoto,
            girosDisponibles,
            recomendados,
            ofertas,
            tiendas,
            persona: req.persona ? { oficio: req.persona.oficio || null, giro: req.persona.giro || null } : null
        });
    } catch (error) {
        res.status(500).json({ ok: false, error: "No se pudo cargar el inicio de Nexo Market." });
    }
}

// GET /market/buscar-json?buscar=&categoria=&pagina=&orden= -- siempre
// productos paginados, ya no regresa el directorio de tiendas (se
// movio a inicio-json).
async function buscarMarketJson(pool, req, res, firmarTokenImagen) {
    try {
        const buscar = String(req.query?.buscar || "").trim().slice(0, 120);
        const categoria = String(req.query?.categoria || "").trim().slice(0, 120);
        const subcategoria = String(req.query?.subcategoria || "").trim().slice(0, 120);
        const ofertas = req.query?.ofertas === "1";
        const marcas = String(req.query?.marcas || "").split(",").map(m => m.trim()).filter(Boolean).slice(0, 12);
        const precioMinCrudo = req.query?.precioMin !== undefined ? Number(req.query.precioMin) : NaN;
        const precioMaxCrudo = req.query?.precioMax !== undefined ? Number(req.query.precioMax) : NaN;
        const precioMin = Number.isFinite(precioMinCrudo) && precioMinCrudo >= 0 ? precioMinCrudo : null;
        const precioMax = Number.isFinite(precioMaxCrudo) && precioMaxCrudo >= 0 ? precioMaxCrudo : null;
        const pagina = Math.max(1, parseInt(req.query?.pagina, 10) || 1);
        const ordenesValidos = new Set(["relevancia", "recientes", "precio_asc", "precio_desc", "nombre"]);
        const orden = ordenesValidos.has(req.query?.orden) ? req.query.orden : "relevancia";
        // Filtro de giro de primer nivel (Ferreteria/Abarrotes/...) --
        // igual que "categoria", nunca se valida contra una lista fija
        // aqui: si no hay tiendas con ese giro, simplemente no hay
        // resultados, mismo criterio que una categoria inexistente.
        const giro = String(req.query?.giro || "").trim().slice(0, 60);

        const tiendas = await tiendasPermitidasMarket(pool);
        const tiendasFiltradas = giro ? tiendas.filter(t => (t.giros || []).includes(giro)) : tiendas;
        const idsPermitidos = tiendasFiltradas.map(t => t.id);

        const [{ productos, total }, facetas, categoriasDelGiro] = await Promise.all([
            buscarProductosMarket(pool, { buscar, categoria, subcategoria, ofertas, marcas, precioMin, precioMax, pagina, orden, giro }, firmarTokenImagen),
            facetasMarket(pool, idsPermitidos, { buscar, categoria, subcategoria, ofertas }),
            categoriasMarket(pool, giro)
        ]);

        res.json({ ok: true, productos, total, pagina, facetas, categorias: categoriasDelGiro.map(c => c.categoria) });
    } catch (error) {
        res.status(500).json({ ok: false, error: "No se pudo completar la busqueda." });
    }
}

// GET /market/sugerencias-json?buscar= -- version ligera de la busqueda
// para el buscador en vivo (conforme se escribe): mismo motor real de
// busqueda cruzada (pg_trgm sobre nombre + ILIKE sobre codigo/marca,
// SIN IA), pero sin calcular facetas (serian trabajo de sobra en cada
// tecla) y con un limite chico. "bomba" encuentra todo tipo de bombas
// por el mismo indice de similitud que ya usa la busqueda completa.
async function sugerenciasMarketJson(pool, req, res, firmarTokenImagen) {
    try {
        const buscar = String(req.query?.buscar || "").trim().slice(0, 120);
        if (!buscar) { res.json({ ok: true, productos: [] }); return; }

        const { productos } = await buscarProductosMarket(pool, { buscar, limite: 8 }, firmarTokenImagen);
        res.json({ ok: true, productos });
    } catch (error) {
        res.status(500).json({ ok: false, error: "No se pudieron cargar sugerencias." });
    }
}

// POST /market/favoritos-json -- favoritos de Market son 100% cliente
// (localStorage, cruzan tiendas a proposito, ver marketFavoritosLeer
// en el script del inicio). Recibe los pares {slug,codigo} guardados
// y regresa datos frescos (precio/stock/foto actuales); un slug fuera
// de las tiendas permitidas o un codigo que ya no existe simplemente
// no aparece en la respuesta, nunca un error.
async function favoritosMarketJson(pool, req, res, firmarTokenImagen) {
    try {
        const items = Array.isArray(req.body?.items) ? req.body.items.slice(0, 60) : [];
        if (items.length === 0) { res.json({ ok: true, productos: [] }); return; }

        const tiendas = await tiendasPermitidasMarket(pool);
        const idPorSlug = new Map(tiendas.map(t => [t.slug, t.id]));

        const paresValidos = items.filter(it =>
            it && typeof it.slug === "string" && typeof it.codigo === "string" && idPorSlug.has(it.slug)
        );

        if (paresValidos.length === 0) { res.json({ ok: true, productos: [] }); return; }

        const negociosIds = [...new Set(paresValidos.map(p => idPorSlug.get(p.slug)))];
        const codigos = [...new Set(paresValidos.map(p => p.codigo))];

        const resultado = await pool.query(
            `SELECT p.codigo, p.nombre, p.categoria, p.marca, n.id AS negocio_id, n.slug, n.nombre AS tienda, n.direccion,
                    CASE WHEN c.mostrar_precios THEN ${PRECIO_MARKET} END AS precio,
                    CASE WHEN c.mostrar_precios THEN p.precio_oferta END AS precio_oferta,
                    CASE WHEN c.mostrar_existencias THEN p.stock END AS stock,
                    fp.actualizado_at AS foto_actualizado_at, c.envio_modo, c.envio_tarifa, c.envio_notas
             FROM public.productos p
             JOIN public.negocios n ON n.id = p.negocio_id
             JOIN public.sitio_web_config c ON c.negocio_id = n.id
             LEFT JOIN public.fotos_producto fp ON fp.negocio_id = p.negocio_id AND fp.codigo = p.codigo
             WHERE p.negocio_id = ANY($1::int[]) AND p.visible_market = true AND p.codigo = ANY($2::text[])`,
            [negociosIds, codigos]
        );

        // El filtro de arriba es por negocio_id+codigo -- si el mismo
        // codigo existe en 2 tiendas distintas puede traer de mas, se
        // recorta aqui a exactamente los pares slug+codigo pedidos.
        const pedidos = new Set(paresValidos.map(p => `${p.slug}:${p.codigo}`));
        const filas = resultado.rows.filter(f => pedidos.has(`${f.slug}:${f.codigo}`));

        res.json({ ok: true, productos: mapearFilasProducto(filas, firmarTokenImagen) });
    } catch (error) {
        res.status(500).json({ ok: false, error: "No se pudieron cargar tus favoritos." });
    }
}

// /market/carrito lee el carrito de cada tienda desde localStorage
// (nexoCarrito_{slug}, uno por tienda visitada, items {codigo,nombre,cantidad}
// sin precio/foto) -- esta ruta resuelve esos pares slug+codigo contra
// datos reales (precio, oferta, existencia, foto), mismo patron cruzado
// entre tiendas que favoritosMarketJson (misma query, mismo filtro final
// por pares exactos para no confundir un codigo que coincide en 2
// tiendas distintas). "cantidad" no se valida contra nada -- no existe
// tabla de carrito en el servidor, sigue siendo 100% localStorage, solo
// se hace eco de vuelta pegada a cada producto ya resuelto.
async function carritoProductosMarketJson(pool, req, res, firmarTokenImagen) {
    try {
        const items = Array.isArray(req.body?.items) ? req.body.items.slice(0, 60) : [];
        if (items.length === 0) { res.json({ ok: true, productos: [], relacionados: [] }); return; }

        const tiendas = await tiendasPermitidasMarket(pool);
        const idPorSlug = new Map(tiendas.map(t => [t.slug, t.id]));

        const paresValidos = items.filter(it =>
            it && typeof it.slug === "string" && typeof it.codigo === "string" && idPorSlug.has(it.slug)
        );

        if (paresValidos.length === 0) { res.json({ ok: true, productos: [], relacionados: [] }); return; }

        const negociosIds = [...new Set(paresValidos.map(p => idPorSlug.get(p.slug)))];
        const codigos = [...new Set(paresValidos.map(p => p.codigo))];

        const resultado = await pool.query(
            `SELECT p.codigo, p.nombre, p.categoria, p.marca, n.id AS negocio_id, n.slug, n.nombre AS tienda, n.direccion,
                    n.pedido_prep_min, n.pedido_prep_max, c.whatsapp,
                    CASE WHEN c.mostrar_precios THEN ${PRECIO_MARKET} END AS precio,
                    CASE WHEN c.mostrar_precios THEN p.precio_oferta END AS precio_oferta,
                    CASE WHEN c.mostrar_existencias THEN p.stock END AS stock,
                    fp.actualizado_at AS foto_actualizado_at, c.envio_modo, c.envio_tarifa, c.envio_notas
             FROM public.productos p
             JOIN public.negocios n ON n.id = p.negocio_id
             JOIN public.sitio_web_config c ON c.negocio_id = n.id
             LEFT JOIN public.fotos_producto fp ON fp.negocio_id = p.negocio_id AND fp.codigo = p.codigo
             WHERE p.negocio_id = ANY($1::int[]) AND p.visible_market = true AND p.codigo = ANY($2::text[])`,
            [negociosIds, codigos]
        );

        const cantidadPorPar = new Map(paresValidos.map(p => [`${p.slug}:${p.codigo}`, Math.min(9999, Math.max(1, parseInt(p.cantidad, 10) || 1))]));
        const filas = resultado.rows.filter(f => cantidadPorPar.has(`${f.slug}:${f.codigo}`));

        // pedidoPrepMin/Max y whatsappUrl son a nivel de negocio (igual
        // que envioModo/envioTarifa arriba), pegados a cada fila -- el
        // checkout de una sola tienda los lee del primer producto.
        const extrasPorPar = new Map(filas.map(f => [`${f.slug}:${f.codigo}`, {
            pedidoPrepMin: f.pedido_prep_min,
            pedidoPrepMax: f.pedido_prep_max,
            whatsappUrl: normalizarTelefonoWhatsAppMarket(f.whatsapp) ? `https://wa.me/${normalizarTelefonoWhatsAppMarket(f.whatsapp)}` : null
        }]));

        const productos = mapearFilasProducto(filas, firmarTokenImagen).map(p => ({
            ...p,
            cantidad: cantidadPorPar.get(`${p.slug}:${p.codigo}`),
            ...extrasPorPar.get(`${p.slug}:${p.codigo}`)
        }));

        const categorias = [...new Set(productos.map(p => p.categoria).filter(Boolean))];
        let relacionados = [];

        if (categorias.length > 0) {
            const codigosExcluir = productos.map(p => p.codigo);
            const filasRelacionadas = await pool.query(
                `SELECT p.codigo, p.nombre, p.categoria, p.marca, n.id AS negocio_id, n.slug, n.nombre AS tienda, n.direccion,
                        CASE WHEN c.mostrar_precios THEN ${PRECIO_MARKET} END AS precio,
                        CASE WHEN c.mostrar_precios THEN p.precio_oferta END AS precio_oferta,
                        CASE WHEN c.mostrar_existencias THEN p.stock END AS stock,
                        fp.actualizado_at AS foto_actualizado_at, c.envio_modo, c.envio_tarifa, c.envio_notas
                 FROM public.productos p
                 JOIN public.negocios n ON n.id = p.negocio_id
                 JOIN public.sitio_web_config c ON c.negocio_id = n.id
                 LEFT JOIN public.fotos_producto fp ON fp.negocio_id = p.negocio_id AND fp.codigo = p.codigo
                 WHERE p.negocio_id = ANY($1::int[]) AND p.visible_market = true AND p.categoria = ANY($2::text[]) AND p.codigo <> ALL($3::text[])
                 LIMIT 8`,
                [[...idPorSlug.values()], categorias, codigosExcluir]
            );
            relacionados = mapearFilasProducto(filasRelacionadas.rows, firmarTokenImagen);
        }

        res.json({ ok: true, productos, relacionados });
    } catch (error) {
        res.status(500).json({ ok: false, error: "No se pudieron cargar los productos de tu carrito." });
    }
}

// Meta/link tags + registro del Service Worker que hacen a Nexo Market
// instalable en el celular ("Agregar a pantalla de inicio"), mismo
// patron ya validado en /dueno (manifest.json + dueno-sw.js) pero con
// su propio manifest/icono de marca "Nexo Market". Se inserta en las 4
// paginas que arman su propio <head> (esta misma, market-tienda-server.js,
// market-carrito-server.js, market-cuenta-server.js) justo despues del
// <link rel="icon"> -- mismo criterio de reuso que marketHeaderHtml.
function metaInstalableMarketHtml() {
    return `<link rel="manifest" href="/manifest-market.json">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="Nexo Market">
<link rel="apple-touch-icon" href="/icons/nexo-pos-icon-192.png">
<meta name="theme-color" content="#1f62c4">
<script>if ("serviceWorker" in navigator) { navigator.serviceWorker.register("/market-sw.js", { scope: "/market/" }).catch(function() {}); }</script>`;
}

const ESTILOS_MARKET = `
.market-header{ position:sticky; top:0; z-index:30; background:linear-gradient(180deg,#101826,#0b1220); border-bottom:1px solid rgba(255,255,255,.08); box-shadow:0 10px 30px rgba(6,10,18,.28); }
.market-header-top{ display:flex; align-items:center; gap:18px; padding:14px clamp(18px,4vw,48px); max-width:1680px; margin:0 auto; }
.market-logo{ display:inline-flex; align-items:center; gap:10px; font-weight:950; font-size:18px; flex:0 0 auto; color:#fff; }
.market-logo img{ width:38px; height:38px; border-radius:11px; object-fit:contain; background:#fff; }
.market-search-wrap{ position:relative; flex:1; min-width:0; }
.market-search-bar{ display:flex; width:100%; min-width:0; border:1px solid rgba(255,255,255,.14); border-radius:999px; overflow:hidden; background:#fff; box-shadow:0 10px 26px rgba(4,8,16,.32); }
.market-search-bar select{ border:none; background:var(--paper); padding:0 14px; font:inherit; font-size:13px; color:var(--muted); max-width:170px; border-right:1px solid var(--line); }
.market-search-bar input{ flex:1; min-width:0; border:none; padding:12px 14px; font:inherit; outline:none; }
.market-search-bar button{ border:none; background:var(--blue); color:#fff; padding:0 20px; cursor:pointer; display:flex; align-items:center; }
.market-search-bar button svg{ width:18px; height:18px; }
.market-sugerencias{ position:absolute; top:calc(100% + 10px); left:0; right:0; background:#fff; border-radius:18px; box-shadow:0 22px 50px rgba(4,8,16,.28); overflow:hidden; z-index:40; }
.market-sugerencia-item{ display:flex; align-items:center; gap:12px; padding:10px 14px; color:var(--ink); border-bottom:1px solid var(--line); }
.market-sugerencia-item:last-of-type{ border-bottom:none; }
.market-sugerencia-item:hover{ background:var(--paper); }
.market-sugerencia-foto{ width:42px; height:42px; flex:0 0 auto; border-radius:10px; background:var(--paper); display:flex; align-items:center; justify-content:center; overflow:hidden; color:var(--muted); }
.market-sugerencia-foto img{ width:100%; height:100%; object-fit:cover; }
.market-sugerencia-foto svg{ width:20px; height:20px; }
.market-sugerencia-texto{ flex:1; min-width:0; display:flex; flex-direction:column; gap:2px; }
.market-sugerencia-texto strong{ font-size:13.5px; font-weight:700; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
.market-sugerencia-texto small{ color:var(--muted); font-size:12px; }
.market-sugerencia-precio{ flex:0 0 auto; font-weight:900; color:var(--blue-dark); font-size:13.5px; }
.market-sugerencias-vacio{ padding:16px 14px; color:var(--muted); font-size:13px; margin:0; text-align:center; }
.market-sugerencias-vertodo{ display:block; width:100%; border:none; background:var(--paper); color:var(--blue); font-weight:700; font-size:13px; padding:12px 14px; cursor:pointer; text-align:center; }
.market-sugerencias-vertodo:hover{ background:var(--glass); }
.market-header-acciones{ display:flex; align-items:center; gap:16px; flex:0 0 auto; }
.market-header-link{ display:inline-flex; align-items:center; gap:6px; font-weight:700; font-size:13.5px; white-space:nowrap; position:relative; color:rgba(255,255,255,.86); }
.market-header-link:hover{ color:#fff; }
.market-header-link svg{ width:19px; height:19px; }
.market-favoritos-contador{ background:var(--blue); color:#fff; font-size:10.5px; font-weight:800; border-radius:999px; padding:1px 6px; min-width:16px; text-align:center; }
.market-header-nav{ display:flex; gap:22px; padding:6px clamp(18px,4vw,48px) 13px; max-width:1680px; margin:0 auto; overflow-x:auto; background:transparent; border:none; border-radius:0; }
.market-header-nav a{ font-size:13.5px; font-weight:700; color:#fff; white-space:nowrap; opacity:.88; padding-bottom:2px; border-bottom:2px solid transparent; background:none; border-radius:0; }
.market-header-nav a:hover,
.market-header-nav a:focus,
.market-header-nav a:active{ opacity:1; border-bottom-color:rgba(255,255,255,.6); color:#fff; background:none; }
.market-header-nav a.activo{ opacity:1; border-bottom-color:#fff; font-weight:800; color:#fff; }
.market-banners-scope{ max-width:1680px; margin:24px auto 0; padding:0 clamp(18px,4vw,48px); }
.market-banners-grid{ display:grid; grid-template-columns:repeat(2,1fr); gap:18px; }

/* Tarjeta de banner -- panel de color solido junto a la imagen (no
   una foto con un degradado de opacidad encima). El color nunca
   compite con la foto por legibilidad porque nunca comparten el
   mismo espacio; --panel-color se declara una vez en el tema y lo
   usan tanto el panel como el boton y el traslape hacia la imagen. */
.market-banner-card{ position:relative; display:flex; min-height:196px; border-radius:20px; overflow:hidden; box-shadow:0 14px 34px rgba(20,32,51,.12); border:1px solid rgba(20,32,51,.05); }
.market-banner-card.tema-azul{ --panel-color:#0f4c8f; }
.market-banner-card.tema-negro{ --panel-color:#1c2333; }
.market-banner-card.tema-rojo{ --panel-color:#8a3223; }
.market-banner-card.tema-verde{ --panel-color:#245a3f; }
.market-banner-card.tema-morado{ --panel-color:#472e63; }
.market-banner-card.tema-naranja{ --panel-color:#9a4c1c; }

/* Cuadrada de verdad (ancho = alto de la fila, via aspect-ratio) y
   object-fit:contain -- antes era una franja angosta con cover, que
   recortaba la mayor parte de fotos horizontales (una pinza, una
   bomba) y solo dejaba ver un fragmento. Con contain siempre se ve la
   herramienta completa; el fondo ya es del color del tema, asi que el
   margen que deja contain se lee como parte del diseño, no como un
   hueco vacio. */
.market-banner-media{ position:relative; flex:0 0 auto; align-self:stretch; aspect-ratio:1/1; overflow:hidden; background:var(--panel-color); }
.market-banner-media img{ position:absolute; inset:0; width:100%; height:100%; object-fit:contain; object-position:center; padding:16px; box-sizing:border-box; }

.market-banner-panel{ position:relative; flex:1; min-width:0; display:flex; flex-direction:column; justify-content:center; gap:8px; padding:24px clamp(20px,3vw,32px); background:var(--panel-color); color:#fff; }
.market-banner-card.sin-imagen .market-banner-panel{ flex:1 1 100%; background:radial-gradient(135% 160% at 12% 15%, color-mix(in srgb, var(--panel-color) 78%, white 22%), var(--panel-color) 62%); }

.market-banner-panel h3{ margin:0; font-size:21px; font-weight:800; letter-spacing:-.01em; line-height:1.2; }
.market-banner-panel p{ margin:0; font-size:13px; line-height:1.42; opacity:.82; max-width:260px; }

.market-banner-btn{ display:inline-flex; align-items:center; gap:6px; width:fit-content; margin-top:10px; min-height:auto; padding:9px 16px; border-radius:999px; background:#fff; color:var(--panel-color); font-weight:800; font-size:12.5px; transition:transform .15s ease; }
.market-banner-btn::after{ content:"\\2192"; }
.market-banner-card:hover .market-banner-btn{ transform:translateX(2px); }

.market-ofertas-dia-grid{ display:grid; grid-template-columns:repeat(auto-fill,minmax(200px,1fr)); gap:16px; overflow-x:visible; }
.market-oferta-agregar-carrito{ width:100%; border:none; font-size:12.5px; }
.market-oferta-agregar-carrito:disabled{ opacity:.55; cursor:not-allowed; }
@media (max-width:640px){
  .market-banners-grid{ grid-template-columns:1fr; }
  .market-banner-card{ flex-direction:column; }
  .market-banner-media{ aspect-ratio:auto; align-self:auto; flex:0 0 170px; width:100%; }
}
.market-hero{ display:grid; grid-template-columns:1.1fr .9fr; gap:32px; align-items:center; max-width:1680px; margin:28px auto; padding:0 clamp(18px,4vw,48px); min-width:0; }
.market-hero > *{ min-width:0; }
.market-hero-texto h1{ font-size:clamp(28px,3.4vw,42px); margin:0 0 12px; line-height:1.1; }
.market-hero-texto p{ color:var(--muted); font-size:15.5px; max-width:520px; margin:0 0 18px; }
.market-hero-chips{ display:flex; flex-wrap:wrap; gap:10px; margin-bottom:22px; }
.market-hero-chips span{ background:var(--glass); border:1px solid var(--line); border-radius:999px; padding:7px 14px; font-size:12.5px; font-weight:700; }
.market-hero-acciones{ display:flex; align-items:center; gap:18px; flex-wrap:wrap; }
.market-hero-como{ font-weight:700; font-size:13.5px; text-decoration:underline; }
.market-hero-imagen{ position:relative; border-radius:26px; overflow:hidden; min-height:280px; box-shadow:var(--shadow); background:linear-gradient(135deg,var(--ink),var(--blue-dark)); display:flex; align-items:flex-end; }
.market-hero-imagen img{ width:100%; height:100%; object-fit:cover; position:absolute; inset:0; }
.market-hero-imagen-tienda{ position:relative; z-index:1; margin:16px; padding:6px 14px; background:rgba(20,32,51,.66); color:#fff; border-radius:999px; font-size:12px; font-weight:700; }
.market-anchor{ display:block; scroll-margin-top:130px; }
#marketInicio, #marketResultadosBusqueda{ animation:marketPantallaFade .28s ease; }
@keyframes marketPantallaFade{ from{ opacity:0; transform:translateY(8px); } to{ opacity:1; transform:translateY(0); } }
.market-layout{ display:grid; grid-template-columns:1fr 320px; gap:32px; max-width:1680px; margin:0 auto; padding:0 clamp(18px,4vw,48px) 60px; align-items:start; min-width:0; }
.market-contenido, .market-sidebar{ min-width:0; }
.market-sidebar{ position:sticky; top:150px; display:grid; gap:18px; }
.market-sidebar-card{ background:#fff; border:1px solid var(--line); border-radius:20px; padding:18px; box-shadow:0 18px 48px rgba(20,32,51,.1); }
.market-sidebar-card h4{ margin:0 0 12px; font-size:15px; }
.market-mapa-tiendas{ height:220px; border-radius:16px; overflow:hidden; margin-bottom:14px; border:1px solid var(--line); }
.market-vacio-chico{ color:var(--muted); font-size:13px; margin:0; }
.market-tienda-fila{ display:flex; align-items:center; gap:10px; padding:7px 0; border-bottom:1px solid var(--line); font-size:13.5px; }
.market-tienda-fila:last-child{ border-bottom:none; }
.market-tienda-fila-numero{ color:var(--muted); font-weight:800; width:16px; }
.market-tienda-fila-nombre{ font-weight:700; flex:1; }
.market-tienda-fila-giro{ color:var(--muted); font-size:12px; }
.market-tienda-fila-distancia{ background:var(--paper); color:var(--blue); font-weight:700; font-size:11.5px; padding:3px 9px; border-radius:999px; white-space:nowrap; }
.market-ubicacion-boton{ display:block; width:100%; border:1px solid var(--line); background:#fff; color:var(--blue); font-weight:700; font-size:12.5px; padding:9px 10px; border-radius:12px; cursor:pointer; margin-bottom:10px; }
.market-ubicacion-boton:hover{ border-color:var(--blue); }
.market-oferta-nombre{ display:block; font-size:14px; margin-bottom:8px; }
.market-oferta-precios{ display:flex; align-items:baseline; gap:8px; margin-bottom:12px; flex-wrap:wrap; }
.market-credito-lista{ list-style:none; margin:8px 0 0; padding:0; display:grid; gap:8px; }
.market-credito-lista a{ font-weight:700; font-size:13.5px; }
.market-categorias-tira, .market-categorias-grid{ display:flex; gap:14px; overflow-x:auto; padding:6px 2px 22px; }
.market-categorias-grid{ flex-wrap:wrap; overflow-x:visible; }
.market-categoria-tile{ display:flex; flex-direction:column; align-items:center; gap:8px; flex:0 0 auto; width:104px; padding:14px 8px; border-radius:16px; border:1px solid var(--line); background:#fff; cursor:pointer; }
.market-categoria-tile:hover{ border-color:var(--blue); }
.market-categoria-tile-icono{ width:38px; height:38px; display:flex; align-items:center; justify-content:center; border-radius:12px; background:var(--paper); color:var(--blue); }
.market-categoria-tile-icono svg{ width:20px; height:20px; }
.market-categoria-tile-label{ font-size:12px; font-weight:700; text-align:center; line-height:1.25; }

/* Filtro de giro (Ferreteria/Abarrotes/...), un nivel arriba de la
   categoria -- mismo trato visual que las tarjetas de tienda (chip con
   borde), deliberadamente distinto del tile de categoria para que se
   lea como un nivel de navegacion superior, no como una categoria mas. */
.market-giros-tira{ display:flex; gap:10px; overflow-x:auto; padding:2px 2px 18px; }
.market-giro-tile{ display:flex; align-items:center; gap:8px; flex:0 0 auto; padding:10px 16px; border-radius:999px; border:1px solid var(--line); background:#fff; cursor:pointer; font-weight:800; font-size:13px; color:var(--ink); }
.market-giro-tile:hover{ border-color:var(--blue); }
.market-giro-tile.activo{ background:var(--blue); border-color:var(--blue); color:#fff; }
.market-giro-tile-total{ font-size:11px; font-weight:700; opacity:.72; }

/* Explora por categoria (foto real) + Productos populares + Ferreterias
   cerca de ti -- pagina /market/explora, y desde hoy tambien la
   seccion "Explora por categoria" del inicio (#marketExploraCategorias). */
.market-categorias-grid-foto{ display:grid; grid-template-columns:repeat(auto-fill,minmax(120px,1fr)); gap:16px; }
.market-categoria-tile-foto{ display:flex; flex-direction:column; gap:10px; padding:12px; border-radius:16px; border:1px solid var(--line); background:#fff; box-shadow:0 10px 26px rgba(20,32,51,.06); transition:transform .16s ease, box-shadow .16s ease; cursor:pointer; }
.market-categoria-tile-foto:hover{ transform:translateY(-2px); box-shadow:0 16px 34px rgba(20,32,51,.12); border-color:var(--blue); }
.market-categoria-tile-imagen{ aspect-ratio:1; border-radius:12px; overflow:hidden; background:var(--paper); display:flex; align-items:center; justify-content:center; }
.market-categoria-tile-imagen img{ width:100%; height:100%; object-fit:cover; }
.market-categoria-tile-icono-generico{ color:var(--muted); width:36px; height:36px; }
.market-categoria-tile-icono-generico svg{ width:100%; height:100%; }
.market-categoria-tile-foto .market-categoria-tile-label{ text-align:left; }
.market-categoria-tile-foto .market-categoria-tile-total{ color:var(--muted); font-size:11.5px; font-weight:700; }
.market-explora-seccion{ margin-top:38px; }
.market-explora-seccion h2{ margin:0 0 16px; font-size:19px; }
.market-productos-grid-wrap{ display:grid; grid-template-columns:repeat(auto-fill,minmax(190px,1fr)); overflow-x:visible; }
.market-productos-grid-wrap .market-producto-card{ flex:none; width:auto; }
.market-explora-cerca-header{ display:flex; align-items:center; justify-content:space-between; gap:12px; flex-wrap:wrap; margin-bottom:16px; }
.market-explora-cerca-header h2{ margin:0; }
.market-ubicacion-boton-inline{ display:inline-block; width:auto; margin-bottom:0; }
.market-tiendas-cerca-grid{ display:grid; grid-template-columns:repeat(auto-fill,minmax(200px,1fr)); gap:16px; }
.market-tienda-cerca-card{ display:flex; flex-direction:column; gap:8px; padding:16px; border:1px solid var(--line); border-radius:18px; background:#fff; box-shadow:0 14px 36px rgba(20,32,51,.08); color:var(--ink); transition:transform .16s ease, box-shadow .16s ease; }
.market-tienda-cerca-card:hover{ transform:translateY(-3px); box-shadow:0 20px 44px rgba(20,32,51,.14); border-color:var(--blue); }
.market-tienda-cerca-avatar{ width:44px; height:44px; border-radius:12px; display:flex; align-items:center; justify-content:center; color:#fff; font-weight:800; font-size:15px; }
.market-tienda-cerca-distancia{ color:var(--blue); font-weight:700; font-size:12.5px; }
.market-oficio{ margin:0 0 32px; padding:20px; border-radius:20px; background:var(--glass); border:1px solid var(--line); }
.market-oficio h3{ margin:0 0 4px; font-size:17px; }
.market-oficio p{ margin:0 0 14px; color:var(--muted); font-size:13.5px; }
.market-oficio-chips{ display:flex; flex-wrap:wrap; gap:10px; }
.market-oficio-chip{ display:flex; align-items:center; gap:8px; padding:9px 14px; border-radius:999px; border:1px solid var(--line); background:#fff; font:inherit; font-weight:700; font-size:13px; cursor:pointer; }
.market-oficio-chip:hover{ border-color:var(--blue); color:var(--blue); }
.market-oficio-chip svg{ width:16px; height:16px; }
.market-seccion{ margin:0 0 36px; }
.market-seccion-header{ display:flex; align-items:center; justify-content:space-between; margin-bottom:14px; }
.market-seccion-header h3{ margin:0; font-size:19px; }
.market-carousel-flechas{ display:flex; gap:8px; }
.market-carousel-flecha{ width:32px; height:32px; border-radius:999px; border:1px solid var(--line); background:#fff; cursor:pointer; font-size:15px; }
.market-carousel-flecha:hover{ border-color:var(--blue); color:var(--blue); }
.market-tiendas-grid{ display:grid; grid-template-columns:repeat(auto-fill,minmax(200px,1fr)); gap:14px; }
.market-productos-grid{ display:flex; gap:14px; overflow-x:auto; scroll-snap-type:x proximity; padding-bottom:6px; }
.market-tienda-card, .market-producto-card{ display:grid; gap:8px; align-content:start; padding:16px; border:1px solid var(--line); border-radius:18px; background:#fff; box-shadow:0 14px 36px rgba(20,32,51,.08); transition:transform .16s ease, box-shadow .16s ease; }
.market-producto-card{ position:relative; flex:0 0 200px; scroll-snap-align:start; }
.market-producto-card:hover{ transform:translateY(-3px); box-shadow:0 20px 44px rgba(20,32,51,.14); }
.market-tiendas-grid .market-tienda-card{ background:var(--glass); }
.market-tienda-giro{ color:var(--muted); font-size:13px; font-weight:700; text-transform:uppercase; letter-spacing:.03em; }
.market-tienda-direccion{ color:var(--muted); font-size:13.5px; }
.market-producto-foto{ width:100%; aspect-ratio:1/1; border-radius:12px; background:var(--paper); display:flex; align-items:center; justify-content:center; overflow:hidden; color:var(--muted); }
.market-producto-foto img{ width:100%; height:100%; object-fit:cover; }
.market-producto-foto svg{ width:34px; height:34px; }
.market-producto-favorito{ position:absolute; top:10px; right:10px; width:32px; height:32px; border-radius:999px; border:none; background:rgba(255,255,255,.9); backdrop-filter:blur(4px); display:flex; align-items:center; justify-content:center; color:var(--ink); cursor:pointer; }
.market-producto-favorito svg{ width:16px; height:16px; }
.market-producto-favorito.activo{ color:#e2434d; }
.market-producto-favorito.activo svg{ fill:currentColor; }
.market-producto-nombre{ font-weight:800; font-size:14.5px; line-height:1.3; min-height:38px; }
.market-producto-precios{ display:flex; align-items:baseline; gap:8px; flex-wrap:wrap; }
.market-precio-actual{ color:var(--blue-dark); font-weight:900; font-size:17px; }
.market-producto-precio-tachado{ color:var(--muted); text-decoration:line-through; font-size:13.5px; }
.market-producto-badge-oferta{ background:var(--amber); color:#fff; font-size:11px; font-weight:800; text-transform:uppercase; letter-spacing:.03em; padding:2px 8px; border-radius:999px; }
.market-producto-existencia{ color:var(--mint); font-size:13px; font-weight:700; }
.market-producto-existencia.agotado{ color:#c0392b; }
.market-producto-existencia.bajo-pedido{ color:var(--amber); }
.market-producto-tienda{ color:var(--muted); font-size:12.5px; }
.market-como{ max-width:1680px; margin:0 auto 60px; padding:0 clamp(18px,4vw,48px); }
.market-como h3{ font-size:19px; margin:0 0 18px; }
.market-como-pasos{ display:grid; grid-template-columns:repeat(3,1fr); gap:18px; }
.market-como-pasos > div{ background:var(--glass); border:1px solid var(--line); border-radius:16px; padding:16px; }
.market-como-pasos strong{ display:block; margin-bottom:6px; }
.market-como-pasos span{ color:var(--muted); font-size:13.5px; }
.market-badges{ display:flex; flex-wrap:wrap; gap:24px; justify-content:center; padding:26px clamp(18px,4vw,48px); border-top:1px solid var(--line); max-width:1680px; margin:0 auto; }
.market-badges span{ display:flex; align-items:center; gap:8px; font-size:12.5px; font-weight:700; color:var(--muted); }
.market-vacio{ text-align:center; color:var(--muted); padding:40px 0; }
.market-resultados-layout{ display:grid; grid-template-columns:220px minmax(0,1fr); gap:28px; align-items:start; min-width:0; }
.market-resultados-filtros{ position:sticky; top:150px; display:grid; gap:20px; min-width:0; }
.market-filtro-header{ display:flex; align-items:center; justify-content:space-between; }
.market-filtro-header h4{ margin:0; font-size:15px; }
.market-filtro-header button{ border:none; background:none; color:var(--blue); font-weight:700; font-size:12.5px; cursor:pointer; padding:0; }
.market-filtro-grupo{ border-top:1px solid var(--line); padding-top:16px; }
.market-filtro-grupo:first-of-type{ border-top:none; padding-top:0; }
.market-filtro-grupo h5{ margin:0 0 10px; font-size:12px; text-transform:uppercase; letter-spacing:.04em; color:var(--muted); }
.market-filtro-categoria-actual{ display:inline-flex; align-items:center; gap:6px; background:var(--blue); color:#fff; border-radius:999px; padding:6px 12px; font-size:12.5px; font-weight:700; }
.market-filtro-categoria-actual button{ border:none; background:none; color:#fff; cursor:pointer; font-size:14px; line-height:1; padding:0; }
.market-filtro-marca-fila{ display:flex; align-items:center; gap:8px; padding:4px 0; font-size:13.5px; cursor:pointer; }
.market-filtro-marca-fila .market-filtro-marca-cuenta{ color:var(--muted); font-size:12px; }
.market-filtro-precio{ display:flex; gap:8px; margin-bottom:10px; }
.market-filtro-precio input{ width:0; flex:1; padding:8px 10px; border:1px solid var(--line); border-radius:10px; font:inherit; font-size:13px; }
.market-filtro-precio-btn{ width:100%; border:1px solid var(--line); background:#fff; border-radius:10px; padding:8px; font-weight:700; font-size:13px; cursor:pointer; }
.market-filtro-precio-btn:hover{ border-color:var(--blue); color:var(--blue); }
.market-breadcrumb{ font-size:12.5px; color:var(--muted); margin:0 0 10px; }
.market-breadcrumb a{ color:var(--muted); }
.market-breadcrumb a:hover{ color:var(--blue); }
.market-resultados-principal{ min-width:0; }
.market-resultados-header{ display:flex; align-items:flex-end; justify-content:space-between; gap:16px; flex-wrap:wrap; margin-bottom:18px; }
.market-resultados-header h2{ margin:0 0 4px; font-size:21px; }
.market-resultados-conteo{ color:var(--muted); font-size:13.5px; }
.market-orden-select{ border:1px solid var(--line); border-radius:10px; padding:8px 12px; font:inherit; font-size:13px; background:#fff; }
.market-resultados-grid{ display:grid; grid-template-columns:repeat(auto-fill,minmax(200px,1fr)); gap:16px; }
.market-resultados-cargar-mas{ display:flex; justify-content:center; margin-top:26px; }
.market-resultados-cargar-mas button{ border:1px solid var(--line); background:#fff; border-radius:999px; padding:10px 24px; font-weight:700; font-size:13.5px; cursor:pointer; }
.market-resultados-cargar-mas button:hover{ border-color:var(--blue); color:var(--blue); }
@media (max-width:980px){
  .market-hero{ grid-template-columns:1fr; }
  .market-hero-imagen{ min-height:200px; }
  .market-layout{ grid-template-columns:1fr; }
  .market-sidebar{ position:static; }
  .market-como-pasos{ grid-template-columns:1fr; }
}
@media (max-width:860px){
  .market-resultados-layout{ grid-template-columns:1fr; }
  .market-resultados-filtros{ position:static; }
}
@media (max-width:560px){
  .market-header-top{ flex-wrap:wrap; row-gap:12px; gap:10px; padding:12px 14px; }
  .market-logo{ order:1; }
  .market-logo span{ display:none; }
  .market-header-acciones{ order:2; margin-left:auto; gap:14px; }
  .market-header-acciones .market-header-link span{ display:none; }
  .market-search-wrap{ order:3; flex:1 1 100%; }
  .market-search-bar select{ display:none; }
  .market-header-nav{ padding-left:14px; padding-right:14px; }
}
`;

// Barra inferior + cajon de Cuenta -- SOLO se inyecta dentro de
// paginaMarketHtml() (nunca en ESTILOS_MARKET compartido, para no
// afectar /market/explora, /market/ferreterias, /market/credito-nexo,
// que no reciben esta barra en esta fase). display:none arriba de
// 640px -- breakpoint propio, no esVistaMovilMarket: /market ya es
// responsive por CSS sin ninguna rama de servidor, mezclar UA-sniffing
// aqui crearia dos fuentes de verdad sobre "es movil".
const ESTILOS_MARKET_NAV_MOVIL = `
.market-bottom-nav{ display:none; }
.market-drawer-overlay{ display:none; }
@keyframes marketFadeIn{ from{ opacity:0; transform:translateY(6px); } to{ opacity:1; transform:translateY(0); } }
.market-vista-transicion{ animation:marketFadeIn .22s ease; }
@media (max-width:640px){
  main{ padding-bottom:calc(72px + env(safe-area-inset-bottom)); }
  .market-bottom-nav{ position:fixed; left:0; right:0; bottom:0; display:flex; padding-bottom:env(safe-area-inset-bottom); background:#fff; border-top:1px solid var(--line); box-shadow:0 -8px 24px rgba(20,32,51,.08); z-index:2000; -webkit-transform:translateZ(0); transform:translateZ(0); }
  .market-bottom-nav button{ flex:1; border:none; background:none; padding:10px 4px 12px; display:flex; flex-direction:column; align-items:center; gap:4px; font-size:11px; font-weight:700; color:var(--muted); cursor:pointer; transition:color .15s ease; }
  .market-bottom-nav button.activo{ color:var(--blue); }
  .market-bottom-nav button .icono{ display:flex; transition:transform .15s cubic-bezier(.34,1.56,.64,1); }
  .market-bottom-nav button .icono svg{ width:22px; height:22px; }
  .market-bottom-nav button.activo .icono{ transform:scale(1.12); }
  .market-bottom-nav button:active .icono{ transform:scale(.85); }
  .market-drawer-overlay:not([hidden]){ position:fixed; inset:0; background:rgba(20,32,51,.42); z-index:2000; display:block; opacity:0; transition:opacity .25s ease; }
  .market-drawer-overlay.abierta{ opacity:1; }
  .market-drawer-overlay .market-drawer{ transform:translateX(-100%); transition:transform .28s cubic-bezier(.4,0,.2,1); }
  .market-drawer-overlay.abierta .market-drawer{ transform:translateX(0); }
}
.market-drawer{ position:absolute; top:0; left:0; bottom:0; width:82%; max-width:340px; background:#fff; padding:24px 20px calc(24px + env(safe-area-inset-bottom)); overflow-y:auto; }
.market-drawer-cerrar{ position:absolute; top:16px; right:16px; width:32px; height:32px; border-radius:999px; border:1px solid var(--line); background:#fff; cursor:pointer; transition:transform .15s ease, background .15s ease; }
.market-drawer-cerrar:active{ transform:scale(.88); background:var(--surface-soft, #f5f5f7); }
.market-drawer-perfil{ display:flex; align-items:center; gap:14px; margin-bottom:20px; padding-bottom:18px; border-bottom:1px solid var(--line); }
.market-drawer-avatar{ width:48px; height:48px; flex-shrink:0; border-radius:50%; background:linear-gradient(135deg, var(--blue), var(--blue-dark)); color:#fff; display:flex; align-items:center; justify-content:center; font-weight:800; font-size:18px; }
.market-drawer-nombre{ font-weight:800; font-size:15.5px; color:var(--ink); margin:0; }
.market-drawer-correo{ font-size:12.5px; color:var(--muted); margin:2px 0 0; }
.market-drawer-titulo{ font-weight:800; font-size:16px; color:var(--ink); margin:20px 0 8px; }
.market-drawer-texto{ font-size:13.5px; color:var(--muted); line-height:1.5; margin:0 0 16px; }
.market-drawer-cta{ display:inline-flex; align-items:center; justify-content:center; padding:12px 22px; border-radius:999px; background:linear-gradient(135deg, var(--blue), var(--blue-dark)); color:#fff; font-weight:800; font-size:14px; text-decoration:none; transition:transform .12s ease; }
.market-drawer-cta:active{ transform:scale(.96); }
.market-drawer-seccion{ font-size:11px; font-weight:800; text-transform:uppercase; letter-spacing:.06em; color:var(--muted); margin:20px 0 8px; }
.market-drawer-link{ display:flex; align-items:center; gap:12px; padding:11px 6px; border-radius:10px; font-size:14px; color:var(--ink); text-decoration:none; font-weight:600; transition:background .12s ease; }
.market-drawer-link svg{ width:18px; height:18px; flex-shrink:0; color:var(--muted); }
.market-drawer-link:active{ background:var(--surface-soft, #f5f5f7); }
.market-drawer-link-salir{ margin-top:6px; padding-top:17px; border-top:1px solid var(--line); color:#c0392b; }
.market-drawer-link-salir svg{ color:#c0392b; opacity:.85; }
.market-drawer-vacio{ display:flex; align-items:center; gap:10px; padding:12px; border-radius:12px; background:var(--surface-soft, #f6f7fb); }
.market-drawer-vacio svg{ width:20px; height:20px; flex-shrink:0; color:var(--blue); opacity:.55; }
.market-drawer-vacio p{ margin:0; color:var(--muted); font-size:12.5px; line-height:1.4; }
`;

// Inicio y resultados de /market en celular: densidad al estilo Amazon /
// Mercado Libre (productos con precio desde la primera pantalla, cuadricula
// de 2 columnas, banners en tira compacta). SOLO CSS de celular y SOLO se
// inyecta en paginaMarketHtml(): escritorio y el resto de paginas de Market
// (catalogo de tienda, explora, carrito...) quedan exactamente como estaban.
const ESTILOS_MARKET_DENSIDAD_MOVIL = `
.market-banners-puntos{ display:none; }
@media (max-width:640px){
  /* Banners: de 6 tarjetas gigantes apiladas a una tira compacta que se desliza */
  .market-banners-scope{ margin-top:10px; padding:0 12px; }
  .market-banners-grid{ display:flex; gap:10px; overflow-x:auto; scroll-snap-type:x mandatory; -webkit-overflow-scrolling:touch; scrollbar-width:none; padding-bottom:2px; }
  .market-banners-grid::-webkit-scrollbar{ display:none; }
  .market-banner-card{ flex:0 0 86%; flex-direction:row; min-height:108px; scroll-snap-align:start; border-radius:16px; box-shadow:0 6px 16px rgba(20,32,51,.1); }
  .market-banner-media{ flex:0 0 108px; width:108px; align-self:stretch; aspect-ratio:auto; }
  .market-banner-media img{ padding:8px; }
  .market-banner-panel{ padding:12px 14px; gap:3px; }
  .market-banner-panel h3{ font-size:15px; line-height:1.2; }
  .market-banner-panel p{ font-size:12px; line-height:1.3; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
  .market-banner-btn{ margin-top:4px; padding:6px 12px; font-size:11.5px; }

  /* El bloque de bienvenida es texto de escritorio: en celular estorba antes de los productos */
  .market-hero{ display:none; }

  /* Franja de fondo que cambia al color de la promo activa (--market-tinte
     lo pone marketIniciarCarruselBanners) + tarjeta activa + puntitos */
  .market-banners-scope{ position:relative; isolation:isolate; padding-top:12px; }
  .market-banners-scope::before{ content:""; position:absolute; z-index:-1; left:0; right:0; top:-10px; bottom:0; background-color:var(--market-tinte, transparent); opacity:.2; transition:background-color .6s ease; -webkit-mask-image:linear-gradient(to bottom,#000 55%,transparent); mask-image:linear-gradient(to bottom,#000 55%,transparent); pointer-events:none; }
  .market-banners-grid{ position:relative; }
  .market-banner-card{ transition:transform .45s ease, opacity .45s ease, box-shadow .45s ease; }
  .market-banners-grid:has(.activa) .market-banner-card:not(.activa){ transform:scale(.96); opacity:.82; }
  .market-banners-puntos{ display:flex; justify-content:center; gap:6px; padding:8px 0 2px; }
  .market-banners-puntos span{ width:6px; height:6px; border-radius:999px; background:rgba(20,32,51,.22); transition:width .35s ease, background-color .35s ease; }
  .market-banners-puntos span.activo{ width:18px; background:var(--market-tinte, #0f4c8f); }

  .market-layout{ padding:0 12px 24px; gap:14px; }
  .market-giros-tira{ padding-bottom:8px; }
  .market-categorias-tira{ gap:8px; padding:4px 2px 10px; }
  .market-categoria-tile{ width:84px; padding:10px 6px; gap:6px; }
  .market-seccion{ margin-bottom:18px; }
  .market-seccion-header{ margin-bottom:10px; }
  .market-seccion-header h3{ font-size:17px; }
  .market-carousel-flechas{ display:none; }

  /* Productos: cuadricula de 2 columnas (antes 1 tarjeta enorme por pantalla) */
  #marketInicio .market-productos-grid,
  #marketInicio .market-ofertas-dia-grid{ display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px; overflow:visible; }
  .market-resultados-grid{ grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px; }
  #marketInicio .market-producto-card,
  #marketResultadosBusqueda .market-producto-card{ flex:none; width:auto; min-width:0; padding:10px; gap:5px; border-radius:14px; box-shadow:0 6px 18px rgba(20,32,51,.07); }
  #marketInicio .market-producto-card:hover,
  #marketResultadosBusqueda .market-producto-card:hover{ transform:none; }
  #marketInicio .market-producto-foto,
  #marketResultadosBusqueda .market-producto-foto{ border-radius:10px; background:#fff; }
  #marketInicio .market-producto-foto img,
  #marketResultadosBusqueda .market-producto-foto img{ object-fit:contain; }
  #marketInicio .market-producto-nombre,
  #marketResultadosBusqueda .market-producto-nombre{ font-size:13px; line-height:1.28; min-height:0; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
  #marketInicio .market-precio-actual,
  #marketResultadosBusqueda .market-precio-actual{ font-size:17px; }
  #marketInicio .market-producto-precio-tachado,
  #marketResultadosBusqueda .market-producto-precio-tachado{ font-size:12px; }
  #marketInicio .market-producto-precios,
  #marketResultadosBusqueda .market-producto-precios{ gap:6px; }
  #marketInicio .market-producto-badge-oferta,
  #marketResultadosBusqueda .market-producto-badge-oferta{ font-size:10.5px; padding:2px 6px; }
  #marketInicio .market-producto-existencia,
  #marketResultadosBusqueda .market-producto-existencia{ font-size:11.5px; }
  #marketInicio .market-producto-tienda,
  #marketResultadosBusqueda .market-producto-tienda{ font-size:11.5px; white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
  #marketInicio .market-producto-card .btn,
  #marketResultadosBusqueda .market-producto-card .btn{ padding:8px 6px; font-size:12px; min-height:0; white-space:normal; line-height:1.2; }
  #marketInicio .market-producto-favorito,
  #marketResultadosBusqueda .market-producto-favorito{ top:8px; right:8px; width:28px; height:28px; }

  .market-categorias-grid-foto{ grid-template-columns:repeat(2,minmax(0,1fr)); gap:10px; }
  .market-como{ padding:0 12px; }
}
@media (prefers-reduced-motion: reduce){
  .market-banners-scope::before, .market-banner-card, .market-banners-puntos span{ transition:none; }
}
`;

// Tarjeta de bienvenida por giro -- a diferencia del cajon de cuenta
// (solo movil), esta debe verse bien en escritorio tambien, asi que no
// depende del breakpoint de 640px de ESTILOS_MARKET_NAV_MOVIL. Misma
// convencion de apertura/cierre (hidden + clase .abierta con
// transicion) que .market-drawer-overlay.
const ESTILOS_MARKET_GIRO_PROMPT = `
.market-giro-prompt-overlay{ display:none; }
.market-giro-prompt-overlay:not([hidden]){ position:fixed; inset:0; background:rgba(20,32,51,.5); z-index:2100; display:flex; align-items:center; justify-content:center; padding:20px; opacity:0; transition:opacity .22s ease; }
.market-giro-prompt-overlay.abierta{ opacity:1; }
.market-giro-prompt{ position:relative; width:100%; max-width:440px; background:#fff; border-radius:22px; padding:34px 28px 28px; text-align:center; box-shadow:0 24px 64px rgba(20,32,51,.28); transform:scale(.94); transition:transform .22s ease; }
.market-giro-prompt-overlay.abierta .market-giro-prompt{ transform:scale(1); }
.market-giro-prompt-cerrar{ position:absolute; top:14px; right:14px; width:32px; height:32px; border-radius:999px; border:1px solid var(--line); background:#fff; cursor:pointer; transition:transform .15s ease, background .15s ease; }
.market-giro-prompt-cerrar:hover{ background:var(--surface-soft, #f5f5f7); }
.market-giro-prompt-cerrar:active{ transform:scale(.88); }
.market-giro-prompt-mascota{ width:64px; height:64px; border-radius:50%; object-fit:cover; margin:0 auto 12px; display:block; }
.market-giro-prompt h2{ margin:0 0 8px; font-size:20px; color:var(--ink); }
.market-giro-prompt p{ margin:0 0 22px; font-size:13.5px; color:var(--muted); line-height:1.5; }
.market-giro-prompt-grid{ display:grid; grid-template-columns:1fr 1fr; gap:10px; }
.market-giro-prompt-opcion{ display:flex; flex-direction:column; align-items:center; gap:8px; padding:16px 10px; border-radius:16px; border:1px solid var(--line); background:#fff; cursor:pointer; font:inherit; transition:border-color .15s ease, background .15s ease, transform .1s ease; }
.market-giro-prompt-opcion:hover{ border-color:var(--blue); background:var(--surface-soft, #f5f5f7); }
.market-giro-prompt-opcion:active{ transform:scale(.97); }
.market-giro-prompt-opcion svg{ width:26px; height:26px; color:var(--blue); }
.market-giro-prompt-opcion strong{ font-size:13px; color:var(--ink); font-weight:700; line-height:1.3; }
.market-giro-prompt-opcion[data-giro="otro"]{ grid-column:1 / -1; flex-direction:row; justify-content:center; padding:12px; }
.market-giro-prompt-opcion[data-giro="otro"] svg{ width:20px; height:20px; }
@media (max-width:480px){
  .market-giro-prompt{ padding:28px 20px 22px; }
}
`;

// Header + nav de Nexo Market (Fase 1 "Market embebido") -- extraido tal
// cual del markup que antes vivia pegado dentro de paginaMarketHtml(),
// parametrizado para poder reusarse desde una pagina de tienda dentro de
// /market/{slug}/... sin duplicar el markup:
//   - baseAnclas: prefijo para los anchors internos (#marketOfertas, etc)
//     -- vacio en /market (se queda igual), "/market" cuando este header
//     se pinta dentro de una pagina de tienda (para que el anchor navegue
//     de vuelta a /market#... en vez de intentar hacer scroll en una
//     pagina que no tiene esas secciones).
//   - slugTienda/nombreTienda: cuando slugTienda es truthy, se agrega el
//     boton de carrito real (mismos ids que ya usa encabezadoTenantHtml
//     en public-site-server.js: tenantCarritoAbrirBoton/carritoContador)
//     dentro de .market-header-acciones -- es la unica diferencia de
//     markup entre la tienda A y la tienda B (ver verificacion de la
//     Fase 1: el resto del bloque <header class="market-header"> debe
//     ser string-identico entre tiendas).
function marketHeaderHtml({ slugTienda = null, nombreTienda = "", baseAnclas = "", activo = null } = {}) {
    const claseActiva = clave => clave === activo ? ' class="activo"' : '';
    const carritoBotonHtml = slugTienda
        ? `<button type="button" class="tenant-carrito-boton-nav" id="tenantCarritoAbrirBoton" data-slug-tienda="${escaparHtml(slugTienda)}" aria-label="Ver carrito de ${escaparHtml(nombreTienda)}">Carrito<span id="carritoContador" class="tenant-carrito-contador">0</span></button>`
        : "";

    return `<header class="market-header">
<div class="market-header-top">
<a class="market-logo" href="/market" aria-label="Nexo Market">
<img src="/nexo-pos-icon.jpg" alt="Nexo">
<span>Nexo Market</span>
</a>
<div class="market-search-wrap">
<form class="market-search-bar" id="marketBuscadorForm" autocomplete="off">
<select id="marketCategoriaSelect"><option value="">Todas las categorias</option></select>
<input type="text" id="marketBuscarInput" placeholder="Buscar productos, marcas o categorias..." maxlength="120" autocomplete="off">
<button type="submit" aria-label="Buscar"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7"></circle><path d="m21 21-4.35-4.35"></path></svg></button>
</form>
<div class="market-sugerencias" id="marketSugerencias" hidden></div>
</div>
<div class="market-header-acciones">
<a class="market-header-link" href="#" id="marketFavoritosLink"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8Z"></path></svg><span>Favoritos</span><span class="market-favoritos-contador" id="marketFavoritosContador">0</span></a>
<a class="market-header-link" href="/market/mis-pedidos" id="marketPedidosLink"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"></path><path d="m3.3 7 8.7 5 8.7-5"></path><path d="M12 22V12"></path></svg><span>Mis pedidos</span></a>
<a class="market-header-link" href="/market/carrito"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="21" r="1"></circle><circle cx="20" cy="21" r="1"></circle><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"></path></svg><span>Carrito</span></a>
<div class="market-header-sesion" id="marketSesion"><a class="market-header-link" href="/market/mi-cuenta"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"></circle><path d="M4 21c0-4 4-7 8-7s8 3 8 7"></path></svg><span>Inicia sesion</span></a></div><div id="marketAdminLink"></div>${carritoBotonHtml}
</div>
</div>
<nav class="market-header-nav">
<a href="/market/ofertas"${claseActiva('ofertas')}>Ofertas</a>
<a href="/market/explora"${claseActiva('explora')}>Explora</a>
<a href="/market/nuevos"${claseActiva('nuevos')}>Nuevos</a>
<a href="/market/tiendas"${claseActiva('tiendas')}>Tiendas</a>
<a href="/market/credito-nexo"${claseActiva('credito')}>Credito Nexo</a>
<a href="/market/ayuda"${claseActiva('ayuda')}>Ayuda</a>
<a href="/market/vende-en-nexo"${claseActiva('vender')}>Vende en Nexo</a>
</nav>
</header>`;
}

// Footer de Nexo Market -- extraido tal cual, sin parametros (identico
// en cualquier pagina de la familia Market).
function marketFooterHtml() {
    return `<footer>
<div class="brand">
<img src="/nexo-pos-icon.jpg" alt="Nexo">
<span>Nexo</span>
</div>
<span>Sistema comercial para punto de venta.</span>
<nav aria-label="Legal">
<a href="/market/terminos">Terminos de Market</a>
<a href="/terminos">Terminos de Nexo</a>
<a href="/privacidad">Privacidad</a>
</nav>
</footer>`;
}

// Barra inferior + cajon de Cuenta -- SOLO dentro de paginaMarketHtml()
// (/market, /market/buscar, /market/ofertas, /market/nuevos, categorias).
// Antes esto vivia aparte, en /market/mi-cuenta (market-cuenta-app-server.js,
// shell "wizard"), como si fuera otra app: su "Inicio" era una tarjeta
// muerta, "Favoritos" apuntaba a una ruta que truena fuera de un
// subdominio de tienda, y "Pedidos" mandaba al hub de escritorio (otro
// diseno). Ahora vive aqui, dentro de Market mismo -- Favoritos reusa
// marketMostrarVistaFavoritos() tal cual (arregla el enlace roto de
// origen), Pedidos/Cuenta pintan con los mismos endpoints e iconos
// .portal-* que ya usaba (solo) el hub de escritorio
// (market-cuenta-server.js), nunca duplicados.
function marketBottomNavMovilHtml() {
    // Mismos icono-trazo (viewBox 24, stroke-width 2, puntas redondeadas)
    // que ya usa el header -- Favoritos/Pedidos/Cuenta son literalmente
    // el mismo SVG que marketHeaderHtml(), para que la barra se vea
    // parte de la misma app, no un set de emojis aparte.
    return `<nav class="market-bottom-nav" id="marketBottomNav">
<button type="button" class="activo" data-tab="inicio"><span class="icono"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10.5 12 3l9 7.5"></path><path d="M5 9.5V21h14V9.5"></path><path d="M9 21v-6h6v6"></path></svg></span>Inicio</button>
<button type="button" data-tab="favoritos"><span class="icono"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8Z"></path></svg></span>Favoritos</button>
<button type="button" data-tab="pedidos"><span class="icono"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"></path><path d="m3.3 7 8.7 5 8.7-5"></path><path d="M12 22V12"></path></svg></span>Pedidos</button>
<button type="button" data-tab="cuenta"><span class="icono"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"></circle><path d="M4 21c0-4 4-7 8-7s8 3 8 7"></path></svg></span>Cuenta</button>
</nav>`;
}

function marketDrawerCuentaHtml() {
    // Mismos iconos de linea que ya usa el hub de escritorio
    // (estilosPortalClienteHtml + ICONO_PORTAL_*, public-site-server.js)
    // en vez de emoji -- consistente con el resto de la app, nunca un
    // set de iconos aparte.
    return `<div class="market-drawer-overlay" id="marketDrawerOverlay" hidden>
<div class="market-drawer">
<button type="button" class="market-drawer-cerrar" id="marketDrawerCerrar" aria-label="Cerrar menu">✕</button>
<div id="marketDrawerInvitado" hidden>
<p class="market-drawer-titulo">Tu cuenta</p>
<p class="market-drawer-texto">Inicia sesion para ver tus pedidos, tu credito y las tiendas donde compras.</p>
<a class="market-drawer-cta" href="/market/mi-cuenta">Iniciar sesion</a>
</div>
<div id="marketDrawerPersona" hidden>
<div class="market-drawer-perfil">
<div class="market-drawer-avatar" id="marketDrawerAvatar"></div>
<div>
<p class="market-drawer-nombre" id="marketDrawerNombre"></p>
<p class="market-drawer-correo" id="marketDrawerCorreo"></p>
</div>
</div>
<p class="market-drawer-seccion">Credito Nexo</p>
<div id="marketDrawerCredito"><p class="portal-credito-vacio">Cargando...</p></div>
<p class="market-drawer-seccion">Tiendas donde compras</p>
<div id="marketDrawerFerreterias"><p class="portal-credito-vacio">Cargando...</p></div>
<p class="market-drawer-seccion">Cuenta</p>
<a class="market-drawer-link" href="#" data-ir-proximamente>${ICONO_PORTAL_USUARIO}Mi perfil</a>
<a class="market-drawer-link" href="#" data-ir-proximamente>${ICONO_PORTAL_DIRECCION}Direcciones</a>
<a class="market-drawer-link" href="#" data-ir-proximamente>${ICONO_PORTAL_PAGO}Metodos de pago</a>
<a class="market-drawer-link" href="https://app.nexoposoficial.com/dueno">${ICONO_PORTAL_TIENDA}Nexo para negocios</a>
<a class="market-drawer-link market-drawer-link-salir" href="#" id="marketDrawerCerrarSesion">${ICONO_PORTAL_SALIR}Cerrar sesion</a>
</div>
</div>
</div>`;
}

// Tarjeta de bienvenida por giro (Ferreteria/Abarrotes/Papeleria) --
// se ve solo la primera visita (ver marketAplicarGiroInicialOMostrarPrompt
// en el script de abajo). Igual que el cajon de cuenta, el shell se
// renderiza vacio/oculto aqui y el cliente pinta las opciones (mismo
// patron que #marketOficioChips: el servidor nunca decide contenido
// personalizado fuera de una respuesta JSON).
function marketGiroPromptHtml() {
    return `<div class="market-giro-prompt-overlay" id="marketGiroPromptOverlay" hidden>
<div class="market-giro-prompt" role="dialog" aria-modal="true" aria-labelledby="marketGiroPromptTitulo">
<button type="button" class="market-giro-prompt-cerrar" id="marketGiroPromptCerrar" aria-label="Cerrar">✕</button>
<img class="market-giro-prompt-mascota" src="/img/nexo-ia/feliz.jpg" alt="" aria-hidden="true">
<h2 id="marketGiroPromptTitulo">Hola, soy Nexo</h2>
<p>Cuentame que buscas para mostrarte tiendas y productos que te interesan.</p>
<div class="market-giro-prompt-grid" id="marketGiroPromptOpciones"></div>
</div>
</div>`;
}

// Script minimo de la barra fija de Market (sesion + buscador con
// sugerencias en vivo + link de favoritos) -- pensado para reusarse tal
// cual dentro de una pagina de tienda (/market/{slug}/...), donde NO se
// carga el script grande de abajo (marketCargarInicio, marketMostrarBusqueda,
// etc., que son exclusivos de /market). /market NO consume esta funcion
// -- su propio script (mas abajo, sin tocar) ya resuelve lo mismo en
// pagina, por eso queda intacto byte a byte en el refactor de esta fase.
//
// navegarABusqueda=true (paginas de tienda): enviar el buscador o tocar
// Favoritos navega a /market?buscar=...|/market?vista=favoritos -- no
// hay pantalla de resultados propia ahi todavia (Fase 1, fuera de
// alcance). navegarABusqueda=false: intenta usar las funciones del
// script grande si existen (mismo criterio defensivo, en caso de reuso
// futuro), sin asumir que existen.
function scriptMarketHeaderHtml({ navegarABusqueda = false } = {}) {
    const irABusquedaJs = navegarABusqueda
        ? "marketHeaderIrABusqueda(texto, categoria);"
        : "if (typeof marketMostrarBusqueda === \"function\") { if (!texto && !categoria) { if (typeof marketMostrarInicio === \"function\") marketMostrarInicio(); } else { marketMostrarBusqueda({ buscar: texto, categoria: categoria }); } }";
    const verTodoJs = navegarABusqueda
        ? "marketHeaderIrABusqueda(texto, categoria);"
        : "if (typeof marketMostrarBusqueda === \"function\") { marketMostrarBusqueda({ buscar: texto, categoria: categoria }); }";
    const favoritosJs = navegarABusqueda
        ? "location.href = \"/market/buscar?vista=favoritos\";"
        : "document.getElementById(\"marketBuscarInput\").value = \"\"; document.getElementById(\"marketCategoriaSelect\").value = \"\"; if (typeof marketMostrarVistaFavoritos === \"function\") marketMostrarVistaFavoritos();";

    return `
function marketHeaderEscapeHtml(texto) {
    return String(texto == null ? "" : texto)
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

async function marketHeaderLlamar(ruta, opciones) {
    const respuesta = await fetch(ruta, Object.assign({ credentials: "include" }, opciones || {}));
    return respuesta.json();
}

async function marketHeaderCargarSesion() {
    const estado = await marketHeaderLlamar("/personas/estado");
    if (!estado.ok) return;
    document.getElementById("marketSesion").innerHTML =
        '<a class="market-header-link" href="/market/mi-cuenta"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"></circle><path d="M4 21c0-4 4-7 8-7s8 3 8 7"></path></svg><span>Hola, ' + marketHeaderEscapeHtml(estado.persona.nombre) + '</span></a>';
    marketHeaderCargarAdmin();
}
marketHeaderCargarSesion();

// Link "Administrar mi negocio" visible en TODO Market (no solo
// /market/mi-cuenta) -- mismo endpoint y mismo patron de "entrar" que ya
// usa cuentaMarketCargarAdmin() en market-cuenta-server.js, generalizado
// aqui porque este header se comparte en todas las paginas de la familia.
async function marketHeaderCargarAdmin() {
    const datos = await marketHeaderLlamar("/personas/negocios");
    const contenedor = document.getElementById("marketAdminLink");
    if (!contenedor || !datos.ok || !datos.negocios || datos.negocios.length === 0) return;

    if (datos.negocios.length === 1) {
        const negocioId = datos.negocios[0].id;
        const boton = document.createElement("button");
        boton.type = "button";
        boton.className = "market-header-link market-header-admin-boton";
        boton.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"></rect><path d="M8 20h8"></path><path d="M12 16v4"></path></svg><span>Administrar mi negocio</span>';
        boton.addEventListener("click", async function() {
            const resultado = await marketHeaderLlamar("/personas/negocios/" + negocioId + "/entrar", { method: "POST" });
            if (!resultado.ok) return;
            location.href = "https://app.nexoposoficial.com/dueno?entrar=" + encodeURIComponent(resultado.token);
        });
        contenedor.appendChild(boton);
        return;
    }

    contenedor.innerHTML = '<a class="market-header-link" href="/market/mi-cuenta"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"></rect><path d="M8 20h8"></path><path d="M12 16v4"></path></svg><span>Administrar mi negocio</span></a>';
}

function marketHeaderIrABusqueda(texto, categoria) {
    var params = [];
    if (texto) params.push("buscar=" + encodeURIComponent(texto));
    if (categoria) params.push("categoria=" + encodeURIComponent(categoria));
    location.href = "/market/buscar" + (params.length ? "?" + params.join("&") : "");
}

var ICONO_FOTO_GENERICA_HEADER = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><path d="m21 15-5-5L5 21"></path></svg>';

function marketHeaderSugerenciaItemHtml(p) {
    var fotoHtml = p.fotoUrl
        ? '<img src="' + p.fotoUrl + '" alt="" loading="lazy">'
        : ICONO_FOTO_GENERICA_HEADER;
    var precioMostrado = (p.precioOferta !== null && p.precioOferta !== undefined) ? p.precioOferta : p.precio;
    var precioHtml = (precioMostrado !== null && precioMostrado !== undefined)
        ? '<span class="market-sugerencia-precio">$' + Number(precioMostrado).toFixed(2) + '</span>' : '';

    return '<a class="market-sugerencia-item" href="/market/' + encodeURIComponent(p.slug) + '/catalogo/' + encodeURIComponent(p.codigo) + '">' +
        '<span class="market-sugerencia-foto">' + fotoHtml + '</span>' +
        '<span class="market-sugerencia-texto"><strong>' + marketHeaderEscapeHtml(p.nombre) + '</strong><small>' + marketHeaderEscapeHtml(p.tienda) + '</small></span>' +
        precioHtml + '</a>';
}

var marketHeaderSugerenciasTimeout = null;
var marketHeaderSugerenciasTextoVigente = "";

function marketHeaderOcultarSugerencias() {
    var panel = document.getElementById("marketSugerencias");
    panel.hidden = true;
    panel.innerHTML = "";
}

async function marketHeaderBuscarSugerencias(texto) {
    marketHeaderSugerenciasTextoVigente = texto;
    var datos = await marketHeaderLlamar("/market/sugerencias-json?buscar=" + encodeURIComponent(texto));
    if (marketHeaderSugerenciasTextoVigente !== texto) return;

    var panel = document.getElementById("marketSugerencias");
    if (!datos.ok || datos.productos.length === 0) {
        panel.innerHTML = '<p class="market-sugerencias-vacio">No encontramos productos para "' + marketHeaderEscapeHtml(texto) + '".</p>';
        panel.hidden = false;
        return;
    }
    panel.innerHTML = datos.productos.map(marketHeaderSugerenciaItemHtml).join('') +
        '<button type="button" class="market-sugerencias-vertodo" id="marketHeaderVerTodoSugerencias">Ver todos los resultados para "' + marketHeaderEscapeHtml(texto) + '"</button>';
    panel.hidden = false;
}

document.getElementById("marketBuscarInput").addEventListener("input", function(evento) {
    var texto = evento.target.value.trim();
    clearTimeout(marketHeaderSugerenciasTimeout);
    if (texto.length < 2) { marketHeaderOcultarSugerencias(); return; }
    marketHeaderSugerenciasTimeout = setTimeout(function() { marketHeaderBuscarSugerencias(texto); }, 280);
});

document.getElementById("marketBuscarInput").addEventListener("keydown", function(evento) {
    if (evento.key === "Escape") marketHeaderOcultarSugerencias();
});

document.addEventListener("click", function(evento) {
    var verTodo = evento.target.closest("#marketHeaderVerTodoSugerencias");
    if (verTodo) {
        var texto = document.getElementById("marketBuscarInput").value.trim();
        var categoria = document.getElementById("marketCategoriaSelect").value;
        marketHeaderOcultarSugerencias();
        ${verTodoJs}
        return;
    }
    if (!evento.target.closest(".market-search-wrap")) {
        marketHeaderOcultarSugerencias();
    }
});

document.getElementById("marketBuscadorForm").addEventListener("submit", function(evento) {
    evento.preventDefault();
    marketHeaderOcultarSugerencias();
    var texto = document.getElementById("marketBuscarInput").value.trim();
    var categoria = document.getElementById("marketCategoriaSelect").value;
    ${irABusquedaJs}
});

document.getElementById("marketFavoritosLink").addEventListener("click", function(evento) {
    evento.preventDefault();
    ${favoritosJs}
});
`;
}

function paginaMarketHtml(opciones) {
    opciones = opciones || {};
    const categoriaInicial = String(opciones.categoriaInicial || "").trim().slice(0, 120);
    const ofertasInicial = Boolean(opciones.ofertasInicial);
    const ordenInicial = String(opciones.ordenInicial || "").trim();
    // Mismo mecanismo sin-flash construido para categorias, generalizado:
    // cualquier filtro inicial (categoria, ofertas, o "nuevos" via
    // orden=recientes) arranca la pagina ya en modo resultados.
    const modoResultados = Boolean(categoriaInicial) || ofertasInicial || ordenInicial === "recientes";
    const etiquetaModo = categoriaInicial || (ofertasInicial ? "Ofertas" : (ordenInicial === "recientes" ? "Nuevos" : ""));
    const activoNav = ofertasInicial ? "ofertas" : (ordenInicial === "recientes" ? "nuevos" : null);

    const tituloPagina = modoResultados
        ? `${etiquetaModo} -- Nexo Market`
        : "Nexo Market -- ferreteria, abarrotes y papeleria en un solo lugar";
    const descripcionPagina = modoResultados
        ? `${etiquetaModo} en Nexo Market: compara precio y disponibilidad entre varias tiendas y compra directo con la tienda.`
        : "Busca productos entre varias tiendas Nexo, compara precio y disponibilidad, y compra directo con la tienda que elijas.";

    // Cuando la pagina arranca ya en modo resultados (categoria, ofertas
    // o nuevos -- por ruta canonica o por el alias con query string
    // /market/buscar?...), el cascaron de inicio (hero, banners, tira de
    // categorias, Explora por categoria, Como funciona) se manda oculto
    // desde el primer HTML -- nunca se pinta y luego se esconde con JS,
    // que es justo lo que daba la sensacion de "regreso al inicio y
    // luego bajo" reportada.
    const ocultoInicialAttr = modoResultados ? ' style="display:none"' : '';
    const resultadosHiddenAttr = modoResultados ? '' : ' hidden';
    const resultadosContenidoInicial = modoResultados
        ? `<p class="market-vacio">Cargando ${escaparHtml(etiquetaModo)}...</p>`
        : '';

    return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${escaparHtml(tituloPagina)}</title>
<meta name="description" content="${escaparHtml(descripcionPagina)}">
<link rel="icon" href="/nexo-pos-icon.jpg">
${metaInstalableMarketHtml()}
<link rel="stylesheet" href="/site/styles.css">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css">
<style>${ESTILOS_MARKET}${ESTILOS_MARKET_NAV_MOVIL}${ESTILOS_MARKET_DENSIDAD_MOVIL}${ESTILOS_MARKET_GIRO_PROMPT}${estilosPortalClienteHtml()}</style>
</head>
<body>
${marketHeaderHtml({ activo: activoNav })}

<main>
<div class="market-banners-scope market-oculto-en-busqueda" id="marketBannersDestacados"${ocultoInicialAttr}></div>
<section class="market-hero market-oculto-en-busqueda"${ocultoInicialAttr}>
<div class="market-hero-texto">
<h1>Ferreteria, abarrotes y papeleria en un solo buscador.</h1>
<p>Busca en varias tiendas Nexo, compara precio y disponibilidad, y compra directo con la tienda.</p>
<div class="market-hero-chips">
<span>Compara precios</span>
<span>Elige tu tienda</span>
<span>Compra directo con la tienda</span>
</div>
<div class="market-hero-acciones">
<a class="btn primary" href="#marketTiendas">Ver tiendas Nexo</a>
<a class="market-hero-como" href="#marketComoFunciona">Como funciona</a>
</div>
</div>
<div class="market-hero-imagen" id="marketHeroImagen"></div>
</section>

<div class="market-layout">
<div class="market-contenido">
<div id="marketGirosTop" class="market-oculto-en-busqueda"${ocultoInicialAttr}></div>
<div id="marketCategoriasTop" class="market-oculto-en-busqueda"${ocultoInicialAttr}></div>

<section class="market-oficio market-oculto-en-busqueda" id="marketOficio" hidden>
<h3>Cuentanos a que te dedicas</h3>
<p>Elegir tu oficio nos ayuda a recomendarte lo que realmente necesitas.</p>
<div class="market-oficio-chips" id="marketOficioChips"></div>
</section>

<span class="market-anchor" id="marketOfertas"></span>
<span class="market-anchor" id="marketExplora"></span>
<div id="marketInicio"${ocultoInicialAttr}><p class="market-vacio">Cargando...</p></div>
<div id="marketResultadosBusqueda"${resultadosHiddenAttr}>${resultadosContenidoInicial}</div>

<section class="market-seccion market-oculto-en-busqueda" id="marketSeccionExplora"${ocultoInicialAttr}>
<div class="market-seccion-header"><h3>Explora por categoria</h3></div>
<div id="marketExploraCategorias"></div>
</section>

<section id="marketComoFunciona" class="market-como market-oculto-en-busqueda"${ocultoInicialAttr}>
<h3>Como funciona</h3>
<div class="market-como-pasos">
<div><strong>1. Busca</strong><span>Encuentra productos en varias tiendas Nexo a la vez.</span></div>
<div><strong>2. Compara</strong><span>Revisa precio y existencia real de cada tienda.</span></div>
<div><strong>3. Compra</strong><span>Termina tu compra directo en el catalogo de la tienda.</span></div>
</div>
</section>
</div>

<aside class="market-sidebar">
<div class="market-sidebar-card">
<h4 id="marketTiendas">Tiendas Nexo</h4>
<div id="marketMapaTiendas" class="market-mapa-tiendas" hidden></div>
<button type="button" id="marketUbicacionBoton" class="market-ubicacion-boton" onclick="marketSolicitarUbicacion()">Usar mi ubicacion para ver que tan cerca estan</button>
<p id="marketUbicacionEstado" class="market-vacio-chico" hidden></p>
<div id="marketTiendasLista"></div>
</div>
<div class="market-sidebar-card">
<h4>Oferta del dia</h4>
<div id="marketSidebarOfertaContenido"><p class="market-vacio-chico">Cargando...</p></div>
</div>
<div class="market-sidebar-card">
<h4 id="marketCredito">Paga con Credito Nexo</h4>
<div id="marketSidebarCreditoContenido"><p class="market-vacio-chico">Cargando...</p></div>
</div>
</aside>
</div>

<div class="market-badges">
<span>Precios reales de cada tienda</span>
<span>Compra directo con la tienda</span>
<span>Solo tiendas activas en Nexo</span>
<span>Soporte Nexo</span>
</div>
</main>

${marketFooterHtml()}
${marketBottomNavMovilHtml()}
${marketDrawerCuentaHtml()}
${marketGiroPromptHtml()}

<script src="https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js"></script>
<script>
var marketFiltroInicialSSR = { categoria: ${JSON.stringify(categoriaInicial)}, ofertas: ${JSON.stringify(ofertasInicial)}, orden: ${JSON.stringify(ordenInicial)} };

function escapeHtml(texto) {
    return String(texto == null ? "" : texto)
        .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

async function marketLlamar(ruta, opciones) {
    const respuesta = await fetch(ruta, Object.assign({ credentials: "include" }, opciones || {}));
    return respuesta.json();
}

async function marketCargarSesion() {
    const estado = await marketLlamar("/personas/estado");
    if (!estado.ok) return;
    document.getElementById("marketSesion").innerHTML =
        '<a class="market-header-link" href="/market/mi-cuenta"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"></circle><path d="M4 21c0-4 4-7 8-7s8 3 8 7"></path></svg><span>Hola, ' + escapeHtml(estado.persona.nombre) + '</span></a>';
    marketCargarAdmin();
}

// Link "Administrar mi negocio" -- misma logica que marketHeaderCargarAdmin()
// (scriptMarketHeaderHtml, usado por el resto de las paginas de Market),
// duplicada aqui porque /market corre su propio script grande en vez del
// header compartido.
async function marketCargarAdmin() {
    const datos = await marketLlamar("/personas/negocios");
    const contenedor = document.getElementById("marketAdminLink");
    if (!contenedor || !datos.ok || !datos.negocios || datos.negocios.length === 0) return;

    if (datos.negocios.length === 1) {
        const negocioId = datos.negocios[0].id;
        const boton = document.createElement("button");
        boton.type = "button";
        boton.className = "market-header-link market-header-admin-boton";
        boton.innerHTML = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"></rect><path d="M8 20h8"></path><path d="M12 16v4"></path></svg><span>Administrar mi negocio</span>';
        boton.addEventListener("click", async function() {
            const resultado = await marketLlamar("/personas/negocios/" + negocioId + "/entrar", { method: "POST" });
            if (!resultado.ok) return;
            location.href = "https://app.nexoposoficial.com/dueno?entrar=" + encodeURIComponent(resultado.token);
        });
        contenedor.appendChild(boton);
        return;
    }

    contenedor.innerHTML = '<a class="market-header-link" href="/market/mi-cuenta"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="12" rx="2"></rect><path d="M8 20h8"></path><path d="M12 16v4"></path></svg><span>Administrar mi negocio</span></a>';
}

var ICONO_CORAZON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.6l-1-1a5.5 5.5 0 0 0-7.8 7.8l1 1L12 21l7.8-7.6 1-1a5.5 5.5 0 0 0 0-7.8Z"></path></svg>';
var ICONO_FOTO_GENERICA = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><path d="m21 15-5-5L5 21"></path></svg>';

var MARKET_ETIQUETAS_GIRO = { ferreteria: "Ferreteria", abarrotes: "Abarrotes", papeleria: "Papeleria", vinateria: "Vinateria", general: "General" };
function marketEtiquetaGiros(giros) {
    return (giros || []).map(function(g) { return MARKET_ETIQUETAS_GIRO[g] || g; }).join(" · ");
}

function marketTarjetaTienda(t) {
    var girosTexto = marketEtiquetaGiros(t.giros);
    return '<div class="market-tienda-card"><strong>' + escapeHtml(t.nombre) + '</strong>' +
        (girosTexto ? '<span class="market-tienda-giro">' + escapeHtml(girosTexto) + '</span>' : '') +
        (t.direccion ? '<span class="market-tienda-direccion">' + escapeHtml(t.direccion) + '</span>' : '') +
        '<a class="btn secondary" href="/market/tienda/' + encodeURIComponent(t.slug) + '">Ver tienda</a></div>';
}

function marketTarjetaTiendaSidebar(t, indice) {
    var girosTexto = marketEtiquetaGiros(t.giros);
    return '<a class="market-tienda-fila" href="/market/tienda/' + encodeURIComponent(t.slug) + '">' +
        '<span class="market-tienda-fila-numero">' + (indice + 1) + '</span>' +
        '<span class="market-tienda-fila-nombre">' + escapeHtml(t.nombre) + '</span>' +
        (girosTexto ? '<span class="market-tienda-fila-giro">' + escapeHtml(girosTexto) + '</span>' : '') +
        (typeof t.distanciaKm === "number" ? '<span class="market-tienda-fila-distancia">a ' + t.distanciaKm + ' km</span>' : '') +
        '</a>';
}

// Distancia del usuario a cada tienda (ver ejemplo confirmado con el
// usuario): linea recta (formula de Haversine), calculada 100% en el
// navegador con la ubicacion que el propio navegador reporta -- nunca
// se manda al servidor. Sin permiso, o sin coordenadas reales de la
// tienda, no se muestra ninguna distancia -- nunca una inventada.
var marketUbicacionUsuario = null;
var marketUltimasTiendas = [];

function marketDistanciaKm(lat1, lng1, lat2, lng2) {
    var R = 6371;
    var dLat = (lat2 - lat1) * Math.PI / 180;
    var dLng = (lng2 - lng1) * Math.PI / 180;
    var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
        Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
        Math.sin(dLng / 2) * Math.sin(dLng / 2);
    var c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
    return Math.round(R * c * 10) / 10;
}

function marketPintarListaTiendasSidebar(tiendas) {
    marketUltimasTiendas = tiendas || [];
    var conUbicacion = [];
    var sinCoordenadas = [];

    marketUltimasTiendas.forEach(function(t) {
        if (marketUbicacionUsuario && typeof t.lat === "number" && typeof t.lng === "number") {
            var copia = Object.assign({}, t);
            copia.distanciaKm = marketDistanciaKm(marketUbicacionUsuario.lat, marketUbicacionUsuario.lng, t.lat, t.lng);
            conUbicacion.push(copia);
        } else {
            sinCoordenadas.push(t);
        }
    });

    conUbicacion.sort(function(a, b) { return a.distanciaKm - b.distanciaKm; });
    var ordenadas = conUbicacion.concat(sinCoordenadas);

    document.getElementById("marketTiendasLista").innerHTML = ordenadas.length > 0
        ? ordenadas.map(marketTarjetaTiendaSidebar).join("")
        : '<p class="market-vacio-chico">Todavia no hay tiendas Nexo activas.</p>';

    var boton = document.getElementById("marketUbicacionBoton");
    if (boton) boton.hidden = Boolean(marketUbicacionUsuario);
}

function marketSolicitarUbicacion() {
    var estado = document.getElementById("marketUbicacionEstado");
    if (!navigator.geolocation) {
        if (estado) { estado.hidden = false; estado.textContent = "Tu navegador no permite compartir ubicacion."; }
        return;
    }

    navigator.geolocation.getCurrentPosition(function(posicion) {
        marketUbicacionUsuario = { lat: posicion.coords.latitude, lng: posicion.coords.longitude };
        if (estado) estado.hidden = true;
        marketPintarListaTiendasSidebar(marketUltimasTiendas);
    }, function() {
        if (estado) { estado.hidden = false; estado.textContent = "No pudimos usar tu ubicacion. Revisa el permiso del navegador."; }
    });
}

var marketMapaTiendasInstancia = null;

// Mapa real de tiendas con coordenadas (ver plan) -- gratis, sin API
// key, con Leaflet + tiles de OpenStreetMap. Solo pinta tiendas que ya
// geocodificaron su direccion real desde "Sitio web" en el POS -- nunca
// un pin inventado. Sin ninguna coordenada real, el contenedor se queda
// oculto y la lista de texto de siempre sigue funcionando igual.
function marketPintarMapaTiendas(tiendas) {
    var contenedor = document.getElementById("marketMapaTiendas");
    if (!contenedor || typeof L === "undefined") return;

    var conUbicacion = (tiendas || []).filter(function(t) {
        return typeof t.lat === "number" && typeof t.lng === "number" && !isNaN(t.lat) && !isNaN(t.lng);
    });

    if (conUbicacion.length === 0) {
        contenedor.hidden = true;
        return;
    }

    contenedor.hidden = false;

    if (!marketMapaTiendasInstancia) {
        marketMapaTiendasInstancia = L.map("marketMapaTiendas", { scrollWheelZoom: false });
        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
            attribution: "&copy; OpenStreetMap contributors",
            maxZoom: 19
        }).addTo(marketMapaTiendasInstancia);
    }

    var marcadores = conUbicacion.map(function(t) {
        var marcador = L.marker([t.lat, t.lng]).addTo(marketMapaTiendasInstancia);
        marcador.bindPopup('<strong>' + escapeHtml(t.nombre) + '</strong><br><a href="/market/' + encodeURIComponent(t.slug) + '">Ver tienda</a>');
        return marcador;
    });

    if (marcadores.length === 1) {
        marketMapaTiendasInstancia.setView([conUbicacion[0].lat, conUbicacion[0].lng], 14);
    } else {
        marketMapaTiendasInstancia.fitBounds(L.featureGroup(marcadores).getBounds().pad(0.2));
    }
}

function marketTarjetaProducto(p) {
    const tieneOferta = p.precioOferta !== null && p.precioOferta !== undefined
        && p.precio !== null && p.precio !== undefined && p.precioOferta < p.precio;

    let precioHtml = '';
    if (tieneOferta) {
        precioHtml = '<span class="market-producto-precio-tachado">$' + Number(p.precio).toFixed(2) + '</span>' +
            '<span class="market-precio-actual">$' + Number(p.precioOferta).toFixed(2) + '</span>' +
            '<span class="market-producto-badge-oferta">Oferta</span>';
    } else if (p.precio !== null && p.precio !== undefined) {
        precioHtml = '<span class="market-precio-actual">$' + Number(p.precio).toFixed(2) + '</span>';
    }

    const existenciaHtml = p.stock !== null && p.stock !== undefined
        ? '<span class="market-producto-existencia' + (p.stock <= 0 ? ' agotado' : '') + '">' + (p.stock <= 0 ? 'Agotado' : p.stock + (Number(p.stock) === 1 ? ' disponible' : ' disponibles')) + '</span>'
        : '<span class="market-producto-existencia bajo-pedido">Bajo pedido -- confirma con la tienda</span>';

    const fotoHtml = p.fotoUrl
        ? '<img src="' + p.fotoUrl + '" alt="' + escapeHtml(p.nombre) + '" loading="lazy">'
        : ICONO_FOTO_GENERICA;

    return '<div class="market-producto-card">' +
        '<button type="button" class="market-producto-favorito" data-slug="' + escapeHtml(p.slug) + '" data-codigo="' + escapeHtml(p.codigo) + '" aria-label="Guardar en favoritos">' + ICONO_CORAZON + '</button>' +
        '<a href="/market/' + encodeURIComponent(p.slug) + '/catalogo/' + encodeURIComponent(p.codigo) + '" class="market-producto-foto">' + fotoHtml + '</a>' +
        '<span class="market-producto-nombre">' + escapeHtml(p.nombre) + '</span>' +
        '<span class="market-producto-precios">' + precioHtml + '</span>' +
        existenciaHtml +
        '<span class="market-producto-tienda">' + escapeHtml(p.tienda) + '</span>' +
        '<a class="btn primary" href="/market/' + encodeURIComponent(p.slug) + '/catalogo/' + encodeURIComponent(p.codigo) + '">Ver en ' + escapeHtml(p.tienda) + '</a></div>';
}

function marketGridProductos(productos) {
    if (!productos || productos.length === 0) return '';
    return '<div class="market-productos-grid">' + productos.map(marketTarjetaProducto).join('') + '</div>';
}

// Banners de Nexo Market (Fase "Ofertas destacadas", ver plan) --
// promos generales del marketplace creadas en /admin, nunca ligadas a
// una tienda. Sin banners activos, la seccion no se pinta (nunca un
// placeholder inventado).
function marketBannerTarjetaHtml(b) {
    var mediaHtml = b.tieneImagen
        ? '<div class="market-banner-media"><img src="/banners-market/' + b.id + '/imagen?v=' + encodeURIComponent(b.actualizadoAt || '') + '" alt="" loading="lazy"></div>'
        : '';
    return '<a class="market-banner-card tema-' + escapeHtml(b.temaColor) + (b.tieneImagen ? '' : ' sin-imagen') + '" href="' + escapeHtml(b.enlace) + '">' +
        mediaHtml +
        '<div class="market-banner-panel">' +
        '<h3>' + escapeHtml(b.titulo) + '</h3>' +
        (b.subtitulo ? '<p>' + escapeHtml(b.subtitulo) + '</p>' : '') +
        '<span class="market-banner-btn">' + escapeHtml(b.textoBoton) + '</span>' +
        '</div></a>';
}

function marketBannersHtml(banners) {
    if (!banners || banners.length === 0) return '';
    return '<div class="market-banners-grid">' + banners.map(marketBannerTarjetaHtml).join('') + '</div>';
}

// Tira de promos en celular: avanza sola con animacion suave, marca la
// tarjeta activa y tine la franja de fondo con el color de la promo que
// se ve (--market-tinte, ver ESTILOS_MARKET_DENSIDAD_MOVIL). En escritorio
// los banners son una cuadricula fija, asi que no hace nada. Se pausa si
// la persona la toca/desliza, si la pestana esta oculta, o si el sistema
// pide animaciones reducidas.
var marketCarruselBannersTimer = null;
function marketIniciarCarruselBanners() {
    if (marketCarruselBannersTimer) { clearInterval(marketCarruselBannersTimer); marketCarruselBannersTimer = null; }
    var scope = document.getElementById("marketBannersDestacados");
    var tira = scope ? scope.querySelector(".market-banners-grid") : null;
    if (!tira) return;
    var tarjetas = Array.prototype.slice.call(tira.children);
    if (tarjetas.length === 0) return;

    var viejos = scope.querySelector(".market-banners-puntos");
    if (viejos) viejos.remove();
    var puntos = document.createElement("div");
    puntos.className = "market-banners-puntos";
    puntos.innerHTML = tarjetas.map(function() { return "<span></span>"; }).join("");
    scope.appendChild(puntos);

    var movil = window.matchMedia("(max-width:640px)");
    var reducido = window.matchMedia("(prefers-reduced-motion: reduce)");
    var ultimaInteraccion = 0;
    var indiceActual = -1;

    function calcularActiva() {
        if (tira.scrollLeft + tira.clientWidth >= tira.scrollWidth - 2) return tarjetas.length - 1;
        var mejor = 0;
        var menor = Infinity;
        tarjetas.forEach(function(tarjeta, i) {
            var distancia = Math.abs(tarjeta.offsetLeft - tira.scrollLeft);
            if (distancia < menor) { menor = distancia; mejor = i; }
        });
        return mejor;
    }

    function marcarActiva() {
        var indice = calcularActiva();
        if (indice === indiceActual) return;
        indiceActual = indice;
        tarjetas.forEach(function(tarjeta, i) { tarjeta.classList.toggle("activa", i === indice); });
        Array.prototype.forEach.call(puntos.children, function(punto, i) { punto.classList.toggle("activo", i === indice); });
        var color = getComputedStyle(tarjetas[indice]).getPropertyValue("--panel-color").trim();
        if (color) scope.style.setProperty("--market-tinte", color);
    }

    var esperando = false;
    tira.addEventListener("scroll", function() {
        if (esperando) return;
        esperando = true;
        requestAnimationFrame(function() { esperando = false; marcarActiva(); });
    }, { passive: true });
    ["touchstart", "pointerdown", "wheel"].forEach(function(nombre) {
        tira.addEventListener(nombre, function() { ultimaInteraccion = Date.now(); }, { passive: true });
    });

    marcarActiva();

    if (tarjetas.length < 2) return;
    marketCarruselBannersTimer = setInterval(function() {
        if (!movil.matches || reducido.matches || document.hidden) return;
        if (Date.now() - ultimaInteraccion < 8000) return;
        var siguiente = (calcularActiva() + 1) % tarjetas.length;
        tira.scrollTo({ left: siguiente === 0 ? 0 : tarjetas[siguiente].offsetLeft, behavior: "smooth" });
    }, 5000);
}

// "Ofertas del dia" (Fase "Ofertas destacadas", ver plan) -- mismos
// datos reales de ofertasMarket() que ya usaba el carrusel generico,
// pero en grid dedicado con el badge de descuento -XX% (mismo calculo
// que ya usa marketPintarOfertaDelDia mas abajo) y un boton real
// "Agregar al carrito" que escribe directo a nexoCarrito_{slug}, mismo
// formato que ya usa carritoAgregar en public-site-server.js. Sin
// estrellas ni conteo de resenas -- no existen en ningun lado del
// sistema.
function marketTarjetaOfertaDelDia(p) {
    var tieneOferta = p.precioOferta !== null && p.precioOferta !== undefined
        && p.precio !== null && p.precio !== undefined && p.precioOferta < p.precio;

    var precioHtml = '';
    if (tieneOferta) {
        var descuento = Math.round((1 - (p.precioOferta / p.precio)) * 100);
        precioHtml = '<span class="market-precio-actual">$' + Number(p.precioOferta).toFixed(2) + '</span>' +
            '<span class="market-producto-precio-tachado">$' + Number(p.precio).toFixed(2) + '</span>' +
            (descuento > 0 ? '<span class="market-producto-badge-oferta">-' + descuento + '%</span>' : '');
    } else if (p.precio !== null && p.precio !== undefined) {
        precioHtml = '<span class="market-precio-actual">$' + Number(p.precio).toFixed(2) + '</span>';
    }

    var agotado = p.stock !== null && p.stock !== undefined && p.stock <= 0;
    var existenciaHtml = p.stock !== null && p.stock !== undefined
        ? '<span class="market-producto-existencia' + (agotado ? ' agotado' : '') + '">' + (agotado ? 'Agotado' : p.stock + (Number(p.stock) === 1 ? ' disponible' : ' disponibles')) + '</span>'
        : '<span class="market-producto-existencia bajo-pedido">Bajo pedido -- confirma con la tienda</span>';

    var link = '/market/tienda/' + encodeURIComponent(p.slug) + '/catalogo/' + encodeURIComponent(p.codigo);
    var fotoHtml = p.fotoUrl
        ? '<img src="' + p.fotoUrl + '" alt="' + escapeHtml(p.nombre) + '" loading="lazy">'
        : ICONO_FOTO_GENERICA;

    return '<div class="market-producto-card">' +
        '<a href="' + link + '" class="market-producto-foto">' + fotoHtml + '</a>' +
        '<span class="market-producto-nombre">' + escapeHtml(p.nombre) + '</span>' +
        '<span class="market-producto-precios">' + precioHtml + '</span>' +
        existenciaHtml +
        '<span class="market-producto-tienda">' + escapeHtml(p.tienda) + '</span>' +
        '<button type="button" class="btn primary market-oferta-agregar-carrito" data-slug="' + escapeHtml(p.slug) + '" data-codigo="' + escapeHtml(p.codigo) + '" data-nombre="' + escapeHtml(p.nombre) + '"' + (agotado ? ' disabled' : '') + '>Agregar al carrito</button>' +
        '</div>';
}

function marketGridOfertasDelDia(productos) {
    if (!productos || productos.length === 0) return '';
    return '<div class="market-productos-grid market-ofertas-dia-grid">' + productos.map(marketTarjetaOfertaDelDia).join('') + '</div>';
}

function marketAgregarOfertaAlCarrito(boton) {
    var slug = boton.dataset.slug;
    var codigo = boton.dataset.codigo;
    var nombre = boton.dataset.nombre;
    var clave = "nexoCarrito_" + slug;

    var items = [];
    try { items = JSON.parse(localStorage.getItem(clave) || "[]"); } catch (error) { items = []; }

    var existente = items.find(function(it) { return it.codigo === codigo; });
    if (existente) {
        existente.cantidad = (Number(existente.cantidad) || 0) + 1;
    } else {
        items.push({ codigo: codigo, nombre: nombre, cantidad: 1 });
    }

    localStorage.setItem(clave, JSON.stringify(items));

    var textoOriginal = boton.textContent;
    boton.textContent = "Agregado";
    boton.disabled = true;
    setTimeout(function() {
        boton.textContent = textoOriginal;
        boton.disabled = false;
    }, 1400);
}

function marketSeccion(titulo, contenidoHtml) {
    if (!contenidoHtml) return '';
    return '<section class="market-seccion"><div class="market-seccion-header"><h3>' + escapeHtml(titulo) + '</h3>' +
        '<div class="market-carousel-flechas"><button type="button" class="market-carousel-flecha izquierda" aria-label="Anterior">&larr;</button><button type="button" class="market-carousel-flecha derecha" aria-label="Siguiente">&rarr;</button></div></div>' +
        contenidoHtml + '</section>';
}

var MARKET_ICONOS_CATEGORIA = [
    { patron: /herramient/i, svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"></path></svg>' },
    { patron: /construc|alba|cemento|block|acero|ladrillo|varilla/i, svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 21h18"></path><path d="M5 21V7l7-4 7 4v14"></path><path d="M9 21v-6h6v6"></path></svg>' },
    { patron: /electric|foco|lampara|cable/i, svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="13 2 3 14 11 14 11 22 21 10 13 10 13 2"></polygon></svg>' },
    { patron: /plomer|tuber|agua|valvula|grifo/i, svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2c4 5 6 8.5 6 12a6 6 0 0 1-12 0c0-3.5 2-7 6-12Z"></path></svg>' },
    { patron: /pintura|barniz|brocha/i, svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M18 3 21 6l-9.5 9.5-4-4L18 3Z"></path><path d="M7 12 4 21l9-3"></path></svg>' },
    { patron: /segur|proteccion|casco|guante/i, svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 2 3 6v6c0 5 4 8.5 9 10 5-1.5 9-5 9-10V6l-9-4Z"></path></svg>' },
    { patron: /jardin|planta|riego|pasto/i, svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 20A7 7 0 0 1 4 13c0-4 4-9 7-11 3 2 7 7 7 11a7 7 0 0 1-7 7Z"></path></svg>' },
    { patron: /limpieza|escoba|detergente/i, svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m3 21 9-9"></path><path d="M12.5 4.5c1.5-1.5 4-1.5 5.5 0s1.5 4 0 5.5L9 19l-5.5 1.5L5 15l9-9Z"></path></svg>' }
];
var MARKET_ICONO_GENERICO = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7" rx="1"></rect><rect x="14" y="3" width="7" height="7" rx="1"></rect><rect x="3" y="14" width="7" height="7" rx="1"></rect><rect x="14" y="14" width="7" height="7" rx="1"></rect></svg>';

function marketIconoCategoria(nombre) {
    var match = MARKET_ICONOS_CATEGORIA.find(function(e) { return e.patron.test(nombre); });
    return match ? match.svg : MARKET_ICONO_GENERICO;
}

function marketCategoriaTileHtml(cat) {
    return '<button type="button" class="market-categoria-tile" data-categoria="' + escapeHtml(cat) + '">' +
        '<span class="market-categoria-tile-icono">' + marketIconoCategoria(cat) + '</span>' +
        '<span class="market-categoria-tile-label">' + escapeHtml(cat) + '</span></button>';
}

function marketCategoriasHtml(categorias) {
    if (!categorias || categorias.length === 0) return '';
    return categorias.map(marketCategoriaTileHtml).join('');
}

// Version con foto real + conteo real para "Explora por categoria" en
// el inicio -- gemela de tarjetaCategoriaExploraHtml() (servidor,
// usada solo en /market/explora), mismo patron ya usado en este
// archivo para marketTarjetaProducto/tarjetaProductoExploraHtml. Es
// <button>, no <a href>, a diferencia de la version servidor: evita
// tener que portar normalizarSlug() al cliente y evita pelear con la
// navegacion SPA (history.pushState) que ya usa el resto de la
// pagina -- mismo criterio que marketCategoriaTileHtml de arriba.
function marketCategoriaTileFotoHtml(cat) {
    var fotoHtml = cat.fotoUrl
        ? '<img src="' + cat.fotoUrl + '" alt="" loading="lazy">'
        : '<span class="market-categoria-tile-icono-generico">' + ICONO_FOTO_GENERICA + '</span>';
    var totalTexto = cat.total === 1 ? '1 producto' : cat.total + ' productos';
    return '<button type="button" class="market-categoria-tile-foto" data-categoria="' + escapeHtml(cat.nombre) + '">' +
        '<span class="market-categoria-tile-imagen">' + fotoHtml + '</span>' +
        '<span class="market-categoria-tile-label">' + escapeHtml(cat.nombre) + '</span>' +
        '<span class="market-categoria-tile-total">' + totalTexto + '</span></button>';
}

function marketCategoriasFotoHtml(categorias) {
    if (!categorias || categorias.length === 0) return '';
    return '<div class="market-categorias-grid market-categorias-grid-foto">' + categorias.map(marketCategoriaTileFotoHtml).join('') + '</div>';
}

// Filtro de primer nivel (giro de negocio: Ferreteria/Abarrotes/...),
// al estilo "departamento" de Amazon/Mercado Libre -- se renderiza
// arriba de las categorias (marketGirosTop) para que un negocio con
// otro giro no se sienta revuelto entre categorias de otro tipo de
// negocio. Solo aparece si hay mas de un giro real con tiendas
// visibles (con uno solo no hay nada que dividir).
function marketGiroTileHtml(g, activo) {
    var etiqueta = MARKET_ETIQUETAS_GIRO[g.giro] || g.giro;
    return '<button type="button" class="market-giro-tile' + (activo ? ' activo' : '') + '" data-giro="' + escapeHtml(g.giro) + '">' +
        '<span class="market-giro-tile-label">' + escapeHtml(etiqueta) + '</span>' +
        '<span class="market-giro-tile-total">' + g.tiendas + '</span></button>';
}

function marketGirosHtml(giros, giroActivo) {
    if (!giros || giros.length < 2) return '';
    return '<button type="button" class="market-giro-tile' + (giroActivo ? '' : ' activo') + '" data-giro="">' +
        '<span class="market-giro-tile-label">Todos</span></button>' +
        giros.map(function(g) { return marketGiroTileHtml(g, g.giro === giroActivo); }).join('');
}

function marketMarcarGiroActivo(giroActivo) {
    document.querySelectorAll(".market-giro-tile").forEach(function(boton) {
        boton.classList.toggle("activo", boton.dataset.giro === (giroActivo || ""));
    });
}

function marketPintarSelectCategorias(categorias) {
    var select = document.getElementById("marketCategoriaSelect");
    var actual = select.value;
    select.innerHTML = '<option value="">Todas las categorias</option>' +
        (categorias || []).map(function(c) { return '<option value="' + escapeHtml(c) + '">' + escapeHtml(c) + '</option>'; }).join('');
    select.value = actual;
}

function marketPintarHero(hero) {
    var contenedor = document.getElementById("marketHeroImagen");
    if (hero && hero.fotoUrl) {
        contenedor.innerHTML = '<img src="' + hero.fotoUrl + '" alt="' + escapeHtml(hero.nombre) + '">' +
            '<span class="market-hero-imagen-tienda">' + escapeHtml(hero.tienda) + '</span>';
    } else {
        contenedor.innerHTML = '';
    }
}

var MARKET_OFICIOS_POR_GIRO = {
    ferreteria: [
        { clave: "herramientas", etiqueta: "Herramientas" },
        { clave: "construccion", etiqueta: "Construccion" },
        { clave: "electrico", etiqueta: "Electrico" },
        { clave: "plomeria", etiqueta: "Plomeria" },
        { clave: "pintura", etiqueta: "Pintura" },
        { clave: "seguridad", etiqueta: "Seguridad" },
        { clave: "jardin", etiqueta: "Jardin" },
        { clave: "limpieza", etiqueta: "Limpieza" },
        { clave: "otro", etiqueta: "Otro oficio" }
    ],
    abarrotes: [
        { clave: "despensa", etiqueta: "Despensa y abarrotes secos" },
        { clave: "bebidas", etiqueta: "Bebidas" },
        { clave: "lacteos_panaderia", etiqueta: "Lacteos y panaderia" },
        { clave: "frescos", etiqueta: "Frutas y verduras" },
        { clave: "botanas_dulces", etiqueta: "Botanas y dulces" },
        { clave: "limpieza_hogar", etiqueta: "Limpieza del hogar" },
        { clave: "higiene_personal", etiqueta: "Higiene y cuidado personal" },
        { clave: "congelados", etiqueta: "Congelados y refrigerados" },
        { clave: "otro", etiqueta: "Otro" }
    ],
    papeleria: [
        { clave: "escolar", etiqueta: "Utiles escolares" },
        { clave: "oficina", etiqueta: "Oficina" },
        { clave: "arte_manualidades", etiqueta: "Arte y manualidades" },
        { clave: "impresion_copiado", etiqueta: "Impresion y copiado" },
        { clave: "empastado", etiqueta: "Empastado y acabados" },
        { clave: "tecnologia", etiqueta: "Tecnologia y computo" },
        { clave: "otro", etiqueta: "Otro" }
    ]
};

var marketPersonaActual = null;

function marketPintarOficioPicker() {
    var seccion = document.getElementById("marketOficio");
    var lista = MARKET_OFICIOS_POR_GIRO[marketFiltrosActuales.giro];
    if ((marketPersonaActual && marketPersonaActual.oficio) || !lista) {
        seccion.hidden = true;
        return;
    }
    seccion.hidden = false;
    document.getElementById("marketOficioChips").innerHTML = lista.map(function(o) {
        return '<button type="button" class="market-oficio-chip" data-oficio="' + o.clave + '">' + marketIconoCategoria(o.etiqueta) + '<span>' + escapeHtml(o.etiqueta) + '</span></button>';
    }).join('');
}

async function marketElegirOficio(clave) {
    if (!marketPersonaActual) {
        window.location.href = "/market/mi-cuenta?oficio=" + encodeURIComponent(clave) + "&tab=registro";
        return;
    }
    var datos = await marketLlamar("/personas/oficio", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ oficio: clave })
    });
    if (datos.ok) {
        marketPersonaActual = Object.assign({}, marketPersonaActual, { oficio: datos.oficio });
        marketCargarInicio();
    }
}

// Pregunta de bienvenida por giro (Ferreteria/Abarrotes/Papeleria) --
// se ve solo la primera vez (ver marketAplicarGiroInicialOMostrarPrompt,
// llamada al final de marketCargarInicio). Reusa marketMostrarBusqueda,
// que ya existe y ya filtra por giro -- esto solo decide CUANDO
// aplicarlo automatico y cuando preguntar.
var MARKET_GIRO_PROMPT_CLAVE = "nexoMarketGiroElegido";
var MARKET_GIRO_OPCIONES = [
    { clave: "ferreteria", etiqueta: "Ferreteria", icono: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"></path></svg>' },
    { clave: "abarrotes", etiqueta: "Abarrotes", icono: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 2 3 6v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V6l-3-4Z"></path><path d="M3 6h18"></path><path d="M16 10a4 4 0 0 1-8 0"></path></svg>' },
    { clave: "papeleria", etiqueta: "Papeleria", icono: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"></path></svg>' },
    { clave: "otro", etiqueta: "Otro / prefiero no decir", icono: MARKET_ICONO_GENERICO }
];

function marketGiroGuardadoLocal() {
    try { return localStorage.getItem(MARKET_GIRO_PROMPT_CLAVE) || ""; } catch (e) { return ""; }
}

function marketGuardarGiroLocal(clave) {
    try { localStorage.setItem(MARKET_GIRO_PROMPT_CLAVE, clave); } catch (e) {}
}

function marketAbrirPromptGiro() {
    var overlay = document.getElementById("marketGiroPromptOverlay");
    if (!overlay) return;
    overlay.hidden = false;
    requestAnimationFrame(function() { overlay.classList.add("abierta"); });
}

function marketCerrarPromptGiro() {
    var overlay = document.getElementById("marketGiroPromptOverlay");
    if (!overlay) return;
    overlay.classList.remove("abierta");
    setTimeout(function() { overlay.hidden = true; }, 280);
}

async function marketElegirGiro(clave) {
    marketGuardarGiroLocal(clave);
    if (marketPersonaActual) {
        marketLlamar("/personas/giro", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ giro: clave })
        }).then(function(datos) {
            if (datos.ok) marketPersonaActual = Object.assign({}, marketPersonaActual, { giro: datos.giro });
        });
    }
    marketCerrarPromptGiro();
    if (clave !== "otro") marketMostrarBusqueda({ giro: clave });
}

// Al volver a /market ya con un giro conocido (cuenta o localStorage),
// se aplica automatico -- nunca se vuelve a preguntar. Si un invitado
// con giro guardado local inicia sesion despues, aqui mismo se
// sincroniza una vez hacia su cuenta (sin tocar el wizard de login).
//
// SOLO una vez por sesion de navegador (sessionStorage, no localStorage):
// bug real reportado por un usuario -- sin este limite, cada visita a
// /market (incluido darle clic al logo "Nexo Market" para "regresar al
// inicio") volvia a filtrar por el giro recordado de inmediato, sin
// ninguna forma de ver el catalogo completo otra vez salvo cerrar el
// navegador. El chip "Todos" ya deja ver todo dentro de la misma
// carga de pagina, pero cualquier navegacion de vuelta a /market lo
// deshacia. Cerrar la pestaña/navegador limpia sessionStorage solo, asi
// que en la siguiente visita (dias despues, etc.) se sigue aplicando
// automatico una vez -- la conveniencia original no se pierde, solo
// deja de ser inescapable dentro de la misma sesion.
var MARKET_SS_GIRO_YA_APLICADO = "nexoMarketGiroAplicadoEnEstaSesion";

function marketAplicarGiroInicialOMostrarPrompt() {
    if (marketVistaInicialTomada) return;

    try {
        if (sessionStorage.getItem(MARKET_SS_GIRO_YA_APLICADO)) return;
        sessionStorage.setItem(MARKET_SS_GIRO_YA_APLICADO, "1");
    } catch (e) {}

    var giroInvitado = marketGiroGuardadoLocal();
    if (marketPersonaActual && !marketPersonaActual.giro && giroInvitado) {
        marketLlamar("/personas/giro", {
            method: "PATCH",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ giro: giroInvitado })
        }).then(function(datos) {
            if (datos.ok && marketPersonaActual) marketPersonaActual.giro = datos.giro;
        });
    }

    var giroConocido = (marketPersonaActual && marketPersonaActual.giro) || giroInvitado;
    if (giroConocido && giroConocido !== "otro") {
        marketMostrarBusqueda({ giro: giroConocido });
    } else if (!giroConocido) {
        marketAbrirPromptGiro();
    }
}

function marketPintarOfertaDelDia(ofertas) {
    var contenedor = document.getElementById("marketSidebarOfertaContenido");
    if (!ofertas || ofertas.length === 0) {
        contenedor.innerHTML = '<p class="market-vacio-chico">Sin ofertas activas por ahora.</p>';
        return;
    }
    var p = ofertas[0];
    var descuento = (p.precio && p.precioOferta) ? Math.round((1 - (p.precioOferta / p.precio)) * 100) : null;
    contenedor.innerHTML =
        '<strong class="market-oferta-nombre">' + escapeHtml(p.nombre) + '</strong>' +
        '<div class="market-oferta-precios">' +
            '<span class="market-precio-actual">$' + Number(p.precioOferta).toFixed(2) + '</span>' +
            '<span class="market-producto-precio-tachado">$' + Number(p.precio).toFixed(2) + '</span>' +
            (descuento ? '<span class="market-producto-badge-oferta">-' + descuento + '%</span>' : '') +
        '</div>' +
        '<a class="btn primary" href="/market/' + encodeURIComponent(p.slug) + '/catalogo/' + encodeURIComponent(p.codigo) + '">Ver oferta</a>';
}

function marketPintarCreditoNexo(tiendas) {
    var contenedor = document.getElementById("marketSidebarCreditoContenido");
    var conCredito = (tiendas || []).filter(function(t) { return t.aceptaCredito; });
    if (conCredito.length === 0) {
        contenedor.innerHTML = '<p class="market-vacio-chico">Ninguna tienda Nexo acepta solicitudes de credito por ahora.</p>';
        return;
    }
    contenedor.innerHTML = '<p class="market-vacio-chico">Estas tiendas aceptan solicitudes de credito directo en su tienda:</p>' +
        '<ul class="market-credito-lista">' + conCredito.map(function(t) {
            return '<li><a href="https://' + escapeHtml(t.slug) + '.nexoposoficial.com/solicitud-credito">' + escapeHtml(t.nombre) + '</a></li>';
        }).join('') + '</ul>';
}

var MARKET_FAVORITOS_CLAVE = "nexoMarketFavoritos";

function marketFavoritosLeer() {
    try {
        var datos = JSON.parse(localStorage.getItem(MARKET_FAVORITOS_CLAVE) || "[]");
        return Array.isArray(datos) ? datos : [];
    } catch (e) { return []; }
}

function marketFavoritosGuardar(lista) {
    localStorage.setItem(MARKET_FAVORITOS_CLAVE, JSON.stringify(lista));
    marketFavoritosActualizarContador();
}

function marketFavoritosActualizarContador() {
    var badge = document.getElementById("marketFavoritosContador");
    if (badge) badge.textContent = String(marketFavoritosLeer().length);
}

function marketEsFavorito(slug, codigo) {
    return marketFavoritosLeer().some(function(f) { return f.slug === slug && f.codigo === codigo; });
}

function marketToggleFavorito(slug, codigo, boton) {
    var lista = marketFavoritosLeer();
    var indice = lista.findIndex(function(f) { return f.slug === slug && f.codigo === codigo; });
    var quedoActivo = indice === -1;
    if (quedoActivo) { lista.push({ slug: slug, codigo: codigo }); } else { lista.splice(indice, 1); }
    marketFavoritosGuardar(lista);
    if (boton) boton.classList.toggle("activo", quedoActivo);
}

function marketMarcarFavoritosBotones() {
    document.querySelectorAll(".market-producto-favorito").forEach(function(boton) {
        boton.classList.toggle("activo", marketEsFavorito(boton.dataset.slug, boton.dataset.codigo));
    });
}

// Sincroniza la URL visible con la vista actual (inicio, categoria,
// busqueda) via pushState -- asi cada categoria tiene su propio link
// compartible/recargable y el boton atras/adelante del navegador
// funciona, sin recargar la pagina en cada clic. "marketSincronizandoHistorial"
// evita que restaurar una vista desde un evento popstate dispare otro
// pushState (lo que rompería atras/adelante metiendo entradas de mas).
var marketSincronizandoHistorial = false;

function marketSlugificar(texto) {
    return String(texto || "")
        .normalize("NFD").replace(/[\\u0300-\\u036f]/g, "")
        .toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
}

function marketUrlDesdeFiltros(f) {
    if (f.buscar) {
        var params = ["buscar=" + encodeURIComponent(f.buscar)];
        if (f.categoria) params.push("categoria=" + encodeURIComponent(f.categoria));
        if (f.categoria && f.subcategoria) params.push("subcategoria=" + encodeURIComponent(f.subcategoria));
        if (f.giro) params.push("giro=" + encodeURIComponent(f.giro));
        if (f.orden && f.orden !== "relevancia") params.push("orden=" + encodeURIComponent(f.orden));
        return "/market/buscar?" + params.join("&");
    }
    if (f.categoria) {
        var extra = [];
        if (f.subcategoria) extra.push("subcategoria=" + encodeURIComponent(f.subcategoria));
        if (f.giro) extra.push("giro=" + encodeURIComponent(f.giro));
        if (f.orden && f.orden !== "relevancia") extra.push("orden=" + encodeURIComponent(f.orden));
        return "/market/categorias/" + encodeURIComponent(marketSlugificar(f.categoria)) + (extra.length ? "?" + extra.join("&") : "");
    }
    if (f.giro) {
        var extraGiro = [];
        if (f.orden && f.orden !== "relevancia") extraGiro.push("orden=" + encodeURIComponent(f.orden));
        return "/market/buscar?giro=" + encodeURIComponent(f.giro) + (extraGiro.length ? "&" + extraGiro.join("&") : "");
    }
    if (f.ofertas) return "/market/ofertas";
    if (f.orden === "recientes") return "/market/nuevos";
    return "/market";
}

function marketActualizarUrl(url) {
    if (marketSincronizandoHistorial) return;
    if (location.pathname + location.search === url) return;
    history.pushState({ marketUrl: url }, "", url);
}

// Sincroniza el resaltado de la barra inferior con la vista realmente
// visible -- se llama desde cada funcion marketMostrar*, no solo desde
// el click del boton, para que quede correcto sin importar como se
// llegue ahi (tocar la barra, el enlace "Mis pedidos"/Favoritos del
// header, el boton atras/adelante del navegador, o la carga inicial
// con ?vista=... en la URL). Antes solo se marcaba dentro del click de
// la barra, asi que llegar por cualquier otro camino dejaba "Inicio"
// resaltado aunque la vista real fuera otra.
function marketMarcarTabActiva(tab) {
    var nav = document.getElementById("marketBottomNav");
    if (!nav) return;
    nav.querySelectorAll("[data-tab]").forEach(function(boton) { boton.classList.toggle("activo", boton.dataset.tab === tab); });
}

// Vuelve a disparar la animacion de entrada (marketFadeIn) en un
// contenedor que ya estaba en el DOM -- quitar y reponer la clase no
// alcanza sola, hace falta forzar un reflow entre medio o el navegador
// la trata como si nunca hubiera cambiado.
function marketAnimarEntrada(el) {
    if (!el) return;
    el.classList.remove("market-vista-transicion");
    void el.offsetWidth;
    el.classList.add("market-vista-transicion");
}

function marketMostrarInicio() {
    var contenedorInicio = document.getElementById("marketInicio");
    contenedorInicio.style.display = "";
    document.getElementById("marketResultadosBusqueda").hidden = true;
    document.querySelectorAll(".market-oculto-en-busqueda").forEach(function(el) { el.style.display = ""; });
    // Instantaneo, no animado -- el salto suave se sentia como que "se
    // cortaba" al cambiar de pestaña en movil (iOS recalcula el header
    // fijo a medio scroll animado); cambiar de pestaña en la barra
    // inferior debe sentirse como Amazon/Mercado Libre: instantaneo. El
    // contenido si tiene una entrada suave (marketAnimarEntrada), nada
    // que ver con el scroll de la pagina.
    window.scrollTo(0, 0);
    marketActualizarUrl("/market");
    marketMarcarTabActiva("inicio");
    marketAnimarEntrada(contenedorInicio);
}

function marketMostrarResultados() {
    document.getElementById("marketInicio").style.display = "none";
    var contenedorResultados = document.getElementById("marketResultadosBusqueda");
    contenedorResultados.hidden = false;
    marketAnimarEntrada(contenedorResultados);
    // Se ocultan las secciones de inicio (Cuentanos a que te dedicas, tira de
    // categorias, Explora por categoria, Como funciona) para que la busqueda
    // se sienta como una pantalla propia, no como contenido pegado debajo
    // del inicio -- mismo espiritu que "cambiar de pagina".
    document.querySelectorAll(".market-oculto-en-busqueda").forEach(function(el) { el.style.display = "none"; });
    window.scrollTo(0, 0);
}

var marketFiltrosActuales = { buscar: "", categoria: "", subcategoria: "", giro: "", ofertas: false, marcas: [], precioMin: null, precioMax: null, orden: "relevancia", pagina: 1 };
var marketResultadosAcumulados = [];
var marketResultadosTotal = 0;

function marketRenderFiltros(facetas) {
    var f = marketFiltrosActuales;

    var categoriaHtml = f.categoria
        ? '<div class="market-filtro-categoria-actual"><span>' + escapeHtml(f.categoria) + '</span><button type="button" id="marketQuitarCategoria" aria-label="Quitar filtro de categoria">&times;</button></div>'
        : '<p class="market-vacio-chico">Sin filtro de categoria.</p>';

    var marcasHtml = (facetas.marcas && facetas.marcas.length > 0)
        ? facetas.marcas.map(function(m) {
            var marcado = f.marcas.indexOf(m.marca) !== -1;
            return '<label class="market-filtro-marca-fila"><input type="checkbox" class="market-filtro-marca-check" value="' + escapeHtml(m.marca) + '"' + (marcado ? ' checked' : '') + '> ' + escapeHtml(m.marca) + ' <span class="market-filtro-marca-cuenta">(' + m.total + ')</span></label>';
        }).join('')
        : '<p class="market-vacio-chico">Sin marcas para filtrar.</p>';

    var subHtml = '';
    if (f.categoria && facetas.subcategorias && facetas.subcategorias.length > 1) {
        subHtml = '<div class="market-filtro-grupo"><h5>Subcategoria</h5>' +
            '<label class="market-filtro-marca-fila"><input type="radio" name="marketSub" class="market-filtro-sub-radio" value=""' + (!f.subcategoria ? ' checked' : '') + '> Todas</label>' +
            facetas.subcategorias.map(function(sc) {
                return '<label class="market-filtro-marca-fila"><input type="radio" name="marketSub" class="market-filtro-sub-radio" value="' + escapeHtml(sc.nombre) + '"' + (f.subcategoria === sc.nombre ? ' checked' : '') + '> ' + escapeHtml(sc.nombre) + ' (' + sc.total + ')</label>';
            }).join('') + '</div>';
    }

    var hayFiltrosActivos = Boolean(f.categoria) || Boolean(f.subcategoria) || f.marcas.length > 0 || f.precioMin !== null || f.precioMax !== null;

    return '<aside class="market-resultados-filtros">' +
        '<div class="market-filtro-header"><h4>Filtros</h4>' + (hayFiltrosActivos ? '<button type="button" id="marketLimpiarFiltros">Limpiar todo</button>' : '') + '</div>' +
        '<div class="market-filtro-grupo"><h5>Categoria</h5>' + categoriaHtml + '</div>' + subHtml +
        '<div class="market-filtro-grupo"><h5>Marca</h5>' + marcasHtml + '</div>' +
        '<div class="market-filtro-grupo"><h5>Precio</h5>' +
        '<div class="market-filtro-precio">' +
        '<input type="number" min="0" id="marketPrecioMinInput" placeholder="Minimo" value="' + (f.precioMin !== null ? f.precioMin : '') + '">' +
        '<input type="number" min="0" id="marketPrecioMaxInput" placeholder="Maximo" value="' + (f.precioMax !== null ? f.precioMax : '') + '">' +
        '</div>' +
        '<button type="button" class="market-filtro-precio-btn" id="marketAplicarPrecioBtn">Aplicar</button>' +
        '</div></aside>';
}

function marketRenderResultados(facetas) {
    var f = marketFiltrosActuales;
    var tituloTexto = f.buscar ? 'Resultados para “' + escapeHtml(f.buscar) + '”'
        : f.categoria ? escapeHtml(f.categoria) + (f.subcategoria ? ' &rsaquo; ' + escapeHtml(f.subcategoria) : '')
        : f.ofertas ? 'Ofertas'
        : f.orden === 'recientes' ? 'Nuevos'
        : 'Todos los productos';
    var breadcrumb = '<nav class="market-breadcrumb"><a href="#" id="marketBreadcrumbInicio">Inicio</a> &rsaquo; ' + tituloTexto + '</nav>';
    var conteoTexto = marketResultadosTotal === 1 ? '1 producto encontrado' : marketResultadosTotal + ' productos encontrados';

    var gridHtml = marketResultadosAcumulados.length > 0
        ? '<div class="market-resultados-grid">' + marketResultadosAcumulados.map(marketTarjetaProducto).join('') + '</div>'
        : '<p class="market-vacio">No encontramos productos' + (f.buscar ? ' para "' + escapeHtml(f.buscar) + '"' : '') + '. Intenta con otras palabras o quita algun filtro.</p>';

    var hayMas = marketResultadosAcumulados.length < marketResultadosTotal;
    var cargarMasHtml = hayMas
        ? '<div class="market-resultados-cargar-mas"><button type="button" id="marketCargarMasBtn">Cargar mas resultados</button></div>' : '';

    var ordenSelectHtml = '<select class="market-orden-select" id="marketOrdenSelect">' +
        '<option value="relevancia"' + (f.orden === 'relevancia' ? ' selected' : '') + '>Ordenar por: Relevancia</option>' +
        '<option value="recientes"' + (f.orden === 'recientes' ? ' selected' : '') + '>Mas recientes</option>' +
        '<option value="precio_asc"' + (f.orden === 'precio_asc' ? ' selected' : '') + '>Precio: menor a mayor</option>' +
        '<option value="precio_desc"' + (f.orden === 'precio_desc' ? ' selected' : '') + '>Precio: mayor a menor</option>' +
        '<option value="nombre"' + (f.orden === 'nombre' ? ' selected' : '') + '>Nombre A-Z</option>' +
        '</select>';

    return '<div class="market-resultados-layout">' +
        marketRenderFiltros(facetas) +
        '<div class="market-resultados-principal">' +
        breadcrumb +
        '<div class="market-resultados-header"><div><h2>' + tituloTexto + '</h2>' +
        (marketResultadosTotal > 0 ? '<span class="market-resultados-conteo">' + conteoTexto + '</span>' : '') +
        '</div>' + ordenSelectHtml + '</div>' +
        gridHtml + cargarMasHtml +
        '</div></div>';
}

async function marketMostrarBusqueda(opciones, agregarMas) {
    opciones = opciones || {};

    if (!agregarMas) {
        marketFiltrosActuales = {
            buscar: opciones.buscar !== undefined ? opciones.buscar : marketFiltrosActuales.buscar,
            categoria: opciones.categoria !== undefined ? opciones.categoria : marketFiltrosActuales.categoria,
            subcategoria: opciones.subcategoria !== undefined ? opciones.subcategoria : "",
            giro: opciones.giro !== undefined ? opciones.giro : marketFiltrosActuales.giro,
            ofertas: opciones.ofertas !== undefined ? Boolean(opciones.ofertas) : false,
            marcas: opciones.marcas !== undefined ? opciones.marcas : [],
            precioMin: opciones.precioMin !== undefined ? opciones.precioMin : null,
            precioMax: opciones.precioMax !== undefined ? opciones.precioMax : null,
            orden: opciones.orden !== undefined ? opciones.orden : "relevancia",
            pagina: 1
        };
        marketResultadosAcumulados = [];
        marketActualizarUrl(marketUrlDesdeFiltros(marketFiltrosActuales));
    } else {
        marketFiltrosActuales.pagina += 1;
    }

    marketMostrarResultados();
    var contenedor = document.getElementById("marketResultadosBusqueda");
    if (!agregarMas) contenedor.innerHTML = '<p class="market-vacio">Buscando...</p>';

    var f = marketFiltrosActuales;
    var params = [];
    if (f.buscar) params.push("buscar=" + encodeURIComponent(f.buscar));
    if (f.categoria) params.push("categoria=" + encodeURIComponent(f.categoria));
    if (f.categoria && f.subcategoria) params.push("subcategoria=" + encodeURIComponent(f.subcategoria));
    if (f.giro) params.push("giro=" + encodeURIComponent(f.giro));
    if (f.ofertas) params.push("ofertas=1");
    if (f.marcas.length) params.push("marcas=" + encodeURIComponent(f.marcas.join(",")));
    if (f.precioMin !== null) params.push("precioMin=" + encodeURIComponent(f.precioMin));
    if (f.precioMax !== null) params.push("precioMax=" + encodeURIComponent(f.precioMax));
    if (f.orden) params.push("orden=" + encodeURIComponent(f.orden));
    params.push("pagina=" + f.pagina);

    var datos = await marketLlamar("/market/buscar-json?" + params.join("&"));

    if (!datos.ok) {
        contenedor.innerHTML = '<p class="market-vacio">No se pudo completar la busqueda.</p>';
        return;
    }

    marketResultadosAcumulados = agregarMas ? marketResultadosAcumulados.concat(datos.productos) : datos.productos;
    marketResultadosTotal = datos.total;

    // Las categorias que llegan aqui ya vienen filtradas por el giro
    // elegido (buscar-json las recalcula) -- asi el select de categoria
    // nunca ofrece "Herramienta manual" mientras el filtro esta en
    // Abarrotes.
    if (!agregarMas) marketPintarSelectCategorias(datos.categorias || []);
    marketMarcarGiroActivo(f.giro);

    contenedor.innerHTML = marketRenderResultados(datos.facetas || { marcas: [], precioMin: null, precioMax: null });
    marketMarcarFavoritosBotones();
}

async function marketMostrarVistaFavoritos() {
    marketMostrarResultados();
    marketActualizarUrl("/market/buscar?vista=favoritos");
    marketMarcarTabActiva("favoritos");
    var contenedor = document.getElementById("marketResultadosBusqueda");
    var lista = marketFavoritosLeer();
    if (lista.length === 0) {
        contenedor.innerHTML = '<p class="market-vacio">Todavia no tienes favoritos. Toca el corazon de un producto para guardarlo.</p>';
        return;
    }
    contenedor.innerHTML = '<p class="market-vacio">Cargando tus favoritos...</p>';
    var datos = await marketLlamar("/market/favoritos-json", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ items: lista })
    });
    if (!datos.ok || datos.productos.length === 0) {
        contenedor.innerHTML = '<p class="market-vacio">No encontramos tus favoritos guardados.</p>';
        return;
    }
    contenedor.innerHTML = marketGridProductos(datos.productos);
    marketMarcarFavoritosBotones();
}

function marketDinero(valor) {
    var numero = Number(valor) || 0;
    return "$" + numero.toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

var ETIQUETAS_ESTADO_MARKET_NAV = {
    pendiente: "Recibido", recibido: "Recibido", confirmado: "Preparando", preparando: "Preparando",
    listo: "Listo para recoger", entregado: "Entregado", cancelado: "Cancelado"
};

// Mismo patron que cuentaMarketCargarResumenPedidosFavoritos()
// (market-cuenta-server.js, hub de escritorio) para /personas/mis-pedidos
// -- adaptado aqui, no compartido via <script src>, mismo criterio que
// ya usa este archivo para no acoplar los dos scripts grandes.
async function marketMostrarVistaPedidos() {
    marketMostrarResultados();
    marketActualizarUrl("/market/buscar?vista=pedidos");
    marketMarcarTabActiva("pedidos");
    var contenedor = document.getElementById("marketResultadosBusqueda");
    contenedor.innerHTML = '<p class="market-vacio">Cargando tus pedidos...</p>';

    var datos = await marketLlamar("/personas/mis-pedidos");
    if (!datos.ok) {
        contenedor.innerHTML = '<p class="market-vacio">Inicia sesion para ver tus pedidos. <a href="/market/mi-cuenta">Iniciar sesion</a></p>';
        return;
    }
    if (datos.pedidos.length === 0) {
        contenedor.innerHTML = '<p class="market-vacio">Todavia no tienes pedidos con tu cuenta Nexo.</p>';
        return;
    }

    var grupos = new Map();
    datos.pedidos.forEach(function(p) {
        var clave = p.grupo_id || ("solo-" + p.id);
        if (!grupos.has(clave)) grupos.set(clave, []);
        grupos.get(clave).push(p);
    });

    var lista = document.createElement("div");
    lista.className = "market-pedidos-lista";
    grupos.forEach(function(items) {
        var primero = items[0];
        var esPedidoMarket = Boolean(primero.codigo_recogida);
        var fila = document.createElement(esPedidoMarket ? "a" : "div");
        fila.className = "portal-pedido-fila";
        if (esPedidoMarket) {
            fila.href = "/market/pedido/" + encodeURIComponent(primero.codigo_recogida);
            fila.style.textDecoration = "none";
        }
        var nombres = items.map(function(it) { return it.producto_nombre; }).join(", ");
        var etiquetaEstado = esPedidoMarket
            ? (ETIQUETAS_ESTADO_MARKET_NAV[primero.estado_pedido_market] || primero.estado_pedido_market)
            : primero.estado;
        fila.innerHTML =
            '<div class="portal-pedido-icono">${ICONO_PORTAL_PEDIDOS}</div>' +
            '<div class="portal-pedido-info"><div class="portal-pedido-nombre"></div><div class="portal-pedido-fecha"></div></div>' +
            '<div class="portal-pedido-precio"></div>';
        fila.querySelector(".portal-pedido-nombre").textContent = nombres;
        fila.querySelector(".portal-pedido-fecha").textContent =
            primero.tienda + " -- " + new Date(primero.created_at).toLocaleDateString("es-MX") + " -- " + etiquetaEstado;
        fila.querySelector(".portal-pedido-precio").textContent = primero.precio_cotizado ? marketDinero(primero.precio_cotizado) : "";
        lista.appendChild(fila);
    });
    contenedor.innerHTML = "";
    contenedor.appendChild(lista);
}

async function marketCargarInicio() {
    var contenedor = document.getElementById("marketInicio");
    var resultados = await Promise.all([
        marketLlamar("/market/inicio-json"),
        marketLlamar("/market/buscar-json?orden=recientes"),
        marketLlamar("/market/banners-json")
    ]);
    var datos = resultados[0];
    var explora = resultados[1];
    var banners = resultados[2];

    if (!datos.ok) {
        contenedor.innerHTML = '<p class="market-vacio">No se pudo cargar Nexo Market.</p>';
        return;
    }

    document.getElementById("marketBannersDestacados").innerHTML =
        (banners.ok && banners.banners) ? marketBannersHtml(banners.banners) : "";
    marketIniciarCarruselBanners();

    marketPersonaActual = datos.persona;
    marketPintarHero(datos.hero);
    marketPintarSelectCategorias(datos.categorias);
    marketPintarOficioPicker();

    document.getElementById("marketGirosTop").innerHTML = marketGirosHtml(datos.girosDisponibles, marketFiltrosActuales.giro)
        ? '<div class="market-giros-tira">' + marketGirosHtml(datos.girosDisponibles, marketFiltrosActuales.giro) + '</div>' : '';
    document.getElementById("marketCategoriasTop").innerHTML = marketCategoriasHtml(datos.categorias)
        ? '<div class="market-categorias-tira">' + marketCategoriasHtml(datos.categorias) + '</div>' : '';
    document.getElementById("marketExploraCategorias").innerHTML = marketCategoriasFotoHtml(datos.categoriasConFoto)
        || '<p class="market-vacio">Todavia no hay categorias para mostrar.</p>';

    // Sin foto se ve como un cuadro vacio y un agotado no se puede comprar:
    // ambos pasan al final de cada seccion (agotado pesa mas), sin alterar
    // el orden relativo del resto.
    var conFotoPrimero = function(lista) {
        if (!lista) return lista;
        var peso = function(p) {
            var agotado = p.stock !== null && p.stock !== undefined && p.stock <= 0;
            return (agotado ? 2 : 0) + (p.fotoUrl ? 0 : 1);
        };
        return [0, 1, 2, 3].reduce(function(acumulado, nivel) {
            return acumulado.concat(lista.filter(function(p) { return peso(p) === nivel; }));
        }, []);
    };

    var html = "";
    html += marketSeccion("Recomendado para ti", marketGridProductos(conFotoPrimero(datos.recomendados)));
    html += marketSeccion("Ofertas del dia", marketGridOfertasDelDia(conFotoPrimero(datos.ofertas)));
    html += marketSeccion("Explora productos", explora.ok ? marketGridProductos(conFotoPrimero(explora.productos)) : "");
    contenedor.innerHTML = html || '<p class="market-vacio">Todavia no hay productos para mostrar aqui.</p>';

    marketPintarListaTiendasSidebar(datos.tiendas);
    marketPintarMapaTiendas(datos.tiendas);
    marketPintarOfertaDelDia(datos.ofertas);
    marketPintarCreditoNexo(datos.tiendas);

    marketFavoritosActualizarContador();
    marketMarcarFavoritosBotones();
    marketAplicarGiroInicialOMostrarPrompt();
}

document.addEventListener("click", function(evento) {
    var botonAgregar = evento.target.closest(".market-oferta-agregar-carrito");
    if (botonAgregar) {
        evento.preventDefault();
        if (!botonAgregar.disabled) marketAgregarOfertaAlCarrito(botonAgregar);
        return;
    }

    var tile = evento.target.closest(".market-categoria-tile, .market-categoria-tile-foto");
    if (tile) {
        document.getElementById("marketBuscarInput").value = "";
        document.getElementById("marketCategoriaSelect").value = tile.dataset.categoria;
        marketMostrarBusqueda({ buscar: "", categoria: tile.dataset.categoria });
        return;
    }

    var giroTile = evento.target.closest(".market-giro-tile");
    if (giroTile) {
        document.getElementById("marketBuscarInput").value = "";
        document.getElementById("marketCategoriaSelect").value = "";
        marketMostrarBusqueda({ buscar: "", categoria: "", giro: giroTile.dataset.giro || "" });
        return;
    }

    var oficioBtn = evento.target.closest(".market-oficio-chip");
    if (oficioBtn) {
        marketElegirOficio(oficioBtn.dataset.oficio);
        return;
    }

    var giroPromptOpcion = evento.target.closest(".market-giro-prompt-opcion");
    if (giroPromptOpcion) {
        marketElegirGiro(giroPromptOpcion.dataset.giro);
        return;
    }

    if (evento.target.id === "marketGiroPromptCerrar" || evento.target.id === "marketGiroPromptOverlay") {
        marketCerrarPromptGiro();
        return;
    }

    var favBtn = evento.target.closest(".market-producto-favorito");
    if (favBtn) {
        evento.preventDefault();
        marketToggleFavorito(favBtn.dataset.slug, favBtn.dataset.codigo, favBtn);
        return;
    }

    var flecha = evento.target.closest(".market-carousel-flecha");
    if (flecha) {
        var seccion = flecha.closest(".market-seccion");
        var carrusel = seccion ? seccion.querySelector(".market-productos-grid") : null;
        if (carrusel) carrusel.scrollBy({ left: flecha.classList.contains("izquierda") ? -320 : 320, behavior: "smooth" });
        return;
    }

    var quitarCategoria = evento.target.closest("#marketQuitarCategoria");
    if (quitarCategoria) {
        document.getElementById("marketCategoriaSelect").value = "";
        marketMostrarBusqueda(Object.assign({}, marketFiltrosActuales, { categoria: "", subcategoria: "" }));
        return;
    }

    var limpiarFiltros = evento.target.closest("#marketLimpiarFiltros");
    if (limpiarFiltros) {
        document.getElementById("marketCategoriaSelect").value = "";
        marketMostrarBusqueda({ buscar: marketFiltrosActuales.buscar, categoria: "", marcas: [], precioMin: null, precioMax: null, orden: "relevancia" });
        return;
    }

    var aplicarPrecio = evento.target.closest("#marketAplicarPrecioBtn");
    if (aplicarPrecio) {
        var minVal = document.getElementById("marketPrecioMinInput").value;
        var maxVal = document.getElementById("marketPrecioMaxInput").value;
        marketMostrarBusqueda(Object.assign({}, marketFiltrosActuales, {
            precioMin: minVal !== "" ? Number(minVal) : null,
            precioMax: maxVal !== "" ? Number(maxVal) : null
        }));
        return;
    }

    var cargarMas = evento.target.closest("#marketCargarMasBtn");
    if (cargarMas) {
        marketMostrarBusqueda(null, true);
        return;
    }

    var breadcrumbInicio = evento.target.closest("#marketBreadcrumbInicio");
    if (breadcrumbInicio) {
        evento.preventDefault();
        document.getElementById("marketBuscarInput").value = "";
        document.getElementById("marketCategoriaSelect").value = "";
        marketMostrarInicio();
        return;
    }
});

document.addEventListener("change", function(evento) {
    if (evento.target.classList && evento.target.classList.contains("market-filtro-marca-check")) {
        var seleccionadas = Array.prototype.map.call(document.querySelectorAll(".market-filtro-marca-check:checked"), function(el) { return el.value; });
        marketMostrarBusqueda(Object.assign({}, marketFiltrosActuales, { marcas: seleccionadas }));
        return;
    }

    if (evento.target.classList && evento.target.classList.contains("market-filtro-sub-radio")) {
        marketMostrarBusqueda(Object.assign({}, marketFiltrosActuales, { subcategoria: evento.target.value }));
        return;
    }

    if (evento.target.id === "marketOrdenSelect") {
        marketMostrarBusqueda(Object.assign({}, marketFiltrosActuales, { orden: evento.target.value }));
        return;
    }
});

document.getElementById("marketFavoritosLink").addEventListener("click", function(evento) {
    evento.preventDefault();
    document.getElementById("marketBuscarInput").value = "";
    document.getElementById("marketCategoriaSelect").value = "";
    marketMostrarVistaFavoritos();
});

// En movil (mismo breakpoint que la barra inferior), "Mis pedidos" del
// header pinta el panel en pagina en vez de mandar al hub de
// escritorio -- mismo trato que Favoritos ya recibe arriba. En
// escritorio se deja el enlace normal, sin cambios.
var marketPedidosHeaderLink = document.getElementById("marketPedidosLink");
if (marketPedidosHeaderLink) {
    marketPedidosHeaderLink.addEventListener("click", function(evento) {
        if (!window.matchMedia("(max-width:640px)").matches) return;
        evento.preventDefault();
        marketMostrarVistaPedidos();
    });
}

// Barra inferior movil (Inicio/Favoritos/Pedidos/Cuenta) -- reemplaza
// al shell aparte que antes vivia en /market/mi-cuenta. Cuenta abre el
// cajon en vez de navegar; el resto reusa las mismas funciones de
// vista que ya usa el resto de esta pagina.
var marketBottomNavEl = document.getElementById("marketBottomNav");
if (marketBottomNavEl) {
    marketBottomNavEl.querySelectorAll("[data-tab]").forEach(function(boton) {
        boton.addEventListener("click", function() {
            var destino = boton.dataset.tab;
            if (destino === "inicio") { marketMostrarInicio(); return; }
            if (destino === "favoritos") { marketMostrarVistaFavoritos(); return; }
            if (destino === "pedidos") { marketMostrarVistaPedidos(); return; }
            if (destino === "cuenta") { marketAbrirDrawer(); return; }
        });
    });
}

var marketDrawerOverlayEl = document.getElementById("marketDrawerOverlay");
var marketDrawerCargado = false;

// Abre/cierra con el panel deslizandose (ver .market-drawer-overlay.abierta
// en el CSS) -- quitar "hidden" no alcanza para animar (display:none no
// interpola), asi que la clase se agrega un frame despues de mostrar el
// overlay, y "hidden" se vuelve a poner hasta que termina el cierre.
function marketAbrirDrawer() {
    if (marketDrawerOverlayEl) {
        marketDrawerOverlayEl.hidden = false;
        requestAnimationFrame(function() { marketDrawerOverlayEl.classList.add("abierta"); });
    }
    marketMarcarTabActiva("cuenta");
    if (!marketDrawerCargado) { marketDrawerCargado = true; marketCargarDrawer(); }
}

function marketCerrarDrawer() {
    if (!marketDrawerOverlayEl) return;
    marketDrawerOverlayEl.classList.remove("abierta");
    setTimeout(function() { marketDrawerOverlayEl.hidden = true; }, 280);
}

if (marketDrawerOverlayEl) {
    var marketDrawerCerrarBoton = document.getElementById("marketDrawerCerrar");
    if (marketDrawerCerrarBoton) marketDrawerCerrarBoton.addEventListener("click", marketCerrarDrawer);
    marketDrawerOverlayEl.addEventListener("click", function(evento) { if (evento.target === marketDrawerOverlayEl) marketCerrarDrawer(); });
}

// En movil, el link de sesion del header ("Inicia sesion" / "Hola,
// NOMBRE") abre el cajon de Cuenta en vez de navegar a
// /market/mi-cuenta -- que ya no tiene una pantalla propia que mostrar
// (redirige de vuelta aqui). En escritorio se deja intacto. Delegado
// en el contenedor porque marketCargarSesion() reemplaza el <a> de
// adentro por innerHTML.
document.getElementById("marketSesion").addEventListener("click", function(evento) {
    if (!window.matchMedia("(max-width:640px)").matches) return;
    var enlace = evento.target.closest("a");
    if (!enlace) return;
    var estado = document.getElementById("marketDrawerPersona");
    if (!estado || estado.hidden) return; // invitado: deja el link normal a /market/mi-cuenta
    evento.preventDefault();
    marketAbrirDrawer();
});

async function marketCargarDrawer() {
    var invitado = document.getElementById("marketDrawerInvitado");
    var persona = document.getElementById("marketDrawerPersona");
    var estado = await marketLlamar("/personas/estado");

    if (!estado.ok) {
        invitado.hidden = false;
        persona.hidden = true;
        return;
    }

    invitado.hidden = true;
    persona.hidden = false;
    var nombre = estado.persona.nombre || "";
    document.getElementById("marketDrawerNombre").textContent = nombre;
    document.getElementById("marketDrawerCorreo").textContent = estado.persona.correo || estado.persona.telefono || "";
    var avatar = document.getElementById("marketDrawerAvatar");
    if (avatar) avatar.textContent = nombre ? nombre.trim().charAt(0).toUpperCase() : "N";

    marketCargarDrawerCredito();
    marketCargarDrawerFerreterias();
}

async function marketCargarDrawerCredito() {
    var datos = await marketLlamar("/personas/mi-credito");
    var contenedor = document.getElementById("marketDrawerCredito");
    var creditos = datos.ok ? datos.creditos : [];

    if (creditos.length === 0) {
        contenedor.innerHTML = '<div class="market-drawer-vacio">${ICONO_PORTAL_CREDITO}<p>Todavia no eres cliente de credito vinculado en ninguna tienda.</p></div>';
        return;
    }

    contenedor.innerHTML = "";
    creditos.forEach(function(c) {
        var disponible = Math.max(0, c.limiteCredito - c.saldo);
        var bloque = document.createElement("div");
        bloque.style.marginBottom = "16px";
        bloque.innerHTML =
            '<div class="portal-datos-fila" style="border:none; padding:2px 0;"><strong style="font-size:14px;"></strong></div>' +
            '<div class="portal-credito-linea"><span>Disponible</span><strong></strong></div>' +
            '<div class="portal-credito-linea"><span>Limite</span><strong></strong></div>';
        bloque.querySelector(".portal-datos-fila strong").textContent = c.negocio.nombre;
        var lineas = bloque.querySelectorAll(".portal-credito-linea strong");
        lineas[0].textContent = marketDinero(disponible);
        lineas[1].textContent = marketDinero(c.limiteCredito);
        if (c.vencido) {
            var aviso = document.createElement("span");
            aviso.className = "portal-credito-estado vencido";
            aviso.textContent = "Vencido -- " + marketDinero(c.totalVencido);
            bloque.appendChild(aviso);
        }
        contenedor.appendChild(bloque);
    });
}

async function marketCargarDrawerFerreterias() {
    var datos = await marketLlamar("/personas/negocios-cliente");
    var contenedor = document.getElementById("marketDrawerFerreterias");
    var negocios = datos.ok ? datos.negocios : [];

    if (negocios.length === 0) {
        contenedor.innerHTML = '<div class="market-drawer-vacio">${ICONO_PORTAL_TIENDA}<p>Todavia no eres cliente en ninguna tienda Nexo.</p></div>';
        return;
    }

    contenedor.innerHTML = "";
    negocios.forEach(function(n) {
        var fila = document.createElement("div");
        fila.className = "portal-tienda-fila";
        fila.innerHTML = '${ICONO_PORTAL_DIRECCION}<strong></strong><a></a>';
        fila.querySelector("strong").textContent = n.nombre;
        var link = fila.querySelector("a");
        link.textContent = "Ver tienda";
        link.href = "/market/tienda/" + encodeURIComponent(n.slug);
        contenedor.appendChild(fila);
    });
}

document.querySelectorAll("[data-ir-proximamente]").forEach(function(enlace) {
    enlace.addEventListener("click", function(evento) { evento.preventDefault(); });
});

var marketDrawerCerrarSesionBoton = document.getElementById("marketDrawerCerrarSesion");
if (marketDrawerCerrarSesionBoton) {
    marketDrawerCerrarSesionBoton.addEventListener("click", async function(evento) {
        evento.preventDefault();
        try { await marketLlamar("/personas/logout", { method: "POST" }); } catch (error) { /* continua igual */ }
        window.location.reload();
    });
}

document.getElementById("marketBuscadorForm").addEventListener("submit", function(evento) {
    evento.preventDefault();
    marketOcultarSugerencias();
    var texto = document.getElementById("marketBuscarInput").value.trim();
    var categoria = document.getElementById("marketCategoriaSelect").value;
    if (!texto && !categoria) { marketMostrarInicio(); return; }
    marketMostrarBusqueda({ buscar: texto, categoria: categoria });
});

// Buscador en vivo (sin IA): mientras se escribe, se consulta el mismo
// motor real de busqueda cruzada (pg_trgm sobre nombre + ILIKE sobre
// codigo/marca) que ya usa la busqueda completa -- "bomba" encuentra
// todo tipo de bombas por similitud real, no por un modelo de lenguaje.
var marketSugerenciasTimeout = null;
var marketSugerenciasTextoVigente = "";

function marketOcultarSugerencias() {
    var panel = document.getElementById("marketSugerencias");
    panel.hidden = true;
    panel.innerHTML = "";
}

function marketSugerenciaItemHtml(p) {
    var fotoHtml = p.fotoUrl
        ? '<img src="' + p.fotoUrl + '" alt="" loading="lazy">'
        : ICONO_FOTO_GENERICA;
    var precioMostrado = (p.precioOferta !== null && p.precioOferta !== undefined) ? p.precioOferta : p.precio;
    var precioHtml = (precioMostrado !== null && precioMostrado !== undefined)
        ? '<span class="market-sugerencia-precio">$' + Number(precioMostrado).toFixed(2) + '</span>' : '';

    return '<a class="market-sugerencia-item" href="/market/' + encodeURIComponent(p.slug) + '/catalogo/' + encodeURIComponent(p.codigo) + '">' +
        '<span class="market-sugerencia-foto">' + fotoHtml + '</span>' +
        '<span class="market-sugerencia-texto"><strong>' + escapeHtml(p.nombre) + '</strong><small>' + escapeHtml(p.tienda) + '</small></span>' +
        precioHtml + '</a>';
}

async function marketBuscarSugerencias(texto) {
    marketSugerenciasTextoVigente = texto;
    var datos = await marketLlamar("/market/sugerencias-json?buscar=" + encodeURIComponent(texto));
    // El usuario pudo seguir escribiendo mientras esperabamos la
    // respuesta -- solo se pinta si el texto sigue siendo el vigente.
    if (marketSugerenciasTextoVigente !== texto) return;

    var panel = document.getElementById("marketSugerencias");
    if (!datos.ok || datos.productos.length === 0) {
        panel.innerHTML = '<p class="market-sugerencias-vacio">No encontramos productos para "' + escapeHtml(texto) + '".</p>';
        panel.hidden = false;
        return;
    }
    panel.innerHTML = datos.productos.map(marketSugerenciaItemHtml).join('') +
        '<button type="button" class="market-sugerencias-vertodo" id="marketVerTodoSugerencias">Ver todos los resultados para "' + escapeHtml(texto) + '"</button>';
    panel.hidden = false;
}

document.getElementById("marketBuscarInput").addEventListener("input", function(evento) {
    var texto = evento.target.value.trim();
    clearTimeout(marketSugerenciasTimeout);
    if (texto.length < 2) { marketOcultarSugerencias(); return; }
    marketSugerenciasTimeout = setTimeout(function() { marketBuscarSugerencias(texto); }, 280);
});

document.getElementById("marketBuscarInput").addEventListener("keydown", function(evento) {
    if (evento.key === "Escape") marketOcultarSugerencias();
});

document.addEventListener("click", function(evento) {
    var verTodo = evento.target.closest("#marketVerTodoSugerencias");
    if (verTodo) {
        var texto = document.getElementById("marketBuscarInput").value.trim();
        var categoria = document.getElementById("marketCategoriaSelect").value;
        marketOcultarSugerencias();
        marketMostrarBusqueda({ buscar: texto, categoria: categoria });
        return;
    }
    if (!evento.target.closest(".market-search-wrap")) {
        marketOcultarSugerencias();
    }
});

// true si la visita ya trae una vista/filtro especifico (deep-link) --
// en ese caso marketAplicarGiroInicialOMostrarPrompt() (llamada al
// final de marketCargarInicio) no debe aplicar giro automatico ni
// mostrar la tarjeta de bienvenida, para no interrumpir una visita con
// intencion clara.
var marketVistaInicialTomada = false;

var marketGiroPromptOpcionesEl = document.getElementById("marketGiroPromptOpciones");
if (marketGiroPromptOpcionesEl) {
    marketGiroPromptOpcionesEl.innerHTML = MARKET_GIRO_OPCIONES.map(function(o) {
        return '<button type="button" class="market-giro-prompt-opcion" data-giro="' + o.clave + '">' + o.icono + '<strong>' + escapeHtml(o.etiqueta) + '</strong></button>';
    }).join('');
}

marketCargarSesion();
marketCargarInicio();

// Bootstrap de deep-link (Fase 1 "Market embebido"): el buscador de la
// barra fija sigue siendo el mismo en cualquier pagina de tienda bajo
// /market/{slug}/..., pero ahi no existe pantalla de resultados propia
// todavia -- enviar una busqueda desde ahi navega de vuelta a
// /market?buscar=...|?categoria=...|?vista=favoritos (ver scriptMarketHeaderHtml).
// Esto hace que esa navegacion aterrice ya con los resultados abiertos.
var marketParamsIniciales = new URLSearchParams(location.search);
var marketOrdenInicialSSR = marketFiltroInicialSSR.orden || marketParamsIniciales.get("orden") || "relevancia";
var marketOfertasInicialSSR = marketFiltroInicialSSR.ofertas || marketParamsIniciales.get("ofertas") === "1";
if (marketParamsIniciales.get("vista") === "favoritos") {
    marketVistaInicialTomada = true;
    marketMostrarVistaFavoritos();
} else if (marketParamsIniciales.get("vista") === "pedidos") {
    marketVistaInicialTomada = true;
    marketMostrarVistaPedidos();
} else if (marketFiltroInicialSSR.categoria || marketOfertasInicialSSR || marketParamsIniciales.get("buscar") || marketParamsIniciales.get("categoria") || marketParamsIniciales.get("giro") || marketParamsIniciales.get("orden")) {
    marketVistaInicialTomada = true;
    var marketBuscarInicial = marketParamsIniciales.get("buscar") || "";
    var marketCategoriaInicial = marketFiltroInicialSSR.categoria || marketParamsIniciales.get("categoria") || "";
    var marketGiroInicial = marketParamsIniciales.get("giro") || "";
    document.getElementById("marketBuscarInput").value = marketBuscarInicial;
    document.getElementById("marketCategoriaSelect").value = marketCategoriaInicial;
    marketMostrarBusqueda({ buscar: marketBuscarInicial, categoria: marketCategoriaInicial, giro: marketGiroInicial, ofertas: marketOfertasInicialSSR, orden: marketOrdenInicialSSR });
}

// Boton atras/adelante del navegador -- restaura la vista (inicio,
// categoria via /market/categorias/{slug}, busqueda por query string o
// favoritos) segun la URL a la que se volvio, sin volver a empujar otra
// entrada al historial (marketSincronizandoHistorial).
window.addEventListener("popstate", function() {
    marketSincronizandoHistorial = true;
    var params = new URLSearchParams(location.search);
    var matchCategoria = location.pathname.match(/^\\/market\\/categorias\\/([^\\/]+)$/);

    document.getElementById("marketBuscarInput").value = "";
    document.getElementById("marketCategoriaSelect").value = "";

    if (params.get("vista") === "favoritos") {
        marketMostrarVistaFavoritos();
    } else if (params.get("vista") === "pedidos") {
        marketMostrarVistaPedidos();
    } else if (matchCategoria) {
        var slugBuscado = decodeURIComponent(matchCategoria[1]);
        var categoriaResuelta = "";
        document.querySelectorAll("#marketCategoriaSelect option").forEach(function(opcion) {
            if (opcion.value && marketSlugificar(opcion.value) === slugBuscado) categoriaResuelta = opcion.value;
        });
        document.getElementById("marketCategoriaSelect").value = categoriaResuelta;
        marketMostrarBusqueda({ buscar: "", categoria: categoriaResuelta, subcategoria: params.get("subcategoria") || "", giro: params.get("giro") || "", orden: params.get("orden") || "relevancia" });
    } else if (location.pathname === "/market/ofertas") {
        marketMostrarBusqueda({ buscar: "", categoria: "", ofertas: true, orden: params.get("orden") || "relevancia" });
    } else if (location.pathname === "/market/nuevos") {
        marketMostrarBusqueda({ buscar: "", categoria: "", orden: "recientes" });
    } else if (params.get("buscar") || params.get("categoria") || params.get("giro") || params.get("orden") || params.get("ofertas") === "1") {
        var buscarVal = params.get("buscar") || "";
        var categoriaVal = params.get("categoria") || "";
        document.getElementById("marketBuscarInput").value = buscarVal;
        document.getElementById("marketCategoriaSelect").value = categoriaVal;
        marketMostrarBusqueda({ buscar: buscarVal, categoria: categoriaVal, subcategoria: params.get("subcategoria") || "", giro: params.get("giro") || "", ofertas: params.get("ofertas") === "1", orden: params.get("orden") || "relevancia" });
    } else {
        marketMostrarInicio();
    }
    marketSincronizandoHistorial = false;
});
</script>
</body>
</html>`;
}

async function servirMarketPagina(req, res) {
    res.set("Content-Type", "text/html; charset=utf-8");
    const categoriaInicial = String(req.query?.categoria || "").trim();
    const ofertasInicial = req.query?.ofertas === "1";
    const ordenInicial = String(req.query?.orden || "").trim();
    res.send(paginaMarketHtml({ categoriaInicial, ofertasInicial, ordenInicial }));
}

// GET /market/ofertas -- URL propia para "todas las ofertas", mismo
// mecanismo sin-flash que /market/categorias/{slug} pero sin resolver
// ningun slug (el filtro "ofertas" no depende de datos de una tienda).
async function servirMarketOfertas(req, res) {
    res.set("Content-Type", "text/html; charset=utf-8");
    res.send(paginaMarketHtml({ ofertasInicial: true }));
}

// GET /market/nuevos -- idem, para orden=recientes.
async function servirMarketNuevos(req, res) {
    res.set("Content-Type", "text/html; charset=utf-8");
    res.send(paginaMarketHtml({ ordenInicial: "recientes" }));
}

// Mismo SVG generico de "sin foto" que ya usa el script del inicio
// (ICONO_FOTO_GENERICA) -- copiado como constante de servidor porque
// esta pagina renderiza sus tarjetas de producto/categoria en HTML
// directo, no via el script del cliente.
const ICONO_FOTO_GENERICA_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"></rect><circle cx="8.5" cy="8.5" r="1.5"></circle><path d="m21 15-5-5L5 21"></path></svg>';

// Paleta fija para el avatar-iniciales de las tarjetas de "Ferreterias
// cerca de ti" -- ninguna tienda tiene logo real cargado todavia
// (columna negocios.logo), asi que en vez de un logo generico o
// inventado se usan las iniciales reales del nombre de la tienda sobre
// un color que rota por posicion (mismo criterio ya usado en el POS
// para avatares de empleados sin foto).
const PALETA_AVATAR_TIENDA = ["#0d6efd", "#e2434d", "#0ea472", "#f5a623", "#7c5cff", "#0891b2"];

function inicialesTienda(nombre) {
    const limpio = String(nombre || "").trim();
    if (!limpio) return "?";
    const partes = limpio.split(/\s+/).filter(Boolean);
    return ((partes[0]?.[0] || "") + (partes[1]?.[0] || "")).toUpperCase() || limpio[0].toUpperCase();
}

// GET /market/explora -- pagina propia con TODAS las categorias reales
// (mismas que ya poblaban la tira/grid del inicio via categoriasMarket,
// nunca una lista inventada), cada una con link real a
// /market/categorias/{slug} -- mismo slug que ya resuelve esa ruta, mas
// una foto real de un producto de esa categoria cuando existe.
function tarjetaCategoriaExploraHtml(categoria) {
    const slug = normalizarSlug(categoria.nombre);
    const fotoHtml = categoria.fotoUrl
        ? `<img src="${categoria.fotoUrl}" alt="" loading="lazy">`
        : `<span class="market-categoria-tile-icono-generico">${ICONO_FOTO_GENERICA_SVG}</span>`;
    const totalTexto = categoria.total === 1 ? '1 producto' : `${categoria.total} productos`;
    return `<a class="market-categoria-tile-foto" href="/market/categorias/${encodeURIComponent(slug)}">` +
        `<span class="market-categoria-tile-imagen">${fotoHtml}</span>` +
        `<span class="market-categoria-tile-label">${escaparHtml(categoria.nombre)}</span>` +
        `<span class="market-categoria-tile-total">${totalTexto}</span></a>`;
}

// Tarjeta de producto server-rendered para "Productos populares" --
// mismo shape visual que marketTarjetaProducto (script del inicio),
// reescrita en HTML plano porque esta pagina no depende de JS para
// pintar sus datos (ya vienen calculados desde el servidor).
function tarjetaProductoExploraHtml(p) {
    const tieneOferta = p.precioOferta !== null && p.precioOferta !== undefined
        && p.precio !== null && p.precio !== undefined && p.precioOferta < p.precio;

    let precioHtml = '';
    if (tieneOferta) {
        precioHtml = `<span class="market-producto-precio-tachado">$${Number(p.precio).toFixed(2)}</span>` +
            `<span class="market-precio-actual">$${Number(p.precioOferta).toFixed(2)}</span>` +
            `<span class="market-producto-badge-oferta">Oferta</span>`;
    } else if (p.precio !== null && p.precio !== undefined) {
        precioHtml = `<span class="market-precio-actual">$${Number(p.precio).toFixed(2)}</span>`;
    }

    const existenciaHtml = p.stock !== null && p.stock !== undefined
        ? `<span class="market-producto-existencia${p.stock <= 0 ? ' agotado' : ''}">${p.stock <= 0 ? 'Agotado' : p.stock + (Number(p.stock) === 1 ? ' disponible' : ' disponibles')}</span>`
        : `<span class="market-producto-existencia bajo-pedido">Bajo pedido -- confirma con la tienda</span>`;

    const fotoHtml = p.fotoUrl
        ? `<img src="${p.fotoUrl}" alt="${escaparHtml(p.nombre)}" loading="lazy">`
        : ICONO_FOTO_GENERICA_SVG;

    const enlace = `/market/${encodeURIComponent(p.slug)}/catalogo/${encodeURIComponent(p.codigo)}`;

    return `<div class="market-producto-card">` +
        `<a href="${enlace}" class="market-producto-foto">${fotoHtml}</a>` +
        `<span class="market-producto-nombre">${escaparHtml(p.nombre)}</span>` +
        `<span class="market-producto-precios">${precioHtml}</span>` +
        existenciaHtml +
        `<span class="market-producto-tienda">${escaparHtml(p.tienda)}</span>` +
        `<a class="btn primary" href="${enlace}">Ver en ${escaparHtml(p.tienda)}</a></div>`;
}

// Tarjeta de "Ferreterias cerca de ti" -- la distancia real (via
// navigator.geolocation + formula de Haversine, mismo criterio que ya
// usa el sidebar del inicio en marketDistanciaKm) se llena en el
// navegador si el usuario da permiso; sin permiso o sin coordenadas
// reales de la tienda, el span de distancia se queda vacio (nunca un
// numero inventado).
function tarjetaTiendaCercaHtml(t, indice) {
    const color = PALETA_AVATAR_TIENDA[indice % PALETA_AVATAR_TIENDA.length];
    const tieneCoordenadas = typeof t.lat === "number" && typeof t.lng === "number" && !isNaN(t.lat) && !isNaN(t.lng);
    const girosTexto = (t.giros || []).map(etiquetaGiroMarket).join(" · ");
    return `<a class="market-tienda-cerca-card" href="/market/tienda/${encodeURIComponent(t.slug)}"` +
        (tieneCoordenadas ? ` data-tienda-slug="${escaparHtml(t.slug)}" data-tienda-lat="${t.lat}" data-tienda-lng="${t.lng}"` : '') + `>` +
        `<span class="market-tienda-cerca-avatar" style="background:${color}">${escaparHtml(inicialesTienda(t.nombre))}</span>` +
        `<strong>${escaparHtml(t.nombre)}</strong>` +
        (girosTexto ? `<span class="market-tienda-giro">${escaparHtml(girosTexto)}</span>` : '') +
        (t.direccion ? `<span class="market-tienda-direccion">${escaparHtml(t.direccion)}</span>` : '') +
        (tieneCoordenadas ? `<span class="market-tienda-cerca-distancia" hidden></span>` : '') +
        `</a>`;
}

async function paginaExploraMarketHtml(pool, firmarTokenImagen) {
    const tiendas = await tiendasPermitidasMarket(pool);
    const idsPermitidos = tiendas.map(t => t.id);

    const [categorias, populares] = await Promise.all([
        categoriasConFotoMarket(pool, firmarTokenImagen),
        popularesMarket(pool, idsPermitidos, firmarTokenImagen, 10)
    ]);

    const categoriasHtml = categorias.length > 0
        ? categorias.map(tarjetaCategoriaExploraHtml).join('')
        : '<p class="market-vacio">Todavia no hay categorias para mostrar.</p>';

    const popularesHtml = populares.length > 0
        ? `<section class="market-explora-seccion"><h2>Productos populares</h2><div class="market-productos-grid market-productos-grid-wrap">${populares.map(tarjetaProductoExploraHtml).join('')}</div></section>`
        : '';

    const tiendasOrdenadas = [...tiendas].sort((a, b) => a.nombre.localeCompare(b.nombre));
    const tiendasCercaHtml = tiendasOrdenadas.length > 0
        ? `<section class="market-explora-seccion market-explora-cerca">` +
            `<div class="market-explora-cerca-header"><h2>Tiendas cerca de ti</h2>` +
            `<button type="button" id="marketExploraUbicacionBoton" class="market-ubicacion-boton market-ubicacion-boton-inline">Usar mi ubicacion</button></div>` +
            `<p id="marketExploraUbicacionEstado" class="market-vacio-chico" hidden></p>` +
            `<div class="market-tiendas-cerca-grid" id="marketTiendasCercaGrid">${tiendasOrdenadas.map(tarjetaTiendaCercaHtml).join('')}</div>` +
          `</section>`
        : '';

    return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Explora por categoria -- Nexo Market</title>
<meta name="description" content="Explora todas las categorias de productos disponibles en Nexo Market.">
<link rel="icon" href="/nexo-pos-icon.jpg">
${metaInstalableMarketHtml()}
<link rel="stylesheet" href="/site/styles.css">
<style>${ESTILOS_MARKET}</style>
</head>
<body>
${marketHeaderHtml({ activo: "explora" })}
<main>
<div class="market-layout">
<div class="market-contenido">
<nav class="market-breadcrumb"><a href="/market">Inicio</a> &rsaquo; Explora</nav>
<div class="market-resultados-header"><div><h2>Explora por categoria</h2></div></div>
<div class="market-categorias-grid market-categorias-grid-foto">${categoriasHtml}</div>
${popularesHtml}
${tiendasCercaHtml}
</div>
</div>
</main>
${marketFooterHtml()}
<script>${scriptMarketHeaderHtml({ navegarABusqueda: true })}</script>
<script>
(function() {
    function distanciaKm(lat1, lng1, lat2, lng2) {
        var R = 6371;
        var dLat = (lat2 - lat1) * Math.PI / 180;
        var dLng = (lng2 - lng1) * Math.PI / 180;
        var a = Math.sin(dLat / 2) * Math.sin(dLat / 2) +
            Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) *
            Math.sin(dLng / 2) * Math.sin(dLng / 2);
        var c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
        return Math.round(R * c * 10) / 10;
    }

    var boton = document.getElementById("marketExploraUbicacionBoton");
    var estado = document.getElementById("marketExploraUbicacionEstado");
    var grid = document.getElementById("marketTiendasCercaGrid");
    if (!boton || !grid) return;

    boton.addEventListener("click", function() {
        if (!navigator.geolocation) {
            estado.hidden = false;
            estado.textContent = "Tu navegador no permite compartir ubicacion.";
            return;
        }
        navigator.geolocation.getCurrentPosition(function(posicion) {
            var lat = posicion.coords.latitude;
            var lng = posicion.coords.longitude;
            var tarjetas = Array.prototype.slice.call(grid.querySelectorAll("[data-tienda-lat]"));
            tarjetas.forEach(function(tarjeta) {
                var km = distanciaKm(lat, lng, Number(tarjeta.dataset.tiendaLat), Number(tarjeta.dataset.tiendaLng));
                tarjeta.dataset.distanciaKm = km;
                var span = tarjeta.querySelector(".market-tienda-cerca-distancia");
                if (span) { span.hidden = false; span.textContent = "a " + km + " km"; }
            });
            tarjetas.sort(function(a, b) { return Number(a.dataset.distanciaKm) - Number(b.dataset.distanciaKm); });
            tarjetas.forEach(function(tarjeta) { grid.appendChild(tarjeta); });
            boton.hidden = true;
            estado.hidden = true;
        }, function() {
            estado.hidden = false;
            estado.textContent = "No pudimos usar tu ubicacion. Revisa el permiso del navegador.";
        });
    });
})();
</script>
</body>
</html>`;
}

async function servirMarketExplora(pool, req, res, firmarTokenImagen) {
    res.set("Content-Type", "text/html; charset=utf-8");
    res.send(await paginaExploraMarketHtml(pool, firmarTokenImagen));
}

// GET /market/tiendas -- directorio real de tiendas Nexo, misma
// fuente de verdad que ya usa el sidebar (tiendasPermitidasMarket:
// id/slug/nombre/giros/direccion/lat/lng/aceptaCredito reales, ninguna
// coordenada inventada) en un grid de pagina completa en vez de una
// lista corta.
function tarjetaTiendaDirectorioHtml(t) {
    const girosTexto = (t.giros || []).map(etiquetaGiroMarket).join(" · ");
    return `<div class="market-tienda-card"><strong>${escaparHtml(t.nombre)}</strong>` +
        (girosTexto ? `<span class="market-tienda-giro">${escaparHtml(girosTexto)}</span>` : '') +
        (t.direccion ? `<span class="market-tienda-direccion">${escaparHtml(t.direccion)}</span>` : '') +
        `<a class="btn secondary" href="/market/tienda/${encodeURIComponent(t.slug)}">Ver tienda</a></div>`;
}

async function paginaFerreteriasMarketHtml(pool) {
    const tiendas = await tiendasPermitidasMarket(pool);
    const tarjetasHtml = tiendas.length > 0
        ? tiendas.map(tarjetaTiendaDirectorioHtml).join('')
        : '<p class="market-vacio">Todavia no hay tiendas Nexo activas para mostrar.</p>';
    const conUbicacion = tiendas.filter(t => typeof t.lat === "number" && typeof t.lng === "number" && !isNaN(t.lat) && !isNaN(t.lng));
    const datosMapaJson = JSON.stringify(conUbicacion.map(t => ({ nombre: t.nombre, slug: t.slug, lat: t.lat, lng: t.lng })));

    return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Tiendas Nexo -- Nexo Market</title>
<meta name="description" content="Directorio de tiendas Nexo: revisa cual esta mas cerca y visita su catalogo.">
<link rel="icon" href="/nexo-pos-icon.jpg">
${metaInstalableMarketHtml()}
<link rel="stylesheet" href="/site/styles.css">
<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.css">
<style>${ESTILOS_MARKET}</style>
</head>
<body>
${marketHeaderHtml({ activo: "tiendas" })}
<main>
<div class="market-layout">
<div class="market-contenido">
<nav class="market-breadcrumb"><a href="/market">Inicio</a> &rsaquo; Tiendas</nav>
<div class="market-resultados-header"><div><h2>Tiendas Nexo</h2><span class="market-resultados-conteo">${tiendas.length === 1 ? '1 tienda' : tiendas.length + ' tiendas'}</span></div></div>
<div id="marketFerreteriasMapa" class="market-mapa-tiendas" hidden></div>
<div class="market-tiendas-grid">${tarjetasHtml}</div>
</div>
</div>
</main>
${marketFooterHtml()}
<script src="https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/leaflet.js"></script>
<script>${scriptMarketHeaderHtml({ navegarABusqueda: true })}</script>
<script>
(function() {
    var tiendas = ${datosMapaJson};
    var contenedor = document.getElementById("marketFerreteriasMapa");
    if (!contenedor || tiendas.length === 0 || typeof L === "undefined") return;
    contenedor.hidden = false;
    var mapa = L.map("marketFerreteriasMapa", { scrollWheelZoom: false });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap contributors",
        maxZoom: 19
    }).addTo(mapa);
    var marcadores = tiendas.map(function(t) {
        var marcador = L.marker([t.lat, t.lng]).addTo(mapa);
        marcador.bindPopup("<strong>" + t.nombre.replace(/</g, "&lt;") + "</strong><br><a href=\\"/market/" + encodeURIComponent(t.slug) + "\\">Ver tienda</a>");
        return marcador;
    });
    if (marcadores.length === 1) {
        mapa.setView([tiendas[0].lat, tiendas[0].lng], 14);
    } else {
        mapa.fitBounds(L.featureGroup(marcadores).getBounds().pad(0.2));
    }
})();
</script>
</body>
</html>`;
}

async function servirMarketFerreterias(pool, req, res) {
    res.set("Content-Type", "text/html; charset=utf-8");
    res.send(await paginaFerreteriasMarketHtml(pool));
}

// GET /market/credito-nexo -- mismo criterio real que ya usa
// marketPintarCreditoNexo en el sidebar (t.aceptaCredito), en una pagina
// propia. Mensaje honesto si ninguna tienda acepta credito, misma
// redaccion que ya existe en el sidebar.
function tarjetaCreditoNexoHtml(t) {
    const girosTexto = (t.giros || []).map(etiquetaGiroMarket).join(" · ");
    return `<div class="market-tienda-card"><strong>${escaparHtml(t.nombre)}</strong>` +
        (girosTexto ? `<span class="market-tienda-giro">${escaparHtml(girosTexto)}</span>` : '') +
        (t.direccion ? `<span class="market-tienda-direccion">${escaparHtml(t.direccion)}</span>` : '') +
        `<a class="btn primary" href="https://${escaparHtml(t.slug)}.nexoposoficial.com/solicitud-credito">Solicitar credito</a></div>`;
}

async function paginaCreditoNexoMarketHtml(pool, busqueda) {
    const tiendas = await tiendasPermitidasMarket(pool);
    let conCredito = tiendas.filter(t => t.aceptaCredito);

    const consulta = String(busqueda || "").trim();
    if (consulta) {
        const normalizado = consulta.toLowerCase();
        conCredito = conCredito.filter(t => t.nombre.toLowerCase().includes(normalizado));
    }

    const tarjetasHtml = conCredito.length > 0
        ? conCredito.map(tarjetaCreditoNexoHtml).join('')
        : consulta
            ? `<p class="market-vacio">Ninguna tienda con credito coincide con "${escaparHtml(consulta)}".</p>`
            : '<p class="market-vacio">Ninguna tienda Nexo acepta solicitudes de credito por ahora.</p>';

    return `<!doctype html>
<html lang="es">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Credito Nexo -- Nexo Market</title>
<meta name="description" content="Tiendas Nexo que aceptan solicitudes de credito directo en su tienda.">
<link rel="icon" href="/nexo-pos-icon.jpg">
${metaInstalableMarketHtml()}
<link rel="stylesheet" href="/site/styles.css">
<style>${ESTILOS_MARKET}</style>
</head>
<body>
${marketHeaderHtml({ activo: "credito" })}
<main>
<div class="market-layout">
<div class="market-contenido">
<nav class="market-breadcrumb"><a href="/market">Inicio</a> &rsaquo; Credito Nexo</nav>
<form class="market-buscador-inline" method="GET" action="/market/credito-nexo">
<input type="text" name="q" placeholder="Buscar ferreteria por nombre..." value="${escaparHtml(consulta)}" maxlength="120">
<button type="submit">Buscar</button>
</form>
<div class="market-resultados-header"><div><h2>Credito Nexo</h2><span class="market-resultados-conteo">${conCredito.length === 1 ? '1 tienda' : conCredito.length + ' tiendas'}</span></div></div>
<div class="market-tiendas-grid">${tarjetasHtml}</div>
</div>
</div>
</main>
${marketFooterHtml()}
<script>${scriptMarketHeaderHtml({ navegarABusqueda: true })}</script>
</body>
</html>`;
}

async function servirMarketCreditoNexo(pool, req, res) {
    res.set("Content-Type", "text/html; charset=utf-8");
    res.send(await paginaCreditoNexoMarketHtml(pool, req.query?.q));
}

// GET /market/categorias/:slug -- URL propia y compartible por categoria
// (antes solo existia como filtro por query string sobre /market, que
// nunca cambiaba de URL al hacer clic en una tarjeta ni sobrevivia un
// refresh/atras). El slug se resuelve contra las categorias REALES de
// los productos de las tiendas permitidas -- nunca se inventa una
// categoria ni se acepta un slug que no corresponda a ninguna.
async function servirMarketCategoria(pool, req, res) {
    try {
        const slug = String(req.params?.slug || "").trim().toLowerCase();
        const tiendas = await tiendasPermitidasMarket(pool);
        const idsPermitidos = tiendas.map(t => t.id);

        if (idsPermitidos.length === 0) { res.redirect(302, "/market"); return; }

        const filas = await pool.query(
            `SELECT DISTINCT categoria FROM public.productos
             WHERE negocio_id = ANY($1::int[]) AND visible_market = true AND categoria IS NOT NULL AND categoria <> ''`,
            [idsPermitidos]
        );
        const categoriaReal = filas.rows.map(f => f.categoria).find(cat => normalizarSlug(cat) === slug);

        if (!categoriaReal) { res.redirect(302, "/market"); return; }

        res.set("Content-Type", "text/html; charset=utf-8");
        res.send(paginaMarketHtml({ categoriaInicial: categoriaReal }));
    } catch (error) {
        res.redirect(302, "/market");
    }
}

module.exports = {
    servirMarketPagina, servirMarketCategoria, servirMarketOfertas, servirMarketNuevos, servirMarketExplora, servirMarketFerreterias, servirMarketCreditoNexo, buscarMarketJson, sugerenciasMarketJson, inicioMarketJson, favoritosMarketJson, tiendasPermitidasMarket,
    carritoProductosMarketJson,
    ESTILOS_MARKET, marketHeaderHtml, marketFooterHtml, scriptMarketHeaderHtml, metaInstalableMarketHtml
};
