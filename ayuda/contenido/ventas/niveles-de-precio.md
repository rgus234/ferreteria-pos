---
titulo: Precio público, medio mayoreo y distribuidor
resumen: Cobra a cada cliente con el precio que le corresponde cambiando el "Precio aplicado" de la venta.
funcion: pos-niveles-precio
donde: Punto de venta > Precio aplicado (F7)
orden: 50
---
## Para qué sirve
Un producto puede tener hasta tres precios de venta. En el carrito eliges cuál aplicar a toda la venta.

## Los tres niveles
- **Público:** el precio normal del mostrador.
- **Medio mayoreo:** para quien compra más o es cliente frecuente.
- **Mayoreo / distribuidor:** el precio más bajo, para distribuidores.

## Pasos
1. Agrega los productos al carrito.
2. En **Precio aplicado**, toca el nivel que quieras (o presiona **F7**). El nivel activo se ve resaltado.
3. Los precios del carrito se recalculan con ese nivel.
4. Cobra normalmente.

> Ojo: si un producto no tiene capturado el precio del nivel que elegiste, Nexo cobra su **precio público** (nunca inventa uno). Captura los tres precios en el producto para que el nivel funcione en todo tu catálogo.

**Con qué nivel empieza cada venta:** si la venta no tiene cliente, arranca con el nivel que tu negocio tiene configurado por defecto (el mismo para todas las cajas).

Los productos que se venden sueltos (por pieza o por kilo) tienen sus propios tres precios, y se aplican igual.

## Precio por cantidad (mayoreo automático)
Además de los tres niveles, cada producto puede tener hasta **3 precios por cantidad**: "desde N piezas, a $X cada una". El carrito baja el precio **solo**, cuando el cliente llega a esa cantidad; no tienes que cambiar de nivel.

1. Abre el producto para editarlo (o agrégalo) y busca **Precio por cantidad (opcional)**.
2. Escribe **desde cuántas piezas** y **el precio por pieza**. Puedes poner hasta 3 renglones, de menor a mayor cantidad.
3. Guarda. En el carrito, al llegar a esa cantidad el renglón cambia solo al nuevo precio.

Reglas:
- La cantidad debe ser mayor a 1 y el precio mayor a $0. Las cantidades van de menor a mayor.
- Si el nivel del cliente (por ejemplo distribuidor) ya da un precio más barato, Nexo respeta **el más barato**.
- Si cambias el precio a mano en el carrito, o el producto se vende suelto, Nexo no lo toca.
- Un producto sin precios por cantidad se cobra como siempre.

**Ejemplo:** una pieza a **$15** con estos precios por cantidad: desde **6** a **$14** y desde **10** a **$12.80**.
- Llevan 5 piezas: $15 c/u = **$75**.
- Llevan 6 piezas: $14 c/u = **$84**.
- Llevan 10 piezas: $12.80 c/u = **$128**.

## Dónde se capturan los precios
Al agregar o editar un producto, y al recibir mercancía, donde puedes editar los tres precios por producto.

## Ejemplo con números

Un producto con precio **público $100**, **medio mayoreo $90** y **distribuidor $80**. Se venden 10 piezas:
- Nivel **Público:** $1,000.
- Nivel **Medio mayoreo:** $900.
- Nivel **Distribuidor:** $800.

Si ese producto no tuviera capturado el precio de medio mayoreo, Nexo cobraría los $100 del público.

## Relacionado
- [Descuentos](/ayuda/ventas/descuentos)
