/* Saldo, paquete o internet de una misma compañía. En Taecel cada uno es una "compañía" aparte; aqui se juntan bajo su marca.
   Lo usan la pantalla de la computadora (recargas-view.js) y la del celular (dueno-recargas.js). Ids de getProducts de Taecel. */
(function () {
    const GRUPOS = {
        telcel: [["Saldo", "1"], ["Paquete", "33"], ["Internet", "32"], ["Por tiempo", "220"]],
        bait: [["Saldo", "239"], ["Paquetes", "240"], ["Internet casa", "244"], ["Internet móvil", "281"]],
        c181: [["Saldo", "181"], ["Internet", "360"]]
    };
    const operadoraDe = (marca, carrier, i) => (i === 0 ? marca : "c" + carrier);

    // La marca a la que pertenece un paquete ("c33" es de "telcel"); si ya es la marca o no tiene grupo, ella misma.
    function marcaDe(id) {
        const marca = Object.keys(GRUPOS).find(m => m === id || GRUPOS[m].some(([, c], i) => i > 0 && "c" + c === id));
        return marca || id;
    }

    // Las opciones que de verdad existen en el catalogo, como [etiqueta, operadora]. Con una sola no hay nada que elegir.
    function opciones(id, catalogo) {
        const marca = marcaDe(id);
        const lista = (GRUPOS[marca] || []).map(([nombre, c], i) => [nombre, operadoraDe(marca, c, i), c])
            .filter(([, , c]) => catalogo && catalogo.productos.some(p => p.carrierId === c));
        return lista.length > 1 ? lista.map(([nombre, operadora]) => [nombre, operadora]) : [];
    }

    // Lo que mas se pregunta de un paquete, en corto.
    function resumen(producto) {
        if (!producto || producto.carrierId === "1") return "";
        const d = String(producto.descripcion || "");
        const datos = d.match(/(\d+(?:[.,]\d+)?)\s*(GB|MB)\b/i);
        if (datos) return `${datos[1]} ${datos[2].toUpperCase()}`;
        return /ilimitad/i.test(d) ? "Ilimitado" : "";
    }

    const hijos = Object.values(GRUPOS).flatMap(g => g.slice(1).map(([, c]) => c));

    window.NexoPaquetes = { marcaDe, opciones, resumen, esPaquete: carrierId => hijos.includes(String(carrierId)) };
})();
