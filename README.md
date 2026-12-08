# Apuntador

Teleprompter para dos personas: una **lee** y la otra **guía** (elige qué texto sale, en qué orden, a qué velocidad, y puede escribir en el momento).

**Abrir:** https://angelpila.github.io/apuntador/

## Cómo se usa

1. Quien guía entra y toca **Voy a guiar**. Aparece un código de sala de 4 letras.
2. Quien lee abre la web en otro dispositivo y escribe ese código (o abre el enlace de **Copiar enlace**).
3. Quien guía:
   - arma la lista de textos (nuevo, importar `.txt`, reordenar arrastrando o con ↑↓),
   - toca **Mostrar a quien lee** o **Siguiente texto**,
   - controla avanzar/detener, velocidad, tamaño de letra y modo espejo,
   - con **Enviar mientras escribo** activado, lo que escribe aparece al instante en la pantalla de lectura,
   - manda avisos rápidos ("Más lento", "Mira a cámara"…) que salen como franja roja arriba.

Atajos de quien guía (fuera de los campos de texto): espacio = avanzar/detener, ↑ ↓ = mover, ← → = velocidad.
Quien lee: doble clic/toque = pantalla completa.

## Cómo funciona

Página estática, sin servidor propio. Los dos navegadores se conectan directo con WebRTC usando [PeerJS](https://peerjs.com) (su servidor público solo hace el primer contacto). Los textos se guardan en el navegador de quien guía (`localStorage`).

Para correrlo local: `python3 -m http.server` en esta carpeta.
