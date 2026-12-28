// En que renglon y columna de la tabla va cada producto: la pieza (o el nombre sin medida) y su medida.
const { FAMILIAS, normalizar } = require("./surtido-calculo");

const NUM = "(?:\\d+[- ]\\d+\\/\\d+|\\d+\\/\\d+|\\d+(?:\\.\\d+)?)";
const PULG = "(?:''|'|\"|”|″|\\s*pulg\\b)";
const PATRONES = [
    ["par", new RegExp(`(${NUM})\\s*${PULG}?\\s*[x×]\\s*(${NUM})\\s*${PULG}`, "i")],
    ["pulg", new RegExp(`(${NUM})\\s*${PULG}`, "i")],
    ["unidad", /(\d+(?:\.\d+)?)\s*(mm|cm|mts?|m|ml|lts?|l|kg|grs?|g|oz|amp|a|w|v|hp)\b(?!\s*\d)/i],
    ["calibre", /\b(?:cal(?:ibre)?\.?|awg)\s*(\d+)\b/i],
    ["numero", /(?:#|\bno\.\s*)(\d+)\b/i],
    ["talla", /(?:\btalla\s*|,\s*)(xxg|xg|xch|ch|m|g)\b(?!\s*[\/\d])/i],
    ["fraccion", /(?<![\d\/])(\d+[- ]\d+\/\d+|\d+\/\d+)(?![\d\/])/]
];
const TALLAS = { xch: 1, ch: 2, m: 3, g: 4, xg: 5, xxg: 6 };

function valor(texto) {
    const t = String(texto).trim();
    const compuesto = t.match(/^(\d+)[- ](\d+)\/(\d+)$/);
    if (compuesto) return Number(compuesto[1]) + Number(compuesto[2]) / Number(compuesto[3]);
    const fraccion = t.match(/^(\d+)\/(\d+)$/);
    return fraccion ? Number(fraccion[1]) / Number(fraccion[2]) : Number(t) || 0;
}

const bonito = texto => String(texto).trim().replace(/[- ]?1\/2$/, "½").replace(/[- ]?1\/4$/, "¼").replace(/[- ]?3\/4$/, "¾");
const pulgadas = texto => `${bonito(texto)}"`;

// La medida escrita en el nombre: etiqueta para la columna, valor para ordenar y el texto a quitar.
function medidaDelNombre(nombre) {
    for (const [tipo, re] of PATRONES) {
        const m = String(nombre).match(re);
        if (!m) continue;
        const base = { texto: m[0] };
        if (tipo === "par") return { ...base, col: `${bonito(m[1])}×${bonito(m[2])}"`, orden: valor(m[1]) + valor(m[2]) / 1000 };
        if (tipo === "pulg" || tipo === "fraccion") return { ...base, col: pulgadas(m[1]), orden: valor(m[1]) };
        if (tipo === "unidad") return { ...base, col: `${m[1]} ${m[2].toLowerCase()}`, orden: Number(m[1]) };
        if (tipo === "calibre") return { ...base, col: `cal. ${m[1]}`, orden: Number(m[1]) };
        if (tipo === "numero") return { ...base, col: `#${m[1]}`, orden: Number(m[1]) };
        const talla = m[1].toLowerCase();
        return { ...base, col: talla.toUpperCase(), orden: TALLAS[talla] };
    }
    return null;
}

const MM_PPR = { 20: "1/2", 25: "3/4", 32: "1", 40: "1-1/4", 50: "1-1/2", 63: "2" };

function limpiar(texto) {
    return String(texto).replace(/\([^)]*\)/g, " ").replace(/\bde\s*(?=,|$)|\bde\s+(?=con\b)/gi, "").replace(/\s+,/g, ",").replace(/(,\s*)+,/g, ",").replace(/\s{2,}/g, " ").replace(/^[\s,x×-]+|[\s,x×-]+$/g, "").trim();
}

// Que variante es (no es lo mismo un codo sanitario que uno hidraulico de la misma medida).
function variante(n) {
    return [["sanitario", /sanitari/], ["conduit", /conduit/], ["cédula 80", /ced(ula)?\.?\s*80/], ["flexible", /flexible/]]
        .filter(([, re]) => re.test(n)).map(([t]) => t).join(" ");
}

function posicion(nombre, familia) {
    const n = normalizar(nombre);
    let medida = medidaDelNombre(nombre);
    const sinMedida = () => limpiar(medida ? String(nombre).replace(medida.texto, " ") : nombre) || String(nombre);

    if (familia === "conexiones" || familia === "tuberia") {
        const mm = !/['"”]|\d\/\d/.test(nombre) && n.match(/(?<![\d.])(20|25|32|40|50|63)\s*mm/);
        if (mm) medida = { col: pulgadas(MM_PPR[mm[1]]), orden: valor(MM_PPR[mm[1]]), texto: mm[0] };
        else if (medida && /mm$/.test(medida.col) && MM_PPR[parseInt(medida.col, 10)]) medida = { ...medida, col: pulgadas(MM_PPR[parseInt(medida.col, 10)]), orden: valor(MM_PPR[parseInt(medida.col, 10)]) };
        const pieza = familia === "tuberia" ? { titulo: "Tubo" } : FAMILIAS.ppr.piezas.find(p => p.clave !== "tubo" && p.es(n));
        const fila = pieza ? [pieza.titulo, variante(n)].filter(Boolean).join(" ") : sinMedida();
        return { fila, col: medida?.col || "Sin medida", orden: medida ? medida.orden : 999 };
    }

    if (familia === "pijas") {
        const calibre = n.match(/#\s*(\d+)/)?.[1];
        // El largo es lo que va despues de la "x"; el diametro se queda en el renglon.
        const largo = String(nombre).match(new RegExp(`[x×]\\s*(${NUM})\\s*${PULG}`, "i")) || String(nombre).match(new RegExp(`\\s(${NUM})\\s*${PULG}`, "i"));
        const cabeza = [["plana", /plana/], ["hexagonal", /hexagonal/], ["redonda", /redonda/], ["fijadora", /fijadora/], ["cruz", /cabeza cruz/]].find(([, re]) => re.test(n))?.[0];
        // Sin calibre, cada una en su renglon (no se revuelven tornillos distintos).
        if (largo) return { fila: calibre ? [`#${calibre}`, cabeza].filter(Boolean).join(" · ") : limpiar(String(nombre).replace(largo[0], " ")), col: pulgadas(largo[1]), orden: valor(largo[1]) };
    }

    return { fila: sinMedida(), col: medida?.col || "Única", orden: medida ? medida.orden : 999 };
}

module.exports = { posicion, medidaDelNombre };
