// Perfil de cada personaje: resumen automático (Wikipedia) y editor de foto y texto
const Heroes = (() => {
  const LADO = 480;

  /* ---------- Resumen ---------- */
  const API = 'https://es.wikipedia.org/w/api.php?';

  async function consultar(parametros) {
    const r = await fetch(API + new URLSearchParams({
      action: 'query', format: 'json', origin: '*', redirects: 1,
      prop: 'extracts|info', exintro: 1, explaintext: 1, exlimit: 10, inprop: 'url', ...parametros
    }));
    if (!r.ok) throw new Error('Wikipedia no responde');
    return Object.values((await r.json()).query?.pages || {}).filter(p => p.extract);
  }

  // Descarta páginas que no hablan de un personaje (dioses, sustancias, películas…)
  function puntos(pagina) {
    const inicio = pagina.extract.slice(0, 350);
    if (/puede (referirse|hacer referencia)|\bes una? (película|serie|videojuego|episodio)/i.test(inicio)) return 0;
    if (/superh[eé]ro|supervillan|antih[eé]ro/i.test(inicio)) return 3;
    if (/personaje/i.test(inicio)) return 2;
    return /c[oó]mic|historieta|manga/i.test(inicio) ? 1 : 0;
  }

  // Las primeras frases, sin cortar ninguna a medias
  function recortar(texto) {
    const limpio = texto.replace(/[\u200b-\u200d\ufeff]/g, '').replace(/(\p{L})\(/gu, '$1 (').replace(/([),])(\p{L})/gu, '$1 $2').replace(/ {2,}/g, ' ').trim();
    if (limpio.length <= 750) return limpio;
    const trozo = limpio.slice(0, 750);
    // Punto tras palabra larga, cifra o paréntesis: así «Dr.» o «Mr.» no cuentan como final
    const fin = [...trozo.matchAll(/(?:\p{Ll}{3}|[\d)»"])\.(?=\s)/gu)].map(m => m.index + m[0].length).pop() || 0;
    return fin > 150 ? trozo.slice(0, fin) : trozo.slice(0, trozo.lastIndexOf(' ')) + '…';
  }

  // Devuelve { texto, fuente } o null si no hay ninguna página que encaje
  async function buscarResumen(nombre) {
    const mejor = paginas => paginas.filter(puntos).sort((a, b) => puntos(b) - puntos(a))[0];
    const limpio = nombre.replace(/\|/g, ' ');
    const variantes = ['personaje', 'Marvel Comics', 'cómic', 'DC Comics', 'historieta'].map(v => `${limpio} (${v})`);
    let pagina = mejor(await consultar({ titles: [limpio, ...variantes].join('|') }));
    if (!pagina) {
      const clave = t => t.replace(/\(.*?\)/g, '').normalize('NFD').replace(/[^\p{L}\p{N}]/gu, '').toLowerCase();
      const halladas = await consultar({ generator: 'search', gsrsearch: limpio + ' personaje cómic', gsrlimit: 10 });
      pagina = mejor(halladas.filter(p => clave(p.title) === clave(nombre)));
    }
    return pagina ? { texto: recortar(pagina.extract), fuente: pagina.fullurl } : null;
  }

  /* ---------- Editor ---------- */
  function editar(perfil, portada) {
    if (document.querySelector('.modal')) return;
    const { nombre } = perfil;
    const textoInicial = perfil.texto || '';
    let bmp = null, zoom = 1, dx = 0, dy = 0, turno = 0;
    let foto = 'igual'; // 'igual', 'nueva' o 'portada'
    let deWikipedia = { texto: textoInicial, fuente: perfil.fuente || '' };

    const lienzo = h('canvas', { width: LADO, height: LADO, class: 'encuadre' });
    const ctx = lienzo.getContext('2d');
    const btnGuardar = h('button', { class: 'boton rojo' }, 'Guardar');
    const deslizador = h('input', {
      type: 'range', min: 1, max: 4, step: 0.01, value: 1, 'aria-label': 'Ampliar la foto',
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
      if (!bmp) return;
      foto = 'nueva';
      z = Math.min(4, Math.max(1, z));
      dx *= z / zoom;
      dy *= z / zoom;
      zoom = z;
      deslizador.value = z;
      pintar();
    }

    async function cargar(blob, modo) {
      const mio = ++turno;
      let nuevo;
      try { nuevo = await createImageBitmap(blob); }
      catch { avisar('No se pudo abrir esa imagen'); return; }
      if (mio !== turno) { nuevo.close(); return; }
      bmp?.close();
      bmp = nuevo;
      foto = modo;
      dx = 0;
      dy = blob === portada ? Infinity : 0; // en las portadas la cara suele estar arriba
      zoom = 1;
      deslizador.value = 1;
      pintar();
    }

    let dedo = null; // último punto del arrastre
    lienzo.addEventListener('pointerdown', e => {
      if (dedo) return;
      dedo = { id: e.pointerId, x: e.clientX, y: e.clientY };
      lienzo.setPointerCapture(e.pointerId);
    });
    lienzo.addEventListener('pointermove', e => {
      if (dedo?.id !== e.pointerId || (e.clientX === dedo.x && e.clientY === dedo.y)) return;
      const factor = LADO / lienzo.clientWidth;
      dx += (e.clientX - dedo.x) * factor;
      dy += (e.clientY - dedo.y) * factor;
      dedo = { id: e.pointerId, x: e.clientX, y: e.clientY };
      foto = 'nueva';
      pintar();
    });
    lienzo.addEventListener('lostpointercapture', () => { dedo = null; });
    lienzo.addEventListener('wheel', e => { e.preventDefault(); ampliar(zoom * (e.deltaY < 0 ? 1.1 : 1 / 1.1)); }, { passive: false });

    const archivo = h('input', {
      type: 'file', accept: 'image/*', hidden: true,
      onchange: e => { if (e.target.files[0]) cargar(e.target.files[0], 'nueva'); e.target.value = ''; }
    });

    const texto = h('textarea', { rows: 8, maxlength: 3000, placeholder: 'Escribe quién es este personaje…' }, textoInicial);
    const btnBuscar = h('button', {
      type: 'button', class: 'boton', onclick: async () => {
        if (texto.value.trim() && !confirm('¿Cambiar el texto actual por el de Wikipedia?')) return;
        btnBuscar.disabled = true;
        try {
          const r = await buscarResumen(nombre);
          if (r) { deWikipedia = r; texto.value = r.texto; }
          else avisar('Wikipedia no tiene una página clara de este personaje');
        } catch { avisar('No se pudo consultar Wikipedia. ¿Hay internet?'); }
        btnBuscar.disabled = false;
      }
    }, 'Traer de Wikipedia');

    function cerrar() {
      turno++;
      bmp?.close();
      bmp = null;
      modal.remove();
    }

    async function guardar(e) {
      e.preventDefault();
      btnGuardar.disabled = true;
      try {
        const cambio = { nombre };
        if (foto === 'nueva') Object.assign(cambio, { mod: Date.now(), blob: await lienzoABlob(lienzo, 'image/jpeg', 0.9) });
        else if (foto === 'portada') Object.assign(cambio, { mod: Date.now(), blob: null });
        const nuevo = texto.value.trim();
        if (nuevo !== textoInicial) {
          // Se sigue citando la fuente mientras quede alguna frase suya
          const conserva = deWikipedia.texto.split(/\.\s/).some(f => f.length > 25 && nuevo.includes(f));
          Object.assign(cambio, { modTexto: Date.now(), texto: nuevo, fuente: conserva ? deWikipedia.fuente : '' });
        }
        await DB.guardarHeroe(cambio);
        cerrar();
        await App.recargar();
        avisar('Perfil guardado');
        Nube.programar();
      } catch (err) {
        btnGuardar.disabled = false;
        avisar('No se pudo guardar: ' + err.message);
      }
    }

    const form = h('form', { class: 'foto-heroe', onsubmit: guardar },
      h('header', {}, h('h2', {}, 'Editar ' + nombre), h('button', { type: 'button', class: 'boton', onclick: cerrar }, 'Cancelar')),
      lienzo,
      h('p', { class: 'estado' }, 'Arrastra la foto para colocarla y usa la barra para ampliarla.'),
      deslizador,
      h('div', {},
        h('button', { type: 'button', class: 'boton', onclick: () => archivo.click() }, 'Elegir otra foto'),
        perfil.blob && h('button', { type: 'button', class: 'boton', onclick: () => cargar(portada, 'portada') }, 'Usar la portada')),
      h('label', { class: 'texto-heroe' }, 'Resumen', texto),
      h('footer', {}, btnBuscar, btnGuardar),
      archivo);

    const modal = h('div', {
      class: 'modal',
      ondragover: e => e.preventDefault(),
      ondrop: e => {
        e.preventDefault();
        const f = [...e.dataTransfer.files].find(x => x.type.startsWith('image/'));
        if (f) cargar(f, 'nueva');
      }
    }, form);
    document.body.append(modal);
    cargar(perfil.blob || portada, 'igual');
  }

  return { editar, buscarResumen };
})();
