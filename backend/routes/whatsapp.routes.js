/**
 * Webhook de la API de WhatsApp: Meta llama aca cada vez que un cliente escribe.
 *   GET  /api/whatsapp/webhook  -> verificacion que hace Meta una sola vez al configurarlo
 *   POST /api/whatsapp/webhook  -> mensajes nuevos
 *
 * Se monta ANTES de express.json() porque necesita el cuerpo crudo para validar la firma de Meta.
 */
const express = require("express");
const bot = require("../services/whatsapp_bot.service");

const router = express.Router();

router.get("/webhook", (req, res) => {
  const mode = req.query["hub.mode"];
  const token = req.query["hub.verify_token"];
  const challenge = req.query["hub.challenge"];
  const esperado = process.env.WHATSAPP_VERIFY_TOKEN;

  if (mode === "subscribe" && esperado && token === esperado) {
    return res.status(200).type("text/plain").send(String(challenge || ""));
  }
  return res.sendStatus(403);
});

router.post("/webhook", express.raw({ type: "*/*", limit: "1mb" }), (req, res) => {
  const raw = Buffer.isBuffer(req.body) ? req.body : Buffer.from("");
  if (!bot.firmaValida(raw, req.get("x-hub-signature-256"))) {
    return res.sendStatus(401);
  }

  let body;
  try {
    body = JSON.parse(raw.toString("utf8") || "{}");
  } catch {
    return res.sendStatus(400);
  }

  // Meta pide respuesta rapida: se confirma enseguida y se contesta al cliente despues.
  res.sendStatus(200);
  bot.procesarAviso(body, req).catch((error) => {
    console.error("[whatsapp] Error procesando mensaje:", error.message);
  });
});

module.exports = router;
