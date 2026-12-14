// Buscador de Catalogos: todo en memoria (sin consultar la base por cada letra) y tolerante a errores de dedo y
// ortografia: "rotommartilo" encuentra rotomartillo, "perica" la llave perico, "mangera" la manguera.

const SINONIMOS = { perica: "perico", tiner: "thinner", tinner: "thinner", guaipe: "estopa", foco: "lampara", marro: "mazo", segueta: "segueta" };
const RELLENO = new Set(["pulgada", "pulgadas", "pulg", "de", "del", "la", "el", "los", "las", "un", "una", "para", "con", "y", "o", "en"]);

const sinAcentos = t => String(t || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
// Como suena: asi "v/b", "s/z/c", la h muda y las letras repetidas no estorban.
const sonido = palabra => /\d/.test(palabra) ? palabra : palabra
    .replace(/(?<!c)h/g, "")
    .replace(/qu(?=[ei])/g, "k").replace(/c(?=[ei])/g, "s").replace(/c(?!h)/g, "k").replace(/q/g, "k")
    .replace(/gu(?=[ei])/g, "g").replace(/j(?=[ei])/g, "g").replace(/z/g, "s").replace(/v/g, "b").replace(/x/g, "s")
    .replace(/ll/g, "i").replace(/y/g, "i")
    .replace(/([a-z])\1+/g, "$1");
// Las medidas quedan enteras: "1/2" no es lo mismo que "1-1/2" ni que un 1 y un 2 sueltos.
const palabrasDe = texto => sinAcentos(texto)
    .replace(/(\d+)[- ](\d+)\/(\d+)/g, "$1y$2f$3").replace(/(\d+)\/(\d+)/g, "$1f$2")
    .split(/[^a-z0-9]+/).filter(Boolean);
const llaveCodigo = c => sinAcentos(c).replace(/[^a-z0-9]/g, "");

// Distancia de edicion con letras volteadas, cortando en cuanto pasa del maximo.
function distancia(a, b, maximo) {
    if (Math.abs(a.length - b.length) > maximo) return maximo + 1;
    let antes = null, fila = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
        const nueva = [i];
        let menor = i;
        for (let j = 1; j <= b.length; j++) {
            let v = Math.min(fila[j] + 1, nueva[j - 1] + 1, fila[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
            if (antes && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, antes[j - 2] + 1);
            nueva.push(v);
            if (v < menor) menor = v;
        }
        if (menor > maximo) return maximo + 1;
        antes = fila; fila = nueva;
    }
    return fila[b.length];
}

// filas: [{ nombre, marca, codigo, clave, ean, ... }]
function construirIndice(filas) {
    const vocabulario = new Map();   // sonido de la palabra -> posiciones de las filas que la traen
    const cabeza = new Array(filas.length);
    const codigos = new Array(filas.length);
    filas.forEach((f, i) => {
        const palabras = palabrasDe(`${f.nombre} ${f.marca || ""}`).map(sonido);
        cabeza[i] = palabras[0] || "";
        codigos[i] = [f.codigo, f.clave, f.ean].map(llaveCodigo).filter(Boolean);
        // "roto martillo" tambien debe hallar rotomartillo (y al reves).
        for (const p of new Set(palabras)) {
            if (!vocabulario.has(p)) vocabulario.set(p, []);
            vocabulario.get(p).push(i);
        }
    });
    return { filas, vocabulario, cabeza, codigos };
}

// Cuanto se parece cada palabra del catalogo a una palabra escrita: 10 igual, 8 empieza igual, 6 la contiene, 5/3 con errores.
function parecidas(indice, escrita) {
    const s = sonido(escrita);
    const salida = [];
    const numero = /\d/.test(escrita);
    const errores = s.length >= 7 ? 2 : s.length >= 4 ? 1 : 0;
    for (const palabra of indice.vocabulario.keys()) {
        if (palabra === s) salida.push([palabra, 10]);
        else if (s.length >= 2 && palabra.startsWith(s)) salida.push([palabra, 8]);
        else if (numero) continue;
        else if (s.length >= 4 && palabra.includes(s)) salida.push([palabra, 6]);
        else if (errores && palabra.length >= 3) {
            let d = distancia(s, palabra, errores);
            // A medio escribir: "rotomatil" contra el principio de "rotomartilo".
            if (d > errores && s.length >= 5 && palabra.length > s.length) d = distancia(s, palabra.slice(0, s.length), errores);
            if (d <= errores) salida.push([palabra, d === 1 ? 5 : 3]);
        }
    }
    // Si hay quien la diga bien, los parecidos solo estorban.
    return salida.some(x => x[1] >= 8) ? salida.filter(x => x[1] >= 6) : salida;
}

function puntosDe(indice, escrita) {
    const puntos = new Map();
    for (const [palabra, valor] of parecidas(indice, escrita)) {
        for (const i of indice.vocabulario.get(palabra)) {
            const v = valor + (indice.cabeza[i] === palabra ? 2 : 0);   // lo que ES va antes que lo que solo lo menciona
            if (!(puntos.get(i) >= v)) puntos.set(i, v);
        }
    }
    return puntos;
}

// Devuelve [{ i, puntos, completo }] ordenado. completo = trae todas las palabras pedidas.
function buscar(indice, texto) {
    const crudo = String(texto || "").trim();
    let escritas = palabrasDe(crudo).filter(p => !RELLENO.has(p)).slice(0, 7).map(p => SINONIMOS[p] || p);
    if (!escritas.length) return [];

    // Codigo (101273, 1010-.250, 7503...): manda sobre las palabras.
    const codigo = llaveCodigo(crudo);
    if (/\d{3}/.test(codigo) && !/\s/.test(crudo)) {
        const hallados = [];
        for (let i = 0; i < indice.filas.length; i++) {
            const cuales = indice.codigos[i];
            const puntos = cuales.includes(codigo) ? 100 : cuales.some(c => c.startsWith(codigo)) ? 60 : 0;
            if (puntos) hallados.push({ i, puntos, completo: true });
        }
        if (hallados.length) return hallados.sort((a, b) => b.puntos - a.puntos || a.i - b.i);
    }

    let porPalabra = escritas.map(p => puntosDe(indice, p));
    // Dos palabras que en realidad son una: "roto martillo".
    if (escritas.length > 1 && escritas.length < 4) {
        const unida = puntosDe(indice, escritas.join(""));
        if (unida.size && porPalabra.some(m => !m.size)) { porPalabra = [unida]; escritas = [escritas.join("")]; }
    }

    // La primera palabra es lo que se busca ("brocha 3"): si existe, todo resultado debe traerla.
    const principal = porPalabra[0];
    const total = new Map();
    for (const mapa of porPalabra) for (const [i, v] of mapa) {
        const t = total.get(i) || { n: 0, puntos: 0 };
        t.n++; t.puntos += v; total.set(i, t);
    }
    if (principal.size) for (const i of [...total.keys()]) if (!principal.has(i)) total.delete(i);
    const pedidas = escritas.length;
    let lista = [...total].map(([i, t]) => ({ i, puntos: t.puntos, n: t.n, completo: t.n === pedidas }));
    // Si nada trae todas, se muestran las que traen mas (una palabra de sobra no debe dejar la pantalla vacia).
    const mejor = lista.reduce((m, x) => Math.max(m, x.n), 0);
    lista = lista.filter(x => x.n === mejor);
    return lista.sort((a, b) => b.puntos - a.puntos || a.i - b.i);
}

module.exports = { construirIndice, buscar, sonido, distancia };
