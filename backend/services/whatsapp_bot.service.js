/**
 * Bot de respuestas automaticas por la API de WhatsApp (WhatsApp Cloud API de Meta).
 *
 * Meta avisa cada mensaje nuevo a /api/whatsapp/webhook y aca se decide que contestar
 * segun config/whatsapp_bot.config.js.
 *
 * Variables del servidor (Render o backend/.env):
 *   WHATSAPP_TOKEN            token de acceso de Meta (el de prueba vence en 24 h)
 *   WHATSAPP_PHONE_NUMBER_ID  "Phone Number ID" que muestra Meta (no es el numero de telefono)
 *   WHATSAPP_VERIFY_TOKEN     palabra secreta inventada; se pone igual en Meta al configurar el webhook
 *   WHATSAPP_APP_SECRET       (opcional, recomendado) "Clave secreta de la app" en Meta, para validar
 *                             que los avisos vienen realmente de Meta
 *   PUBLIC_URL                (opcional) direccion publica, ej. https://libreria-sys.onrender.com
 */
const crypto = require("crypto");
const fs = require("fs");
const path = require("path");
const axios = require("axios");
const db = require("../db");
const { getDefaultPublishedSlug, getConfigBySlug } = require("./catalogo.service");
const botConfig = require("../config/whatsapp_bot.config");

const GRAPH_VERSION = process.env.WHATSAPP_GRAPH_VERSION || "v25.0";
const IMG_DIR = path.join(__dirname, "../../frontend/recursos/img/whatsapp");
const VENTANA_BIENVENIDA_MS = 24 * 60 * 60 * 1000;

// Ultima vez que se hablo con cada cliente (en memoria: si el servidor se reinicia,
// el proximo mensaje de cada cliente vuelve a recibir la bienvenida, lo cual esta bien).
const ultimoContacto = new Map();
// Ids de mensajes ya procesados: Meta a veces reenvia el mismo aviso.
const procesados = new Map();

function estaConfigurado() {
  return Boolean(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);
}

/** Minusculas, sin tildes ni signos, espacios simples. */
function normalizar(texto) {
  return String(texto || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9ñ\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function contienePalabra(textoNormalizado, palabra) {
  const p = normalizar(palabra);
  if (!p) return false;
  // Palabra completa (o frase completa), para que "pago" no coincida dentro de "pagoda".
  const escapada = p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|\\s)${escapada}(\\s|$)`).test(textoNormalizado);
}

function buscarRegla(texto, reglas = botConfig.reglas) {
  const t = normalizar(texto);
  if (!t) return null;
  return (reglas || []).find((regla) => (regla.palabras || []).some((p) => contienePalabra(t, p))) || null;
}

/** Decide que responder. Devuelve { texto, imagen } o null para no responder. */
function decidirRespuesta(texto, { esPrimerMensaje } = {}) {
  const regla = buscarRegla(texto);
  if (regla) {
    if (esPrimerMensaje && botConfig.bienvenida) {
      // Primer mensaje que ademas pregunta algo: va la bienvenida y despues la respuesta puntual.
      return [botConfig.bienvenida, regla];
    }
    return [regla];
  }
  if (esPrimerMensaje && botConfig.bienvenida) return [botConfig.bienvenida];
  if (botConfig.sinCoincidencia) return [botConfig.sinCoincidencia];
  return [];
}

function rellenar(texto, datos) {
  return String(texto || "")
    .replace(/\{catalogo\}/g, datos.catalogo || "")
    .replace(/\{negocio\}/g, datos.negocio || "NEXO")
    .replace(/\{horario\}/g, datos.horario || botConfig.horarioPorDefecto || "")
    .replace(/\{direccion\}/g, datos.direccion || botConfig.direccionPorDefecto || "");
}

function urlPublica(req) {
  const base = String(process.env.PUBLIC_URL || "").trim().replace(/\/+$/, "");
  if (base) return base;
  if (process.env.RENDER_EXTERNAL_URL) return String(process.env.RENDER_EXTERNAL_URL).replace(/\/+$/, "");
  if (req) return `${req.protocol}://${req.get("host")}`;
  return "";
}

async function datosDelNegocio(baseUrl) {
  try {
    const slug = await getDefaultPublishedSlug(db);
    const cfg = slug ? await getConfigBySlug(db, slug) : null;
    return {
      catalogo: slug ? `${baseUrl}/catalogo/${encodeURIComponent(slug)}` : `${baseUrl}/catalogo`,
      negocio: cfg?.nombre_publico || "NEXO",
      horario: cfg?.horario || "",
      direccion: cfg?.direccion || ""
    };
  } catch (error) {
    console.error("[whatsapp] No se pudieron leer los datos del catalogo:", error.message);
    return { catalogo: `${baseUrl}/catalogo`, negocio: "NEXO", horario: "", direccion: "" };
  }
}

function urlImagen(imagen, baseUrl) {
  if (!imagen) return "";
  if (/^https?:\/\//i.test(imagen)) return imagen;
  const archivo = path.basename(imagen);
  if (!fs.existsSync(path.join(IMG_DIR, archivo))) {
    console.warn(`[whatsapp] Falta la imagen ${archivo} en frontend/recursos/img/whatsapp/: se manda solo el texto.`);
    return "";
  }
  return `${baseUrl}/recursos/img/whatsapp/${encodeURIComponent(archivo)}`;
}

async function enviar(payload) {
  const url = `https://graph.facebook.com/${GRAPH_VERSION}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`;
  try {
    await axios.post(
      url,
      { messaging_product: "whatsapp", recipient_type: "individual", ...payload },
      { headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}` }, timeout: 15000 }
    );
    return true;
  } catch (error) {
    const detalle = error.response?.data?.error?.message || error.message;
    console.error("[whatsapp] No se pudo enviar el mensaje:", detalle);
    return false;
  }
}

function enviarTexto(para, texto) {
  return enviar({ to: para, type: "text", text: { preview_url: true, body: texto } });
}

function enviarImagen(para, link, caption) {
  return enviar({ to: para, type: "image", image: { link, caption } });
}

/** Valida la firma X-Hub-Signature-256 que pone Meta (solo si hay WHATSAPP_APP_SECRET). */
function firmaValida(rawBody, firma) {
  const secreto = process.env.WHATSAPP_APP_SECRET;
  if (!secreto) return true;
  if (!rawBody || !firma) return false;
  const esperada = "sha256=" + crypto.createHmac("sha256", secreto).update(rawBody).digest("hex");
  const a = Buffer.from(esperada);
  const b = Buffer.from(String(firma));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function yaProcesado(id) {
  if (!id) return false;
  const ahora = Date.now();
  for (const [k, t] of procesados) if (ahora - t > VENTANA_BIENVENIDA_MS) procesados.delete(k);
  if (procesados.has(id)) return true;
  procesados.set(id, ahora);
  return false;
}

/** Saca los mensajes de texto entrantes del aviso de Meta. */
function extraerMensajes(body) {
  const mensajes = [];
  for (const entry of body?.entry || []) {
    for (const change of entry?.changes || []) {
      const value = change?.value || {};
      for (const m of value.messages || []) {
        let texto = "";
        if (m.type === "text") texto = m.text?.body || "";
        else if (m.type === "button") texto = m.button?.text || "";
        else if (m.type === "interactive") {
          texto = m.interactive?.button_reply?.title || m.interactive?.list_reply?.title || "";
        }
        mensajes.push({ id: m.id, de: m.from, tipo: m.type, texto });
      }
    }
  }
  return mensajes;
}

async function procesarAviso(body, req) {
  if (!estaConfigurado()) {
    console.warn("[whatsapp] Llego un mensaje pero faltan WHATSAPP_TOKEN / WHATSAPP_PHONE_NUMBER_ID.");
    return;
  }
  const mensajes = extraerMensajes(body);
  if (!mensajes.length) return; // avisos de "entregado"/"leido": no se contesta nada

  const baseUrl = urlPublica(req);
  const datos = await datosDelNegocio(baseUrl);

  for (const m of mensajes) {
    if (!m.de || yaProcesado(m.id)) continue;
    const ahora = Date.now();
    const anterior = ultimoContacto.get(m.de);
    const esPrimerMensaje = !anterior || ahora - anterior > VENTANA_BIENVENIDA_MS;
    ultimoContacto.set(m.de, ahora);

    const respuestas = decidirRespuesta(m.texto, { esPrimerMensaje });
    for (const r of respuestas) {
      const texto = rellenar(r.texto, datos);
      const imagen = urlImagen(r.imagen, baseUrl);
      if (imagen) await enviarImagen(m.de, imagen, texto);
      else if (texto) await enviarTexto(m.de, texto);
    }
  }
}

module.exports = {
  estaConfigurado,
  normalizar,
  buscarRegla,
  decidirRespuesta,
  rellenar,
  firmaValida,
  extraerMensajes,
  procesarAviso,
  enviarTexto,
  enviarImagen
};
