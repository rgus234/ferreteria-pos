---
titulo: Cómo dar un descuento en una venta
resumen: Aplica un descuento por porcentaje o por monto, y cuándo Nexo pide el PIN de un administrador.
funcion: pos-descuentos
donde: Punto de venta > Agregar descuento (F5)
orden: 40
---
![Carrito con el panel Agregar descuento abierto para elegir porcentaje o monto](/site/ayuda/img/pos-descuento.webp)

## Pasos
1. Agrega los productos al carrito.
2. Toca **Agregar descuento** (o presiona **F5**).
3. Elige el tipo: **porcentaje** o **monto** fijo.
4. Escribe el valor. Nexo muestra el subtotal, el descuento y el total.
5. Cobra normalmente.

## Reglas del descuento
- **Porcentaje:** nunca pasa de 100 %.
- **Monto:** nunca puede ser mayor que el subtotal de la venta.
- El descuento se aplica a toda la venta, no a un solo producto.
- Un descuento no puede ser negativo.

## Cuándo pide PIN de administrador
Si el descuento es del **20 % o más** del subtotal, al cobrar Nexo muestra **"Autorización requerida: este descuento necesita el PIN de un administrador"**. Quien cobra escribe el PIN y el servidor comprueba que sea de un administrador de verdad. Si se cancela, la venta completa se cancela; no se cobra a medias.

> Consejo: esto protege tu caja. Los descuentos grandes solo los autoriza quien tiene PIN de administrador.

## Ejemplo con números

Compra de **$850** en total.
- Descuento de **10 %**: se restan **$85** y el total es **$765**. No pide PIN.
- Descuento de **monto $50**: el total es **$800**.
- Descuento de **20 %**: son **$170** (total **$680**). Como llega al 20 %, Nexo pide el **PIN de un administrador**.

## Relacionado
- [Niveles de precio (público, medio mayoreo, distribuidor)](/ayuda/ventas/niveles-de-precio)
