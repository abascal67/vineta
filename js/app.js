// Pantallas: inicio, explorar, héroes, categorías, series, biblioteca y ficha
const App = (() => {
  let comics = [];
  const vista = document.getElementById('vista');
  const buscar = document.getElementById('buscar');
  const filtros = { q: '', heroe: '', categoria: '', estado: '', orden: 'serie' };
  let pestana = 'leyendo';
  const portadas = new Map();

  let perfiles = new Map(); // héroe -> foto y resumen

  function urlDe(clave, blob) {
    let p = portadas.get(clave);
    if (!p || p.blob !== blob) {
      if (p) URL.revokeObjectURL(p.url);
      p = { blob, url: URL.createObjectURL(blob) };
      portadas.set(clave, p);
    }
    return p.url;
  }
  const portada = c => urlDe(c.id, c.coverBlob);

  async function leerDatos() {
    comics = await DB.comics();
    perfiles = new Map((await DB.heroes()).map(p => [p.nombre, p]));
  }
  const fotoDe = (nombre, lista) => {
    const blob = perfiles.get(nombre)?.blob;
    return blob ? urlDe('heroe:' + nombre, blob) : portada(lista[0]);
  };

  const estadoDe = c => c.read ? 'leido' : c.currentPage > 0 ? 'leyendo' : 'sinleer';
  const numPaginas = c => c.paginas.length || c.total || 0; // sin descargar solo se conoce el total
  const progreso = c => c.read ? 100 : c.currentPage ? Math.round((c.currentPage + 1) / numPaginas(c) * 100) : 0;
  const porSerie = (a, b) => comparar(a.series || a.title, b.series || b.title) || comparar(a.number, b.number) || comparar(a.title, b.title);
  const ORDENES = {
    serie: ['Serie y número', porSerie],
    titulo: ['Título', (a, b) => comparar(a.title, b.title)],
    nuevos: ['Añadidos recientemente', (a, b) => b.createdAt - a.createdAt],
    leidos: ['Leídos recientemente', (a, b) => b.lastReadAt - a.lastReadAt],
    anio: ['Año', (a, b) => comparar(b.year, a.year) || porSerie(a, b)]
  };
  const GRUPOS = {
    heroes: { uno: 'heroe', titulo: 'Héroes', de: c => c.heroes, vacio: 'Sin héroe' },
    categorias: { uno: 'categoria', titulo: 'Categorías', de: c => c.category ? [c.category] : [], vacio: 'Sin categoría' },
    series: { uno: 'serie', titulo: 'Series', de: c => c.series ? [c.series] : [], vacio: 'Sin serie' }
  };

  function agrupar(tipo, de = comics) {
    const m = new Map();
    for (const c of de) {
      const claves = GRUPOS[tipo].de(c);
      for (const k of claves.length ? claves : [GRUPOS[tipo].vacio]) (m.get(k) || m.set(k, []).get(k)).push(c);
    }
    const vacio = GRUPOS[tipo].vacio;
    return [...m].sort(([a], [b]) => (a === vacio) - (b === vacio) || comparar(a, b))
      .map(([nombre, lista]) => [nombre, lista.sort(porSerie)]);
  }
  const rutaGrupo = (tipo, nombre) => `#/${GRUPOS[tipo].uno}/${encodeURIComponent(nombre)}`;

  /* ---------- Piezas ---------- */
  function tarjeta(c) {
    return h('a', { class: 'tarjeta', href: '#/comic/' + c.id },
      h('div', { class: 'cubierta' },
        h('img', { src: portada(c), alt: '', loading: 'lazy' }),
        c.read && h('span', { class: 'sello' }, '✓ Leído'),
        c.favorite && h('span', { class: 'corazon' }, '♥'),
        !c.paginas.length && h('span', { class: 'en-nube' }, '☁ En Drive'),
        progreso(c) > 0 && !c.read && h('span', { class: 'progreso' }, h('i', { style: `width:${progreso(c)}%` }))),
      h('strong', {}, c.title),
      h('small', {}, [c.series && `${c.series}${c.number ? ' #' + c.number : ''}`, c.year].filter(Boolean).join(' · ')));
  }

  const rejilla = (lista, vacio = 'No hay cómics aquí.') =>
    lista.length ? h('div', { class: 'rejilla' }, lista.map(tarjeta)) : h('p', { class: 'vacio' }, vacio);

  function fila(titulo, lista, enlace) {
    if (!lista.length) return null;
    const carril = h('div', { class: 'carril' }, lista.map(tarjeta));
    const mover = d => carril.scrollBy({ left: d * carril.clientWidth * 0.8, behavior: 'smooth' });
    return h('section', { class: 'fila' },
      h('header', {},
        h('h2', {}, titulo),
        enlace && h('a', { href: enlace }, 'Ver todo'),
        h('button', { title: 'Anterior', onclick: () => mover(-1) }, '‹'),
        h('button', { title: 'Siguiente', onclick: () => mover(1) }, '›')),
      carril);
  }

  /* ---------- Acciones ---------- */
  async function cambiar(c, datos) {
    const cambios = { ...datos, modProg: Date.now() };
    Object.assign(c, cambios);
    await DB.actualizar(c.id, x => Object.assign(x, cambios));
    render();
    Nube.programar();
  }

  async function eliminar(c) {
    const donde = c.nube ? ' También se borrará de Drive y de tus otros dispositivos.' : '';
    if (!confirm(`¿Eliminar «${c.title}» y sus ${numPaginas(c)} páginas?${donde} No se puede deshacer.`)) return;
    Nube.anotarBorrado(c);
    await DB.borrar(c);
    comics = comics.filter(x => x !== c);
    location.hash = '#/inicio';
    Nube.programar();
  }

  async function descargarAqui(c) {
    try {
      await Nube.descargar(c);
      await recargar();
    } catch (e) { avisar(e.message); }
  }

  async function liberar(c) {
    await DB.quitarPaginas(c.id);
    await recargar();
    avisar('Descarga quitada; el cómic sigue en Drive');
  }

  function pantallaNube() {
    const boton = (texto, fn, clase = '') => h('button', { class: 'boton ' + clase, onclick: fn }, texto);
    const entrar = elegir => Nube.conectar(elegir) // debe ir directo desde el clic
      .then(() => { render(); return Nube.sincronizar(); })
      .catch(e => avisar(e.message));
    let cuerpo;
    if (location.protocol === 'file:') {
      cuerpo = [h('p', {}, 'La sincronización funciona en la versión web de la app, no abriendo el archivo con doble clic. Mira GUIA-TABLET.md en la carpeta de la app.')];
    } else if (!Nube.idCliente()) {
      cuerpo = [h('p', {}, 'Falta el identificador de Google en config.js. Los pasos están en GUIA-TABLET.md.')];
    } else if (!Nube.conectada()) {
      cuerpo = [
        h('p', {}, Nube.usada() ? 'La sesión de Google ha caducado. Vuelve a conectar para sincronizar.' : 'Conecta tu cuenta y tus cómics aparecerán en todos tus dispositivos.'),
        boton(Nube.usada() ? 'Volver a conectar' : 'Conectar con Google Drive', () => entrar(false), 'rojo'),
        Nube.usada() && boton('Cambiar de cuenta', () => entrar(true))
      ];
    } else {
      cuerpo = [
        h('p', {}, Nube.cuenta() ? `Conectado como ${Nube.cuenta()}` : 'Conectado con Google Drive'),
        h('p', { id: 'estado-nube', class: 'cuenta' }, Nube.estado.error || Nube.estado.texto),
        boton('Sincronizar ahora', () => Nube.sincronizar(), 'rojo'),
        boton('Cambiar de cuenta', () => entrar(true)),
        boton('Desconectar', () => { Nube.desconectar(); render(); })
      ];
    }
    return [h('h1', {}, 'Sincronización con Drive'), ...cuerpo];
  }

  // Aviso cuando Google pide volver a entrar (hace falta un toque del usuario)
  const avisoNube = () => Nube.disponible() && Nube.usada() && !Nube.conectada() &&
    h('a', { class: 'aviso-nube', href: '#/nube' }, '☁ Toca aquí para volver a conectar con Drive y sincronizar');

  /* ---------- Pantallas ---------- */
  function bienvenida() {
    return h('section', { class: 'bienvenida' },
      h('h1', {}, 'Tu universo de cómics'),
      h('p', {}, 'Sube tus imágenes y Viñeta las une en un cómic, ordenado por héroe, categoría y serie.'),
      h('div', {},
        h('button', { class: 'boton rojo', onclick: () => Importar.abrirEditor() }, '+ Crear mi primer cómic'),
        Nube.disponible() && h('a', { class: 'boton', href: '#/nube' }, '☁ Traer mis cómics de Drive'),
        h('button', {
          class: 'boton', onclick: async ev => {
            ev.target.disabled = true;
            await crearEjemplo();
            await recargar();
          }
        }, 'Probar con un ejemplo')));
  }

  function inicio() {
    if (!comics.length) return bienvenida();
    const recientes = [...comics].sort(ORDENES.nuevos[1]);
    const enCurso = comics.filter(c => estadoDe(c) === 'leyendo').sort(ORDENES.leidos[1]);
    const destacado = enCurso[0] || recientes.find(c => !c.read) || recientes[0];
    return [
      avisoNube(),
      h('section', { class: 'destacado' },
        h('div', { class: 'fondo', style: `background-image:url("${portada(destacado)}")` }),
        h('img', { src: portada(destacado), alt: '' }),
        h('div', {},
          h('span', { class: 'etiqueta' }, enCurso[0] ? 'Sigue leyendo' : 'Destacado'),
          h('h1', {}, destacado.title),
          h('p', {}, destacado.description || destacado.heroes.join(' · ')),
          h('a', { class: 'boton rojo', href: '#/leer/' + destacado.id }, enCurso[0] ? `Continuar · página ${destacado.currentPage + 1}` : 'Leer ahora'),
          h('a', { class: 'boton', href: '#/comic/' + destacado.id }, 'Detalles'))),
      fila('Seguir leyendo', enCurso),
      fila('Añadidos recientemente', recientes.slice(0, 20), '#/explorar'),
      fila('Favoritos', comics.filter(c => c.favorite).sort(porSerie)),
      agrupar('heroes').filter(([n]) => n !== GRUPOS.heroes.vacio).map(([n, l]) => fila(n, l, rutaGrupo('heroes', n))),
      agrupar('categorias').filter(([n]) => n !== GRUPOS.categorias.vacio).map(([n, l]) => fila(n, l, rutaGrupo('categorias', n)))
    ];
  }

  function explorar() {
    const resultados = h('div');
    const actualizar = () => {
      const q = filtros.q.toLocaleLowerCase('es');
      const lista = comics.filter(c =>
        (!q || [c.title, c.series, c.category, c.year, c.description, ...c.heroes].join(' ').toLocaleLowerCase('es').includes(q)) &&
        (!filtros.heroe || c.heroes.includes(filtros.heroe)) &&
        (!filtros.categoria || c.category === filtros.categoria) &&
        (!filtros.estado || estadoDe(c) === filtros.estado)
      ).sort(ORDENES[filtros.orden][1]);
      resultados.replaceChildren(h('p', { class: 'cuenta' }, `${lista.length} cómics`), rejilla(lista, 'Ningún cómic coincide.'));
    };
    const selector = (clave, etiqueta, opciones) => {
      const el = h('select', { 'aria-label': etiqueta, onchange: () => { filtros[clave] = el.value; actualizar(); } },
        opciones.map(([v, t]) => h('option', { value: v }, t)));
      el.value = filtros[clave];
      if (el.selectedIndex < 0) { filtros[clave] = ''; el.value = ''; }
      return el;
    };
    const valores = f => [...new Set(comics.flatMap(f))].sort(comparar).map(v => [v, v]);
    const barra = h('div', { class: 'filtros' },
      selector('heroe', 'Héroe', [['', 'Todos los héroes'], ...valores(c => c.heroes)]),
      selector('categoria', 'Categoría', [['', 'Todas las categorías'], ...valores(GRUPOS.categorias.de)]),
      selector('estado', 'Estado', [['', 'Cualquier estado'], ['sinleer', 'Sin leer'], ['leyendo', 'Leyendo'], ['leido', 'Leídos']]),
      selector('orden', 'Orden', Object.entries(ORDENES).map(([k, [t]]) => [k, 'Orden: ' + t])));
    actualizar();
    vista.actualizarResultados = actualizar;
    return [h('h1', {}, 'Explorar'), barra, resultados];
  }

  function grupos(tipo) {
    const lista = comics.length ? agrupar(tipo) : [];
    return [
      h('h1', {}, GRUPOS[tipo].titulo),
      lista.length ? h('div', { class: `grupos ${tipo}` }, lista.map(([nombre, items]) =>
        h('a', { href: rutaGrupo(tipo, nombre) },
          h('img', { src: tipo === 'heroes' ? fotoDe(nombre, items) : portada(items[0]), alt: '' }),
          h('strong', {}, nombre),
          h('small', {}, `${items.length} cómics · ${items.filter(c => c.read).length} leídos`))))
        : h('p', { class: 'vacio' }, 'Todavía no hay cómics.')
    ];
  }

  // La primera vez que se abre un personaje, su resumen se busca solo
  const buscados = new Set();
  async function traerResumen(nombre, hueco) {
    if (buscados.has(nombre)) return;
    buscados.add(nombre);
    hueco.textContent = 'Buscando un resumen…';
    try {
      const r = await Heroes.buscarResumen(nombre);
      if (r) {
        await DB.guardarHeroe({ nombre, ...r, modTexto: 1 }); // cualquier texto escrito a mano le gana
        Nube.programar();
        perfiles = new Map((await DB.heroes()).map(p => [p.nombre, p]));
        if (hueco.isConnected) await refrescar();
        return;
      }
    } catch { buscados.delete(nombre); } // sin internet: se intentará al volver a entrar
    hueco.textContent = SIN_RESUMEN;
  }
  const SIN_RESUMEN = 'Todavía no hay resumen. Pulsa Editar para escribirlo.';

  // Una sección por categoría; si ninguno tiene categoría, todos juntos
  function porCategorias(lista) {
    if (!lista.some(c => c.category)) return rejilla(lista);
    return agrupar('categorias', lista).map(([nombre, items]) =>
      h('section', { class: 'categoria' },
        h('h3', {}, nombre, h('small', {}, items.length === 1 ? '1 cómic' : `${items.length} cómics`)),
        rejilla(items)));
  }

  function perfilHeroe(nombre, lista, leidos, siguiente) {
    const p = perfiles.get(nombre) || { nombre };
    const resumen = h('p', { class: p.texto ? 'resumen' : 'resumen vacio' }, p.texto || SIN_RESUMEN);
    if (!p.modTexto) traerResumen(nombre, resumen);
    return [
      h('div', { class: 'perfil-barra' },
        h('a', { class: 'volver', href: '#/heroes' }, '← Héroes'),
        h('button', { class: 'boton', onclick: () => Heroes.editar(perfiles.get(nombre) || { nombre }, lista[0].coverBlob) }, '✎ Editar')),
      h('section', { class: 'perfil' },
        h('img', { src: fotoDe(nombre, lista), alt: 'Foto de ' + nombre }),
        h('div', {},
          h('h1', {}, nombre),
          resumen,
          p.texto && p.fuente && h('p', { class: 'fuente' }, 'Texto de ',
            h('a', { href: p.fuente, target: '_blank', rel: 'noopener' }, 'Wikipedia'), ' (CC BY-SA 4.0), resumido'),
          h('p', { class: 'cuenta' }, `${leidos} de ${lista.length} leídos`),
          siguiente && h('a', { class: 'boton rojo', href: '#/leer/' + siguiente.id }, `Leer: ${siguiente.title}`))),
      h('h2', {}, 'Sus cómics'),
      porCategorias(lista)
    ];
  }

  function grupo(tipo, nombre) {
    const lista = (agrupar(tipo).find(([n]) => n === nombre) || [null, []])[1];
    const leidos = lista.filter(c => c.read).length;
    const siguiente = lista.find(c => !c.read);
    if (tipo === 'heroes' && lista.length && nombre !== GRUPOS.heroes.vacio) return perfilHeroe(nombre, lista, leidos, siguiente);
    return [
      h('a', { class: 'volver', href: '#/' + tipo }, '← ' + GRUPOS[tipo].titulo),
      h('h1', {}, nombre),
      h('p', { class: 'cuenta' }, `${leidos} de ${lista.length} leídos`),
      siguiente && h('a', { class: 'boton rojo', href: '#/leer/' + siguiente.id }, `Leer: ${siguiente.title}`),
      rejilla(lista)
    ];
  }

  function biblioteca() {
    const pestanas = {
      leyendo: ['Leyendo', comics.filter(c => estadoDe(c) === 'leyendo').sort(ORDENES.leidos[1])],
      sinleer: ['Sin leer', comics.filter(c => estadoDe(c) === 'sinleer').sort(porSerie)],
      leido: ['Leídos', comics.filter(c => c.read).sort(ORDENES.leidos[1])],
      favoritos: ['Favoritos', comics.filter(c => c.favorite).sort(porSerie)],
      marcadores: ['Marcadores', comics.filter(c => c.bookmarks.length).sort(porSerie)]
    };
    const copia = h('input', {
      type: 'file', accept: '.zip,.cbz', hidden: true,
      onchange: ev => { if (ev.target.files[0]) Importar.abrirEditor(null, [...ev.target.files]); ev.target.value = ''; }
    });
    return [
      h('h1', {}, 'Mi biblioteca'),
      h('div', { class: 'pestanas' }, Object.entries(pestanas).map(([k, [t, l]]) =>
        h('button', { class: k === pestana ? 'activa' : '', onclick: () => { pestana = k; render(); } }, `${t} (${l.length})`))),
      rejilla(pestanas[pestana][1]),
      h('section', { class: 'copias' },
        h('h2', {}, 'Copia de seguridad'),
        h('p', {}, 'Los cómics se guardan dentro de este navegador. Si borras sus datos de navegación, se pierden: guarda una copia de vez en cuando.'),
        h('button', {
          class: 'boton', disabled: !comics.some(c => c.paginas.length),
          onclick: () => Importar.exportar(comics.filter(c => c.paginas.length).sort(porSerie),`vineta-copia-${new Date().toISOString().slice(0, 10)}.zip`)
        }, 'Guardar copia de todo'),
        h('button', { class: 'boton', onclick: () => copia.click() }, 'Restaurar una copia'),
        copia)
    ];
  }

  async function ficha(c) {
    const enCurso = estadoDe(c) === 'leyendo';
    const marcadas = c.bookmarks.length ? await DB.paginas(c.bookmarks.map(i => c.paginas[i]).filter(Boolean)) : [];
    const enlace = (tipo, nombre) => h('a', { class: 'chip', href: rutaGrupo(tipo, nombre) }, nombre);
    return [
      h('section', { class: 'ficha' },
        h('div', { class: 'fondo', style: `background-image:url("${portada(c)}")` }),
        h('a', { href: '#/leer/' + c.id }, h('img', { src: portada(c), alt: 'Portada' })),
        h('div', {},
          h('h1', {}, c.title),
          h('p', { class: 'cuenta' }, [c.series && `${c.series}${c.number ? ' #' + c.number : ''}`, c.year, `${numPaginas(c)} páginas`].filter(Boolean).join(' · ')),
          h('div', { class: 'chips' }, c.heroes.map(n => enlace('heroes', n)), c.category && enlace('categorias', c.category), c.series && enlace('series', c.series)),
          c.description && h('p', {}, c.description),
          progreso(c) > 0 && h('div', { class: 'progreso grande' }, h('i', { style: `width:${progreso(c)}%` })),
          h('p', { class: 'cuenta' }, c.read ? 'Leído' : enCurso ? `Vas por la página ${c.currentPage + 1} de ${numPaginas(c)}` : 'Sin leer'),
          h('div', { class: 'botones' },
            h('a', { class: 'boton rojo', href: '#/leer/' + c.id }, enCurso ? 'Continuar leyendo' : c.read ? 'Volver a leer' : 'Leer'),
            h('button', { class: 'boton', onclick: () => cambiar(c, c.read ? { read: false, currentPage: 0 } : { read: true }) }, c.read ? 'Marcar como no leído' : '✓ Marcar como leído'),
            h('button', { class: 'boton', onclick: () => cambiar(c, { favorite: !c.favorite }) }, c.favorite ? '♥ En favoritos' : '♡ Favorito'),
            !c.paginas.length && h('button', { class: 'boton', onclick: () => descargarAqui(c) }, '☁ Descargar para leer sin internet'),
            c.paginas.length > 0 && h('button', { class: 'boton', onclick: () => Importar.abrirEditor(c) }, 'Editar'),
            c.paginas.length > 0 && h('button', { class: 'boton', onclick: () => Importar.exportar([c], `${c.title}.cbz`) }, 'Guardar CBZ'),
            c.paginas.length > 0 && c.nube && h('button', { class: 'boton', onclick: () => liberar(c) }, 'Quitar descarga'),
            h('button', { class: 'boton peligro', onclick: () => eliminar(c) }, 'Eliminar')))),
      marcadas.length > 0 && h('section', {},
        h('h2', {}, 'Páginas marcadas'),
        h('div', { class: 'marcadas' }, marcadas.map((p, k) =>
          h('a', { href: `#/leer/${c.id}/${c.bookmarks[k]}` },
            h('img', { src: URL.createObjectURL(p.mini), alt: '', onload: ev => URL.revokeObjectURL(ev.target.src) }),
            h('span', {}, `Página ${c.bookmarks[k] + 1}`))))),
      fila('Más de esta serie', c.series ? comics.filter(x => x !== c && x.series === c.series).sort(porSerie) : [])
    ];
  }

  /* ---------- Rutas ---------- */
  let turno = 0;
  async function render() {
    const mio = ++turno;
    const [seccion = 'inicio', arg, extra] = location.hash.slice(2).split('/');
    vista.actualizarResultados = null;

    if (seccion === 'leer') {
      let c = comics.find(x => x.id === arg);
      if (c && !c.paginas.length) {
        try {
          await Nube.descargar(c);
          comics = await DB.comics();
          c = comics.find(x => x.id === arg);
        } catch (e) {
          avisar(e.message);
          location.hash = '#/comic/' + arg;
          return;
        }
        if (mio !== turno) return;
      }
      if (c) return Lector.abrir(c, extra === undefined ? undefined : Number(extra));
    }
    const habiaLector = document.querySelector('.lector');
    await Lector.cerrar();
    if (habiaLector) {
      comics = await DB.comics();
      Nube.programar();
    }

    let contenido;
    if (seccion === 'explorar') contenido = explorar();
    else if (seccion === 'nube') contenido = pantallaNube();
    else if (seccion === 'biblioteca') contenido = biblioteca();
    else if (GRUPOS[seccion]) contenido = grupos(seccion);
    else if (['heroe', 'categoria', 'serie'].includes(seccion)) {
      const tipo = Object.keys(GRUPOS).find(k => GRUPOS[k].uno === seccion);
      contenido = grupo(tipo, decodeURIComponent(arg || ''));
    } else if (seccion === 'comic' && comics.some(x => x.id === arg)) contenido = await ficha(comics.find(x => x.id === arg));
    else contenido = inicio();

    if (mio !== turno) return;
    vista.replaceChildren(...[contenido].flat(3).filter(Boolean));
    document.querySelectorAll('#nav a').forEach(a => a.classList.toggle('activa', a.dataset.vista === seccion));
  }

  async function recargar() {
    await leerDatos();
    await render();
  }

  // Tras sincronizar, sin molestar al lector ni al editor
  async function refrescar() {
    if (document.querySelector('.lector, .modal')) return;
    await recargar();
  }

  /* ---------- Instalar ---------- */
  function prepararInstalacion() {
    const boton = document.getElementById('btn-instalar');
    const instalada = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
    if (location.protocol === 'file:' || instalada) return;
    let oferta = null; // la da el navegador cuando permite instalar
    boton.hidden = false;
    window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); oferta = e; });
    window.addEventListener('appinstalled', () => { boton.hidden = true; avisar('Viñeta instalada'); });
    boton.addEventListener('click', () => {
      if (oferta) {
        oferta.prompt();
        oferta = null; // cada oferta sirve una sola vez
        return;
      }
      alert(motivoNoInstala());
    });
  }

  function motivoNoInstala() {
    const ua = navigator.userAgent;
    const otro = /; wv\)/.test(ua) ? 'una ventana dentro de otra app'
      : /SamsungBrowser/.test(ua) ? 'Samsung Internet'
      : /Firefox|FxiOS/.test(ua) ? 'Firefox'
      : /OPR\//.test(ua) ? 'Opera'
      : /EdgA?\//.test(ua) ? 'Edge'
      : /MiuiBrowser/.test(ua) ? 'el navegador de Xiaomi' : '';
    if (/iPhone|iPad|Macintosh.*Safari/.test(ua) && !/Chrome/.test(ua)) return 'En Safari: botón Compartir > Añadir a pantalla de inicio.';
    if (otro) return `Estás usando ${otro}. Abre esta misma dirección en Chrome y pulsa Instalar otra vez.`;
    return 'Chrome todavía no ofrece instalarla. Espera medio minuto, toca la pantalla y prueba otra vez. ' +
      'Comprueba también que no estás en incógnito, que Chrome está actualizado y que Viñeta no está ya instalada (búscala entre tus aplicaciones).';
  }

  async function arrancar() {
    prepararInstalacion();
    try { await DB.abrir(); }
    catch (e) {
      vista.replaceChildren(h('p', { class: 'vacio' }, 'El navegador no permite guardar datos. Abre la app fuera del modo incógnito, en Chrome o Edge.'));
      return;
    }
    navigator.storage?.persist?.().catch(() => {});

    window.addEventListener('hashchange', () => { render(); window.scrollTo(0, 0); });
    document.getElementById('btn-nuevo').addEventListener('click', () => Importar.abrirEditor());
    buscar.addEventListener('input', () => {
      filtros.q = buscar.value.trim();
      if (vista.actualizarResultados) vista.actualizarResultados();
      else location.hash = '#/explorar';
    });
    // Soltar imágenes en cualquier pantalla abre el editor
    window.addEventListener('dragover', e => e.preventDefault());
    window.addEventListener('drop', async e => {
      e.preventDefault();
      if (document.querySelector('.modal, .lector') || !e.dataTransfer.types.includes('Files')) return;
      const archivos = await Importar.archivosSoltados(e.dataTransfer);
      if (archivos.length) Importar.abrirEditor(null, archivos);
    });
    await recargar();
    // Con esto la app se puede instalar y abrir sin conexión (solo en la versión web)
    if ('serviceWorker' in navigator && location.protocol !== 'file:') navigator.serviceWorker.register('sw.js').catch(() => {});
    Nube.iniciar();
  }

  arrancar();
  return { comics: () => comics, recargar, refrescar };
})();
