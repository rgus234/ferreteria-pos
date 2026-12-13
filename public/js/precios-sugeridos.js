// Precios sugeridos por las marcas (abarrotes). Solo orientan: nunca cambian un precio sin que el dueno toque "Usar".
// Fuente: listas pegadas en refrigeradores (Coca-Cola, dic 2026) y lista de precios sugeridos Bimbo (vigente desde oct 2026).
(function (global) {
    const plano = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

    // Contenido en ml o g: "1.5 L" -> 1500, "62.5 g" -> 62.5
    function medida(nombre) {
        const m = plano(nombre).match(/(\d+(?:[.,]\d+)?)\s*(ml|lts?|litros?|l|kg|grs?|g)\b/);
        if (!m) return 0;
        const n = Number(m[1].replace(",", "."));
        return /^(l|lt|lts|litro|litros|kg)$/.test(m[2]) ? Math.round(n * 1000) : n;
    }

    const SABORES = { 250: 10, 400: 15, 500: 15, 600: 22, 1500: 33, 2000: 41, 2500: 50 };

    function bebida(t, ml, n) {
        if (/\blata\b/.test(t)) return 0;
        const retornable = /retornable|vidrio/.test(t) && !/no retornable/.test(t);
        if (/coca.?cola/.test(n)) {
            if (/cherry|cereza|vainilla|cafe/.test(t)) return 0;
            if (/\bzero\b|sin azucar/.test(t)) return { 250: 10, 450: 17, 500: 14, 600: 21, 1500: 32, 2500: 52 }[ml];
            if (ml === 1500) return retornable ? 26 : 34;
            if (ml === 2500) return retornable ? 40 : 54;
            return { 250: 11, 450: 18, 500: 15, 600: 22, 1000: 22, 1250: 26 }[ml];
        }
        if (/\b(fanta|sprite|fresca|mundet)\b/.test(t)) return SABORES[ml];
        if (/\bciel\b/.test(t) && !/sabor|mineral|jamaica|exprim/.test(t)) return { 600: 14, 1000: 16, 1500: 18 }[ml];
        if (/powerade/.test(t)) return { 600: 26, 1000: 35 }[ml];
        if (/flashlyte/.test(t)) return { 625: 24 }[ml];
        if (/del valle/.test(t)) return { 250: 13, 413: 19 }[ml];
        if (/santa clara/.test(t)) return { 180: 12, 1000: 30 }[ml];
        return 0;
    }

    // [palabras que deben estar en el nombre, gramos o ml, precio sugerido]
    const PAN = [
        // pan dulce
        ["crossantine chocolate", 32, 7], ["hotki cajeta", 38, 8], ["rebanada", 55, 10], ["donita espolvoreada", 52.5, 10], ["concha vainilla", 60, 10],
        ["panque nuez", 70, 12], ["mantecada vainilla", 62.5, 12], ["mantechox", 80, 15], ["little bite", 58, 18], ["crossantine chocolate", 96, 18],
        ["nito", 62, 20], ["concha vainilla", 120, 20], ["crossantine hershey", 60, 20], ["bimbunuelo", 99, 22], ["madalena", 93, 22], ["panquecito gota", 140, 22],
        ["donita espolvoreada", 140, 24], ["dona", 158, 24], ["role glass", 205, 24], ["role canela", 180, 24], ["doner", 120, 26], ["nito", 124, 30],
        ["role canela", 365, 44], ["panque marmol", 280, 44], ["panque pasa", 280, 44], ["panque nuez", 280, 44], ["panque hershey", 280, 45], ["julita", 40, 8],
        ["leche nito", 236, 15],
        // panes
        ["tostado mantequilla", 115, 25], ["empanizador", 175, 25], ["pan molido", 210, 25], ["pan tostado", 210, 35], ["tostado brioche", 210, 38],
        ["tostado doble fibra", 250, 38], ["tostado integral", 250, 38], ["pan blanco", 300, 28], ["pan integral", 300, 30], ["media noche", 340, 48],
        ["pan blanco", 620, 52], ["bimbollo", 450, 52], ["pan integral", 620, 54], ["bimbollo", 480, 54], ["pan artesano", 567, 55], ["bimbollo parrillero", 516, 58],
        ["pan linaza", 610, 64], ["cero cero", 610, 64], ["media noche", 510, 66], ["bollo brioche", 465, 65], ["bollo artesano", 640, 68], ["bollo", 960, 99],
        // barras
        ["bran frut", 58, 10], ["multigrano linaza", 32, 12], ["multigrano nuez", 34, 12], ["fruit grain", 67, 15],
        // tortillas, tostadas y totopos
        ["tortilla", 300, 18], ["salma", 90, 24], ["tortillina", 382.5, 25], ["tortilla harina burrera", 500, 29], ["salma", 144, 32], ["tortillina parrillera", 290, 30],
        ["tortilla baja", 580, 36], ["tortillina", 561, 38], ["tortillina burrera", 580, 40], ["salsa", 240, 22],
        ["galleta arroz", 14, 8], ["tostada plana", 175, 26], ["tostadita", 160, 28], ["totopo chilaquil", 280, 32], ["totopo", 280, 30], ["totopo clasico", 200, 33],
        ["tostada ondulada", 360, 37], ["tostada clasica", 216, 38],
        // Wonder y Oroweat
        ["chocotorro", 50, 15], ["dalmata", 55, 15], ["hot dog", 340, 48], ["pan blanco ajonjoli", 567, 54], ["bollo", 540, 65], ["pan ajonjoli", 567, 56], ["hot dog", 526, 58],
        ["100pct integral", 680, 80], ["12 grano", 680, 80], ["pan multigrano", 680, 80], ["buttermilk", 680, 80]
    ];

    // Devuelve { precio, marca } o null.
    function precioSugerido(nombre, marca) {
        const n = plano(nombre);
        const t = `${n} ${plano(marca)}`;
        const cuanto = medida(n);
        if (!cuanto) return null;
        const refresco = bebida(t, cuanto, n);
        if (refresco) return { precio: refresco, marca: "Coca-Cola" };
        // Gana la regla mas especifica (mas palabras): "totopo chilaquil" antes que "totopo".
        const hallado = PAN.filter(([palabras, g]) => g === cuanto && palabras.split(" ").every(p => t.includes(p)))
            .sort((a, b) => b[0].split(" ").length - a[0].split(" ").length)[0];
        return hallado ? { precio: hallado[2], marca: "Bimbo" } : null;
    }

    global.precioSugerido = precioSugerido;
    if (typeof module !== "undefined") module.exports = { precioSugerido, medida };

    if (!global.document) return;

    // Aviso debajo del precio en las tres pantallas donde se edita un producto.
    const CAMPOS = [["nuevoNombre", "nuevaMarca", "precioPublico"], ["dsNombre", null, "dsPrecio"], ["duenoProdNombre", "duenoProdMarca", "duenoProdPrecioPublico"]];
    const abarrotes = () => (global.duenoGiro ? global.duenoGiro.conAbarrotes : typeof global.perfilTieneAbarrotes === "function" && global.perfilTieneAbarrotes());
    const valor = id => (id && document.getElementById(id)?.value) || "";

    function pintar() {
        CAMPOS.forEach(([idNombre, idMarca, idPrecio]) => {
            const precio = document.getElementById(idPrecio);
            if (!precio) return;
            const nota = document.getElementById("sug_" + idPrecio);
            const s = abarrotes() ? precioSugerido(valor(idNombre), valor(idMarca)) : null;
            if (!s || Number(precio.value) === s.precio) { nota?.remove(); return; }
            const texto = `${s.marca} sugiere $${s.precio}`;
            if (nota) { if (nota.dataset.texto === texto) return; nota.remove(); }
            const p = document.createElement("small");
            p.id = "sug_" + idPrecio;
            p.dataset.texto = texto;
            p.style.cssText = "display:flex;gap:8px;align-items:center;margin:4px 0;font-size:13px;opacity:.85";
            p.innerHTML = `<span></span><button type="button" style="width:auto;margin:0;padding:3px 10px;font-size:13px">Usar</button>`;
            p.firstChild.textContent = texto;
            p.lastChild.addEventListener("click", e => {
                e.preventDefault();
                precio.value = s.precio;
                precio.dispatchEvent(new Event("input", { bubbles: true }));
                precio.dispatchEvent(new Event("change", { bubbles: true }));
                pintar();
            });
            (precio.closest(".ds-caja") || precio).insertAdjacentElement("afterend", p);
        });
    }

    let pendiente = false;
    const revisar = () => { if (pendiente) return; pendiente = true; setTimeout(() => { pendiente = false; pintar(); }, 150); };
    ["input", "focusin", "change"].forEach(e => document.addEventListener(e, revisar, true));
    document.addEventListener("click", revisar, true);
})(typeof window !== "undefined" ? window : globalThis);
