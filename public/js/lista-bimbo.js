// Productos de la lista de precios de Bimbo (octubre 2026). Cuando se escanea un codigo que Nexo no conoce, la alta rapida
// ofrece "¿Es alguno de estos?"; al guardar, el codigo queda aprendido (listas-proveedor-server.js). Aqui NO va el precio de mayoreo.
(function () {
    // [numero, nombre, marca, precio sugerido, tiene foto]
    const DATOS = [
        [1,"Crossantines Chocolate 32 g","Bimbo",7,1],
        [2,"Hotkis Cajeta 38 g","Bimbo",8,1],
        [3,"Rebanada 2 Piezas 55 g","Bimbo",10,1],
        [4,"Donitas Espolvoreadas 52.5 g","Bimbo",10,1],
        [5,"Concha Vainilla 60 g","Bimbo",10,1],
        [6,"Mini Panqué Nuez 70 g","Bimbo",12,1],
        [7,"Mantecadas Vainilla 2 Piezas 62.5 g","Bimbo",12,1],
        [8,"Mantechox Hershey's 80 g","Bimbo",15,0],
        [9,"Little Bites Sorpresa 58 g","Bimbo",18,1],
        [10,"Crossantines Chocolate 3 Piezas 96 g","Bimbo",18,1],
        [11,"Nito 62 g","Bimbo",20,1],
        [12,"Conchas Vainilla 2 Piezas 120 g","Bimbo",20,1],
        [13,"Crossantines Minis Hershey's 60 g","Bimbo",20,1],
        [14,"Bimbuñuelos 6 Piezas 99 g","Bimbo",22,1],
        [15,"Madalenas 3 Piezas 93 g","Bimbo",22,1],
        [16,"Panquecito Gota Choc 2 Piezas 140 g","Bimbo",22,1],
        [17,"Donitas Espolvoreadas 8 Piezas 140 g","Bimbo",24,1],
        [18,"Donas 6 Piezas 158 g","Bimbo",24,1],
        [19,"Roles Glass 3 Piezas 205 g","Bimbo",24,1],
        [20,"Roles Canela 3 Piezas 180 g","Bimbo",24,1],
        [21,"Doners 5 Piezas 120 g","Bimbo",26,1],
        [22,"Duo Nito 124 g","Bimbo",30,1],
        [23,"Roles Canela 6 Piezas 365 g","Bimbo",44,1],
        [24,"Panqué Mármol 280 g","Bimbo",44,1],
        [25,"Panqué con Pasas 280 g","Bimbo",44,1],
        [26,"Panqué con Nuez 280 g","Bimbo",44,1],
        [27,"Panqué Relleno Hershey's 280 g","Bimbo",45,1],
        [28,"Julita Empanada Cajeta 40 g","Bimbo",8,0],
        [29,"Leche Nito 236 ml","Bimbo",15,1],
        [30,"Tostado Mantequilla 115 g","Bimbo",25,1],
        [31,"Galleta Molida Bimbo Empanizador Crujiente 175 g","Bimbo",25,1],
        [32,"Pan Molido Bimbo Clásico 210 g","Bimbo",25,1],
        [33,"Pan Tostado Bimbo Clásico 210 g","Bimbo",35,1],
        [34,"Tostado Brioche 210 g","Bimbo",38,1],
        [35,"Pan Tostado Bimbo Doble Fibra 250 g","Bimbo",38,1],
        [36,"Pan Tostado Bimbo Integral 250 g","Bimbo",38,1],
        [37,"Pan Blanco 300 g","Bimbo",28,0],
        [38,"Pan Integral 300 g","Bimbo",30,1],
        [39,"Pan para Hot Dog Bimbo Medias Noches 340 g","Bimbo",48,1],
        [40,"Pan Blanco Bimbo 620 g","Bimbo",52,1],
        [41,"Pan para Hamburguesas Bimbo Bimbollos 450 g","Bimbo",52,1],
        [42,"Pan Integral Bimbo 620 g","Bimbo",54,1],
        [43,"Bimbollos Super 6 Piezas 480 g","Bimbo",54,1],
        [44,"Pan Blanco Bimbo Artesano Original 567 g","Bimbo",55,1],
        [45,"Bimbollo Parrillero 516 g","Bimbo",58,1],
        [46,"Pan Multigrano Bimbo Linaza 610 g","Bimbo",64,1],
        [47,"Pan Integral Bimbo Cero Cero 610 g","Bimbo",64,1],
        [48,"Medias Noches Bimbo 12 Piezas 510 g","Bimbo",66,0],
        [49,"Pan para Hamburguesas Bimbo Bimbollos Brioche 465 g","Bimbo",65,1],
        [50,"Bollos Bimbo Artesano 640 g","Bimbo",68,1],
        [51,"Bimbollos Super 12 Piezas 960 g","Bimbo",99,1],
        [52,"Bran Frut 58 g","Bimbo",10,1],
        [53,"Multigrano Linaza 32 g","Bimbo",12,1],
        [54,"Multigrano Nuez 34 g","Bimbo",12,1],
        [55,"Fruit Grain 67 g","Bimbo",15,0],
        [56,"Tortilla Del Hogar 15 Piezas 300 g","Del Hogar",18,1],
        [57,"Tostaditas de Maíz Blanco Sanissimo Salmas Horneadas 90 g","Sanissimo",24,1],
        [58,"Tortillinas Tía Rosa 382.5 g","Tía Rosa",25,1],
        [59,"Tortillas Burreras Del Hogar 500 g","Del Hogar",29,0],
        [60,"Tostaditas Horneadas Sanissimo Salmas con Sal de Mar 144 g","Sanissimo",32,1],
        [61,"Tortillinas Parrilleras Tía Rosa 290 g","Tía Rosa",30,1],
        [62,"Tortilla La Baja Del Hogar 580 g","Del Hogar",36,1],
        [63,"Tortillas de Harina Tía Rosa Tortillinas 561 g","Tía Rosa",38,1],
        [64,"Tortillinas Burreras Tía Rosa 580 g","Tía Rosa",40,1],
        [65,"Salsa Del Hogar 240 g","Del Hogar",22,1],
        [66,"Galletas de Arroz y Quinoa Sanissimo 14 g","Sanissimo",8,0],
        [67,"Tostadas Planas Milpa Real 175 g","Milpa Real",26,1],
        [68,"Tostaditas Horneadas Sanissimo 160 g","Sanissimo",28,1],
        [69,"Totopos para Chilaquiles Milpa Real 280 g","Milpa Real",32,0],
        [70,"Totopos Del Hogar 280 g","Del Hogar",30,1],
        [71,"Totopos Horneados Sanissimo 200 g","Sanissimo",33,1],
        [72,"Tostadas Onduladas Milpa Real 360 g","Milpa Real",37,0],
        [73,"Tostada Clasica Sanissimo 216 g","Sanissimo",38,1],
        [74,"Chocotorro Wonder 50 g","Wonder",15,1],
        [75,"Dálmata Wonder 55 g","Wonder",15,1],
        [76,"Pan para Hot Dog Wonder 340 g","Wonder",48,1],
        [77,"Pan Blanco Wonder Super con Ajonjolí 567 g","Wonder",54,1],
        [78,"Super Bollos Wonder 540 g","Wonder",65,1],
        [79,"Pan Integral Wonder 100 con Ajonjolí 567 g","Wonder",56,1],
        [80,"Pan Super Hot Dogs 8 Piezas 526 g","Bimbo",58,1],
        [81,"Pan Oroweat Integral 100pct 680 g","Oroweat",80,1],
        [82,"Pan Multigrano Oroweat 12 Granos Y Semillas 680 g","Oroweat",80,1],
        [83,"Pan Multigrano Oroweat Granos Enteros 680 g","Oroweat",80,1],
        [84,"Pan Oroweat Mantequilla ButterMilk 680 g","Oroweat",80,1]
    ];
    const LISTA = DATOS.map(([n, nombre, marca, precio, foto]) => ({ n, nombre, marca, precio, foto: foto ? `img/lista-bimbo/${n}.jpg` : "" }));
    const plano = t => String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

    // Cada palabra tecleada tiene que empezar alguna palabra del nombre o de la marca: "pan tost" encuentra "Pan Tostado".
    function buscarEnLista(texto, maximo = 8) {
        const pedidas = plano(texto).split(/[^a-z0-9.]+/).filter(Boolean);
        if (pedidas.join("").length < 3) return [];
        return LISTA.filter(p => {
            const hay = plano(p.nombre + " " + p.marca).split(/[^a-z0-9.]+/);
            return pedidas.every(q => hay.some(h => h.startsWith(q)));
        }).sort((a, b) => Boolean(b.foto) - Boolean(a.foto)).slice(0, maximo);
    }

    const api = { LISTA_BIMBO: LISTA, buscarEnLista };
    if (typeof module !== "undefined" && module.exports) module.exports = api;
    if (typeof window !== "undefined") Object.assign(window, api);
})();
