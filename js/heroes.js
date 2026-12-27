// Foto personalizada de cada héroe: elegir imagen y encuadrarla
const Heroes = (() => {
  const LADO = 480;

  function editar(nombre, actual, tieneFoto) {
    if (document.querySelector('.modal')) return;
    let bmp = null, zoom = 1, dx = 0, dy = 0, turno = 0;

    const lienzo = h('canvas', { width: LADO, height: LADO, class: 'encuadre' });
    const ctx = lienzo.getContext('2d');
    const btnGuardar = h('button', { class: 'boton rojo', disabled: true }, 'Guardar');
    const deslizador = h('input', {
      type: 'range', min: 1, max: 4, step: 0.01, value: 1, 'aria-label': 'Ampliar',
      oninput: () => ampliar(Number(deslizador.value))
    });

    function pintar() {
      if (!bmp) return;
      const escala = LADO / Math.min(bmp.width, bmp.height) * zoom;
      const ancho = bmp.width * escala, alto = bmp.height * escala;
      // La imagen siempre cubre todo el círculo
      const tope = (v, max) => Math.min(max, Math.max(-max, v));
      dx = tope(dx, (ancho - LADO) / 2);
      dy = tope(dy, (alto - LADO) / 2);
      ctx.fillStyle = '#1e1e1e';
      ctx.fillRect(0, 0, LADO, LADO);
      ctx.drawImage(bmp, (LADO - ancho) / 2 + dx, (LADO - alto) / 2 + dy, ancho, alto);
    }

    function ampliar(z) {
      z = Math.min(4, Math.max(1, z));
      dx *= z / zoom;
      dy *= z / zoom;
      zoom = z;
      deslizador.value = z;
      pintar();
    }

    async function cargar(blob, arriba) {
      const mio = ++turno;
      let nuevo;
      try { nuevo = await createImageBitmap(blob); }
      catch { avisar('No se pudo abrir esa imagen'); return; }
      if (mio !== turno) { nuevo.close(); return; }
      bmp?.close();
      bmp = nuevo;
      dx = 0;
      dy = arriba ? Infinity : 0; // en las portadas la cara suele estar arriba
      zoom = 1;
      deslizador.value = 1;
      btnGuardar.disabled = false;
      pintar();
    }

    let dedo = null; // último punto del arrastre
    lienzo.addEventListener('pointerdown', e => {
      if (dedo) return;
      dedo = { id: e.pointerId, x: e.clientX, y: e.clientY };
      lienzo.setPointerCapture(e.pointerId);
    });
    lienzo.addEventListener('pointermove', e => {
      if (dedo?.id !== e.pointerId) return;
      const factor = LADO / lienzo.clientWidth;
      dx += (e.clientX - dedo.x) * factor;
      dy += (e.clientY - dedo.y) * factor;
      dedo = { id: e.pointerId, x: e.clientX, y: e.clientY };
      pintar();
    });
    lienzo.addEventListener('lostpointercapture', () => { dedo = null; });
    lienzo.addEventListener('wheel', e => { e.preventDefault(); ampliar(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); }, { passive: false });

    const archivo = h('input', {
      type: 'file', accept: 'image/*', hidden: true,
      onchange: e => { if (e.target.files[0]) cargar(e.target.files[0]); e.target.value = ''; }
    });

    function cerrar() {
      turno++;
      bmp?.close();
      bmp = null;
      modal.remove();
    }

    async function guardar(blob) {
      btnGuardar.disabled = true;
      try {
        await DB.guardarHeroe({ nombre, blob, mod: Date.now() });
        cerrar();
        await App.recargar();
        avisar(blob ? 'Foto guardada' : 'Vuelve a salir la portada');
        Nube.programar();
      } catch (e) {
        btnGuardar.disabled = false;
        avisar('No se pudo guardar: ' + e.message);
      }
    }

    const form = h('form', { class: 'foto-heroe', onsubmit: async e => { e.preventDefault(); if (bmp) guardar(await lienzoABlob(lienzo, 'image/jpeg', 0.9)); } },
      h('header', {}, h('h2', {}, 'Foto de ' + nombre), h('button', { type: 'button', class: 'boton', onclick: cerrar }, 'Cancelar')),
      lienzo,
      h('p', { class: 'estado' }, 'Arrastra la foto para colocarla y usa la barra para ampliarla.'),
      deslizador,
      h('footer', {},
        h('button', { type: 'button', class: 'boton', onclick: () => archivo.click() }, 'Elegir otra foto'),
        tieneFoto && h('button', { type: 'button', class: 'boton', onclick: () => guardar(null) }, 'Volver a la portada'),
        btnGuardar),
      archivo);

    const modal = h('div', {
      class: 'modal',
      ondragover: e => e.preventDefault(),
      ondrop: e => {
        e.preventDefault();
        const f = [...e.dataTransfer.files].find(x => x.type.startsWith('image/'));
        if (f) cargar(f);
      }
    }, form);
    document.body.append(modal);
    cargar(actual, !tieneFoto);
  }

  return { editar };
})();
