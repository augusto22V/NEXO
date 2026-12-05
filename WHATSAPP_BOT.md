# Bot de respuestas automáticas por WhatsApp (API de Meta)

Cuando un cliente escribe al WhatsApp conectado a la API, Meta avisa al servidor
(`/api/whatsapp/webhook`) y el sistema contesta solo:

- **Primer mensaje** (o el primero después de 24 h): bienvenida con el link del catálogo.
- **"pago", "transferencia", "tarjeta"…**: foto con las formas de pago.
- **"catálogo", "precios"…**: link del catálogo.
- **"horario", "a qué hora abren"…**: horario cargado en el catálogo.
- **"dónde están", "dirección"…**: dirección cargada en el catálogo.
- **"envío", "delivery"…**: mensaje de envíos.
- Cualquier otra cosa: no contesta, para que responda una persona.

Los textos y palabras se cambian en `backend/config/whatsapp_bot.config.js`.
La foto de formas de pago va en `frontend/recursos/img/whatsapp/metodos_pago.jpg`.

## Puesta en marcha

1. **Render → libreria-sys → Environment**, cargar:
   - `WHATSAPP_TOKEN`: token de acceso (Meta → app NEXO → Conectar en WhatsApp → Paso 1).
     El de prueba vence en 24 h; para dejarlo fijo se crea un token de "usuario del sistema" en Meta Business.
   - `WHATSAPP_PHONE_NUMBER_ID`: el "Phone Number ID" de esa misma pantalla.
   - `WHATSAPP_VERIFY_TOKEN`: una palabra secreta inventada (ej. `nexo-bot-2026`).
   - `WHATSAPP_APP_SECRET`: Meta → Configuración de la app → Básica → Clave secreta.
2. **Meta → app NEXO → Conectar en WhatsApp → Configuración (webhook)**:
   - URL de devolución de llamada: `https://libreria-sys.onrender.com/api/whatsapp/webhook`
   - Token de verificación: la misma palabra de `WHATSAPP_VERIFY_TOKEN`.
   - Suscribirse al campo **messages**.
3. Escribir "hola" al número de la API desde un celular agregado como destinatario de prueba.

Nota: el plan gratis de Render "se duerme" sin uso; el primer mensaje puede tardar ~1 minuto en contestarse.
