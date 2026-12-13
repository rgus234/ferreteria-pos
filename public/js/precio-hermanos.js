// Precio sugerido por los "hermanos" del mismo negocio: misma marca y mismo tamano, cambia el sabor.
// "Jugo Jumex durazno 335 ml" toma el precio de "Jugo Jumex mango 335 ml". Solo sugiere; nunca escribe nada.
(function (global) {
    const RELLENO = new Set(["de", "del", "la", "el", "los", "las", "con", "sin", "sabor", "para"]);
    const plano = t => String(t || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
    const MEDIDA = /(\d+(?:[.,]\d+)?)\s*(ml|lts?|litros?|l|kgs?|kilos?|grs?|gramos?|g|oz)\b/;

    // "1 L" y "1000 ml" son el mismo tamano.
    function tamano(nombre) {
        const m = plano(nombre).match(MEDIDA);
        if (!m) return "";
        const n = Number(m[1].replace(",", ".")), u = m[2];
        if (u === "ml") return n + "ml";
        if (u.startsWith("l")) return n * 1000 + "ml";
        if (u.startsWith("k")) return n * 1000 + "g";
        if (u === "oz") return n + "oz";
        return n + "g";
    }

    const palabras = nombre => new Set(plano(nombre).replace(MEDIDA, " ").split(/[^a-z0-9ñ]+/).filter(p => p.length > 1 && !/^\d+$/.test(p) && !RELLENO.has(p)));

    function precioDeHermanos(nombre, marca, productos) {
        const medida = tamano(nombre), mias = palabras(nombre), miMarca = plano(marca).trim();
        if (!medida || mias.size < 2) return null;

        const hermanos = (productos || []).filter(p => {
            if (!(Number(p.precio) > 0) || tamano(p.nombre) !== medida) return false;
            const suMarca = plano(p.marca).trim();
            if (miMarca && suMarca && miMarca !== suMarca) return false;
            const suyas = palabras(p.nombre);
            const comunes = [...mias].filter(x => suyas.has(x)).length;
            // Comparten por lo menos 2 palabras y cada uno tiene a lo mas 2 que el otro no (el sabor).
            return comunes >= 2 && mias.size - comunes <= 2 && suyas.size - comunes <= 2;
        });
        if (!hermanos.length) return null;

        const veces = new Map();
        hermanos.forEach(p => veces.set(Number(p.precio), (veces.get(Number(p.precio)) || 0) + 1));
        const [precio, iguales] = [...veces.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0];
        return { precio, iguales, ejemplo: hermanos.find(p => Number(p.precio) === precio).nombre };
    }

    global.precioDeHermanos = precioDeHermanos;
    if (typeof module !== "undefined" && module.exports) module.exports = { precioDeHermanos, tamano };
})(typeof window !== "undefined" ? window : globalThis);
