// Surtido por familias (calculo puro, sin base de datos).
//
// Del nombre de cada producto se saca que pieza es y de que medida, para armar la tabla pieza x medida.
// El minimo de cada casilla sale de las ventas; mientras no haya ventas suficientes se usa un minimo inicial.

const MINIMO_DE_FABRICA = 3; // con ese valor nace todo producto: si sigue asi, nadie lo puso a mano
const TICKETS_MINIMOS = 3;   // con menos ventas distintas no hay de donde calcular
const DIAS_HISTORIA_MINIMA = 30;
const DIAS_PARA_MINIMO = 14;
const DIAS_PARA_IDEAL = 30;

const MEDIDAS = [
    { clave: "1/2", titulo: '½"', mm: 20 },
    { clave: "3/4", titulo: '¾"', mm: 25 },
    { clave: "1", titulo: '1"', mm: 32 },
    { clave: "1-1/4", titulo: '1¼"', mm: 40 },
    { clave: "1-1/2", titulo: '1½"', mm: 50 },
    { clave: "2", titulo: '2"', mm: 63 }
];

// grupo: cuanto conviene tener mientras no haya ventas. "siempre": pieza rara que aparece aunque no la tengas dada de alta.
const FAMILIAS = {
    ppr: {
        titulo: "PPR",
        es: nombre => /\bppr\b/.test(nombre) && !/cortadora|tijera|termofusor|\bkit\b|dado|boquilla/.test(nombre),
        piezas: [
            { clave: "tubo", titulo: "Tubo", grupo: "tubo", es: n => /\btubo\b/.test(n) },
            { clave: "curva", titulo: "Curva de sobrepaso", grupo: "rara", siempre: true, es: n => /curva|puente|sobrepas/.test(n) },
            { clave: "codo-orejas", titulo: "Codo con orejas", grupo: "rara", siempre: true, es: n => /codo.*oreja/.test(n) },
            { clave: "codo-rosca", titulo: "Codo 90° con rosca", grupo: "especial", es: n => /codo.*(rosca|inserto)/.test(n) },
            { clave: "codo45", titulo: "Codo 45°", grupo: "comun", es: n => /codo.*45/.test(n) },
            { clave: "codo90", titulo: "Codo 90°", grupo: "comun", es: n => /codo/.test(n) },
            { clave: "tee-rosca", titulo: "Tee con rosca", grupo: "rara", siempre: true, es: n => /\btee?\b.*(rosca|inserto)/.test(n) },
            { clave: "tee", titulo: "Tee", grupo: "comun", es: n => /\btee?\b/.test(n) },
            { clave: "cople", titulo: "Cople", grupo: "comun", es: n => /\bcople/.test(n) },
            { clave: "tapon", titulo: "Tapón", grupo: "comun", es: n => /\btapon/.test(n) },
            { clave: "reduccion", titulo: "Reducción", grupo: "especial", es: n => /reducci|bushing/.test(n) },
            { clave: "adaptador-macho", titulo: "Adaptador macho", grupo: "especial", es: n => /(adaptador|conector).*macho/.test(n) },
            { clave: "adaptador-hembra", titulo: "Adaptador hembra", grupo: "especial", es: n => /(adaptador|conector).*hembra/.test(n) },
            { clave: "tuerca", titulo: "Tuerca unión", grupo: "especial", es: n => /tuerca union/.test(n) },
            { clave: "valvula", titulo: "Válvula de esfera", grupo: "especial", es: n => /valvula|llave de paso/.test(n) }
        ]
    }
};

// [minimo, ideal] sin ventas: en medidas chicas se mueve mas que en grandes.
const INICIALES = {
    comun: { chica: [10, 20], grande: [3, 6] },
    especial: { chica: [4, 8], grande: [2, 4] },
    tubo: { chica: [5, 10], grande: [2, 4] },
    rara: { chica: [2, 4], grande: [1, 2] },
    general: { chica: [3, 6], grande: [3, 6] }
};

// ---------- "Que pedir": toda la tienda por familias ----------

const MATERIALES = [["PPR", /\bppr\b/], ["CPVC", /cpvc/], ["PVC", /\bpvc\b/], ["Galvanizado", /galvaniz/], ["Cobre", /\bcobre\b/]];
const TIPOS_PIJA = [["Punta de broca", /broca/], ["Para lámina", /lamina/], ["Para tablaroca", /tablaroca/], ["Multiusos", /multiusos/], ["Para madera", /madera/]];
const ES_CONEXION = /^(codo|tee?\b|cople|niple|reduccion|adaptador|tuerca union|tapon|yee|valvula|conector)/;

// A que familia y subfamilia pertenece un producto.
function familiaDe(producto) {
    const n = normalizar(producto.nombre);
    const categoria = normalizar(producto.categoria);
    const material = MATERIALES.find(([, re]) => re.test(n))?.[0];
    const deAgua = Boolean(material) || !categoria || categoria.includes("plomer");

    if (/\b(pija|tornillo)s?\b/.test(n) && (!categoria || categoria.includes("tornill"))) {
        const tipo = TIPOS_PIJA.find(([, re]) => re.test(n))?.[0];
        return { familia: "pijas", sub: tipo || (/\btornillos?\b/.test(n) ? "Tornillos" : "Otras pijas") };
    }
    if (/^tubo\b/.test(n) && deAgua) return { familia: "tuberia", sub: material || "Otra tubería" };
    if (ES_CONEXION.test(n) && deAgua) return { familia: "conexiones", sub: material || "Otras conexiones" };
    return { familia: "otras", sub: String(producto.categoria || "").trim() || "Sin categoría" };
}

// Una linea por producto a pedir. En PPR es una por casilla de la tabla (mismos numeros); en lo demas, por nombre.
function armarLineas(productos, ventas, diasHistoria) {
    const vivos = productos.filter(p => normalizar(p.tipo_producto) !== "servicio");
    const porId = new Map(vivos.map(p => [Number(p.id), p]));
    const tabla = armarTabla(vivos, ventas, diasHistoria, "ppr");
    const usados = new Set();
    const lineas = [];
    const linea = (llave, principal, datos, lista) => lineas.push({
        llave,
        productos: lista.map(p => ({ nombre: p.nombre, stock: Math.max(0, Number(p.stock) || 0), precio: Number(p.precio_publico) || Number(p.precio) || 0 })),
        id: Number(principal.id),
        nombre: principal.nombre,
        proveedor: String(principal.proveedor_nombre || principal.proveedor || "").trim() || "Sin proveedor",
        costo: Number(principal.costo) || 0,
        ...familiaDe(principal),
        ...datos
    });

    for (const fila of tabla.filas) {
        for (const c of fila.casillas) {
            if (!c.productos.length) continue;
            c.productos.forEach(p => usados.add(p.id));
            linea(`ppr:${fila.clave}|${c.medida}`, porId.get(c.pedirId), {
                stock: c.stock, minimo: c.minimo, fuente: c.fuente, porMes: c.porMes, sugerido: c.sugerido, registros: c.productos.length
            }, c.productos.map(p => porId.get(p.id)));
        }
    }

    const grupos = new Map();
    for (const p of vivos) {
        if (usados.has(Number(p.id))) continue;
        const clave = normalizar(p.nombre).replace(/[^a-z0-9/]+/g, "") || `id${p.id}`;
        grupos.set(clave, (grupos.get(clave) || []).concat(p));
    }

    for (const lista of grupos.values()) {
        const vendido = p => ventas.get(Number(p.id))?.vendido || 0;
        const stockDe = p => Math.max(0, Number(p.stock) || 0);
        const principal = [...lista].sort((a, b) => vendido(b) - vendido(a) || stockDe(b) - stockDe(a))[0];
        const stock = Math.round(lista.reduce((s, p) => s + stockDe(p), 0) * 1000) / 1000;
        const { familia } = familiaDe(principal);
        const medida = familia === "conexiones" || familia === "tuberia" ? medidaDe(principal.nombre) : null;
        const grupo = !medida ? "general" : familia === "tuberia" ? "tubo" : /^(codo|tee?\b|cople|tapon)/.test(normalizar(principal.nombre)) ? "comun" : "especial";
        const lim = limites({
            grupo,
            medida: medida || "1",
            vendido: lista.reduce((s, p) => s + vendido(p), 0),
            tickets: lista.reduce((s, p) => s + (ventas.get(Number(p.id))?.tickets || 0), 0),
            diasHistoria,
            minimoPuesto: Math.max(...lista.map(p => (Number(p.stock_minimo) === MINIMO_DE_FABRICA ? 0 : Number(p.stock_minimo) || 0))),
            puesto: puestoDe(lista.map(p => ({ minimoPuesto: Number(p.stock_minimo) || 0, maximo: Number(p.stock_maximo) || 0 })))
        });
        if (lista.every(p => p.no_resurtir && !(Number(p.stock_maximo) > 0))) Object.assign(lim, { minimo: 0, ideal: 0, fuente: "no" });
        linea(`p:${principal.id}`, principal, {
            stock, minimo: lim.minimo, fuente: lim.fuente, porMes: lim.porMes,
            sugerido: stock < lim.minimo ? Math.max(1, Math.ceil(lim.ideal - stock)) : 0,
            registros: lista.length
        }, lista);
    }

    lineas.sort((a, b) => a.sub.localeCompare(b.sub, "es") || a.nombre.localeCompare(b.nombre, "es", { numeric: true }));
    return { lineas, tabla };
}

function normalizar(texto) {
    return String(texto ?? "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
}

// La medida de la pieza; en "3/4 x 1/2" manda la primera (la mayor).
function medidaDe(nombre) {
    const n = normalizar(nombre).replace(/(\d)\s*-?\s*(1\/[24])/g, "$1-$2");
    const pulgadas = n.match(/(?<![\d/.-])(1-1\/4|1-1\/2|1\/2|3\/4|[12](?=\s*(?:'|"|”|pulg)))(?![\d/])/);
    if (pulgadas) return pulgadas[1];
    const mm = n.match(/(?<![\d.])(20|25|32|40|50|63)\s*mm/);
    return mm ? MEDIDAS.find(m => m.mm === Number(mm[1])).clave : null;
}

function clasificar(nombre, familia = "ppr") {
    const def = FAMILIAS[familia];
    const n = normalizar(nombre);
    if (!def || !def.es(n)) return null;
    const pieza = def.piezas.find(p => p.es(n));
    const medida = medidaDe(nombre);
    return pieza && medida ? { pieza: pieza.clave, medida } : null;
}

// Lo que sugieren las ventas: minimo = 2 semanas de venta, maximo = un mes. null si no hay con que calcularlo.
function sugerirPorVentas({ vendido = 0, tickets = 0, diasHistoria = 0 }) {
    if (diasHistoria < DIAS_HISTORIA_MINIMA || tickets < TICKETS_MINIMOS || !(vendido > 0)) return null;
    const porDia = vendido / diasHistoria;
    const minimo = Math.max(1, Math.ceil(porDia * DIAS_PARA_MINIMO - 1e-9));
    const maximo = Math.max(minimo + 1, Math.ceil(porDia * DIAS_PARA_IDEAL - 1e-9));
    return { minimo, maximo, porMes: Math.round(porDia * 30 * 10) / 10 };
}

// Lo que el dueño puso al hacer inventario (con maximo) manda sobre todo lo demas.
function puestoDe(lista) {
    const conMaximo = lista.filter(p => p.maximo > 0);
    if (!conMaximo.length) return null;
    return { minimo: Math.max(...conMaximo.map(p => p.minimoPuesto)), maximo: Math.max(...conMaximo.map(p => p.maximo)) };
}

// Minimo (abajo de esto se pide) e ideal (hasta cuanto llenar) de una casilla.
function limites({ grupo, medida, vendido = 0, tickets = 0, diasHistoria = 0, minimoPuesto = 0, puesto: definido = null }) {
    const tamano = medida === "1/2" || medida === "3/4" ? "chica" : "grande";
    let [minimo, ideal] = INICIALES[grupo][tamano];
    let fuente = "inicial";
    let porMes = 0;

    const porVentas = sugerirPorVentas({ vendido, tickets, diasHistoria });
    if (porVentas) {
        ({ minimo, porMes } = porVentas);
        ideal = porVentas.maximo;
        fuente = "ventas";
    }
    if (definido) return { minimo: definido.minimo, ideal: definido.maximo, fuente: "tuyo", porMes };

    const puesto = Number(minimoPuesto) || 0;
    if (puesto > 0 && puesto !== MINIMO_DE_FABRICA) {
        minimo = Math.ceil(puesto);
        ideal = Math.max(ideal, minimo * 2);
        fuente = "tuyo";
    }

    return { minimo, ideal, fuente, porMes };
}

// productos: [{ id, nombre, stock, stock_minimo, costo, precio_distribuidor, precio_publico }]
// ventas: Map id -> { vendido, tickets }
function armarTabla(productos, ventas, diasHistoria, familia = "ppr") {
    const def = FAMILIAS[familia];
    const casillas = new Map();

    for (const p of productos) {
        const c = clasificar(p.nombre, familia);
        if (!c) continue;
        const llave = `${c.pieza}|${c.medida}`;
        if (!casillas.has(llave)) casillas.set(llave, []);
        const v = ventas.get(Number(p.id)) || { vendido: 0, tickets: 0 };
        casillas.set(llave, casillas.get(llave).concat({
            id: Number(p.id),
            nombre: p.nombre,
            stock: Math.max(0, Number(p.stock) || 0),
            minimoPuesto: Number(p.stock_minimo) || 0,
            maximo: Number(p.stock_maximo) || 0,
            noResurtir: Boolean(p.no_resurtir) && !(Number(p.stock_maximo) > 0),
            costo: Number(p.costo) || 0, // igual que Crear pedido, para que el total coincida
            precio: Number(p.precio_publico) || Number(p.precio) || 0,
            vendido: v.vendido,
            tickets: v.tickets
        }));
    }

    const usadas = new Set([...casillas.keys()].map(k => k.split("|")[1]));
    const medidas = MEDIDAS.filter((m, i) => i < 3 || usadas.has(m.clave));

    const filas = def.piezas
        .filter(pieza => pieza.siempre || medidas.some(m => casillas.has(`${pieza.clave}|${m.clave}`)))
        // Las raras al final.
        .sort((a, b) => Number(a.grupo === "rara") - Number(b.grupo === "rara"))
        .map(pieza => ({
            clave: pieza.clave,
            titulo: pieza.titulo,
            rara: pieza.grupo === "rara",
            casillas: medidas.map(m => {
                const lista = casillas.get(`${pieza.clave}|${m.clave}`);
                if (!lista) return { medida: m.clave, estado: "sin-alta", productos: [] };

                const suma = campo => lista.reduce((s, p) => s + p[campo], 0);
                const stock = Math.round(suma("stock") * 1000) / 1000;
                const lim = limites({
                    grupo: pieza.grupo,
                    medida: m.clave,
                    vendido: suma("vendido"),
                    tickets: suma("tickets"),
                    diasHistoria,
                    minimoPuesto: Math.max(...lista.map(p => (p.minimoPuesto === MINIMO_DE_FABRICA ? 0 : p.minimoPuesto))),
                    puesto: puestoDe(lista)
                });
                if (lista.every(p => p.noResurtir)) Object.assign(lim, { minimo: 0, ideal: 0, fuente: "no" });
                // Lo que se pide va al registro que mas se vende (o el que mas hay).
                const principal = [...lista].sort((a, b) => b.vendido - a.vendido || b.stock - a.stock)[0];

                return {
                    medida: m.clave,
                    estado: lim.fuente === "no" ? "no" : stock <= 0 ? "agotado" : stock < lim.minimo ? "poco" : "bien",
                    stock,
                    ...lim,
                    sugerido: stock < lim.minimo ? Math.max(1, Math.ceil(lim.ideal - stock)) : 0,
                    pedirId: principal.id,
                    costo: principal.costo,
                    productos: lista.map(({ id, nombre, stock: s, precio }) => ({ id, nombre, stock: s, precio }))
                };
            })
        }));

    return { familia, titulo: def.titulo, medidas: medidas.map(({ clave, titulo, mm }) => ({ clave, titulo, mm })), filas };
}

module.exports = { normalizar, sugerirPorVentas, FAMILIAS, clasificar, medidaDe, limites, armarTabla, familiaDe, armarLineas, MINIMO_DE_FABRICA };
