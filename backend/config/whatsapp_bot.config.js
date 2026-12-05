/**
 * Respuestas automaticas del WhatsApp de NEXO (API de WhatsApp de Meta).
 *
 * Para cambiar que contesta el bot, se edita SOLO este archivo:
 *  - "palabras": si el mensaje del cliente contiene alguna, se usa esa regla.
 *    Se comparan sin mayusculas ni tildes ("Métodos de PAGO" = "metodos de pago").
 *  - "texto": lo que se responde. Se pueden usar estas marcas, que se reemplazan solas:
 *      {catalogo}  link del catalogo publico
 *      {negocio}   nombre del negocio
 *      {horario}   horario cargado en el catalogo
 *      {direccion} direccion cargada en el catalogo
 *  - "imagen": nombre de una imagen en frontend/recursos/img/whatsapp/ (o un link https completo).
 *    Si la imagen no existe, se manda solo el texto.
 *
 * Las reglas se revisan en orden: gana la primera que coincide.
 */
module.exports = {
  // Primer mensaje de un cliente (o el primero despues de 24 horas sin hablar).
  bienvenida: {
    texto:
      "¡Hola! 👋 Gracias por escribir a *{negocio}*.\n\n" +
      "📚 Mirá todos nuestros productos y precios acá:\n{catalogo}\n\n" +
      "También podés escribir:\n" +
      "• *pago* para ver las formas de pago\n" +
      "• *horario* para saber cuándo atendemos\n" +
      "• *ubicación* para saber dónde estamos\n\n" +
      "En breve te responde una persona del equipo 🙂"
  },

  reglas: [
    {
      nombre: "formas_de_pago",
      palabras: [
        "pago", "pagar", "pagos", "transferencia", "transferir", "tarjeta", "efectivo",
        "giro", "billetera", "tigo money", "qr", "alias", "cuenta bancaria", "metodos de pago", "como pago"
      ],
      texto: "💳 Estas son nuestras formas de pago. Cualquier duda, escribinos.",
      imagen: "metodos_pago.jpg"
    },
    {
      nombre: "catalogo",
      palabras: ["catalogo", "productos", "precio", "precios", "lista", "que tienen", "que venden", "stock"],
      texto: "📚 Acá está nuestro catálogo con precios actualizados:\n{catalogo}\n\nPodés armar tu pedido ahí mismo y te llega por WhatsApp."
    },
    {
      nombre: "horario",
      palabras: ["horario", "hora", "abren", "abierto", "cierran", "atienden", "a que hora"],
      texto: "🕒 Nuestro horario: {horario}"
    },
    {
      nombre: "ubicacion",
      palabras: ["ubicacion", "direccion", "donde estan", "donde queda", "local", "como llego", "mapa"],
      texto: "📍 Estamos en: {direccion}"
    },
    {
      nombre: "envios",
      palabras: ["envio", "envios", "delivery", "mandan", "llevan", "entregan"],
      texto: "🛵 Sí, hacemos envíos. Pasanos tu dirección y te decimos el costo."
    }
  ],

  // Si no coincide ninguna regla y no es el primer mensaje, no se responde nada
  // (para que conteste una persona). Poner un texto aca si se quiere responder siempre.
  sinCoincidencia: null,

  // Textos de respaldo si el catalogo no tiene cargado horario o direccion.
  horarioPorDefecto: "consultanos por este medio 🙂",
  direccionPorDefecto: "consultanos por este medio 🙂"
};
