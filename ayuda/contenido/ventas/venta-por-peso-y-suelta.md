---
titulo: Vender por peso, por importe o por pieza suelta
resumen: Cobra kilos, litros o metros con decimales, vende una pieza de una bolsa o caja, y usa la báscula si tienes una.
funcion: pos-venta-suelta, pos-bascula
donde: Punto de venta > al agregar un producto por kilo, litro, metro o suelto
orden: 80
---
![Ventana que pregunta cuántos kilos lleva el cliente, con botones rápidos](/site/ayuda/img/pos-peso.webp)

## Productos por kilo, litro, metro o gramo
Cuando agregas un producto que se vende por unidad decimal, Nexo abre una ventana que pregunta la cantidad ("¿cuántos kilos?", "¿cuántos litros?").

1. Agrega el producto al carrito.
2. En la ventana, escribe la cantidad (puede llevar decimales, por ejemplo 0.250) o toca los botones rápidos: **¼, ½, ¾, 1, 2** kg. Los botones suman: ½ + ½ = 1 kg.
3. Toca **Agregar al carrito**.

Nexo no lee la báscula por sí solo: tú escribes el número. Con o sin báscula conectada funciona igual.

## Vender por importe ("quiero $50 de jamón")
Si tu negocio tiene la función nueva **Báscula** encendida, la ventana tiene la opción de vender por **importe**: escribes cuánto quiere gastar el cliente y Nexo calcula el peso que corresponde. Si tienes una báscula conectada, una barra va de rojo a verde conforme el peso se acerca a la meta, y se cobra lo que pidió el cliente cuando estás dentro de 3 %.

## Conectar una báscula
Con la función **Báscula** encendida, en la ventana de peso toca **Conectar báscula**, elige la velocidad que indica tu báscula y usa **Usar este peso** para pasar el peso al carrito. Nexo entiende los formatos más comunes de báscula por puerto serie o USB. Para quitarla, toca **Desconectar**.

## Productos que se venden por pieza suelta o completos
Si un producto viene en bolsa o caja pero también se vende por pieza (por ejemplo un bulto de croquetas que se vende por kilo), al agregarlo Nexo pregunta **"¿Cómo lo quiere vender?"**:
- **La presentación cerrada**, tal como viene.
- **Por pieza o por kilo suelto**: escribes cuántas.

Cada forma tiene sus propios tres precios (público, medio mayoreo y distribuidor). El inventario descuenta lo que vendiste: un kilo suelto descuenta un kilo del bulto, con decimales.

## Etiquetas de báscula
Si tu báscula imprime etiquetas con código de barras del peso o del importe, Nexo las lee al escanearlas y cobra el producto directo.

## Ejemplo con números

Producto a **$48 el kilo**.
- El cliente pide **250 gramos**: escribes **0.250** y Nexo cobra **$12.00**.
- El cliente pide **un kilo y medio**: escribes **1.5** y son **$72.00**.
- Con venta por **importe** (función Báscula): si quiere gastar **$30**, Nexo calcula **0.625 kg**.

## Relacionado
- [Cómo hacer y cobrar una venta](/ayuda/ventas/cobrar-una-venta)
