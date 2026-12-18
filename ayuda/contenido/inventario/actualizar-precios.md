---
titulo: Actualizar precios de varios productos a la vez
resumen: Sube o baja precios por marca, categoría o proveedor, con vista previa, historial y botón para deshacer un lote completo.
funcion: inv-precios-lote
donde: Inventario > Actualizar precios
orden: 160
---
![Pantalla Actualizar precios con qué productos y qué cambia](/site/ayuda/img/precios-lote.webp)

## Para qué sirve
Cuando sube tu proveedor o quieres ajustar una marca completa, no tienes que editar producto por producto.

> Ojo: es una **función nueva** (**precios_lote**, en Nexo > Funciones nuevas).

## Pasos
1. **¿Qué productos?** Elige: **Por marca**, **Por categoría**, **Por proveedor**, **Los elijo yo** o **Todos**.
2. **¿Qué cambia?** Elige qué precio (**Precio de venta** o **Costo**) y **cómo**:
   - **Subir %** o **Bajar %**
   - **Subir $** o **Bajar $**
   - **Precio fijo**
   - **Costo + ganancia %** (el precio se calcula sobre el costo)
3. **Redondeo:** sin redondeo, al peso, a 50 centavos, múltiplo de 5 o múltiplo de 10.
4. Toca **Ver cómo quedaría**. La **vista previa** muestra cada producto con su cambio. Si ningún precio se mueve, Nexo lo avisa.
5. Escribe un **motivo** (opcional, para recordarlo) y aplica.

## Con la lista de tu proveedor
Puedes **pegar la lista de tu proveedor**: una línea por producto, con el **código de barras** y luego el **precio nuevo**. Sirve copiar desde Excel o subir un archivo `.csv`. Indica qué precio es.

## Historial y deshacer
Cada lote queda en el historial. Con **Deshacer** regresas todo el lote a sus precios anteriores. También puedes buscar un producto para ver cómo ha cambiado su precio.

## Ejemplo con números

Un producto cuesta **$80** y su costo es **$60**.
- **Subir 10 %:** el precio nuevo es **$88**.
- **Subir $5:** el precio nuevo es **$85**.
- **Costo + ganancia 30 %:** $60 + 30 % = **$78**.
- **Precio fijo $90:** queda en **$90**.

Siempre ves la vista previa antes de aplicar.

## Relacionado
- [Niveles de precio](/ayuda/ventas/niveles-de-precio)
