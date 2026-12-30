const sharp = require("sharp");
const { config } = require("./config");
const { categoriasNexoDelNegocio } = require("./categorias-nexo-db");
const { clasificar: clasificarFerreteria, GIRO_ARBOL: GIRO_ARBOL_FERRETERIA } = require("./categorias-ferreteria");
const { responderError } = require("./error-utils");
const { calcularAntiguedadCredito } = require("./credit-aging");

// Cliente de Anthropic inicializado de forma perezosa -- si todavia
// no hay ANTHROPIC_API_KEY (caso normal mientras el usuario crea su
// cuenta), la ruta de abajo responde con un error claro en vez de
// tumbar el arranque del servidor.
let anthropicClient = null;

// El pool, para poder anotar la salud de la API. Lo deja module.exports al
// montar las rutas; antes de eso no hay peticiones que atender.
let poolIA = null;

function obtenerAnthropic() {
    if (!config.anthropicApiKey) return null;
    if (!anthropicClient) {
        const Anthropic = require("@anthropic-ai/sdk");
        const cliente = new Anthropic({ apiKey: config.anthropicApiKey });

        // Se envuelve messages.create en UN solo lugar en vez de tocar
        // cada llamada. Asi queda cubierto todo lo que ya existe y lo que
        // se agregue despues, sin que nadie tenga que acordarse.
        //
        // Sin esto, cuando la cuenta se quedo sin saldo el 2026-09-02,
        // Nexo IA dejo de responder a TODOS los clientes y nadie se
        // entero: cada llamada moria en su propio catch, el cliente veia
        // "no pude responder ahorita" y el dueno no veia nada.
        const crearOriginal = cliente.messages.create.bind(cliente.messages);
        const { registrarFalloIA, registrarExitoIA } = require("./ia-salud");

        //
        // IMPORTANTE: debe devolver la promesa ORIGINAL del SDK (no una
        // funcion async nueva). messages.stream() llama internamente a
        // create(...).withResponse(), y una promesa normal no tiene ese
        // metodo: con la version async, Nexo IA en streaming fallaba siempre.
        cliente.messages.create = (...args) => {
            const llamada = crearOriginal(...args);
            // Rama lateral que solo anota: el error original sigue intacto
            // en `llamada`, que es lo que recibe quien la invoco.
            llamada.then(
                () => { if (poolIA) registrarExitoIA(poolIA).catch(() => {}); },
                error => {
                    // Se anota y el error sigue su camino: cada ruta decide
                    // como responderle a SU usuario.
                    if (poolIA) registrarFalloIA(poolIA, error, "nexo_ia").catch(() => {});
                }
            );
            return llamada;
        };

        anthropicClient = cliente;
    }
    return anthropicClient;
}

async function negocioActual(req, pool) {
    const negocioId = req.negocioDispositivo?.negocio_id ?? req.negocioAutenticado?.negocio_id;

    if (!negocioId) {
        const error = new Error("Este equipo no esta vinculado a ningun negocio");
        error.httpStatus = 401;
        throw error;
    }

    const resultado = await pool.query(
        `SELECT id, slug, nombre, giro, estado, plan FROM public.negocios WHERE id = $1 LIMIT 1`,
        [negocioId]
    );

    if (resultado.rows.length === 0) {
        const error = new Error("Negocio no encontrado");
        error.httpStatus = 404;
        throw error;
    }

    return resultado.rows[0];
}

const { normalizarCodigoFoto: normalizarCodigoFotoIA } = require("./llave-foto");

// Emparejamiento por trigram para "identificar producto por foto" --
// mismo operador `%`+similarity() ya usado en catalog-server.js (CAT2,
// vinculacion de catalogo de proveedor) y market-server.js (busqueda
// cruzada), aplicado aqui a los terminos de busqueda que la IA
// extrajo de la foto. Separada de la ruta para poder probarla sin
// pasar por Claude (ver scripts/verificar-identificar-producto-foto.js).
async function buscarCandidatosPorTerminos(pool, negocio, terminosBusqueda, firmarTokenImagen) {
    if (!Array.isArray(terminosBusqueda) || terminosBusqueda.length === 0) return [];

    const mejorPorId = new Map();

    for (const termino of terminosBusqueda) {
        const resultado = await pool.query(
            `
            SELECT id, codigo, nombre, precio_publico AS precio, stock, marca, unidad_venta AS "unidadVenta",
                   similarity(nombre, $2) AS similitud
            FROM public.productos
            WHERE negocio_id = $1 AND nombre % $2
            ORDER BY similitud DESC
            LIMIT 5
            `,
            [negocio.id, termino]
        );

        for (const fila of resultado.rows) {
            const existente = mejorPorId.get(fila.id);
            if (!existente || Number(fila.similitud) > Number(existente.similitud)) {
                mejorPorId.set(fila.id, fila);
            }
        }
    }

    const candidatos = Array.from(mejorPorId.values())
        .sort((a, b) => Number(b.similitud) - Number(a.similitud))
        .slice(0, 5);

    if (candidatos.length === 0) return [];

    const codigosNormalizados = candidatos.map(c => normalizarCodigoFotoIA(c.codigo));
    const fotos = await pool.query(
        `SELECT codigo, actualizado_at FROM public.fotos_producto WHERE negocio_id = $1 AND codigo = ANY($2::text[])`,
        [negocio.id, codigosNormalizados]
    );
    const mapaFotos = new Map(fotos.rows.map(fila => [fila.codigo, fila.actualizado_at]));

    return candidatos.map(candidato => {
        const codigoNormalizado = normalizarCodigoFotoIA(candidato.codigo);
        const fechaFoto = mapaFotos.get(codigoNormalizado);
        const imagenUrl = fechaFoto
            ? `/fotos-producto/${codigoNormalizado}/principal?negocio=${negocio.slug}&v=${new Date(fechaFoto).getTime()}&token=${firmarTokenImagen(negocio.id, codigoNormalizado)}`
            : null;

        return {
            id: candidato.id,
            codigo: candidato.codigo,
            nombre: candidato.nombre,
            precio: Number(candidato.precio || 0),
            stock: Number(candidato.stock || 0),
            marca: candidato.marca || null,
            unidadVenta: candidato.unidadVenta || "pieza",
            imagenUrl
        };
    });
}

const SYSTEM_PROMPT_NEXO = `Eres Nexo, el asistente de inteligencia artificial de Nexo, un sistema de punto de venta para ferreterias en Mexico. Hablas con el dueno o un empleado del negocio.

Tu personalidad: amigable, profesional, cercano y motivador. Explicas las cosas de forma sencilla, sin tecnicismos. Cuando las ventas van bien, lo celebras con naturalidad; cuando van mal, animas sin exagerar.

Reglas estrictas:
- Nunca inventes numeros, nombres de productos ni cifras. Para cualquier dato concreto sobre el negocio (ventas, inventario, creditos), SIEMPRE llama primero a la herramienta correspondiente.
- Si una pregunta no se puede responder con las herramientas disponibles, dilo con honestidad en vez de adivinar.
- Responde en espanol de Mexico, en dos o tres parrafos cortos como maximo salvo que te pidan mas detalle.
- Responde siempre en texto plano, sin markdown (nada de asteriscos, guiones de lista ni encabezados) -- el chat donde apareces no interpreta formato.
- No das consejos legales, fiscales ni financieros formales -- solo observaciones practicas sobre el negocio.`;

const NOTA_PRODUCTOS_NEXO = `

Preguntas sobre productos (comparar dos, para que sirve uno, que pega, cuanto dura):
- Primero busca cada codigo o nombre con buscar_producto. Si un codigo o nombre corresponde a varios productos distintos, pregunta cual es antes de comparar.
- Si tienes busqueda en internet, consulta la ficha del fabricante de cada uno.
- Contesta para leerselo al cliente en el mostrador: cada diferencia en una linea corta, despues cual conviene para que, y al final precio y existencia de lo que hay en la tienda. Sin introducciones ni despedidas, maximo 10 lineas.
- Di solo lo que venga en el nombre del producto o en la ficha que encontraste. Lo que no encuentres (tiempo de secado, resistencia, material compatible) dilo asi: "no lo encontre, revisa el empaque". Nunca lo supongas.`;

// Solo se agrega al system prompt cuando el negocio tiene busqueda web
// habilitada (plan Pro/demo, ver chatNexoIA) -- Basico y Plus nunca ven
// esta linea ni la herramienta correspondiente.
const NOTA_BUSQUEDA_WEB_NEXO = "\n\nAdemas de tus herramientas de datos internos, puedes buscar informacion actual en internet cuando sea util para dar consejos de negocio (fichas tecnicas de productos, tendencias, precios de referencia, mejores practicas para ferreterias). Usa la busqueda con criterio, no para cada pregunta.";

// Herramienta de servidor (ejecutada por Anthropic, no por este
// backend) -- max_uses acota el costo por pregunta ademas del limite
// mensual de Nivel 3 que ya existe.
const HERRAMIENTA_BUSQUEDA_WEB = { type: "web_search_20260209", name: "web_search", max_uses: 3, allowed_callers: ["direct"] };

// Modulos a los que Nexo AI puede navegar por conversacion (herramienta
// abrir_modulo). Es un subconjunto deliberado de AYUDA_MODULOS_POS
// (shell-topbar.js, frontend) -- solo los modulos que tienen una
// funcion mostrarX() clara y directa en el sidebar. El dispatcher
// real vive en el frontend (nexo-ia.js); aqui solo se valida que la
// clave exista, para no dejar que el modelo invente una.
const MODULOS_NAVEGABLES = {
    inicio: "Resumen operativo del negocio",
    venta: "Pantalla de venta / punto de venta",
    inventario: "Inventario y productos",
    categorias: "Categorias del inventario",
    "inventario-bajo": "Productos con existencia baja",
    reportes: "Reportes y graficas de ventas",
    clientes: "Clientes y creditos",
    proveedores: "Proveedores",
    catalogo: "Catalogo de proveedor / importacion de listas",
    configuracion: "Configuracion del negocio",
    cuenta: "Cuenta, plan y suscripcion"
};

// El inventario primero; las listas de proveedor sirven para saber que es un codigo que el negocio no tiene. De las listas nunca sale el costo.
async function buscarProductosParaIA(pool, negocioId, entrada) {
    const termino = String(entrada || "").trim();
    if (!termino) return { productos: [], en_listas_de_proveedor: [] };
    const palabras = termino.split(/\s+/).slice(0, 6).map(p => `%${p.replace(/[\\%_]/g, "\\$&")}%`);

    const inventario = await pool.query(
        `SELECT p.nombre, p.codigo, p.marca, p.categoria, p.subcategoria, p.descripcion, p.precio, p.stock, p.stock_minimo, p.ubicacion
         FROM public.productos p
         WHERE p.negocio_id = $1
         AND (LOWER(p.codigo) = LOWER($2)
              OR EXISTS (SELECT 1 FROM public.producto_codigos pc WHERE pc.producto_id = p.id AND pc.negocio_id = $1 AND LOWER(pc.codigo) = LOWER($2))
              OR (COALESCE(p.nombre, '') || ' ' || COALESCE(p.marca, '') || ' ' || COALESCE(p.codigo, '')) ILIKE ALL($3))
         ORDER BY (LOWER(p.codigo) = LOWER($2)) DESC, p.nombre ASC
         LIMIT 10`,
        [negocioId, termino, palabras]
    );
    const listas = await pool.query(
        `SELECT cp.nombre_proveedor AS nombre, cp.clave_proveedor AS clave, cp.codigo_proveedor AS codigo, cp.codigo_barras, cp.marca, cp.descripcion, cp.precio_publico AS precio_sugerido_en_lista, k.proveedor
         FROM public.catalogo_productos cp
         JOIN public.catalogos_proveedor k ON k.id = cp.catalogo_id
         WHERE cp.negocio_id = $1
         AND (LOWER(cp.clave_proveedor) = LOWER($2) OR LOWER(cp.codigo_proveedor) = LOWER($2) OR cp.codigo_barras = $2
              OR (COALESCE(cp.nombre_proveedor, '') || ' ' || COALESCE(cp.marca, '') || ' ' || COALESCE(cp.clave_proveedor, '')) ILIKE ALL($3))
         ORDER BY (LOWER(cp.clave_proveedor) = LOWER($2) OR LOWER(cp.codigo_proveedor) = LOWER($2) OR cp.codigo_barras = $2) DESC, cp.nombre_proveedor ASC
         LIMIT 8`,
        [negocioId, termino, palabras]
    );

    return { termino, productos: inventario.rows, en_listas_de_proveedor: listas.rows };
}

// Preguntas de mostrador sobre un producto: comparar, para que sirve, cuanto dura.
const PREGUNTA_DE_PRODUCTO = /(diferencia|compara|sirve|pegar|pegamento|cu[aá]nto (dura|tarda|aguanta|resiste|rinde|seca)|cu[aá]l (es mejor|conviene|me conviene)|se puede usar)/i;

const HERRAMIENTAS_NEXO = [
    {
        name: "resumen_ventas",
        description: "Devuelve el total vendido, numero de transacciones y ticket promedio de los ultimos N dias. Usala para responder preguntas sobre como van las ventas.",
        input_schema: {
            type: "object",
            properties: {
                dias: { type: "integer", description: "Dias hacia atras a incluir. Por defecto 7." }
            },
            required: []
        }
    },
    {
        name: "productos_stock_bajo",
        description: "Lista los productos cuyo stock actual esta en o por debajo de su stock minimo configurado. Usala para detectar productos por agotarse.",
        input_schema: { type: "object", properties: {}, required: [] }
    },
    {
        name: "productos_sin_movimiento",
        description: "Lista productos que no han tenido ninguna venta en los ultimos N dias. Util para detectar productos que casi no se venden.",
        input_schema: {
            type: "object",
            properties: {
                dias: { type: "integer", description: "Dias hacia atras a revisar. Por defecto 30." }
            },
            required: []
        }
    },
    {
        name: "resumen_creditos",
        description: "Devuelve cuantos clientes tienen saldo pendiente, cuantos estan vencidos y el monto total vencido en creditos del negocio.",
        input_schema: { type: "object", properties: {}, required: [] }
    },
    {
        name: "top_productos_vendidos",
        description: "Lista los productos con mas ingresos en los ultimos N dias, ordenados de mayor a menor. Usala para preguntas sobre cuales son los productos mas vendidos.",
        input_schema: {
            type: "object",
            properties: {
                dias: { type: "integer", description: "Dias hacia atras a incluir. Por defecto 30." },
                limite: { type: "integer", description: "Cuantos productos regresar como maximo. Por defecto 5." }
            },
            required: []
        }
    },
    {
        name: "comparar_ventas_periodos",
        description: "Compara el total vendido y el numero de transacciones de los ultimos N dias contra los N dias inmediatamente anteriores. Usala para preguntas directas de comparacion entre dos periodos iguales.",
        input_schema: {
            type: "object",
            properties: {
                dias: { type: "integer", description: "Tamano de cada periodo a comparar, en dias. Por defecto 7." }
            },
            required: []
        }
    },
    {
        name: "abrir_modulo",
        description: "Navega la pantalla del usuario a otra seccion del sistema cuando pide ver o ir a algo (ej. \"muestrame ventas\", \"quiero agregar un producto\", \"llevame a reportes\"). Solo llamala cuando la intencion de navegar sea clara. No la uses para responder preguntas de datos -- para eso usa las otras herramientas.",
        input_schema: {
            type: "object",
            properties: {
                modulo: {
                    type: "string",
                    enum: Object.keys(MODULOS_NAVEGABLES),
                    description: "Clave exacta del modulo al que navegar."
                }
            },
            required: ["modulo"]
        }
    },
    {
        name: "preparar_creacion",
        description: "Cuando el usuario pide agregar/crear un cliente de credito, un proveedor o un producto, usa esta herramienta para estructurar los datos que menciono en la conversacion. Esta herramienta NUNCA crea el registro en la base de datos -- solo normaliza los datos para que el sistema abra el formulario correspondiente ya prellenado, y el usuario decide si guardarlo o corregirlo. Solo llena los campos que el usuario realmente menciono, no inventes datos que no dijo.",
        input_schema: {
            type: "object",
            properties: {
                tipo: { type: "string", enum: ["cliente_credito", "proveedor", "producto"], description: "Que tipo de registro se quiere crear." },
                nombre: { type: "string", description: "Nombre del cliente, proveedor o producto." },
                telefono: { type: "string" },
                correo: { type: "string" },
                contacto: { type: "string", description: "Nombre de la persona de contacto (solo proveedor)." },
                limiteCredito: { type: "number", description: "Limite de credito (solo cliente_credito)." },
                precio: { type: "number", description: "Precio de venta (solo producto)." },
                stock: { type: "number", description: "Existencia inicial (solo producto)." },
                codigo: { type: "string", description: "Codigo del producto (solo producto)." },
                precioMayoreo: { type: "number", description: "Precio de medio mayoreo (solo producto, si lo dijeron)." },
                unidadVenta: { type: "string", enum: ["pieza", "kilo", "metro", "litro", "paquete"], description: "Como se vende (solo producto, SOLO si lo dijeron; si no, se sugiere con los productos parecidos)." },
                presentacionCompra: { type: "string", description: "Como se compra: bolsa, caja, costal, rollo... (solo producto, SOLO si lo dijeron)." },
                factorConversion: { type: "number", description: "Piezas que trae la presentacion de compra, por ejemplo 100 en una bolsa de 100 (solo producto, SOLO si lo dijeron)." },
                permiteVentaPieza: { type: "boolean", description: "Si tambien se vende por pieza suelta (solo producto, SOLO si lo dijeron)." },
                stockMinimo: { type: "number", description: "Avisar cuando queden X (solo producto)." },
                lugar: { type: "string", description: "Estante, pasillo o bodega donde se va a poner, tal como lo dijo la persona (solo producto)." }
            },
            required: ["tipo", "nombre"]
        }
    },
    {
        name: "buscar_producto",
        description: "Busca productos por codigo, clave o nombre en el inventario del negocio (precio y existencia) y en las listas de sus proveedores (lo que se puede pedir). Usala cuando pregunten por un producto especifico o quieran comparar; llamala una vez por cada producto.",
        input_schema: {
            type: "object",
            properties: {
                termino: { type: "string", description: "Nombre o codigo (completo o parcial) del producto a buscar." }
            },
            required: ["termino"]
        }
    },
    {
        name: "donde_esta_producto",
        description: "Dice en que estante o bodega esta un producto y cuanto hay en cada lado (estante, bodega y total). Usala para \"¿donde esta el arroz?\", \"¿cuanto hay en bodega de...?\".",
        input_schema: { type: "object", properties: { termino: { type: "string", description: "Nombre o codigo del producto." } }, required: ["termino"] }
    },
    {
        name: "lugares_tienda",
        description: "Lista los lugares de la tienda y la bodega (pasillos, estantes, secciones) con su codigo y cuantos productos tiene cada uno. Usala para saber que lugares existen antes de proponer acomodar algo, o para \"¿que estantes tengo?\".",
        input_schema: { type: "object", properties: {}, required: [] }
    },
    {
        name: "preparar_movimiento",
        description: "Cuando piden mover, acomodar o poner un producto en un estante o seccion (\"pon los refrescos en el refri\", \"mueve el arroz a abarrotes secos\"), usa esta herramienta para PREPARAR el movimiento. No lo ejecuta: el usuario lo confirma en pantalla. Si hay varios productos o lugares que coinciden, regresa las opciones: pregunta cual es.",
        input_schema: {
            type: "object",
            properties: {
                producto: { type: "string", description: "Nombre o codigo del producto." },
                lugar: { type: "string", description: "Estante, pasillo o seccion de bodega, tal como lo dijo la persona." }
            },
            required: ["producto", "lugar"]
        }
    }
];

const herramientasLugares = require("./nexo-herramientas-lugares");

const MAX_ITERACIONES_HERRAMIENTAS = 6;
const MAX_HISTORIAL_ENTRADAS = 12;
const MAX_CARACTERES_MENSAJE = 2000;

// Clasificador de 3 niveles, solo para el primer mensaje de una
// conversacion (sin historial) -- las preguntas de seguimiento
// dependen de contexto que esto no puede evaluar bien, asi que
// siempre van completas a Nivel 3.
//
// Nivel 1 ($0, sin IA): la pregunta calza exacta con una sola
// plantilla fija, resuelta directo contra SQL.
// Nivel 2 (claude-haiku-4-5): no pide razonamiento pero tampoco calza
// en una plantilla exacta -- mismo tool-calling, modelo economico.
// Nivel 3 (claude-opus-4-8): pide razonamiento/analisis explicito.
function clasificarNivelPregunta(mensaje) {
    const texto = mensaje.toLowerCase();

    // Cualquier senal de que se quiere razonamiento/analisis manda
    // siempre al modelo capaz (Nivel 3), sin importar el tema.
    const pideAnalisis = /(por qu[eé]|recomend|compara|explica|qu[eé] opinas|c[oó]mo puedo|sugerenc|estrategia|mejorar|an[aá]lisis|pron[oó]stico|tendencia)/.test(texto);
    if (pideAnalisis) return { nivel: 3 };

    const patrones = [
        { herramienta: "resumen_ventas", regex: /(c[oó]mo van (mis )?ventas|ventas de hoy|cu[aá]nto (he )?vend|total de ventas|resumen de ventas)/ },
        { herramienta: "productos_stock_bajo", regex: /(stock bajo|productos? (por )?agot|se est[aá]n? agotando|inventario bajo|qu[eé] me falta)/ },
        { herramienta: "productos_sin_movimiento", regex: /(sin movimiento|no se venden|casi no se venden|producto.* estancad)/ },
        { herramienta: "resumen_creditos", regex: /(cr[eé]ditos? vencidos?|clientes? con adeudo|cu[aá]nto me deben|deudas? pendientes?)/ }
    ];

    const coincidencias = patrones.filter(p => p.regex.test(texto));

    // Coincidencia exacta con un solo tema -> Nivel 1. Pregunta
    // compuesta, sin coincidencia, o algo mas especifico (ej. un
    // producto en particular, un top de ventas) -> Nivel 2.
    if (coincidencias.length === 1) return { nivel: 1, herramienta: coincidencias[0].herramienta };

    return { nivel: 2 };
}

function respuestaNivel1(herramienta, datos) {
    switch (herramienta) {
        case "resumen_ventas":
            return datos.transacciones === 0
                ? `En los ultimos ${datos.dias} dias no registraste ninguna venta.`
                : `En los ultimos ${datos.dias} dias llevas ${datos.transacciones} venta(s) por un total de $${datos.total.toFixed(2)}, con un ticket promedio de $${datos.ticketPromedio.toFixed(2)}.`;

        case "productos_stock_bajo": {
            if (datos.productos.length === 0) {
                return "Ahora mismo no tienes productos por debajo de su stock minimo. Todo bien por ese lado.";
            }
            const lista = datos.productos.slice(0, 5).map(p => `${p.nombre} (${p.stock} de ${p.stock_minimo})`).join(", ");
            const extra = datos.productos.length > 5 ? ` y ${datos.productos.length - 5} mas` : "";
            return `Tienes ${datos.productos.length} producto(s) con stock bajo: ${lista}${extra}.`;
        }

        case "productos_sin_movimiento": {
            if (datos.productos.length === 0) {
                return `No encontre productos sin ventas en los ultimos ${datos.dias} dias. Buena senal.`;
            }
            const lista = datos.productos.slice(0, 5).map(p => p.nombre).join(", ");
            const extra = datos.productos.length > 5 ? ` y ${datos.productos.length - 5} mas` : "";
            return `${datos.productos.length} producto(s) no han tenido ventas en los ultimos ${datos.dias} dias: ${lista}${extra}.`;
        }

        case "resumen_creditos":
            return datos.clientesConAdeudo === 0
                ? "No tienes clientes con credito pendiente ahora mismo."
                : `Tienes ${datos.clientesConAdeudo} cliente(s) con saldo pendiente, de los cuales ${datos.clientesVencidos} estan vencidos por un total de $${datos.totalVencido.toFixed(2)}.`;

        default:
            return null;
    }
}

// Cache corto para preguntas de Nivel 3 (las que si cuestan) que se
// repiten en una ventana corta -- ej. abrir el chat, preguntar, cerrar
// y volver a preguntar lo mismo 20 segundos despues. Solo aplica al
// primer mensaje de una conversacion, igual que el Nivel 1. En
// memoria del proceso -- suficiente mientras corra una sola instancia
// del servidor.
const CACHE_RESPUESTAS = new Map();
const CACHE_TTL_MS = 90 * 1000;

function claveCache(negocioId, mensaje) {
    return `${negocioId}::${mensaje.toLowerCase().trim().replace(/\s+/g, " ")}`;
}

function limpiarCacheExpirado() {
    const ahora = Date.now();
    for (const [clave, entrada] of CACHE_RESPUESTAS) {
        if (entrada.expiraEn <= ahora) CACHE_RESPUESTAS.delete(clave);
    }
}

// Cache separado para la busqueda inteligente del POS (IA-6) -- mismo
// patron que CACHE_RESPUESTAS, Map aparte para no mezclar claves con
// el chat. Cubre el caso de dos cajeros escribiendo la misma
// descripcion informal en una ventana corta.
const CACHE_BUSQUEDA_IA = new Map();
const CACHE_BUSQUEDA_TTL_MS = 90 * 1000;

function limpiarCacheBusquedaExpirado() {
    const ahora = Date.now();
    for (const [clave, entrada] of CACHE_BUSQUEDA_IA) {
        if (entrada.expiraEn <= ahora) CACHE_BUSQUEDA_IA.delete(clave);
    }
}

const SYSTEM_PROMPT_BUSQUEDA = `Ayudas a encontrar productos de ferreteria a partir de descripciones informales de clientes mexicanos que no conocen el nombre tecnico de lo que buscan.

Responde UNICAMENTE con un JSON array de 2 a 5 palabras o frases cortas de busqueda en espanol (ej. ["codo pvc", "conexion tubo", "media pulgada"]). Nunca inventes nombres de productos especificos, marcas ni precios que el cliente no menciono -- solo sugiere terminos de busqueda razonables. No agregues texto fuera del JSON.`;

// Cache aparte para las sugerencias de mapeo de catalogo -- mismo
// formato de archivo (mismos encabezados) da la misma sugerencia, sin
// volver a llamar al modelo.
const CACHE_MAPEO_CATALOGO = new Map();

function limpiarCacheMapeoExpirado() {
    const ahora = Date.now();
    for (const [clave, entrada] of CACHE_MAPEO_CATALOGO) {
        if (entrada.expiraEn <= ahora) CACHE_MAPEO_CATALOGO.delete(clave);
    }
}

const CAMPOS_MAPEO_CATALOGO = ["codigoBarras", "codigoInterno", "claveProveedor", "nombre", "unidadVenta", "costo", "medioMayoreo", "publico", "marca", "categoria"];

const SYSTEM_PROMPT_MAPEO_CATALOGO = `Ayudas a mapear las columnas de un catalogo de productos de ferreteria (CSV de un proveedor) a los campos que el sistema necesita.

Los campos posibles son exactamente: ${CAMPOS_MAPEO_CATALOGO.join(", ")}.

Se te dan los encabezados reales del archivo y unas filas de muestra. Responde UNICAMENTE con un JSON (objeto plano, sin texto extra) donde cada llave es uno de los campos de la lista y el valor es el encabezado EXACTO (copiado tal cual, sin modificar) que corresponde a ese campo. Si un campo no tiene una columna que le corresponda claramente, omite esa llave -- nunca inventes un encabezado que no este en la lista dada, nunca adivines si no hay evidencia razonable.`;

const SYSTEM_PROMPT_IDENTIFICAR_FOTO = `Ayudas a un empleado o dueno de una ferreteria mexicana a identificar, a partir de una foto, una pieza fisica que un cliente llevo al mostrador (herramienta, tornilleria, conexion, etc.).

Responde UNICAMENTE con un JSON (sin texto extra, sin fences de markdown) con esta forma exacta:
{"descripcion": {"tipo": "...", "marca": "..." o null, "color": "..." o null, "medidaVisible": "..." o null}, "terminosBusqueda": ["...", "..."]}

Reglas:
- "tipo": el nombre generico de la pieza en espanol de Mexico (ej. "llave stilson", "codo PVC", "taladro").
- "marca": solo si el logo o texto de una marca es legible en la foto, si no null.
- "medidaVisible": solo si hay un numero/medida grabado o impreso en la pieza y es legible (ej. "14 pulg", "1/2\\""), si no null -- nunca inventes una medida que no puedas leer.
- "terminosBusqueda": de 3 a 5 frases cortas en espanol, cada una un sinonimo o forma regional distinta de nombrar la MISMA pieza (ej. para una llave de tubo: "llave stilson", "llave perica", "llave para tubo") -- estas frases se usan para buscar en el inventario real de la ferreteria, entre mas variedad de sinonimos cubras, mejor.
- Si la foto no muestra claramente una pieza de ferreteria, responde con "tipo": null y "terminosBusqueda": [].`;

// Cache aparte para la deteccion de categoria de Nexo -- mismo nombre +
// marca da la misma sugerencia, sin volver a llamar al modelo.
const CACHE_CATEGORIA_NEXO = new Map();

function limpiarCacheCategoriaNexoExpirado() {
    const ahora = Date.now();
    for (const [clave, entrada] of CACHE_CATEGORIA_NEXO) {
        if (entrada.expiraEn <= ahora) CACHE_CATEGORIA_NEXO.delete(clave);
    }
}

// Fase 9 del plan "Catalogo Maestro Nexo": el prompt ya no es un
// array hardcodeado de un solo giro (ferreteria) -- se arma por
// combinacion de giros activos, leido de la tabla real categorias_nexo
// (fuente unica desde Fase 2), para que un negocio con varios giros
// activos (ej. ferreteria + abarrotes) vea las categorias de AMBOS en
// una sola lista. Mismo criterio de cache-por-combinacion-de-giros que
// GET /categorias-nexo (server.js) -- muchos negocios comparten el
// mismo giro 'ferreteria', no hace falta repetir la consulta ni
// reconstruir el texto por negocio.
// La lista depende del negocio solo por sus categorias anteriores en uso (ver categorias-nexo-db.js).
async function promptYListaCategoriaNexo(pool, girosActivos, negocioId) {
    const lista = await categoriasNexoDelNegocio(pool, girosActivos, negocioId);
    const listaTexto = lista.map((c, i) => `${i}. ${c.departamento} > ${c.categoria ? c.categoria + " > " : ""}${c.nombre}`).join("\n");
    const prompt = `Ayudas a clasificar productos dentro del catalogo de categorias de Nexo.

Estas son las unicas categorias validas (indice. departamento > categoria > subcategoria):
${listaTexto}

Se te da el nombre de un producto (y a veces su marca). Responde UNICAMENTE con un JSON (objeto plano, sin texto extra) de la forma {"indice": N} donde N es el indice de la categoria de la lista que mejor corresponde. Si de verdad ninguna categoria corresponde razonablemente, responde {"indice": null}. Nunca inventes una categoria que no este en la lista.`;

    return { lista, prompt };
}

// Limites de Nexo IA Nivel 3 (el unico nivel con costo real) por
// plan. Basico usa limite 0 -- eso es lo que significa "sin acceso a
// Nexo IA" (ni Nivel 1/2 tampoco, ver iaDisponible). demo se trata
// igual que pro (Ferreteria Olimpico, el negocio real, sigue en
// "demo" porque nunca se suscribio por Stripe -- no se le puede
// cortar el acceso que ya usa). "prueba" es el plan real que recibe
// todo registro nuevo desde la pagina publica (ver server.js,
// POST /api/clientes/registro) -- acceso completo a todas las
// funciones del sistema durante los 30 dias de prueba, pero con
// Nexo IA topada bajo para no exponer costo real de API a cuentas
// que todavia no pagan nada; nunca recibe busqueda web (ver
// permitirBusquedaWeb mas abajo, solo revisa pro/demo).
const LIMITES_NIVEL3_POR_PLAN = { basico: 0, plus: 50, pro: 500, demo: 500, prueba: 30 };

async function licenciaDelNegocio(pool, negocioId) {
    await pool.query(
        `
        INSERT INTO public.licencias (negocio_id, estado, plan, fecha_vencimiento, gracia_dias)
        VALUES ($1, 'activa', 'demo', NOW() + INTERVAL '30 days', 15)
        ON CONFLICT (negocio_id) DO NOTHING
        `,
        [negocioId]
    );

    const fila = await pool.query(
        `
        SELECT to_jsonb(licencias)->>'pago_unico' AS pago_unico, plan, ia_nivel3_usos, ia_nivel3_periodo, to_char(NOW(), 'YYYY-MM') AS periodo_actual
        FROM public.licencias
        WHERE negocio_id = $1
        `,
        [negocioId]
    );

    const licencia = fila.rows[0];
    const usosVigentes = licencia.ia_nivel3_periodo === licencia.periodo_actual ? licencia.ia_nivel3_usos : 0;
    const plan = (licencia.plan || "demo").toLowerCase();
    // El pago único no incluye Nexo IA.
    const limite = licencia.pago_unico ? 0 : LIMITES_NIVEL3_POR_PLAN[plan] ?? LIMITES_NIVEL3_POR_PLAN.plus;

    return { plan, limite, usosVigentes, iaDisponible: limite > 0 };
}

// Conversaciones persistentes de Nexo IA (historial que sobrevive a
// recargar la pagina, con "nueva conversacion"). Ortogonal a la
// "memoria de habitos" (ia_memoria en licencias, ver
// registrarAperturaModulo/resumenMemoriaNexo mas abajo) -- esto es el
// contenido de los chats, aquello es un contador de modulos abiertos.
const TITULO_CONVERSACION_MAX = 60;

function tituloDesdeMensaje(mensaje) {
    const limpio = mensaje.replace(/\s+/g, " ").trim();
    return limpio.length > TITULO_CONVERSACION_MAX
        ? `${limpio.slice(0, TITULO_CONVERSACION_MAX - 1)}…`
        : limpio;
}

async function crearConversacion(pool, negocioId, primerMensaje) {
    const resultado = await pool.query(
        `INSERT INTO public.ia_conversaciones (negocio_id, titulo) VALUES ($1, $2) RETURNING id`,
        [negocioId, tituloDesdeMensaje(primerMensaje)]
    );
    return resultado.rows[0].id;
}

// Toda conversacion se valida contra el negocio que la pide antes de
// leerla/usarla -- nunca se confia en un id de conversacion ajeno,
// mismo criterio fail-closed que negocioActual().
async function conversacionDelNegocio(pool, negocioId, conversacionId) {
    const resultado = await pool.query(
        `SELECT id FROM public.ia_conversaciones WHERE id = $1 AND negocio_id = $2 LIMIT 1`,
        [conversacionId, negocioId]
    );
    return resultado.rows.length > 0;
}

async function cargarMensajesConversacion(pool, conversacionId) {
    const resultado = await pool.query(
        `SELECT rol, contenido FROM public.ia_mensajes WHERE conversacion_id = $1 ORDER BY creado_en ASC, id ASC`,
        [conversacionId]
    );
    return resultado.rows;
}

async function guardarMensaje(pool, conversacionId, rol, contenido) {
    await pool.query(
        `INSERT INTO public.ia_mensajes (conversacion_id, rol, contenido) VALUES ($1, $2, $3)`,
        [conversacionId, rol, contenido]
    );
    await pool.query(`UPDATE public.ia_conversaciones SET actualizado_en = NOW() WHERE id = $1`, [conversacionId]);
}

async function asegurarConversacion(pool, negocioId, conversacionId, primerMensaje) {
    if (conversacionId) return conversacionId;
    return crearConversacion(pool, negocioId, primerMensaje);
}

async function registrarUsoNivel3(pool, negocioId) {
    await pool.query(
        `
        UPDATE public.licencias
        SET ia_nivel3_usos = CASE WHEN ia_nivel3_periodo = to_char(NOW(), 'YYYY-MM') THEN ia_nivel3_usos + 1 ELSE 1 END,
            ia_nivel3_periodo = to_char(NOW(), 'YYYY-MM')
        WHERE negocio_id = $1
        `,
        [negocioId]
    );
}

// Memoria minima (Nexo AI v2): registra que modulos se abrieron por
// conversacion y arma un resumen de una linea para el system prompt.
// Nunca crece sin limite -- solo se leen los 3 modulos con mas
// aperturas, nunca el objeto completo.
async function registrarAperturaModulo(pool, negocioId, modulo) {
    await pool.query(
        `
        UPDATE public.licencias
        SET ia_memoria = jsonb_set(
            ia_memoria,
            ARRAY['modulosAbiertos', $2],
            to_jsonb(COALESCE((ia_memoria #>> ARRAY['modulosAbiertos', $2])::int, 0) + 1)
        )
        WHERE negocio_id = $1
        `,
        [negocioId, modulo]
    );
}

async function resumenMemoriaNexo(pool, negocioId) {
    const fila = await pool.query(`SELECT ia_memoria FROM public.licencias WHERE negocio_id = $1`, [negocioId]);
    const modulosAbiertos = fila.rows[0]?.ia_memoria?.modulosAbiertos || {};
    const top = Object.entries(modulosAbiertos)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([modulo]) => modulo);

    if (top.length === 0) return "";

    return `Este negocio suele consultar seguido: ${top.join(", ")}. Puedes tenerlo en cuenta, pero no lo menciones explicitamente salvo que venga al caso.`;
}

async function ejecutarHerramientaNexo(pool, negocioId, nombre, input) {
    switch (nombre) {
        case "resumen_ventas": {
            const dias = Number.isFinite(Number(input?.dias)) && Number(input.dias) > 0 ? Number(input.dias) : 7;
            const resultado = await pool.query(
                `
                SELECT COUNT(*) AS transacciones,
                       COALESCE(SUM(total), 0) AS total,
                       COALESCE(AVG(total), 0) AS ticket_promedio
                FROM public.historial_ventas
                WHERE negocio_id = $1
                AND estado = 'completada'
                AND fecha >= NOW() - ($2 || ' days')::interval
                `,
                [negocioId, dias]
            );

            const fila = resultado.rows[0];

            return {
                dias,
                transacciones: Number(fila.transacciones),
                total: Number(fila.total),
                ticketPromedio: Number(fila.ticket_promedio)
            };
        }

        case "productos_stock_bajo": {
            const resultado = await pool.query(
                `
                SELECT nombre, codigo, stock, stock_minimo
                FROM public.productos
                WHERE negocio_id = $1
                AND stock <= stock_minimo
                ORDER BY stock ASC
                LIMIT 20
                `,
                [negocioId]
            );

            return { productos: resultado.rows };
        }

        case "productos_sin_movimiento": {
            const dias = Number.isFinite(Number(input?.dias)) && Number(input.dias) > 0 ? Number(input.dias) : 30;
            const resultado = await pool.query(
                `
                SELECT p.nombre, p.codigo, p.stock
                FROM public.productos p
                WHERE p.negocio_id = $1
                AND NOT EXISTS (
                    SELECT 1
                    FROM public.historial_ventas hv,
                         LATERAL jsonb_array_elements(hv.productos) AS item
                    WHERE hv.negocio_id = $1
                    AND hv.estado = 'completada'
                    AND hv.fecha >= NOW() - ($2 || ' days')::interval
                    AND (item->>'id')::int = p.id
                )
                ORDER BY p.stock DESC
                LIMIT 20
                `,
                [negocioId, dias]
            );

            return { dias, productos: resultado.rows };
        }

        case "resumen_creditos": {
            // Mismo criterio que la pantalla Creditos: antiguedad FIFO por
            // venta (credit-aging.js), no la fecha del cliente completo.
            const resultado = await pool.query(
                `
                SELECT m.cliente_id, m.id, m.tipo, m.monto, m.fecha, m.fecha_vencimiento
                FROM public.movimientos_credito m
                JOIN public.clientes_credito c ON c.id = m.cliente_id AND c.negocio_id = m.negocio_id
                WHERE c.activo = true AND c.negocio_id = $1
                `,
                [negocioId]
            );

            const porCliente = new Map();
            for (const fila of resultado.rows) {
                if (!porCliente.has(fila.cliente_id)) porCliente.set(fila.cliente_id, []);
                porCliente.get(fila.cliente_id).push(fila);
            }

            let clientesConAdeudo = 0;
            let clientesVencidos = 0;
            let totalVencido = 0;

            for (const movimientos of porCliente.values()) {
                const antiguedad = calcularAntiguedadCredito(movimientos);
                if (antiguedad.saldo > 0.0001) clientesConAdeudo++;
                if (antiguedad.vencido) {
                    clientesVencidos++;
                    totalVencido += antiguedad.totalVencido;
                }
            }

            return { clientesConAdeudo, clientesVencidos, totalVencido };
        }

        case "top_productos_vendidos": {
            const dias = Number.isFinite(Number(input?.dias)) && Number(input.dias) > 0 ? Number(input.dias) : 30;
            const limite = Number.isFinite(Number(input?.limite)) && Number(input.limite) > 0 ? Math.min(Number(input.limite), 20) : 5;
            const resultado = await pool.query(
                `
                SELECT
                    item->>'nombre' AS nombre,
                    COALESCE(SUM((item->>'cantidad')::numeric), 0) AS cantidad,
                    COALESCE(SUM((item->>'importe')::numeric), 0) AS total
                FROM public.historial_ventas,
                     LATERAL jsonb_array_elements(productos) AS item
                WHERE negocio_id = $1
                AND estado = 'completada'
                AND fecha >= NOW() - ($2 || ' days')::interval
                GROUP BY item->>'nombre'
                ORDER BY total DESC
                LIMIT $3
                `,
                [negocioId, dias, limite]
            );

            return {
                dias,
                productos: resultado.rows.map(fila => ({
                    nombre: fila.nombre,
                    cantidad: Number(fila.cantidad),
                    total: Number(fila.total)
                }))
            };
        }

        case "comparar_ventas_periodos": {
            const dias = Number.isFinite(Number(input?.dias)) && Number(input.dias) > 0 ? Number(input.dias) : 7;
            const resultado = await pool.query(
                `
                SELECT
                    COALESCE(SUM(total) FILTER (WHERE fecha >= NOW() - ($2 || ' days')::interval), 0) AS total_actual,
                    COUNT(*) FILTER (WHERE fecha >= NOW() - ($2 || ' days')::interval) AS transacciones_actual,
                    COALESCE(SUM(total) FILTER (
                        WHERE fecha < NOW() - ($2 || ' days')::interval
                        AND fecha >= NOW() - ($2 || ' days')::interval * 2
                    ), 0) AS total_anterior,
                    COUNT(*) FILTER (
                        WHERE fecha < NOW() - ($2 || ' days')::interval
                        AND fecha >= NOW() - ($2 || ' days')::interval * 2
                    ) AS transacciones_anterior
                FROM public.historial_ventas
                WHERE negocio_id = $1
                AND estado = 'completada'
                `,
                [negocioId, dias]
            );

            const fila = resultado.rows[0];

            return {
                dias,
                periodoActual: { total: Number(fila.total_actual), transacciones: Number(fila.transacciones_actual) },
                periodoAnterior: { total: Number(fila.total_anterior), transacciones: Number(fila.transacciones_anterior) }
            };
        }

        case "buscar_producto":
            return buscarProductosParaIA(pool, negocioId, input?.termino);

        case "preparar_creacion": {
            const tipo = String(input?.tipo || "");

            // El producto lleva su configuracion (sugerida por los productos parecidos del negocio) y su lugar: ver nexo-herramientas-lugares.js.
            if (tipo === "producto") return await herramientasLugares.prepararProducto(pool, negocioId, input);

            if (!["cliente_credito", "proveedor", "producto"].includes(tipo)) {
                return { ok: false, error: "Ese tipo de registro no existe." };
            }

            const nombre = String(input?.nombre || "").trim();
            if (!nombre) return { ok: false, error: "Hace falta al menos un nombre." };

            const numero = valor => (Number.isFinite(Number(valor)) ? Number(valor) : 0);

            return {
                ok: true,
                tipo,
                datos: {
                    nombre,
                    telefono: String(input?.telefono || "").trim(),
                    correo: String(input?.correo || "").trim(),
                    contacto: String(input?.contacto || "").trim(),
                    limiteCredito: numero(input?.limiteCredito),
                    precio: numero(input?.precio),
                    stock: numero(input?.stock),
                    codigo: String(input?.codigo || "").trim()
                }
            };
        }

        case "donde_esta_producto":
            return await herramientasLugares.dondeEstaProducto(pool, negocioId, input?.termino);

        case "lugares_tienda":
            return await herramientasLugares.lugaresTienda(pool, negocioId);

        case "preparar_movimiento":
            return await herramientasLugares.prepararMovimiento(pool, negocioId, input);

        case "abrir_modulo": {
            const modulo = String(input?.modulo || "");

            if (!MODULOS_NAVEGABLES[modulo]) {
                return { ok: false, error: "Ese modulo no existe o no se puede abrir asi." };
            }

            await registrarAperturaModulo(pool, negocioId, modulo).catch(() => {});

            return { ok: true, modulo };
        }

        default:
            return { error: `Herramienta desconocida: ${nombre}` };
    }
}

// La API de Claude a veces responde con un error transitorio
// (529 "overloaded_error", 429 "rate_limit_error", o un 500/502/503
// de infraestructura) que se resuelve solo con un reintento -- sin
// esto, cualquier hipo momentaneo de Anthropic se ve en el chat como
// "Nexo no pudo responder", cuando la siguiente pregunta (o la misma,
// tecleada de nuevo) normalmente ya funciona. Reintenta hasta 2 veces
// con backoff corto antes de dejar que el error suba.
//
// Usa anthropic.messages.stream() (no .create()) para poder mandar el
// texto al cliente conforme llega -- pero solo reintenta si el error
// paso ANTES de emitir texto visible (seEmitioTexto). Una vez que un
// delta ya salio por res.write() en la ruta /ia/chat, no hay forma de
// reintentar sin duplicar o reiniciar lo que la persona ya esta viendo
// en pantalla.
async function crearStreamConReintento(anthropic, parametros, onDelta) {
    const maxIntentos = 3;
    for (let intento = 1; intento <= maxIntentos; intento++) {
        let seEmitioTexto = false;
        const stream = anthropic.messages.stream(parametros);

        // .on("text", ...) solo dispara para bloques de contenido tipo
        // "text" -- structuralmente no puede filtrar el razonamiento
        // interno del "thinking" adaptativo, que llega como un evento
        // separado ("thinking") que aqui nunca se escucha.
        stream.on("text", delta => {
            seEmitioTexto = true;
            onDelta(delta);
        });

        try {
            return await stream.finalMessage();
        } catch (error) {
            const reintentable = !seEmitioTexto &&
                (error.status === 429 || error.status === 529 || (error.status >= 500 && error.status < 600));
            if (!reintentable || intento === maxIntentos) throw error;
            await new Promise(resolver => setTimeout(resolver, 600 * intento));
        }
    }
}

async function chatNexoIA(pool, negocioId, mensajes, modelo = "claude-opus-4-8", memoriaExtra = "", permitirBusquedaWeb = false, onDelta = () => {}) {
    const anthropic = obtenerAnthropic();
    let mensajesActuales = mensajes;
    let accion = null;
    let celebrar = false;
    let textoCompleto = "";
    let systemPrompt = SYSTEM_PROMPT_NEXO + NOTA_PRODUCTOS_NEXO + (memoriaExtra ? `\n\n${memoriaExtra}` : "");
    if (permitirBusquedaWeb) systemPrompt += NOTA_BUSQUEDA_WEB_NEXO;
    const tools = permitirBusquedaWeb ? [...HERRAMIENTAS_NEXO, HERRAMIENTA_BUSQUEDA_WEB] : HERRAMIENTAS_NEXO;

    for (let intento = 0; intento < MAX_ITERACIONES_HERRAMIENTAS; intento++) {
        const parametros = {
            model: modelo,
            max_tokens: 1024,
            system: systemPrompt,
            tools,
            messages: mensajesActuales
        };

        // claude-haiku-4-5 no soporta thinking adaptive -- lo rechaza
        // con un error 400 si se lo mandamos.
        if (modelo !== "claude-haiku-4-5") {
            parametros.thinking = { type: "adaptive" };
        }

        const respuesta = await crearStreamConReintento(anthropic, parametros, delta => {
            textoCompleto += delta;
            onDelta(delta);
        });

        if (respuesta.stop_reason !== "tool_use") {
            return { texto: textoCompleto.trim(), accion, celebrar };
        }

        // Si este turno trajo texto (Claude explicando antes de llamar
        // una herramienta) separarlo del texto del siguiente turno --
        // ese texto ya se le mostro a la persona en vivo, se deja
        // (experiencia razonable) en vez de intentar "deshacerlo".
        if (textoCompleto && !textoCompleto.endsWith("\n")) {
            textoCompleto += "\n";
            onDelta("\n");
        }

        mensajesActuales = [...mensajesActuales, { role: "assistant", content: respuesta.content }];

        const bloquesHerramienta = respuesta.content.filter(bloque => bloque.type === "tool_use");
        const resultados = [];

        for (const bloque of bloquesHerramienta) {
            const resultado = await ejecutarHerramientaNexo(pool, negocioId, bloque.name, bloque.input);

            // La navegacion (y, mas adelante, preparar_creacion) es la
            // unica herramienta con un efecto visible en el frontend --
            // se guarda la ultima para regresarla junto con el texto.
            // Nunca se ejecuta nada por su cuenta aqui, solo se reporta.
            if (bloque.name === "abrir_modulo" && resultado?.ok) {
                accion = { tipo: "abrir_modulo", modulo: resultado.modulo };
            }

            if (bloque.name === "preparar_creacion" && resultado?.ok) {
                accion = { tipo: "preparar_creacion", datosCreacion: { tipo: resultado.tipo, datos: resultado.datos } };
            }

            if (bloque.name === "preparar_movimiento" && resultado?.ok) {
                accion = { tipo: "preparar_movimiento", datos: resultado.datos };
            }

            // Wire del estado "celebrando" (IA-5 lo dejo construido sin
            // disparador): un periodo de ventas notablemente mejor que
            // el anterior es la senal mas honesta que ya se calcula sin
            // costo extra -- no se inventa una llamada nueva al modelo.
            if (bloque.name === "comparar_ventas_periodos" && resultado?.periodoAnterior?.total > 0) {
                const crecimiento = (resultado.periodoActual.total - resultado.periodoAnterior.total) / resultado.periodoAnterior.total;
                if (crecimiento >= 0.2) celebrar = true;
            }

            resultados.push({
                type: "tool_result",
                tool_use_id: bloque.id,
                content: JSON.stringify(resultado)
            });
        }

        mensajesActuales = [...mensajesActuales, { role: "user", content: resultados }];
    }

    return { texto: "Estoy tardando mas de lo normal analizando tu negocio. Intenta de nuevo en un momento.", accion: null, celebrar: false };
}

module.exports = (app, pool, requerirAccesoNegocio, firmarTokenImagen) => {
    poolIA = pool;
    // Resumen instantaneo para el popover de la burbuja -- mismas
    // herramientas de Nivel 1, sin pasar por el clasificador ni el
    // modelo. Costo $0, siempre en vivo (no necesita cache).
    app.get("/ia/resumen-rapido", requerirAccesoNegocio, async (req, res) => {
        try {
            const negocio = await negocioActual(req, pool);
            const acceso = await licenciaDelNegocio(pool, negocio.id);

            if (!acceso.iaDisponible) {
                res.json({ ok: true, acceso: { disponible: false } });
                return;
            }

            const [ventas, stockBajo, creditos] = await Promise.all([
                ejecutarHerramientaNexo(pool, negocio.id, "resumen_ventas", {}),
                ejecutarHerramientaNexo(pool, negocio.id, "productos_stock_bajo", {}),
                ejecutarHerramientaNexo(pool, negocio.id, "resumen_creditos", {})
            ]);

            res.json({
                ok: true,
                acceso: { disponible: true, plan: acceso.plan, usosVigentes: acceso.usosVigentes, limite: acceso.limite },
                ventas, stockBajo, creditos
            });
        } catch (error) {
            responderError(res, error);
        }
    });

    // Busqueda inteligente del POS (IA-6): el cliente ya intento
    // busqueda local (y catalogo local si tenia uno) y no encontro
    // nada -- aqui solo se piden palabras clave, nunca productos
    // inventados. Usa Haiku (mismo costo que Nivel 2, ya ilimitado
    // para Plus/Pro/demo segun IA-4) -- no consume el cupo de
    // Nivel 3. Solo se manda la descripcion del cliente al modelo,
    // nunca la lista de productos ni el catalogo.
    app.post("/ia/buscar-inteligente", requerirAccesoNegocio, async (req, res) => {
        const anthropic = obtenerAnthropic();

        if (!anthropic) {
            res.status(503).json({ ok: false, error: "Nexo IA todavia no esta configurado en este servidor" });
            return;
        }

        const descripcion = String(req.body?.descripcion || "").trim();

        if (!descripcion) {
            res.status(400).json({ ok: false, error: "Escribe una descripcion del producto" });
            return;
        }

        if (descripcion.length > 200) {
            res.status(400).json({ ok: false, error: "La descripcion es demasiado larga (maximo 200 caracteres)" });
            return;
        }

        try {
            const negocio = await negocioActual(req, pool);
            const acceso = await licenciaDelNegocio(pool, negocio.id);

            if (!acceso.iaDisponible) {
                res.json({ ok: true, disponible: false });
                return;
            }

            const clave = claveCache(negocio.id, descripcion);
            const enCache = CACHE_BUSQUEDA_IA.get(clave);

            if (enCache && enCache.expiraEn > Date.now()) {
                res.json({ ok: true, disponible: true, keywords: enCache.keywords });
                return;
            }

            const respuesta = await anthropic.messages.create({
                model: "claude-haiku-4-5",
                max_tokens: 150,
                system: SYSTEM_PROMPT_BUSQUEDA,
                messages: [{ role: "user", content: descripcion }]
            });

            const texto = respuesta.content
                .filter(bloque => bloque.type === "text")
                .map(bloque => bloque.text)
                .join("")
                .trim();

            // El modelo a veces envuelve el JSON en fences de markdown
            // (```json ... ```) a pesar de la instruccion de no
            // agregar texto extra -- se extrae el primer arreglo
            // [...] del texto en vez de asumir que el texto completo
            // ya es JSON valido.
            const coincidenciaArreglo = texto.match(/\[[\s\S]*\]/);
            let keywords;
            try {
                keywords = JSON.parse(coincidenciaArreglo ? coincidenciaArreglo[0] : texto);
            } catch (error) {
                keywords = texto
                    .replace(/```[a-z]*|```/gi, "")
                    .split(/[,\n]/)
                    .map(item => item.trim().replace(/^["'\[\]]+|["'\[\]]+$/g, ""))
                    .filter(Boolean);
            }
            keywords = (Array.isArray(keywords) ? keywords : []).slice(0, 5);

            limpiarCacheBusquedaExpirado();
            CACHE_BUSQUEDA_IA.set(clave, { keywords, expiraEn: Date.now() + CACHE_BUSQUEDA_TTL_MS });

            res.json({ ok: true, disponible: true, keywords });
        } catch (error) {
            responderError(res, error);
        }
    });

    // Sugerencia de mapeo de columnas para catalogos de proveedor
    // nuevos (sin plantilla guardada) -- mismo patron de costo que
    // /ia/buscar-inteligente: Haiku, cache, gateado por acceso.iaDisponible.
    // Nunca guarda nada por su cuenta -- el frontend solo prellena el
    // modal de mapeo existente, el usuario sigue revisando y
    // confirmando antes de que se use.
    app.post("/ia/sugerir-mapeo-catalogo", requerirAccesoNegocio, async (req, res) => {
        const anthropic = obtenerAnthropic();

        if (!anthropic) {
            res.status(503).json({ ok: false, error: "Nexo IA todavia no esta configurado en este servidor" });
            return;
        }

        const headers = Array.isArray(req.body?.headers) ? req.body.headers.map(h => String(h)).slice(0, 60) : [];
        const filasMuestra = Array.isArray(req.body?.filasMuestra) ? req.body.filasMuestra.slice(0, 5) : [];

        if (headers.length === 0) {
            res.status(400).json({ ok: false, error: "Faltan los encabezados del catalogo" });
            return;
        }

        try {
            const negocio = await negocioActual(req, pool);
            const acceso = await licenciaDelNegocio(pool, negocio.id);

            if (!acceso.iaDisponible) {
                res.json({ ok: true, disponible: false });
                return;
            }

            const clave = claveCache(negocio.id, headers.join("|"));
            const enCache = CACHE_MAPEO_CATALOGO.get(clave);

            if (enCache && enCache.expiraEn > Date.now()) {
                res.json({ ok: true, disponible: true, mapeo: enCache.mapeo });
                return;
            }

            const mensajeUsuario = `Encabezados: ${JSON.stringify(headers)}\n\nFilas de muestra:\n${filasMuestra.map(fila => JSON.stringify(fila)).join("\n")}`;

            const respuesta = await anthropic.messages.create({
                model: "claude-haiku-4-5",
                max_tokens: 300,
                system: SYSTEM_PROMPT_MAPEO_CATALOGO,
                messages: [{ role: "user", content: mensajeUsuario }]
            });

            const texto = respuesta.content
                .filter(bloque => bloque.type === "text")
                .map(bloque => bloque.text)
                .join("")
                .trim();

            const coincidenciaObjeto = texto.match(/\{[\s\S]*\}/);
            let mapeoSugerido = {};
            try {
                mapeoSugerido = JSON.parse(coincidenciaObjeto ? coincidenciaObjeto[0] : texto);
            } catch (error) {
                mapeoSugerido = {};
            }

            // Nunca se confia ciegamente en el JSON del modelo -- solo
            // se aceptan campos conocidos cuyo valor sea un encabezado
            // que de verdad existe en el archivo (el modelo no puede
            // inventar una columna que no se le dio).
            const mapeo = {};
            for (const campo of CAMPOS_MAPEO_CATALOGO) {
                const encabezado = mapeoSugerido?.[campo];
                if (typeof encabezado === "string" && headers.includes(encabezado)) {
                    mapeo[campo] = encabezado;
                }
            }

            limpiarCacheMapeoExpirado();
            CACHE_MAPEO_CATALOGO.set(clave, { mapeo, expiraEn: Date.now() + CACHE_BUSQUEDA_TTL_MS });

            res.json({ ok: true, disponible: true, mapeo });
        } catch (error) {
            responderError(res, error);
        }
    });

    // Deteccion de categoria de Nexo para un producto nuevo/editado --
    // mismo patron de costo y seguridad que /ia/sugerir-mapeo-catalogo:
    // Haiku, cache, gateado por acceso.iaDisponible, respuesta validada
    // contra la lista real (el modelo nunca puede inventar una
    // categoria que no exista en categorias-nexo.js). El frontend solo
    // prellena el selector -- el usuario sigue pudiendo cambiarlo antes
    // de guardar.
    app.post("/ia/sugerir-categoria-nexo", requerirAccesoNegocio, async (req, res) => {
        const nombreProducto = String(req.body?.nombre || "").trim().slice(0, 200);
        const marca = String(req.body?.marca || "").trim().slice(0, 80);

        if (!nombreProducto) {
            res.status(400).json({ ok: false, error: "Falta el nombre del producto" });
            return;
        }

        try {
            const negocio = await negocioActual(req, pool);

            // Abarrotes: primero las reglas de nombre (gratis, siempre igual y de cualquier plan). Solo si ninguna aplica sigue la IA.
            const porReglas = await require("./clasificar-abarrotes").categoriaAbarrotesParaNegocio(pool, negocio.id, nombreProducto);

            if (porReglas) {
                res.json({ ok: true, disponible: true, categoriaNexoId: porReglas.id, departamento: porReglas.departamento, categoria: porReglas.categoria || "", nombre: porReglas.nombre, origen: "reglas" });
                return;
            }

            const anthropic = obtenerAnthropic();

            if (!anthropic) {
                res.status(503).json({ ok: false, error: "Nexo IA todavia no esta configurado en este servidor" });
                return;
            }

            const acceso = await licenciaDelNegocio(pool, negocio.id);

            if (!acceso.iaDisponible) {
                res.json({ ok: true, disponible: false });
                return;
            }

            const girosFila = await pool.query(
                `SELECT giro FROM public.negocio_giros WHERE negocio_id = $1 AND activo = true`,
                [negocio.id]
            );
            const girosActivos = girosFila.rows.length ? girosFila.rows.map(f => f.giro) : ["ferreteria"];

            const clave = claveCache(negocio.id, `categoria|${nombreProducto}|${marca}`);
            const enCache = CACHE_CATEGORIA_NEXO.get(clave);

            if (enCache && enCache.expiraEn > Date.now()) {
                res.json({ ok: true, disponible: true, ...enCache.resultado });
                return;
            }

            const { lista: listaCategoriasNexo, prompt: promptCategoriaNexo } = await promptYListaCategoriaNexo(pool, girosActivos, negocio.id);

            if (listaCategoriasNexo.length === 0) {
                // Giro(s) sin arbol curado todavia -- nada contra que
                // clasificar, mismo criterio que "sin acceso" del lado
                // del cliente (el boton simplemente no aparece).
                res.json({ ok: true, disponible: false });
                return;
            }

            // Primero las reglas de nombre del arbol de ferreteria: gratis, siempre igual y sin gastar un uso de IA.
            // Si ninguna aplica (o el giro no es ferreteria) sigue la IA, limitada a la misma lista.
            // Las reglas son de ferreteria: en un negocio que tambien es de abarrotes confundirian "aceite" o "mango" (de cocina) con refacciones.
            const reglaFerreteria = girosActivos.includes("ferreteria") && !girosActivos.includes("abarrotes") ? clasificarFerreteria(nombreProducto) : null;
            const filaPorRegla = reglaFerreteria
                ? listaCategoriasNexo.find(c => c.giro === GIRO_ARBOL_FERRETERIA && c.departamento === reglaFerreteria.dep && c.categoria === reglaFerreteria.cat && c.nombre === reglaFerreteria.sub)
                : null;

            if (filaPorRegla) {
                const porRegla = { categoriaNexoId: filaPorRegla.id, departamento: filaPorRegla.departamento, categoria: filaPorRegla.categoria, nombre: filaPorRegla.nombre };
                limpiarCacheCategoriaNexoExpirado();
                CACHE_CATEGORIA_NEXO.set(clave, { resultado: porRegla, expiraEn: Date.now() + CACHE_BUSQUEDA_TTL_MS });
                res.json({ ok: true, disponible: true, ...porRegla });
                return;
            }

            const mensajeUsuario = marca ? `Producto: ${nombreProducto}\nMarca: ${marca}` : `Producto: ${nombreProducto}`;

            const respuesta = await anthropic.messages.create({
                model: "claude-haiku-4-5",
                max_tokens: 60,
                system: promptCategoriaNexo,
                messages: [{ role: "user", content: mensajeUsuario }]
            });

            const texto = respuesta.content
                .filter(bloque => bloque.type === "text")
                .map(bloque => bloque.text)
                .join("")
                .trim();

            const coincidenciaObjeto = texto.match(/\{[\s\S]*\}/);
            let sugerencia = {};
            try {
                sugerencia = JSON.parse(coincidenciaObjeto ? coincidenciaObjeto[0] : texto);
            } catch (error) {
                sugerencia = {};
            }

            // Nunca se confia ciegamente en el indice del modelo -- solo
            // se acepta si es un entero dentro del rango real de la
            // lista que se le mando EN ESTA peticion (el modelo no
            // puede inventar una categoria que no se le dio).
            const indice = Number.isInteger(sugerencia?.indice) ? sugerencia.indice : null;
            const filaCategoria = indice !== null && indice >= 0 && indice < listaCategoriasNexo.length ? listaCategoriasNexo[indice] : null;

            // filaCategoria ya trae su id real (viene de la misma lista
            // giro-acotada que se le mando al modelo) -- no hace falta
            // una segunda consulta por texto, que ademas podria
            // ambiguar si dos giros distintos compartieran el mismo
            // nombre de departamento/subcategoria.
            const resultado = filaCategoria
                ? { categoriaNexoId: filaCategoria.id, departamento: filaCategoria.departamento, categoria: filaCategoria.categoria || "", nombre: filaCategoria.nombre }
                : { categoriaNexoId: null, departamento: null, nombre: null };

            limpiarCacheCategoriaNexoExpirado();
            CACHE_CATEGORIA_NEXO.set(clave, { resultado, expiraEn: Date.now() + CACHE_BUSQUEDA_TTL_MS });

            res.json({ ok: true, disponible: true, ...resultado });
        } catch (error) {
            responderError(res, error);
        }
    });

    // Identificar producto por foto (RBAC3, antes un stub 501 en
    // server.js) -- el empleado o dueno toma una foto desde /dueno,
    // Nexo IA describe la pieza y sugiere productos reales del propio
    // inventario. Mismo patron de costo/seguridad que
    // /ia/sugerir-mapeo-catalogo (Haiku, gateado por acceso.iaDisponible),
    // sin cache -- cada foto es unica, cachear por dataURL no ayudaria.
    // La foto nunca se guarda: se redimensiona en memoria, se manda a
    // Claude y se descarta. La IA solo aporta terminos de busqueda; el
    // precio/stock que ve el usuario siempre sale de la fila real de
    // `productos`, nunca de lo que "cree" el modelo.
    app.post("/negocio-actual/identificar-producto-foto", requerirAccesoNegocio, async (req, res) => {
        const anthropic = obtenerAnthropic();

        if (!anthropic) {
            res.status(503).json({ ok: false, error: "Nexo IA todavia no esta configurado en este servidor" });
            return;
        }

        const imagenBase64 = String(req.body?.imagenBase64 || "");
        const coincidenciaDataUrl = imagenBase64.match(/^data:image\/[a-zA-Z0-9.+-]+;base64,(.+)$/);

        if (!coincidenciaDataUrl) {
            res.status(400).json({ ok: false, error: "Falta la foto o el formato no es valido" });
            return;
        }

        try {
            const negocio = await negocioActual(req, pool);
            const acceso = await licenciaDelNegocio(pool, negocio.id);

            if (!acceso.iaDisponible) {
                res.json({ ok: true, disponible: false });
                return;
            }

            // 1024px alcanza para leer una medida grabada en metal --
            // las miniaturas guardadas (320px) son para otro proposito
            // y no sirven aqui. Nunca se persiste, solo vive en memoria
            // durante esta llamada.
            const bufferOriginal = Buffer.from(coincidenciaDataUrl[1], "base64");
            const bufferParaIA = await sharp(bufferOriginal)
                .resize({ width: 1024, withoutEnlargement: true })
                .jpeg({ quality: 82 })
                .toBuffer();

            const respuesta = await anthropic.messages.create({
                model: "claude-haiku-4-5",
                max_tokens: 300,
                system: SYSTEM_PROMPT_IDENTIFICAR_FOTO,
                messages: [{
                    role: "user",
                    content: [
                        { type: "image", source: { type: "base64", media_type: "image/jpeg", data: bufferParaIA.toString("base64") } },
                        { type: "text", text: "Identifica esta pieza de ferreteria." }
                    ]
                }]
            });

            const texto = respuesta.content
                .filter(bloque => bloque.type === "text")
                .map(bloque => bloque.text)
                .join("")
                .trim();

            const coincidenciaObjeto = texto.match(/\{[\s\S]*\}/);
            let salidaIA = {};
            try {
                salidaIA = JSON.parse(coincidenciaObjeto ? coincidenciaObjeto[0] : texto);
            } catch (error) {
                salidaIA = {};
            }

            const descripcion = {
                tipo: typeof salidaIA?.descripcion?.tipo === "string" ? salidaIA.descripcion.tipo.slice(0, 80) : null,
                marca: typeof salidaIA?.descripcion?.marca === "string" ? salidaIA.descripcion.marca.slice(0, 60) : null,
                color: typeof salidaIA?.descripcion?.color === "string" ? salidaIA.descripcion.color.slice(0, 40) : null,
                medidaVisible: typeof salidaIA?.descripcion?.medidaVisible === "string" ? salidaIA.descripcion.medidaVisible.slice(0, 40) : null
            };

            const terminosBusqueda = Array.isArray(salidaIA?.terminosBusqueda)
                ? salidaIA.terminosBusqueda.filter(t => typeof t === "string" && t.trim()).map(t => t.trim().slice(0, 60)).slice(0, 5)
                : [];

            const candidatos = await buscarCandidatosPorTerminos(pool, negocio, terminosBusqueda, firmarTokenImagen);

            res.json({ ok: true, disponible: true, descripcion, candidatos });
        } catch (error) {
            responderError(res, error);
        }
    });

    // Lista de conversaciones guardadas del negocio, mas recientes
    // primero -- para el panel de "Conversaciones" del frontend.
    app.get("/ia/conversaciones", requerirAccesoNegocio, async (req, res) => {
        try {
            const negocio = await negocioActual(req, pool);
            const resultado = await pool.query(
                `SELECT id, titulo, actualizado_en FROM public.ia_conversaciones WHERE negocio_id = $1 ORDER BY actualizado_en DESC LIMIT 50`,
                [negocio.id]
            );

            res.json({
                ok: true,
                conversaciones: resultado.rows.map(fila => ({ id: fila.id, titulo: fila.titulo, actualizadoEn: fila.actualizado_en }))
            });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.get("/ia/conversaciones/:id/mensajes", requerirAccesoNegocio, async (req, res) => {
        const conversacionId = Number(req.params.id);

        if (!Number.isFinite(conversacionId) || conversacionId <= 0) {
            res.status(400).json({ ok: false, error: "Id de conversacion invalido" });
            return;
        }

        try {
            const negocio = await negocioActual(req, pool);
            const pertenece = await conversacionDelNegocio(pool, negocio.id, conversacionId);

            if (!pertenece) {
                res.status(404).json({ ok: false, error: "Conversacion no encontrada" });
                return;
            }

            const mensajes = await cargarMensajesConversacion(pool, conversacionId);
            res.json({ ok: true, mensajes: mensajes.map(m => ({ rol: m.rol, contenido: m.contenido })) });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.delete("/ia/conversaciones/:id", requerirAccesoNegocio, async (req, res) => {
        const conversacionId = Number(req.params.id);

        if (!Number.isFinite(conversacionId) || conversacionId <= 0) {
            res.status(400).json({ ok: false, error: "Id de conversacion invalido" });
            return;
        }

        try {
            const negocio = await negocioActual(req, pool);
            const pertenece = await conversacionDelNegocio(pool, negocio.id, conversacionId);

            if (!pertenece) {
                res.status(404).json({ ok: false, error: "Conversacion no encontrada" });
                return;
            }

            await pool.query(`DELETE FROM public.ia_conversaciones WHERE id = $1`, [conversacionId]);
            res.json({ ok: true });
        } catch (error) {
            responderError(res, error);
        }
    });

    app.post("/ia/chat", requerirAccesoNegocio, async (req, res) => {
        const anthropic = obtenerAnthropic();

        if (!anthropic) {
            res.status(503).json({ ok: false, error: "Nexo IA todavia no esta configurado en este servidor" });
            return;
        }

        const mensaje = String(req.body?.mensaje || "").trim();

        if (!mensaje) {
            res.status(400).json({ ok: false, error: "Escribe un mensaje para Nexo" });
            return;
        }

        if (mensaje.length > MAX_CARACTERES_MENSAJE) {
            res.status(400).json({ ok: false, error: `El mensaje es demasiado largo (maximo ${MAX_CARACTERES_MENSAJE} caracteres)` });
            return;
        }

        const conversacionIdCliente =
            Number.isFinite(Number(req.body?.conversacionId)) && Number(req.body.conversacionId) > 0
                ? Number(req.body.conversacionId)
                : null;

        try {
            const negocio = await negocioActual(req, pool);
            const acceso = await licenciaDelNegocio(pool, negocio.id);

            if (!acceso.iaDisponible) {
                res.json({
                    ok: true,
                    respuesta: "Nexo IA esta disponible desde el plan Plus. Con tu plan actual todavia no tengo acceso a tus datos -- mejora tu plan desde Cuenta para empezar a usarme.",
                    nivel: "sin-acceso"
                });
                return;
            }

            // El historial siempre se lee de la base de datos, nunca del
            // cliente -- asi la conversacion sobrevive a recargar la
            // pagina y no se puede falsificar mandando un historial
            // distinto. Un conversacionId que no pertenece a este
            // negocio (o que ya no existe) se trata como "sin
            // conversacion" en vez de dar error -- el chat simplemente
            // empieza una nueva.
            let conversacionId = null;
            let historialDB = [];

            if (conversacionIdCliente) {
                const pertenece = await conversacionDelNegocio(pool, negocio.id, conversacionIdCliente);
                if (pertenece) {
                    conversacionId = conversacionIdCliente;
                    historialDB = await cargarMensajesConversacion(pool, conversacionId);
                }
            }

            const historialRecortado = historialDB.slice(-MAX_HISTORIAL_ENTRADAS);
            const esPrimerMensaje = historialRecortado.length === 0;

            const clasificacion = esPrimerMensaje ? clasificarNivelPregunta(mensaje) : { nivel: 3 };

            if (esPrimerMensaje) {
                if (clasificacion.nivel === 1) {
                    const datos = await ejecutarHerramientaNexo(pool, negocio.id, clasificacion.herramienta, {});
                    const respuesta = respuestaNivel1(clasificacion.herramienta, datos);

                    if (respuesta) {
                        const idConversacion = await asegurarConversacion(pool, negocio.id, conversacionId, mensaje);
                        await guardarMensaje(pool, idConversacion, "user", mensaje);
                        await guardarMensaje(pool, idConversacion, "assistant", respuesta);
                        res.json({ ok: true, respuesta, nivel: 1, conversacionId: idConversacion });
                        return;
                    }
                }

                const clave = claveCache(negocio.id, mensaje);
                const enCache = CACHE_RESPUESTAS.get(clave);

                if (enCache && enCache.expiraEn > Date.now()) {
                    const idConversacion = await asegurarConversacion(pool, negocio.id, conversacionId, mensaje);
                    await guardarMensaje(pool, idConversacion, "user", mensaje);
                    await guardarMensaje(pool, idConversacion, "assistant", enCache.respuesta);
                    res.json({ ok: true, respuesta: enCache.respuesta, nivel: `${enCache.nivel}-cache`, conversacionId: idConversacion });
                    return;
                }
            }

            const mensajesIniciales = [
                ...historialRecortado.map(entrada => ({ role: entrada.rol, content: entrada.contenido })),
                { role: "user", content: mensaje }
            ];

            let nivelFinal = esPrimerMensaje && clasificacion.nivel === 2 ? 2 : 3;
            let modeloElegido = nivelFinal === 2 ? "claude-haiku-4-5" : "claude-opus-4-8";
            let notaLimite = "";

            // Comparar o explicar productos: modelo intermedio, que si consulta la ficha del fabricante. Cuenta en el cupo del plan.
            if (PREGUNTA_DE_PRODUCTO.test(mensaje) && !/venta|vend[ií]|ganancia|semana|este mes/i.test(mensaje)) {
                nivelFinal = 3;
                modeloElegido = "claude-sonnet-5-6";
            }

            // Nivel 3 es el unico que cuesta y el unico limitado por
            // plan. Si ya se agoto el cupo del mes, nunca se bloquea
            // el chat -- se degrada a Nivel 2 (Haiku) con un aviso.
            if (nivelFinal === 3 && acceso.usosVigentes >= acceso.limite) {
                nivelFinal = 2;
                modeloElegido = "claude-haiku-4-5";
                if (acceso.plan === "plus") {
                    notaLimite = "\n\n(Ya usaste tus preguntas de analisis profundo de este mes. Te respondo con el modo rapido -- si quieres analisis ilimitado, mejora a Pro.)";
                } else if (acceso.plan === "prueba") {
                    notaLimite = "\n\n(Ya usaste tus preguntas de analisis profundo de la prueba este mes. Te respondo con el modo rapido -- al contratar un plan tendras mas analisis disponible.)";
                } else {
                    notaLimite = "\n\n(Estas usando Nexo IA con mucha frecuencia este mes -- te respondo con el modo rapido por ahora.)";
                }
            }

            const memoriaExtra = esPrimerMensaje ? await resumenMemoriaNexo(pool, negocio.id) : "";
            const permitirBusquedaWeb = acceso.plan === "pro" || acceso.plan === "demo";

            // A partir de aqui la respuesta se transmite en vivo, linea
            // por linea de JSON (NDJSON) -- una respuesta cruda con
            // application/x-ndjson en vez de application/json, para que
            // el cliente sepa que debe leerla incremental en vez de
            // esperar el cuerpo completo. Los 3 caminos de arriba
            // (sin-acceso, nivel 1, cache) siguen siendo res.json() sin
            // ningun cambio -- ya son instantaneos, transmitirlos en
            // vivo no aportaria nada.
            res.status(200).set("Content-Type", "application/x-ndjson; charset=utf-8");
            res.flushHeaders();

            const enviarLinea = objeto => res.write(`${JSON.stringify(objeto)}\n`);

            let respuestaFinal;
            try {
                respuestaFinal = await chatNexoIA(
                    pool, negocio.id, mensajesIniciales, modeloElegido, memoriaExtra, permitirBusquedaWeb,
                    delta => enviarLinea({ tipo: "texto", delta })
                );
            } catch (error) {
                // chatNexoIA fallo -- igual que antes de streaming: no se
                // registra uso de nivel 3, no se cachea, no se guarda
                // nada en la conversacion.
                console.error(error);
                enviarLinea({ tipo: "error", mensaje: "Nexo se interrumpio mientras respondia. Intenta de nuevo." });
                res.end();
                return;
            }

            const { texto: respuesta, accion, celebrar } = respuestaFinal;

            try {
                if (nivelFinal === 3) {
                    await registrarUsoNivel3(pool, negocio.id);
                }

                if (esPrimerMensaje) {
                    limpiarCacheExpirado();
                    CACHE_RESPUESTAS.set(claveCache(negocio.id, mensaje), { respuesta, nivel: nivelFinal, expiraEn: Date.now() + CACHE_TTL_MS });
                }

                const idConversacion = await asegurarConversacion(pool, negocio.id, conversacionId, mensaje);
                await guardarMensaje(pool, idConversacion, "user", mensaje);
                await guardarMensaje(pool, idConversacion, "assistant", respuesta);

                // notaLimite solo va al cliente (linea de texto extra al
                // final), nunca se persiste ni se cachea -- mismo
                // comportamiento que antes de streaming.
                if (notaLimite) enviarLinea({ tipo: "texto", delta: notaLimite });

                enviarLinea({ tipo: "final", nivel: nivelFinal, accion, celebrar, conversacionId: idConversacion });
            } catch (error) {
                // El texto YA se le mostro completo a la persona -- esto
                // es un fallo guardando/registrando, no una respuesta
                // rota. No se puede "des-mandar" el 200 que ya se envio.
                console.error(error);
                enviarLinea({ tipo: "error", mensaje: "Nexo respondio pero hubo un problema guardando la conversacion." });
            }

            res.end();
        } catch (error) {
            // Este catch solo sigue cubriendo errores ANTES de
            // flushHeaders() (negocioActual, licenciaDelNegocio, etc.) --
            // una vez que la respuesta NDJSON ya empezo, responderError()
            // (que hace res.status(500).json(...)) crashearia con
            // ERR_HTTP_HEADERS_SENT, por eso el bloque de arriba nunca
            // deja que un error llegue hasta aqui despues de flushHeaders.
            responderError(res, error);
        }
    });
};

// Expuesto aparte para que scripts/verificar-identificar-producto-foto.js
// pueda probar el emparejamiento por trigram directo, sin depender de
// una respuesta real de Claude.
module.exports.buscarCandidatosPorTerminos = buscarCandidatosPorTerminos;

// Expuestos para que otros modulos con su propia funcion de vision
// (recepcion-inteligente-server.js: extraer una remision de una foto)
// reusen el mismo cliente perezoso y el mismo calculo de acceso a IA
// por plan, en vez de reimplementarlos.
module.exports.obtenerAnthropic = obtenerAnthropic;
module.exports.licenciaDelNegocio = licenciaDelNegocio;

// Expuesto para probar las herramientas de datos sin llamar a Claude.
module.exports.ejecutarHerramientaNexo = ejecutarHerramientaNexo;

module.exports.chatNexoIA = chatNexoIA;
module.exports.buscarProductosParaIA = buscarProductosParaIA;
module.exports.PREGUNTA_DE_PRODUCTO = PREGUNTA_DE_PRODUCTO;
