// Subida de imágenes, editor de cómic, importación y copias de seguridad
const Importar = (() => {
  const ES_IMAGEN = /\.(jpe?g|png|gif|webp|avif|bmp)$/i;
  const ES_ZIP = /\.(cbz|cbr|zip|rar)$/i;
  const MIME = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', gif: 'image/gif', webp: 'image/webp', avif: 'image/avif', bmp: 'image/bmp' };
  const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/gif': 'gif', 'image/webp': 'webp', 'image/avif': 'avif', 'image/bmp': 'bmp' };
  const CAMPOS = ['title', 'series', 'number', 'heroes', 'category', 'year', 'description', 'rtl', 'favorite', 'read', 'currentPage', 'bookmarks', 'cover', 'createdAt', 'lastReadAt', 'modProg'];

  function comicNuevo(datos = {}) {
    return {
      id: uid(), title: '', series: '', number: '', heroes: [], category: '', year: '', description: '',
      rtl: false, favorite: false, read: false, currentPage: 0, bookmarks: [], cover: 0,
      createdAt: Date.now(), lastReadAt: 0, rev: Date.now(), modInfo: Date.now(), modProg: Date.now(), paginas: [], ...datos
    };
  }

  // Crea un cómic a partir de páginas ya preparadas
  async function guardarComic(datos, preparadas) {
    const comic = comicNuevo(datos);
    const nuevas = preparadas.map(p => ({ ...p, id: uid(), comicId: comic.id }));
    comic.paginas = nuevas.map(p => p.id);
    comic.cover = Math.min(Math.max(0, comic.cover | 0), nuevas.length - 1);
    comic.coverBlob = nuevas[comic.cover].mini;
    await DB.guardarTodo(comic, nuevas);
    return comic;
  }

  async function prepararVarias(lista, progreso) {
    const salida = [];
    let fallos = 0;
    // De cuatro en cuatro: más rápido sin llenar la memoria, y conservando el orden
    for (let i = 0; i < lista.length; i += 4) {
      progreso(`Procesando imagen ${i + 1} de ${lista.length}…`);
      const tanda = await Promise.all(lista.slice(i, i + 4).map(async ({ nombre, obtener }) => {
        try { return await prepararPagina(await obtener(), nombre); }
        catch (e) { fallos++; return null; }
      }));
      salida.push(...tanda.filter(Boolean));
    }
    if (fallos) avisar(`${fallos} archivo(s) no se pudieron leer`);
    else progreso('');
    return salida;
  }

  const imagenesDe = entradas => entradas
    .filter(e => ES_IMAGEN.test(e.nombre) && !e.nombre.startsWith('__MACOSX'))
    .sort((a, b) => comparar(a.nombre, b.nombre))
    .map(e => ({ nombre: e.nombre.split('/').pop(), obtener: () => e.leer(MIME[e.nombre.split('.').pop().toLowerCase()]) }));

  // "Héroe 012 (2018) (Digital)" -> serie, número y año
  function datosDelNombre(nombre) {
    const anio = nombre.match(/\((19|20)\d\d\)/);
    const limpio = nombre.replace(/_/g, ' ').replace(/\([^)]*\)|\[[^\]]*\]/g, '').replace(/\s+/g, ' ').trim() || nombre;
    const m = limpio.match(/^(.*?)\s*(?:#\s*|\s)(\d{1,4})(?:\s+of\s+\d+)?$/i);
    const datos = { title: limpio };
    if (anio) datos.year = anio[0].slice(1, -1);
    if (m && m[1]) {
      datos.series = m[1].replace(/\s*[-–]$/, '');
      datos.number = String(Number(m[2]));
      datos.title = `${datos.series} #${datos.number}`;
    }
    return datos;
  }

  // ComicInfo.xml es la ficha que traen dentro muchos CBR/CBZ
  async function datosComicInfo(entradas) {
    const entrada = entradas.find(e => /(^|\/)comicinfo\.xml$/i.test(e.nombre));
    if (!entrada) return {};
    const xml = new DOMParser().parseFromString(await (await entrada.leer()).text(), 'text/xml');
    const lee = t => xml.getElementsByTagName(t)[0]?.textContent.trim() || '';
    const separar = t => t.split(/[,;]/).map(x => x.trim()).filter(Boolean);
    const datos = {
      title: lee('Title'), series: lee('Series'), number: lee('Number'), year: lee('Year'),
      description: lee('Summary'), category: separar(lee('Genre'))[0] || '',
      heroes: separar(lee('MainCharacterOrTeam') || lee('Characters')),
      rtl: lee('Manga') === 'YesAndRightToLeft'
    };
    if (!datos.title && datos.series) datos.title = datos.series + (datos.number ? ' #' + datos.number : '');
    return Object.fromEntries(Object.entries(datos).filter(([, v]) => Array.isArray(v) ? v.length : v));
  }

  // Una copia de seguridad lleva un meta.json en la carpeta de cada cómic
  async function restaurar(entradas, existentes) {
    let nuevos = 0, repetidos = 0;
    for (const meta of entradas.filter(e => /(^|\/)meta\.json$/.test(e.nombre))) {
      const carpeta = meta.nombre.slice(0, -'meta.json'.length);
      const datos = JSON.parse(await (await meta.leer()).text());
      if (existentes.has(datos.id)) { repetidos++; continue; }
      const limpios = {};
      for (const c of CAMPOS) if (datos[c] !== undefined) limpios[c] = datos[c];
      limpios.heroes = Array.isArray(limpios.heroes) ? limpios.heroes.map(String) : [];
      limpios.bookmarks = Array.isArray(limpios.bookmarks) ? limpios.bookmarks.filter(Number.isInteger) : [];
      for (const c of ['title', 'series', 'number', 'category', 'year', 'description']) limpios[c] = String(limpios[c] ?? '');
      if (typeof datos.id === 'string') limpios.id = datos.id;
      const paginas = await prepararVarias(imagenesDe(entradas.filter(e => e.nombre.startsWith(carpeta) && !e.nombre.slice(carpeta.length).includes('/'))), t => avisar(t, true));
      if (!paginas.length) continue;
      await guardarComic(limpios, paginas);
      existentes.add(limpios.id);
      nuevos++;
    }
    avisar(`Restaurados: ${nuevos}` + (repetidos ? ` · ya estaban: ${repetidos}` : ''));
  }

  async function archivosDeComic(comic, carpeta = '') {
    const paginas = await DB.paginas(comic.paginas);
    const meta = { id: comic.id };
    for (const c of CAMPOS) meta[c] = comic[c];
    return [
      { nombre: carpeta + 'meta.json', blob: new Blob([JSON.stringify(meta, null, 2)]) },
      ...paginas.map((p, i) => ({ nombre: `${carpeta}${String(i + 1).padStart(4, '0')}.${EXT[p.blob.type] || 'jpg'}`, blob: p.blob }))
    ];
  }

  async function paginasDe(blob, progreso) {
    return prepararVarias(imagenesDe(await Archivo.leer(blob)), progreso);
  }

  async function exportar(comics, nombre) {
    try {
      avisar('Preparando el archivo…', true);
      const archivos = [];
      for (let i = 0; i < comics.length; i++) {
        const carpeta = comics.length > 1 ? `comic-${String(i + 1).padStart(3, '0')}/` : '';
        archivos.push(...await archivosDeComic(comics[i], carpeta));
      }
      descargar(await Zip.crear(archivos), nombre);
      avisar('Archivo generado en tu carpeta de descargas');
    } catch (e) { avisar('No se pudo exportar: ' + e.message); }
  }

  // Arrastrar carpetas enteras
  async function archivosSoltados(dt) {
    const entradas = [...dt.items].map(i => i.webkitGetAsEntry && i.webkitGetAsEntry()).filter(Boolean);
    if (!entradas.some(e => e.isDirectory)) return [...dt.files];
    const salida = [];
    async function recorrer(entrada, ruta) {
      if (entrada.isFile) {
        const f = await new Promise((ok, mal) => entrada.file(ok, mal));
        f.ruta = ruta + f.name;
        salida.push(f);
      } else {
        const lector = entrada.createReader();
        for (;;) {
          const lote = await new Promise((ok, mal) => lector.readEntries(ok, mal));
          if (!lote.length) break;
          for (const hijo of lote) await recorrer(hijo, ruta + entrada.name + '/');
        }
      }
    }
    for (const e of entradas) await recorrer(e, '');
    return salida;
  }

  /* ---------- Editor ---------- */
  async function abrirEditor(existente, archivosIniciales) {
    if (document.querySelector('.modal')) return;
    let paginas = existente ? await DB.paginas(existente.paginas) : [];
    let portada = existente ? paginas[existente.cover] : null;
    const urls = new Map();
    const url = p => urls.get(p) || urls.set(p, URL.createObjectURL(p.mini)).get(p);
    let ocupado = false, arrastrada = null;

    const d = existente || comicNuevo();
    const campo = (nombre, etiqueta, extra = {}) =>
      h('label', {}, etiqueta, h('input', { name: nombre, value: d[nombre] || '', autocomplete: 'off', ...extra }));

    const valores = f => [...new Set(App.comics().flatMap(f).filter(Boolean))].sort(comparar);
    const lista = (id, items) => h('datalist', { id }, items.map(v => h('option', { value: v })));

    const inHeroes = h('input', { name: 'heroes', value: d.heroes.join(', '), placeholder: 'Sepáralos con comas', autocomplete: 'off' });
    const sugerencias = h('div', { class: 'chips' }, valores(c => c.heroes).map(v =>
      h('button', {
        type: 'button', class: 'chip', onclick: () => {
          const actuales = inHeroes.value.split(',').map(s => s.trim()).filter(Boolean);
          if (!actuales.includes(v)) inHeroes.value = [...actuales, v].join(', ');
        }
      }, '+ ' + v)));

    const rejilla = h('div', { class: 'miniaturas' });
    const estado = h('p', { class: 'estado' });

    function mover(p, destino) {
      const i = paginas.indexOf(p);
      if (destino < 0 || destino >= paginas.length) return;
      paginas.splice(i, 1);
      paginas.splice(destino, 0, p);
      pintar();
    }

    function pintar() {
      rejilla.replaceChildren(...paginas.map((p, i) => {
        const esPortada = portada ? p === portada : i === 0;
        return h('figure', {
          class: esPortada ? 'portada' : '', draggable: 'true',
          ondragstart: e => { arrastrada = p; e.dataTransfer.setData('text/plain', 'pagina'); },
          ondragover: e => { if (arrastrada) e.preventDefault(); },
          ondrop: e => { if (arrastrada) { e.preventDefault(); e.stopPropagation(); mover(arrastrada, paginas.indexOf(p)); arrastrada = null; } },
          ondragend: () => { arrastrada = null; }
        },
          h('img', { src: url(p), alt: p.nombre, draggable: 'false' }),
          h('figcaption', {}, esPortada ? `${i + 1} · Portada` : String(i + 1)),
          h('div', { class: 'acciones' },
            h('button', { type: 'button', title: 'Mover antes', onclick: () => mover(p, i - 1) }, '◀'),
            h('button', { type: 'button', title: 'Usar como portada', onclick: () => { portada = p; pintar(); } }, '★'),
            h('button', { type: 'button', title: 'Quitar', onclick: () => { paginas.splice(i, 1); if (portada === p) portada = null; pintar(); } }, '✕'),
            h('button', { type: 'button', title: 'Mover después', onclick: () => mover(p, i + 1) }, '▶')));
      }));
      estado.textContent = [resumen, paginas.length ? `${paginas.length} páginas. Arrástralas para cambiar el orden.` : ''].filter(Boolean).join(' ');
    }
    let resumen = '';

    // Las tandas se procesan una tras otra, sin descartar las que llegan mientras tanto
    let cola = Promise.resolve(), pendientes = 0;
    function anadir(archivos) {
      if (!archivos.length) return;
      pendientes++;
      ocupado = true;
      btnGuardar.disabled = true;
      cola = cola.then(() => procesar(archivos))
        .catch(e => avisar('No se pudieron añadir: ' + e.message))
        .finally(() => {
          if (--pendientes) return;
          ocupado = false;
          btnGuardar.disabled = false;
          pintar();
        });
    }

    async function procesar(archivos) {
      const progreso = t => { estado.textContent = t; };
      const zips = archivos.filter(f => ES_ZIP.test(f.name));
      const sueltas = archivos.filter(f => ES_IMAGEN.test(f.name) || f.type.startsWith('image/'))
        .sort((a, b) => comparar(a.ruta || a.webkitRelativePath || a.name, b.ruta || b.webkitRelativePath || b.name));
      if (!zips.length && !sueltas.length) { avisar('Solo se admiten imágenes, CBR, CBZ y ZIP'); return; }

      const fallidos = [];
      for (const [k, zip] of zips.entries()) {
        try {
          const paso = zips.length > 1 ? `Cómic ${k + 1} de ${zips.length} · ` : '';
          progreso(paso + 'Abriendo ' + zip.name);
          const entradas = await Archivo.leer(zip, t => progreso(paso + t));
          if (entradas.some(e => /(^|\/)meta\.json$/.test(e.nombre))) {
            await restaurar(entradas, new Set(App.comics().map(c => c.id)));
            await App.recargar();
            continue;
          }
          const datos = { ...datosDelNombre(zip.name.replace(ES_ZIP, '')), ...await datosComicInfo(entradas) };
          const preparadas = await prepararVarias(imagenesDe(entradas), t => progreso(paso + t));
          if (!preparadas.length) throw new Error('no contiene imágenes');
          if (zips.length > 1) {
            // Varios archivos a la vez: cada uno es un cómic
            await guardarComic({ ...datos, ...comunes() }, preparadas);
            await App.recargar();
          } else {
            paginas.push(...preparadas);
            rellenar(datos);
          }
        } catch (e) { fallidos.push(`${zip.name}: ${e.message}`); }
      }

      if (sueltas.length) {
        paginas.push(...await prepararVarias(sueltas.map(f => ({ nombre: f.name, obtener: async () => f })), progreso));
        const ruta = sueltas[0].ruta || sueltas[0].webkitRelativePath || '';
        if (ruta.includes('/')) rellenar({ title: ruta.split('/')[0] });
      }
      if (zips.length > 1) resumen = `Importados ${zips.length - fallidos.length} de ${zips.length}. ${fallidos.join(' · ')}`;
      else if (fallidos.length) avisar(fallidos[0]);
      pintar();
      // Todo importado y nada a medias: no queda nada que rellenar
      if (zips.length > 1 && !fallidos.length && !paginas.length && pendientes === 1 && modal.isConnected) {
        cerrar();
        avisar(resumen);
      }
    }

    // Lo escrito en el formulario vale para todos los cómics que se añadan a la vez
    function comunes() {
      if (existente) return {};
      const v = n => form.elements[n].value.trim();
      const datos = { series: v('series'), category: v('category'), year: v('year'), rtl: form.elements.rtl.checked,
        heroes: [...new Set(v('heroes').split(',').map(s => s.trim()).filter(Boolean))] };
      return Object.fromEntries(Object.entries(datos).filter(([, x]) => Array.isArray(x) ? x.length : x));
    }

    // Rellena solo los campos que sigan vacíos
    function rellenar(datos) {
      for (const [campo, valor] of Object.entries(datos)) {
        const el = form.elements[campo];
        if (!el) continue;
        if (el.type === 'checkbox') el.checked = el.checked || !!valor;
        else if (!el.value) el.value = Array.isArray(valor) ? valor.join(', ') : valor;
      }
    }

    const selector = (extra) => h('input', {
      type: 'file', multiple: true, hidden: true, ...extra,
      // En tablet el filtro por extensión deja los .cbr en gris: se quita
      ...(matchMedia('(pointer: coarse)').matches ? { accept: false } : {}),
      onchange: e => { anadir([...e.target.files]); e.target.value = ''; }
    });
    const inArchivos = selector({ accept: 'image/*,.cbz,.cbr,.zip,.rar' });
    const inCarpeta = selector({ webkitdirectory: true });

    const zona = h('div', { class: 'zona' },
      h('strong', {}, 'Arrastra aquí tus CBR o CBZ (también imágenes o una carpeta)'),
      h('div', {},
        h('button', { type: 'button', class: 'boton rojo', onclick: () => inArchivos.click() }, 'Elegir CBR o imágenes'),
        h('button', { type: 'button', class: 'boton', onclick: () => inCarpeta.click() }, 'Elegir carpeta'),
        h('button', { type: 'button', class: 'boton', onclick: () => { paginas.sort((a, b) => comparar(a.nombre, b.nombre)); pintar(); } }, 'Ordenar por nombre')),
      !existente && h('p', { class: 'cuenta' }, 'Para añadir varios CBR a la vez, escribe antes abajo la categoría y los superhéroes: se pondrán en todos.'),
      inArchivos, inCarpeta);

    const btnGuardar = h('button', { class: 'boton rojo' }, existente ? 'Guardar cambios' : 'Crear cómic');

    function cerrar() {
      urls.forEach(u => URL.revokeObjectURL(u));
      modal.remove();
      avisar('');
      Nube.programar(); // por si se importaron cómics directamente
    }

    async function guardar(e) {
      e.preventDefault();
      if (ocupado) return;
      if (!paginas.length) { avisar('Añade al menos una imagen'); return; }
      const f = Object.fromEntries(new FormData(form));
      const datos = {
        title: f.title.trim() || f.series.trim() || 'Cómic sin título',
        series: f.series.trim(), number: f.number.trim(), category: f.category.trim(),
        year: f.year.trim(), description: f.description.trim(), rtl: !!f.rtl,
        heroes: [...new Set(f.heroes.split(',').map(s => s.trim()).filter(Boolean))],
        cover: Math.max(0, paginas.indexOf(portada))
      };
      ocupado = true;
      btnGuardar.disabled = true;
      try {
        if (existente) {
          const nuevas = paginas.filter(p => !p.id).map(p => Object.assign(p, { id: uid(), comicId: existente.id }));
          const ids = paginas.map(p => p.id);
          // Los marcadores y la página actual siguen a la misma imagen aunque cambie el orden
          const recolocar = i => ids.indexOf(existente.paginas[i]);
          const otrasPaginas = ids.join() !== existente.paginas.join();
          const actualizado = {
            ...existente, ...datos, paginas: ids, total: ids.length,
            modInfo: Date.now(),
            modProg: otrasPaginas ? Date.now() : existente.modProg,
            rev: otrasPaginas ? Date.now() : existente.rev,
            coverBlob: paginas[datos.cover].mini,
            currentPage: Math.max(0, recolocar(existente.currentPage)),
            bookmarks: existente.bookmarks.map(recolocar).filter(i => i >= 0).sort((a, b) => a - b)
          };
          await DB.guardarTodo(actualizado, nuevas, existente.paginas.filter(id => !ids.includes(id)));
        } else {
          await guardarComic(datos, paginas);
        }
        cerrar();
        await App.recargar();
        avisar(existente ? 'Cambios guardados' : '¡Cómic creado!');
        Nube.programar();
      } catch (err) {
        ocupado = false;
        btnGuardar.disabled = false;
        avisar('No se pudo guardar (¿espacio en disco?): ' + (err && err.message));
      }
    }

    const form = h('form', { onsubmit: guardar },
      h('header', {}, h('h2', {}, existente ? 'Editar cómic' : 'Nuevo cómic'),
        h('button', { type: 'button', class: 'boton', onclick: cerrar }, 'Cancelar')),
      zona, estado, rejilla,
      h('div', { class: 'campos' },
        campo('title', 'Título'),
        campo('series', 'Serie / colección', { list: 'dl-series' }),
        campo('number', 'Número', { inputmode: 'numeric' }),
        campo('category', 'Categoría', { list: 'dl-categorias', placeholder: 'Acción, Manga, Crossover…' }),
        campo('year', 'Año', { inputmode: 'numeric', maxlength: 4 }),
        h('label', {}, 'Superhéroes / personajes', inHeroes, sugerencias),
        h('label', { class: 'ancho' }, 'Sinopsis', h('textarea', { name: 'description', rows: 3 }, d.description)),
        h('label', { class: 'casilla' }, h('input', { type: 'checkbox', name: 'rtl', checked: d.rtl }), 'Se lee de derecha a izquierda (manga)')),
      lista('dl-series', valores(c => c.series)),
      lista('dl-categorias', [...new Set([...valores(c => c.category), 'Acción', 'Aventura', 'Ciencia ficción', 'Manga', 'Crossover', 'Terror', 'Humor'])]),
      h('footer', {}, btnGuardar));

    const modal = h('div', {
      class: 'modal',
      ondragover: e => { e.preventDefault(); },
      ondrop: async e => {
        e.preventDefault();
        if (!arrastrada) anadir(await archivosSoltados(e.dataTransfer));
      }
    }, form);
    document.body.append(modal);
    pintar();
    if (archivosIniciales) anadir(archivosIniciales);
  }

  return { abrirEditor, exportar, archivosSoltados, guardarComic, archivosDeComic, paginasDe };
})();
