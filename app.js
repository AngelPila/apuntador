// Apuntador: teleprompter guiado entre dos navegadores (PeerJS, sin servidor propio).
const PREFIJO = 'apuntador-sala-';
const LETRAS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const $ = (s) => document.querySelector(s);

function mostrarVista(id) {
  document.querySelectorAll('.vista').forEach((v) => v.classList.toggle('oculto', v.id !== id));
}
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('oculto');
  clearTimeout(toast.t);
  toast.t = setTimeout(() => t.classList.add('oculto'), 2200);
}
function nuevoCodigo() {
  let c = '';
  for (let i = 0; i < 4; i++) c += LETRAS[Math.floor(Math.random() * LETRAS.length)];
  return c;
}
function uid() { return Math.random().toString(36).slice(2, 10); }

/* ---------------- Inicio ---------------- */
const params = new URLSearchParams(location.search);
if (params.get('sala')) {
  iniciarLectora(params.get('sala').toUpperCase());
} else if (params.get('guiar') !== null) {
  iniciarGuia();
} else {
  mostrarVista('inicio');
}
$('#btn-guiar').onclick = () => { history.replaceState(null, '', '?guiar'); iniciarGuia(); };
$('#form-unirse').onsubmit = (e) => {
  e.preventDefault();
  const c = $('#codigo').value.trim().toUpperCase();
  if (c.length !== 4) return toast('El código tiene 4 letras');
  history.replaceState(null, '', '?sala=' + c);
  iniciarLectora(c);
};

/* ---------------- Lectora ---------------- */
function iniciarLectora(codigo) {
  mostrarVista('lectora');
  const marco = $('#marco'), texto = $('#texto'), estado = $('#estado-lectora');
  let conn = null, peer = null;
  let pos = 0, playing = false, velocidad = 6, tamano = 56, textoId = null;
  let ultimo = performance.now();

  pedirPantallaEncendida();
  document.addEventListener('visibilitychange', () => { if (!document.hidden) pedirPantallaEncendida(); });
  marco.addEventListener('dblclick', () => document.documentElement.requestFullscreen?.().catch(() => {}));

  const lineaPx = () => tamano * 1.35;
  const guiaY = () => marco.clientHeight * 0.33;
  const maxPos = () => Math.max(0, texto.scrollHeight - lineaPx());

  function pintar() {
    texto.style.transform = `translateY(${guiaY() - pos}px)`;
  }
  function bucle(ahora) {
    const dt = Math.min(0.1, (ahora - ultimo) / 1000);
    ultimo = ahora;
    if (playing) {
      pos += velocidad * tamano * 0.12 * dt;
      if (pos >= maxPos()) { pos = maxPos(); playing = false; enviar({ type: 'fin' }); }
      pintar();
    }
    requestAnimationFrame(bucle);
  }
  requestAnimationFrame(bucle);
  window.addEventListener('resize', pintar);

  setInterval(() => {
    const m = maxPos();
    enviar({ type: 'progreso', p: m ? pos / m : 0, playing, pos, w: marco.clientWidth, h: marco.clientHeight });
  }, 200);

  function enviar(msg) { if (conn && conn.open) conn.send(msg); }

  let avisoT;
  function recibir(msg) {
    switch (msg.type) {
      case 'texto':
        texto.textContent = msg.cuerpo || '';
        if (msg.reiniciar || msg.id !== textoId) pos = 0;
        textoId = msg.id;
        pos = Math.min(pos, maxPos());
        pintar();
        break;
      case 'estado':
        playing = msg.playing; velocidad = msg.velocidad;
        if (msg.tamano !== tamano) {
          const frac = maxPos() ? pos / maxPos() : 0;
          tamano = msg.tamano;
          texto.style.fontSize = tamano + 'px';
          pos = frac * maxPos();
        }
        marco.style.transform = msg.espejo ? 'scaleX(-1)' : '';
        pintar();
        break;
      case 'mover':
        pos = Math.max(0, Math.min(maxPos(), pos + msg.lineas * lineaPx()));
        pintar();
        break;
      case 'inicio':
        pos = 0; pintar();
        break;
      case 'aviso': {
        const a = $('#aviso');
        a.textContent = msg.texto;
        a.classList.remove('oculto');
        clearTimeout(avisoT);
        avisoT = setTimeout(() => a.classList.add('oculto'), 4000);
        break;
      }
    }
  }

  texto.style.fontSize = tamano + 'px';
  texto.textContent = 'Esperando el primer texto…';
  pintar();

  function conectar() {
    estado.textContent = 'Conectando a la sala ' + codigo + '…';
    if (!peer || peer.destroyed) {
      peer = new Peer();
      peer.on('open', abrirConexion);
      peer.on('disconnected', () => peer.reconnect());
      peer.on('error', (err) => {
        if (err.type === 'peer-unavailable') estado.textContent = `No encuentro la sala ${codigo}. Reintentando…`;
        else estado.textContent = 'Problema de conexión. Reintentando…';
        setTimeout(abrirConexion, 2500);
      });
    } else abrirConexion();
  }
  function abrirConexion() {
    if (!peer.open || (conn && conn.open)) return;
    if (conn) { conn.removeAllListeners?.(); conn.close(); }
    conn = peer.connect(PREFIJO + codigo, { reliable: true });
    conn.on('open', () => { estado.textContent = 'Sala ' + codigo; });
    conn.on('data', recibir);
    conn.on('close', () => {
      estado.textContent = 'Se cortó la conexión. Reintentando…';
      playing = false;
      setTimeout(abrirConexion, 2000);
    });
  }
  conectar();
}

async function pedirPantallaEncendida() {
  try { await navigator.wakeLock?.request('screen'); } catch (_) {}
}

/* ---------------- Guía ---------------- */
function iniciarGuia() {
  mostrarVista('guiar');
  const GUARDADO = 'apuntador.textos';
  let textos = JSON.parse(localStorage.getItem(GUARDADO) || 'null') || [
    { id: uid(), titulo: 'Ejemplo', cuerpo: 'Hola, este es un texto de ejemplo.\n\nQuien guía puede cambiarlo, escribir uno nuevo en el momento o pasar al siguiente de la lista.\n\nLa línea roja marca por dónde va la lectura.' },
  ];
  let editandoId = textos[0]?.id ?? null;
  let alAireId = null;
  const estado = { playing: false, velocidad: 6, tamano: 56, espejo: false };
  const lectores = new Set();
  let principal = null;

  const guardar = () => localStorage.setItem(GUARDADO, JSON.stringify(textos));
  const buscar = (id) => textos.find((t) => t.id === id);

  /* Sala */
  let codigo = localStorage.getItem('apuntador.sala') || nuevoCodigo();
  let peer;
  function abrirSala() {
    peer = new Peer(PREFIJO + codigo);
    peer.on('open', () => {
      localStorage.setItem('apuntador.sala', codigo);
      $('#sala-codigo').textContent = codigo;
    });
    peer.on('connection', (c) => {
      c.on('open', () => {
        c.visto = Date.now();
        lectores.add(c);
        principal = c;
        actualizarEstado();
        const t = buscar(alAireId);
        if (t) c.send({ type: 'texto', id: t.id, cuerpo: t.cuerpo, reiniciar: false });
        c.send({ type: 'estado', ...estado });
        toast('Se conectó quien lee');
      });
      c.on('data', (msg) => { c.visto = Date.now(); recibir(msg, c); });
      c.on('close', () => quitarLectora(c));
    });
    peer.on('disconnected', () => peer.reconnect());
    peer.on('error', (err) => {
      if (err.type === 'unavailable-id') {
        codigo = nuevoCodigo();
        peer.destroy();
        abrirSala();
      } else if (err.type === 'network' || err.type === 'server-error') {
        toast('Sin conexión al servidor. Reintentando…');
        setTimeout(() => { if (peer.disconnected) peer.reconnect(); }, 3000);
      }
    });
  }
  abrirSala();

  function quitarLectora(c) {
    if (!lectores.delete(c)) return;
    if (principal === c) principal = [...lectores].pop() || null;
    actualizarEstado();
  }
  // Una pantalla de lectura que se cerró no siempre avisa: si no manda nada en 3 s, se da por desconectada
  setInterval(() => {
    lectores.forEach((c) => {
      if (Date.now() - c.visto > 3000) { quitarLectora(c); try { c.close(); } catch (_) {} }
    });
  }, 1000);

  function actualizarEstado() {
    const el = $('#estado-guia');
    const n = lectores.size;
    el.classList.toggle('conectado', n > 0);
    el.textContent = n === 0 ? 'Esperando a quien lee' : n === 1 ? 'Quien lee está conectada' : `${n} pantallas conectadas`;
  }
  function enviar(msg) { lectores.forEach((c) => c.open && c.send(msg)); }
  function enviarEstado() { enviar({ type: 'estado', ...estado }); pintarControles(); }

  function recibir(msg, c) {
    if (msg.type === 'progreso') {
      if (c !== principal) return;
      $('#progreso-barra').style.width = Math.round(msg.p * 100) + '%';
      if (msg.w && msg.h) { pantalla = { w: msg.w, h: msg.h }; }
      posLectora = msg.pos || 0;
      pintarPrevia();
    } else if (msg.type === 'fin') {
      estado.playing = false; pintarControles();
      toast('Terminó el texto');
    }
  }

  $('#btn-copiar').onclick = async () => {
    const enlace = location.origin + location.pathname + '?sala=' + codigo;
    try { await navigator.clipboard.writeText(enlace); toast('Enlace copiado'); }
    catch (_) { prompt('Copia este enlace:', enlace); }
  };

  /* Lista */
  const lista = $('#lista');
  let arrastrado = null;
  function pintarLista() {
    lista.innerHTML = '';
    $('#lista-vacia').classList.toggle('oculto', textos.length > 0);
    textos.forEach((t, i) => {
      const li = document.createElement('li');
      li.draggable = true;
      li.className = (t.id === editandoId ? 'activo ' : '') + (t.id === alAireId ? 'al-aire-item' : '');
      li.innerHTML = `<span class="num">${i + 1}</span><span class="nombre"></span>
        <button class="mini" data-acc="subir" title="Subir">↑</button>
        <button class="mini" data-acc="bajar" title="Bajar">↓</button>
        <button class="mini" data-acc="borrar" title="Borrar">✕</button>`;
      li.querySelector('.nombre').textContent = t.titulo || 'Sin título';
      li.onclick = (e) => {
        const acc = e.target.dataset.acc;
        if (acc === 'subir' && i > 0) [textos[i - 1], textos[i]] = [textos[i], textos[i - 1]];
        else if (acc === 'bajar' && i < textos.length - 1) [textos[i + 1], textos[i]] = [textos[i], textos[i + 1]];
        else if (acc === 'borrar') {
          if (!confirm(`¿Borrar "${t.titulo || 'Sin título'}"?`)) return;
          textos.splice(i, 1);
          if (editandoId === t.id) editandoId = textos[0]?.id ?? null;
        } else if (!acc) editandoId = t.id;
        guardar(); pintarLista(); pintarEditor();
      };
      li.ondragstart = () => { arrastrado = i; li.classList.add('arrastrando'); };
      li.ondragend = () => li.classList.remove('arrastrando');
      li.ondragover = (e) => e.preventDefault();
      li.ondrop = (e) => {
        e.preventDefault();
        if (arrastrado === null || arrastrado === i) return;
        const [m] = textos.splice(arrastrado, 1);
        textos.splice(i, 0, m);
        arrastrado = null;
        guardar(); pintarLista();
      };
      lista.appendChild(li);
    });
  }

  $('#btn-nuevo').onclick = () => {
    const t = { id: uid(), titulo: 'Texto ' + (textos.length + 1), cuerpo: '' };
    textos.push(t);
    editandoId = t.id;
    guardar(); pintarLista(); pintarEditor();
    $('#editor').focus();
  };
  $('#archivo').onchange = async (e) => {
    for (const f of e.target.files) {
      const contenido = await f.text();
      if (/\.json$/i.test(f.name)) {
        try {
          const datos = JSON.parse(contenido);
          const arr = Array.isArray(datos) ? datos : datos.textos || [];
          arr.forEach((t) => textos.push({ id: uid(), titulo: String(t.titulo || 'Sin título'), cuerpo: String(t.cuerpo || '') }));
        } catch (_) { toast('No pude leer ' + f.name); }
      } else {
        textos.push({ id: uid(), titulo: f.name.replace(/\.(txt|md)$/i, ''), cuerpo: contenido });
      }
    }
    if (!editandoId && textos.length) editandoId = textos[0].id;
    e.target.value = '';
    guardar(); pintarLista(); pintarEditor();
    toast('Textos importados');
  };

  /* Editor */
  const editor = $('#editor'), titulo = $('#titulo'), enVivo = $('#en-vivo');
  function pintarEditor() {
    const t = buscar(editandoId);
    editor.disabled = titulo.disabled = !t;
    editor.value = t ? t.cuerpo : '';
    titulo.value = t ? t.titulo : '';
  }
  let envioT;
  editor.oninput = () => {
    const t = buscar(editandoId);
    if (!t) return;
    t.cuerpo = editor.value;
    guardar();
    if (enVivo.checked) {
      clearTimeout(envioT);
      envioT = setTimeout(() => mostrar(t, false), 120);
    }
  };
  titulo.oninput = () => {
    const t = buscar(editandoId);
    if (!t) return;
    t.titulo = titulo.value;
    guardar(); pintarLista(); pintarControles();
  };

  // Vista previa: copia a escala de la pantalla de quien lee
  let pantalla = { w: 1280, h: 720 }, posLectora = 0;
  const previa = $('#previa'), previaTexto = $('#previa-texto');
  function pintarPrevia() {
    const t = buscar(alAireId);
    if (previaTexto.textContent !== (t ? t.cuerpo : '')) previaTexto.textContent = t ? t.cuerpo : '';
    previa.classList.toggle('vacia', !t);
    // Cabe en el ancho del panel y en 40% del alto de la ventana (lectora en celular = vertical)
    const anchoMax = previa.parentElement.clientWidth - 32, altoMax = innerHeight * 0.4;
    const escala = Math.min(anchoMax / pantalla.w, altoMax / pantalla.h);
    previa.style.width = pantalla.w * escala + 'px';
    previa.style.height = pantalla.h * escala + 'px';
    previaTexto.style.width = pantalla.w + 'px';
    previaTexto.style.padding = `0 ${pantalla.w * 0.06}px`;
    previaTexto.style.fontSize = estado.tamano + 'px';
    $('#previa-escala').style.transform = `scale(${escala})`;
    previaTexto.style.transform = `translateY(${pantalla.h * 0.33 - posLectora}px)`;
  }
  window.addEventListener('resize', pintarPrevia);

  function mostrar(t, reiniciar) {
    if (!t) return;
    const cambio = alAireId !== t.id;
    alAireId = t.id;
    enviar({ type: 'texto', id: t.id, cuerpo: t.cuerpo, reiniciar });
    if (cambio || reiniciar) {
      estado.playing = false;
      $('#progreso-barra').style.width = '0';
      posLectora = 0;
      enviarEstado();
      pintarLista();
    }
    pintarControles();
    if (!lectores.size && cambio) toast('Aún no hay nadie leyendo; lo verán al conectarse');
  }
  $('#btn-mostrar').onclick = () => mostrar(buscar(editandoId), true);
  $('#btn-siguiente').onclick = () => {
    const i = textos.findIndex((t) => t.id === (alAireId ?? editandoId));
    const sig = alAireId === null ? textos[Math.max(i, 0)] : textos[i + 1];
    if (!sig) return toast('No hay más textos en la lista');
    editandoId = sig.id;
    pintarEditor();
    mostrar(sig, true);
  };

  /* Controles */
  function pintarControles() {
    pintarPrevia();
    $('#btn-play').textContent = estado.playing ? '❚❚ Detener' : '▶ Avanzar';
    $('#vel-num').textContent = estado.velocidad;
    $('#tam-num').textContent = estado.tamano + ' px';
    $('#velocidad').value = estado.velocidad;
    $('#tamano').value = estado.tamano;
    $('#espejo').checked = estado.espejo;
    const t = buscar(alAireId);
    $('#al-aire').textContent = t ? (t.titulo || 'Sin título') : 'Nada todavía';
  }
  const alternar = () => { estado.playing = !estado.playing; enviarEstado(); };
  $('#btn-play').onclick = alternar;
  $('#velocidad').oninput = (e) => { estado.velocidad = +e.target.value; enviarEstado(); };
  $('#tamano').oninput = (e) => { estado.tamano = +e.target.value; enviarEstado(); };
  $('#espejo').onchange = (e) => { estado.espejo = e.target.checked; enviarEstado(); };
  $('#btn-arriba').onclick = () => enviar({ type: 'mover', lineas: -2 });
  $('#btn-abajo').onclick = () => enviar({ type: 'mover', lineas: 2 });
  $('#btn-inicio').onclick = () => enviar({ type: 'inicio' });

  document.querySelectorAll('[data-aviso]').forEach((b) => {
    b.onclick = () => { enviar({ type: 'aviso', texto: b.dataset.aviso }); toast('Aviso enviado'); };
  });
  $('#form-aviso').onsubmit = (e) => {
    e.preventDefault();
    const v = $('#aviso-texto').value.trim();
    if (!v) return;
    enviar({ type: 'aviso', texto: v });
    $('#aviso-texto').value = '';
    toast('Aviso enviado');
  };

  // Atajos: espacio = avanzar/detener, flechas = mover (fuera de los campos de texto)
  document.addEventListener('keydown', (e) => {
    if (e.target.matches('input, textarea')) return;
    if (e.code === 'Space') { e.preventDefault(); alternar(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); enviar({ type: 'mover', lineas: -1 }); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); enviar({ type: 'mover', lineas: 1 }); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); estado.velocidad = Math.min(20, estado.velocidad + 1); enviarEstado(); }
    else if (e.key === 'ArrowLeft') { e.preventDefault(); estado.velocidad = Math.max(1, estado.velocidad - 1); enviarEstado(); }
  });

  pintarLista(); pintarEditor(); pintarControles(); actualizarEstado();
}
