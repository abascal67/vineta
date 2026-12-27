// Lector: página, doble página, vertical y viñeta a viñeta, con zoom
const Lector = (() => {
  let s = null; // estado de la sesión de lectura

  /* ---------- Detección de viñetas (cortes por los márgenes entre ellas) ---------- */
  function detectarVinetas(img, rtl) {
    const ancho = Math.min(600, img.naturalWidth);
    const alto = Math.round(img.naturalHeight * ancho / img.naturalWidth);
    const lienzo = document.createElement('canvas');
    lienzo.width = ancho;
    lienzo.height = alto;
    const ctx = lienzo.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(img, 0, 0, ancho, alto);
    const px = ctx.getImageData(0, 0, ancho, alto).data;
    const luz = new Uint8Array(ancho * alto);
    for (let i = 0; i < luz.length; i++) luz[i] = (px[i * 4] * 3 + px[i * 4 + 1] * 6 + px[i * 4 + 2]) / 10;

    // ¿El margen de la página es claro u oscuro?
    let suma = 0, n = 0;
    for (let x = 0; x < ancho; x += 3) { suma += luz[x] + luz[(alto - 1) * ancho + x]; n += 2; }
    const oscuro = suma / n < 60;
    const esFondo = v => oscuro ? v < 35 : v > 225;

    function lineaVacia(horizontal, pos, desde, hasta) {
      let malos = 0;
      const tope = (hasta - desde) * 0.015;
      for (let i = desde; i < hasta; i++) {
        const v = horizontal ? luz[pos * ancho + i] : luz[i * ancho + pos];
        if (!esFondo(v) && ++malos > tope) return false;
      }
      return true;
    }

    // Tramos con contenido separados por márgenes de al menos 3 px
    function tramos(r, horizontal) {
      const ini = horizontal ? r.y0 : r.x0, fin = horizontal ? r.y1 : r.x1;
      const de = horizontal ? r.x0 : r.y0, a = horizontal ? r.x1 : r.y1;
      const salida = [];
      let abierto = -1, vacias = 0;
      for (let p = ini; p < fin; p++) {
        if (lineaVacia(horizontal, p, de, a)) {
          if (abierto >= 0 && ++vacias >= 3) { salida.push([abierto, p - vacias + 1]); abierto = -1; vacias = 0; }
        } else {
          if (abierto < 0) abierto = p;
          vacias = 0;
        }
      }
      if (abierto >= 0) salida.push([abierto, fin - vacias]);
      return salida.filter(([x, y]) => y - x > (horizontal ? alto : ancho) * 0.06);
    }

    const hojas = [];
    function cortar(r, nivel) {
      const filas = tramos(r, true);
      if (!filas.length) return;
      if (filas.length > 1 && nivel < 6) {
        filas.forEach(([y0, y1]) => cortar({ ...r, y0, y1 }, nivel + 1));
        return;
      }
      r = { ...r, y0: filas[0][0], y1: filas[0][1] };
      const columnas = tramos(r, false);
      if (!columnas.length) return;
      if (columnas.length > 1 && nivel < 6) {
        (rtl ? columnas.reverse() : columnas).forEach(([x0, x1]) => cortar({ ...r, x0, x1 }, nivel + 1));
        return;
      }
      hojas.push({ x: columnas[0][0] / ancho, y: r.y0 / alto, w: (columnas[0][1] - columnas[0][0]) / ancho, h: (r.y1 - r.y0) / alto });
    }
    cortar({ x0: 0, y0: 0, x1: ancho, y1: alto }, 0);

    const buenas = hojas.filter(v => v.w * v.h > 0.025);
    return buenas.length > 1 && buenas.length <= 20 ? buenas : [];
  }

  /* ---------- Utilidades de estado ---------- */
  const total = () => s.paginas.length;
  const urlDe = (p, mini) => {
    const clave = p.id + (mini ? '-m' : '');
    if (!s.urls.has(clave)) s.urls.set(clave, URL.createObjectURL(mini ? p.mini : p.blob));
    return s.urls.get(clave);
  };
  const usaDoble = () => s.modo === 'doble' && s.escenario.clientWidth > s.escenario.clientHeight;
  function visibles(i) {
    if (!usaDoble() || i === 0 || s.guiada) return [i];
    const ini = i % 2 ? i : i - 1;
    return ini + 1 < total() ? [ini, ini + 1] : [ini];
  }

  let guardado = Promise.resolve();
  function guardar() {
    s.comic.modProg = Date.now();
    const { id, currentPage, lastReadAt, read, rtl, modProg, modInfo } = s.comic;
    const cambios = { currentPage, lastReadAt, read, rtl, modProg, modInfo, bookmarks: [...s.comic.bookmarks] };
    guardado = guardado.then(() => DB.actualizar(id, c => Object.assign(c, cambios))).catch(() => avisar('No se pudo guardar el progreso'));
  }

  function registrar(mostradas) {
    s.comic.currentPage = s.i;
    s.comic.lastReadAt = Date.now();
    if (mostradas.includes(total() - 1) && !s.comic.read) {
      s.comic.read = true;
      avisar('✓ Marcado como leído');
    }
    guardar();
    actualizarControles();
  }

  function actualizarControles() {
    const vis = s.modo === 'vertical' ? [s.i] : visibles(s.i);
    s.ui.contador.textContent = `${vis.map(x => x + 1).join('-')} / ${total()}` +
      (s.guiada && s.vinetas.length ? ` · viñeta ${s.v + 1}/${s.vinetas.length}` : '');
    s.ui.barra.value = s.i + 1;
    const marcada = s.comic.bookmarks.includes(s.i);
    s.ui.marcador.classList.toggle('activo', marcada);
    s.ui.marcador.textContent = marcada ? '★ Marcada' : '☆ Marcar';
    s.ui.leido.classList.toggle('activo', s.comic.read);
    s.ui.leido.textContent = s.comic.read ? '✓ Leído' : 'Marcar leído';
    s.ui.guiada.classList.toggle('activo', s.guiada);
    s.ui.rtl.classList.toggle('activo', s.comic.rtl);
    s.ui.modo.value = s.modo;
    s.ui.zoom.textContent = Math.round((s.modo === 'vertical' ? s.zoomV : s.z) * 100) + '%';
    for (const [n, t] of s.ui.tira.childNodes.entries()) {
      t.classList.toggle('actual', vis.includes(n));
      t.classList.toggle('marcada', s.comic.bookmarks.includes(n));
    }
    if (!s.ui.tira.hidden) s.ui.tira.childNodes[s.i]?.scrollIntoView({ block: 'nearest', inline: 'center' });
  }

  /* ---------- Zoom ---------- */
  function aplicar(animar) {
    s.hoja.classList.toggle('animar', !!animar);
    s.hoja.style.transform = `translate(-50%, -50%) translate(${s.tx}px, ${s.ty}px) scale(${s.z})`;
    s.ui.zoom.textContent = Math.round(s.z * 100) + '%';
  }

  function limitar() {
    const mx = Math.max(0, (s.hoja.offsetWidth * s.z - s.escenario.clientWidth) / 2);
    const my = Math.max(0, (s.hoja.offsetHeight * s.z - s.escenario.clientHeight) / 2);
    s.tx = Math.min(mx, Math.max(-mx, s.tx));
    s.ty = Math.min(my, Math.max(-my, s.ty));
  }

  // (px, py): punto bajo el cursor, medido desde el centro del escenario
  function zoomEn(nuevo, px = 0, py = 0, animar = false) {
    if (s.modo === 'vertical') return zoomVertical(s.zoomV * nuevo / s.z);
    nuevo = Math.min(6, Math.max(1, nuevo));
    s.tx = px - (px - s.tx) * nuevo / s.z;
    s.ty = py - (py - s.ty) * nuevo / s.z;
    s.z = nuevo;
    limitar();
    aplicar(animar);
  }

  function zoomVertical(nuevo) {
    const e = s.escenario;
    const antes = s.zoomV;
    s.zoomV = Math.min(3, Math.max(0.4, nuevo));
    const centro = (e.scrollTop + e.clientHeight / 2) / antes;
    s.hoja.style.width = Math.min(900, e.clientWidth) * s.zoomV + 'px';
    e.scrollTop = centro * s.zoomV - e.clientHeight / 2;
    s.ui.zoom.textContent = Math.round(s.zoomV * 100) + '%';
  }

  /* ---------- Pintado ---------- */
  function enfocarVineta(animar) {
    s.mascara.hidden = !(s.guiada && s.vinetas.length);
    if (s.mascara.hidden) return;
    const v = s.vinetas[s.v];
    const hw = s.hoja.offsetWidth, hh = s.hoja.offsetHeight;
    Object.assign(s.mascara.style, { left: v.x * 100 + '%', top: v.y * 100 + '%', width: v.w * 100 + '%', height: v.h * 100 + '%' });
    s.z = Math.min(6, s.escenario.clientWidth * 0.94 / (v.w * hw), s.escenario.clientHeight * 0.94 / (v.h * hh));
    s.tx = -s.z * (v.x + v.w / 2 - 0.5) * hw;
    s.ty = -s.z * (v.y + v.h / 2 - 0.5) * hh;
    aplicar(animar);
    actualizarControles();
  }

  async function pintar(desdeElFinal) {
    if (s.modo === 'vertical') return pintarVertical();
    const sesion = s, turno = ++s.turno;
    const vis = visibles(s.i);
    s.i = vis[0];
    const imgs = vis.map(n => h('img', { src: urlDe(s.paginas[n]), alt: `Página ${n + 1}`, draggable: 'false' }));
    await Promise.all(imgs.map(im => im.decode().catch(() => {})));
    if (s !== sesion || turno !== s.turno) return;

    const altoBase = imgs[0].naturalHeight || 1;
    const anchos = imgs.map(im => im.naturalWidth * altoBase / (im.naturalHeight || 1));
    const anchoTotal = anchos.reduce((a, b) => a + b, 0) || 1;
    const ajuste = Math.min(s.escenario.clientWidth / anchoTotal, s.escenario.clientHeight / altoBase);
    if (s.comic.rtl) imgs.reverse();

    s.escenario.className = 'escenario';
    s.mascara = h('div', { class: 'mascara', hidden: true });
    s.hoja = h('div', { class: 'hoja' }, imgs, s.mascara);
    s.hoja.style.width = anchoTotal * ajuste + 'px';
    s.hoja.style.height = altoBase * ajuste + 'px';
    s.escenario.replaceChildren(s.hoja);
    s.z = 1; s.tx = 0; s.ty = 0;
    s.vinetas = s.guiada ? detectarVinetas(imgs[0], s.comic.rtl) : [];
    s.v = desdeElFinal && s.vinetas.length ? s.vinetas.length - 1 : 0;
    aplicar(false);
    enfocarVineta(false);
    registrar(vis);
    // Precarga de la siguiente
    const sig = s.paginas[vis[vis.length - 1] + 1];
    if (sig) new Image().src = urlDe(sig);
  }

  function pintarVertical() {
    s.turno++;
    const e = s.escenario;
    e.className = 'escenario vertical';
    s.hoja = h('div', { class: 'tirada' }, s.paginas.map((p, n) => {
      const im = h('img', { src: urlDe(p), alt: `Página ${n + 1}`, loading: 'lazy', draggable: 'false' });
      im.style.aspectRatio = `${p.ancho} / ${p.alto}`;
      return im;
    }));
    s.hoja.style.width = Math.min(900, e.clientWidth) * s.zoomV + 'px';
    e.replaceChildren(s.hoja);
    e.scrollTop = s.hoja.childNodes[s.i].offsetTop;
    registrar([s.i]);
  }

  function alDesplazar() {
    if (!s || s.modo !== 'vertical') return;
    const e = s.escenario;
    const limite = e.scrollTop + e.clientHeight / 2;
    let n = 0;
    for (const [k, im] of s.hoja.childNodes.entries()) if (im.offsetTop <= limite) n = k;
    if (e.scrollTop + e.clientHeight >= e.scrollHeight - 4) n = total() - 1;
    if (n !== s.i) { s.i = n; registrar([n]); }
  }

  /* ---------- Navegación ---------- */
  function ir(n, desdeElFinal) {
    s.i = Math.min(total() - 1, Math.max(0, n));
    if (s.modo === 'vertical') {
      s.escenario.scrollTop = s.hoja.childNodes[s.i].offsetTop;
      registrar([s.i]);
    } else pintar(desdeElFinal);
  }

  function avanzar(paso) {
    if (s.guiada && s.vinetas.length) {
      const v = s.v + paso;
      if (v >= 0 && v < s.vinetas.length) { s.v = v; enfocarVineta(true); return; }
    }
    const vis = s.modo === 'vertical' ? [s.i] : visibles(s.i);
    const destino = paso > 0 ? vis[vis.length - 1] + 1 : vis[0] - 1;
    if (destino >= total()) { avisar('Fin del cómic'); return; }
    if (destino < 0) return;
    ir(destino, paso < 0);
  }
  const izquierda = () => avanzar(s.comic.rtl ? 1 : -1);
  const derecha = () => avanzar(s.comic.rtl ? -1 : 1);

  function alternarMarcador() {
    const m = s.comic.bookmarks;
    const k = m.indexOf(s.i);
    if (k >= 0) m.splice(k, 1); else m.push(s.i);
    m.sort((a, b) => a - b);
    guardar();
    actualizarControles();
    avisar(k >= 0 ? 'Marcador quitado' : `Marcador en la página ${s.i + 1}`);
  }

  function alternarGuiada() {
    s.guiada = !s.guiada;
    if (s.guiada && s.modo === 'vertical') s.modo = 'una';
    localStorage.setItem('vineta-guiada', s.guiada ? '1' : '');
    pintar().then(() => { if (s && s.guiada && !s.vinetas.length) avisar('En esta página no detecto viñetas: se muestra entera'); });
  }

  function pantallaCompleta() {
    if (document.fullscreenElement) document.exitFullscreen();
    else s.raiz.requestFullscreen?.().catch(() => avisar('Pantalla completa no disponible'));
  }

  /* ---------- Gestos ---------- */
  function conectarGestos(e) {
    const dedos = new Map();
    let inicio = null, pinza = null, ultimoToque = 0, pendiente = null;
    const centro = ev => {
      const r = e.getBoundingClientRect();
      return [ev.clientX - r.left - r.width / 2, ev.clientY - r.top - r.height / 2];
    };

    e.addEventListener('wheel', ev => {
      if (s.modo === 'vertical' && !ev.ctrlKey) return;
      ev.preventDefault();
      const [x, y] = centro(ev);
      zoomEn(s.z * Math.exp(-ev.deltaY * 0.0015), x, y);
    }, { passive: false });

    e.addEventListener('pointerdown', ev => {
      if (s.modo === 'vertical' || ev.button !== 0) return;
      e.setPointerCapture(ev.pointerId);
      dedos.set(ev.pointerId, ev);
      if (dedos.size === 1) inicio = { x: ev.clientX, y: ev.clientY, tx: s.tx, ty: s.ty, movido: false };
      if (dedos.size === 2) {
        const [a, b] = [...dedos.values()];
        pinza = { d: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), z: s.z };
        inicio.movido = true;
      }
    });

    e.addEventListener('pointermove', ev => {
      if (!dedos.has(ev.pointerId)) return;
      dedos.set(ev.pointerId, ev);
      if (dedos.size === 2 && pinza) {
        const [a, b] = [...dedos.values()];
        const [x, y] = centro({ clientX: (a.clientX + b.clientX) / 2, clientY: (a.clientY + b.clientY) / 2 });
        zoomEn(pinza.z * Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY) / pinza.d, x, y);
        return;
      }
      const dx = ev.clientX - inicio.x, dy = ev.clientY - inicio.y;
      if (Math.hypot(dx, dy) > 8) inicio.movido = true;
      if (inicio.movido && s.z > 1.01) {
        s.tx = inicio.tx + dx;
        s.ty = inicio.ty + dy;
        if (!s.guiada) limitar();
        aplicar(false);
      }
    });

    const soltar = ev => {
      if (!dedos.delete(ev.pointerId)) return;
      if (dedos.size) return;
      pinza = null;
      if (ev.type === 'pointercancel') return;
      const dx = ev.clientX - inicio.x;
      if (inicio.movido) {
        const libre = s.z <= 1.01 || (s.guiada && s.vinetas.length);
        if (libre && Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(ev.clientY - inicio.y)) dx < 0 ? derecha() : izquierda();
        return;
      }
      const [x, y] = centro(ev);
      const ahora = Date.now();
      clearTimeout(pendiente);
      if (ahora - ultimoToque < 280) { // doble toque: zoom
        ultimoToque = 0;
        s.z > 1.01 && !s.guiada ? zoomEn(1, 0, 0, true) : zoomEn(s.z * 2.5, x, y, true);
        return;
      }
      ultimoToque = ahora;
      pendiente = setTimeout(() => {
        if (!s) return;
        const rel = x / e.clientWidth;
        if (rel < -0.2) izquierda();
        else if (rel > 0.2) derecha();
        else s.raiz.classList.toggle('limpio');
      }, 280);
    };
    e.addEventListener('pointerup', soltar);
    e.addEventListener('pointercancel', soltar);
    e.addEventListener('scroll', alDesplazar, { passive: true });
  }

  function teclado(ev) {
    if (!s || ev.ctrlKey || ev.metaKey || ev.altKey) return;
    if (ev.target.matches('select, input') && ev.key.startsWith('Arrow')) return;
    const vertical = s.modo === 'vertical';
    const acciones = {
      ArrowLeft: izquierda, ArrowRight: derecha,
      PageUp: () => avanzar(-1), PageDown: () => avanzar(1),
      ' ': vertical ? null : () => avanzar(ev.shiftKey ? -1 : 1),
      Home: () => ir(0), End: () => ir(total() - 1),
      '+': () => zoomEn(s.z * 1.25), '-': () => zoomEn(s.z / 1.25),
      '0': () => vertical ? zoomVertical(1) : zoomEn(1, 0, 0, true),
      f: pantallaCompleta, m: alternarMarcador, v: alternarGuiada,
      Escape: () => { location.hash = '#/comic/' + s.comic.id; }
    };
    const accion = acciones[ev.key.length === 1 ? ev.key.toLowerCase() : ev.key];
    if (accion) { ev.preventDefault(); accion(); }
  }

  let alRedimensionar;
  function redimensionar() {
    clearTimeout(alRedimensionar);
    alRedimensionar = setTimeout(() => { if (s) pintar(); }, 150);
  }

  /* ---------- Abrir y cerrar ---------- */
  async function abrir(comic, pagina) {
    cerrar();
    const paginas = await DB.paginas(comic.paginas);
    const ui = {};
    const boton = (texto, titulo, fn) => h('button', { type: 'button', title: titulo, onclick: ev => { fn(); ev.currentTarget.blur(); } }, texto);

    ui.contador = h('span', { class: 'contador' });
    ui.zoom = h('span', { class: 'zoom' });
    ui.modo = h('select', {
      title: 'Modo de lectura', onchange: ev => {
        s.modo = ev.target.value;
        if (s.modo === 'vertical') s.guiada = false;
        localStorage.setItem('vineta-modo', s.modo);
        ev.target.blur();
        pintar();
      }
    }, h('option', { value: 'una' }, 'Página'), h('option', { value: 'doble' }, 'Doble página'), h('option', { value: 'vertical' }, 'Vertical'));
    ui.guiada = boton('▣ Viñetas', 'Lectura viñeta a viñeta (V)', alternarGuiada);
    ui.marcador = boton('☆ Marcar', 'Marcar esta página (M)', alternarMarcador);
    ui.leido = boton('Marcar leído', 'Marcar como leído / no leído', () => {
      s.comic.read = !s.comic.read;
      guardar();
      actualizarControles();
    });
    ui.rtl = boton('⇄ Manga', 'Leer de derecha a izquierda', () => {
      s.comic.rtl = !s.comic.rtl;
      s.comic.modInfo = Date.now();
      ui.barra.dir = s.comic.rtl ? 'rtl' : 'ltr';
      guardar();
      pintar();
    });
    ui.barra = h('input', { type: 'range', min: 1, max: paginas.length, dir: comic.rtl ? 'rtl' : 'ltr', 'aria-label': 'Página', onchange: ev => { ir(ev.target.value - 1); ev.target.blur(); } });
    ui.tira = h('div', { class: 'tira', hidden: true });

    const escenario = h('div', { class: 'escenario' });
    const raiz = h('div', { class: 'lector' },
      h('div', { class: 'lector-barra arriba' },
        boton('← Volver', 'Cerrar (Esc)', () => { location.hash = '#/comic/' + comic.id; }),
        h('strong', {}, comic.title),
        ui.modo, ui.guiada, ui.rtl, ui.marcador, ui.leido,
        boton('⛶', 'Pantalla completa (F)', pantallaCompleta)),
      escenario,
      h('div', { class: 'lector-barra abajo' },
        ui.tira,
        boton('▦', 'Ver miniaturas', () => { ui.tira.hidden = !ui.tira.hidden; actualizarControles(); }),
        boton('‹', 'Anterior', () => avanzar(-1)),
        ui.barra,
        boton('›', 'Siguiente', () => avanzar(1)),
        ui.contador,
        boton('−', 'Alejar', () => zoomEn(s.z / 1.25)),
        ui.zoom,
        boton('+', 'Acercar', () => zoomEn(s.z * 1.25))));

    s = {
      comic, paginas, ui, raiz, escenario, urls: new Map(), turno: 0,
      i: Math.min(paginas.length - 1, Math.max(0, pagina ?? (comic.currentPage >= paginas.length - 1 && comic.read ? 0 : comic.currentPage))),
      modo: localStorage.getItem('vineta-modo') || 'una',
      guiada: localStorage.getItem('vineta-guiada') === '1',
      z: 1, tx: 0, ty: 0, zoomV: 1, v: 0, vinetas: [], hoja: null, mascara: null
    };
    if (s.modo === 'vertical') s.guiada = false;
    paginas.forEach((p, n) => ui.tira.append(h('button', { type: 'button', onclick: () => ir(n) },
      h('img', { src: urlDe(p, true), alt: '', loading: 'lazy' }), h('span', {}, n + 1))));
    document.body.append(raiz);
    document.body.classList.add('leyendo');
    conectarGestos(escenario);
    window.addEventListener('keydown', teclado);
    window.addEventListener('resize', redimensionar);
    document.addEventListener('fullscreenchange', redimensionar);
    pintar();
  }

  function cerrar() {
    if (!s) return guardado;
    window.removeEventListener('keydown', teclado);
    window.removeEventListener('resize', redimensionar);
    document.removeEventListener('fullscreenchange', redimensionar);
    if (document.fullscreenElement) document.exitFullscreen();
    s.raiz.remove();
    s.urls.forEach(u => URL.revokeObjectURL(u));
    document.body.classList.remove('leyendo');
    s = null;
    return guardado;
  }

  return { abrir, cerrar };
})();
