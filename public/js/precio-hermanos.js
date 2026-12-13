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

    // Los "otros sabores" de un producto: mismo tamano y marca, y el nombre solo cambia en el sabor.
    function hermanosDe(nombre, marca, productos) {
        const medida = tamano(nombre), mias = palabras(nombre), miMarca = plano(marca).trim();
        if (!medida || mias.size < 2) return [];

        return (productos || []).filter(p => {
            if (!(Number(p.precio) > 0) || tamano(p.nombre) !== medida) return false;
            const suMarca = plano(p.marca).trim();
            if (miMarca && suMarca && miMarca !== suMarca) return false;
            const suyas = palabras(p.nombre);
            const comunes = [...mias].filter(x => suyas.has(x)).length;
            const sobran = Math.max(mias.size - comunes, suyas.size - comunes);
            // Dos palabras en comun y a lo mas dos distintas (el sabor). Con la misma marca capturada basta una: "Jumex mango" / "Jumex durazno".
            return (comunes >= 2 && sobran <= 2) || (comunes === 1 && sobran <= 1 && miMarca !== "" && suMarca === miMarca);
        });
    }

    function precioDeHermanos(nombre, marca, productos) {
        const hermanos = hermanosDe(nombre, marca, productos);
        if (!hermanos.length) return null;

        const veces = new Map();
        hermanos.forEach(p => veces.set(Number(p.precio), (veces.get(Number(p.precio)) || 0) + 1));
        const [precio, iguales] = [...veces.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0];
        return { precio, iguales, ejemplo: hermanos.find(p => Number(p.precio) === precio).nombre };
    }

    global.precioDeHermanos = precioDeHermanos;
    global.hermanosDe = hermanosDe;
    if (typeof module !== "undefined" && module.exports) module.exports = { precioDeHermanos, hermanosDe, tamano };
})(typeof window !== "undefined" ? window : globalThis);
