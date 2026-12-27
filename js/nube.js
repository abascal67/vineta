// Sincronización con Google Drive. Cada cómic es un CBZ; su ficha y progreso van en la descripción del archivo.
const Nube = (() => {
  const PERMISO = 'https://www.googleapis.com/auth/drive.file'; // solo los archivos que crea esta app
  const API = 'https://www.googleapis.com/drive/v3';
  const SUBIDA = 'https://www.googleapis.com/upload/drive/v3/files';
  const CARPETA = 'Viñeta Comics';
  const FICHA = ['title', 'series', 'number', 'heroes', 'category', 'year', 'description', 'rtl', 'cover'];
  const PROGRESO = ['currentPage', 'bookmarks', 'read', 'favorite', 'lastReadAt'];

  let cliente = null, enCurso = null, repetir = false, temporizador;
  const estado = { texto: '', error: '' };

  /* ---------- Sesión ---------- */
  const idCliente = () => window.VINETA_CONFIG?.clientId || '';
  const disponible = () => location.protocol !== 'file:' && !!idCliente();
  const leeJson = (k, def) => { try { return JSON.parse(localStorage.getItem(k)) ?? def; } catch { return def; } };
  const pone = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  const token = () => {
    const t = leeJson('vineta-token', null);
    return t && t.caduca > Date.now() + 60000 ? t.valor : null;
  };
  const conectada = () => !!token();
  const usada = () => !!localStorage.getItem('vineta-nube');
  const cuenta = () => localStorage.getItem('vineta-cuenta') || '';

  function cambiaEstado(texto, error = '') {
    estado.texto = texto;
    estado.error = error;
    const el = document.getElementById('estado-nube');
    if (el) el.textContent = error || texto;
  }

  // La librería de Google se carga al arrancar para que la ventana de acceso salga al primer toque
  let cargando;
  function cargarGoogle() {
    if (!cargando) cargando = new Promise((ok, mal) => {
      if (window.google?.accounts) return ok();
      const s = document.createElement('script');
      s.src = 'https://accounts.google.com/gsi/client';
      s.onload = ok;
      s.onerror = () => { cargando = null; mal(new Error('Sin conexión con Google')); };
      document.head.append(s);
    });
    return cargando;
  }

  // Debe llamarse directamente desde un clic
  function conectar(elegirCuenta) {
    return new Promise((ok, mal) => {
      if (!window.google?.accounts) { cargarGoogle().catch(() => {}); return mal(new Error('Google aún se está cargando; vuelve a pulsar')); }
      cliente = google.accounts.oauth2.initTokenClient({
        client_id: idCliente(),
        scope: PERMISO,
        callback: async r => {
          if (r.error) return mal(new Error('Google no ha concedido el acceso'));
          pone('vineta-token', { valor: r.access_token, caduca: Date.now() + Number(r.expires_in) * 1000 });
          localStorage.setItem('vineta-nube', '1');
          try {
            const yo = await (await api(`${API}/about?fields=user(emailAddress)`)).json();
            localStorage.setItem('vineta-cuenta', yo.user?.emailAddress || '');
          } catch { localStorage.removeItem('vineta-cuenta'); }
          ok();
        },
        error_callback: () => mal(new Error('Se cerró la ventana de Google'))
      });
      cliente.requestAccessToken(elegirCuenta ? { prompt: 'select_account' } : {});
    });
  }

  function desconectar() {
    for (const k of ['vineta-token', 'vineta-nube', 'vineta-cuenta']) localStorage.removeItem(k);
    cambiaEstado('');
  }

  /* ---------- Llamadas a Drive ---------- */
  async function api(url, opciones = {}) {
    const t = token();
    if (!t) throw new Error('La sesión de Google ha caducado: vuelve a conectar');
    const r = await fetch(url, { ...opciones, headers: { ...opciones.headers, Authorization: 'Bearer ' + t } });
    if (r.status === 401) {
      localStorage.removeItem('vineta-token');
      throw new Error('La sesión de Google ha caducado: vuelve a conectar');
    }
    if (!r.ok) {
      const detalle = await r.json().catch(() => null);
      throw new Error(detalle?.error?.message || `Drive respondió ${r.status}`);
    }
    return r;
  }

  const JSONC = { 'Content-Type': 'application/json; charset=UTF-8' };

  async function listar(q, campos) {
    const salida = [];
    let pagina = '';
    do {
      const p = new URLSearchParams({ q, fields: `nextPageToken,files(${campos})`, pageSize: '1000', orderBy: 'createdTime' });
      if (pagina) p.set('pageToken', pagina);
      const r = await (await api(`${API}/files?${p}`)).json();
      salida.push(...r.files);
      pagina = r.nextPageToken || '';
    } while (pagina);
    return salida;
  }

  async function carpetaId() {
    const hay = await listar(`name='${CARPETA}' and mimeType='application/vnd.google-apps.folder' and trashed=false`, 'id');
    if (hay.length) return hay[0].id;
    const r = await api(`${API}/files`, { method: 'POST', headers: JSONC, body: JSON.stringify({ name: CARPETA, mimeType: 'application/vnd.google-apps.folder' }) });
    return (await r.json()).id;
  }

  // Subida reanudable: admite archivos grandes
  async function subir(metadatos, contenido, id) {
    const inicio = await api(`${SUBIDA}${id ? '/' + id : ''}?uploadType=resumable`, { method: id ? 'PATCH' : 'POST', headers: JSONC, body: JSON.stringify(metadatos) });
    const destino = inicio.headers.get('Location');
    return (await (await api(destino, { method: 'PUT', body: contenido })).json()).id;
  }

  const modificar = (id, cambios) => api(`${API}/files/${id}`, { method: 'PATCH', headers: JSONC, body: JSON.stringify(cambios) });
  const bajar = async id => (await api(`${API}/files/${id}?alt=media`)).blob();

  /* ---------- Traducción cómic <-> Drive ---------- */
  const revDe = c => c.rev || c.createdAt;
  const modFicha = c => c.modInfo || c.createdAt;
  const modProgreso = c => c.modProg || c.createdAt;
  const paginasDe = c => c.paginas.length || c.total || 0;

  function descripcion(c) {
    const d = { id: c.id, total: paginasDe(c), rev: revDe(c), modInfo: modFicha(c), modProg: modProgreso(c), createdAt: c.createdAt, portada: c.nube?.portada, portadaRev: c.nube?.portadaRev };
    for (const k of [...FICHA, ...PROGRESO]) d[k] = c[k];
    return JSON.stringify(d);
  }

  const nombreArchivo = c => c.title.replace(/[\\/:*?"<>|]/g, '_') + '.cbz';

  async function portadaGenerica() {
    const l = document.createElement('canvas');
    l.width = 240;
    l.height = 360;
    l.getContext('2d').fillRect(0, 0, 240, 360);
    return lienzoABlob(l);
  }

  // Sube (o sustituye) las páginas, la portada y la ficha
  async function publicar(c, carpeta, remoto) {
    const enlace = { carpeta, portada: remoto?.meta.portada };
    const portadaRev = `${revDe(c)}-${c.cover}`;
    if (!enlace.portada || remoto.meta.portadaRev !== portadaRev) {
      const datos = enlace.portada ? {} : { name: `portada-${c.id}.jpg`, parents: [carpeta], appProperties: { vineta: 'portada', comic: c.id } };
      enlace.portada = await subir(datos, c.coverBlob, enlace.portada);
    }
    enlace.portadaRev = portadaRev;
    const cbz = await Zip.crear(await Importar.archivosDeComic(c));
    const datos = { name: nombreArchivo(c), description: descripcion({ ...c, nube: enlace }) };
    if (!remoto) Object.assign(datos, { parents: [carpeta], appProperties: { vineta: 'comic', comic: c.id } });
    enlace.id = await subir(datos, cbz, remoto?.id);
    await DB.actualizar(c.id, x => { x.nube = enlace; });
  }

  // Combina lo de Drive con lo local: gana lo modificado más tarde
  async function combinar(local, remoto, carpeta) {
    const m = remoto.meta;
    const enlace = { carpeta, id: remoto.id, portada: m.portada, portadaRev: m.portadaRev };
    const contenidoNuevo = m.rev > revDe(local);
    let portada;
    if (m.portada && local.nube?.portadaRev !== m.portadaRev && (contenidoNuevo || m.modInfo > modFicha(local))) {
      portada = await bajar(m.portada);
    }

    if (revDe(local) > m.rev && local.paginas.length) {
      // Las páginas cambiaron aquí: primero se toma lo más reciente de Drive y luego se sube
      await aplicar(local.id, m, null, portada);
      const fresco = (await DB.comics()).find(x => x.id === local.id);
      await publicar(fresco, carpeta, remoto);
      return true;
    }

    const cambiado = await aplicar(local.id, m, enlace, portada);
    const fresco = (await DB.comics()).find(x => x.id === local.id);
    if (modFicha(fresco) > m.modInfo || modProgreso(fresco) > m.modProg) {
      if (modFicha(fresco) > m.modInfo && fresco.paginas.length && `${revDe(fresco)}-${fresco.cover}` !== m.portadaRev) {
        await publicar(fresco, carpeta, remoto); // cambió la portada
      } else {
        await modificar(remoto.id, { name: nombreArchivo(fresco), description: descripcion(fresco) });
      }
    }
    if (contenidoNuevo && local.paginas.length) {
      await DB.quitarPaginas(local.id);
      await descargar((await DB.comics()).find(x => x.id === local.id));
    }
    return cambiado || contenidoNuevo;
  }

  // Aplica a la copia local lo que en Drive es más reciente
  async function aplicar(id, m, enlace, portada) {
    let cambiado = false;
    await DB.actualizar(id, x => {
      if (m.modInfo > modFicha(x)) { for (const k of FICHA) x[k] = m[k]; x.modInfo = m.modInfo; cambiado = true; }
      if (m.modProg > modProgreso(x)) { for (const k of PROGRESO) x[k] = m[k]; x.modProg = m.modProg; cambiado = true; }
      if (m.rev > revDe(x)) { x.rev = m.rev; x.total = m.total; }
      if (portada) x.coverBlob = portada;
      if (enlace) x.nube = enlace;
    });
    return cambiado || !!portada;
  }

  async function crearPendiente(remoto, carpeta) {
    const m = remoto.meta;
    const c = {
      id: m.id, paginas: [], total: m.total, rev: m.rev, modInfo: m.modInfo, modProg: m.modProg, createdAt: m.createdAt,
      coverBlob: m.portada ? await bajar(m.portada).catch(portadaGenerica) : await portadaGenerica(),
      nube: { carpeta, id: remoto.id, portada: m.portada, portadaRev: m.portadaRev }
    };
    for (const k of [...FICHA, ...PROGRESO]) c[k] = m[k];
    await DB.guardar(c);
  }

  /* ---------- Perfiles de héroes ---------- */
  // Un archivo por héroe: la foto es el contenido y el resumen va en la descripción
  async function sincronizarHeroes(archivos, carpeta, fallos) {
    const remotas = new Map();
    for (const f of archivos) {
      if (f.appProperties?.vineta !== 'heroe') continue;
      let meta;
      try { meta = JSON.parse(f.description); } catch { continue; }
      if (!(remotas.get(meta.nombre)?.meta.mod >= meta.mod)) remotas.set(meta.nombre, { id: f.id, meta });
    }
    const locales = new Map((await DB.heroes()).map(x => [x.nombre, x]));
    let cambios = false;
    for (const nombre of new Set([...remotas.keys(), ...locales.keys()])) {
      const local = locales.get(nombre), remota = remotas.get(nombre);
      try {
        const l = { mod: 0, modTexto: 0, ...local }, r = { mod: 0, modTexto: 0, borrado: true, ...remota?.meta };
        // Foto y resumen se comparan por separado
        if (r.mod > l.mod || r.modTexto > l.modTexto) {
          const cambio = { nombre, modTexto: r.modTexto, texto: r.texto, fuente: r.fuente };
          if (r.mod > l.mod) Object.assign(cambio, { mod: r.mod, blob: r.borrado ? null : await bajar(remota.id) });
          await DB.guardarHeroe(cambio);
          cambios = true;
        }
        if (l.mod > r.mod || l.modTexto > r.modTexto) {
          const foto = l.mod > r.mod ? { mod: l.mod, borrado: !l.blob } : { mod: r.mod, borrado: r.borrado };
          const { texto, fuente, modTexto } = l.modTexto > r.modTexto ? l : r;
          const datos = { description: JSON.stringify({ nombre, ...foto, texto, fuente, modTexto }) };
          if (!remota) Object.assign(datos, { name: `heroe-${nombre.replace(/[\\/:*?"<>|]/g, '_')}.jpg`, parents: [carpeta], appProperties: { vineta: 'heroe' } });
          if (l.mod > r.mod && l.blob) await subir(datos, l.blob, remota?.id);
          else if (remota) await modificar(remota.id, datos);
          else await api(`${API}/files`, { method: 'POST', headers: JSONC, body: JSON.stringify({ ...datos, mimeType: 'image/jpeg' }) }); // solo texto
        }
      } catch (e) {
        if (!token()) throw e;
        fallos.push(`Perfil de ${nombre}: ${e.message}`);
      }
    }
    return cambios;
  }

  /* ---------- Sincronización ---------- */
  async function pasada() {
    cambiaEstado('Sincronizando…');
    const carpeta = await carpetaId();
    const remotos = new Map();
    const archivos = await listar(`'${carpeta}' in parents and trashed=false`, 'id,description,appProperties');
    for (const f of archivos) {
      if (f.appProperties?.vineta !== 'comic') continue;
      let meta;
      try { meta = JSON.parse(f.description); } catch { continue; }
      const previo = remotos.get(meta.id);
      if (!previo || (meta.rev || 0) > (previo.meta.rev || 0)) remotos.set(meta.id, { id: f.id, meta });
    }
    const fallos = [];
    let cambios = await sincronizarHeroes(archivos, carpeta, fallos);

    // Cómics eliminados en este dispositivo: se deja constancia para los demás y se libera el espacio
    for (const id of leeJson('vineta-borrados', [])) {
      const r = remotos.get(id);
      if (r && !r.meta.borrado) {
        const meta = { id, borrado: true, en: Date.now() };
        await modificar(r.id, { name: `(eliminado) ${r.meta.title}.cbz`, description: JSON.stringify(meta) });
        await api(`${SUBIDA}/${r.id}?uploadType=media`, { method: 'PATCH', headers: { 'Content-Type': 'application/zip' }, body: new Blob() });
        if (r.meta.portada) await modificar(r.meta.portada, { trashed: true }).catch(() => {});
        r.meta = meta;
      }
      pone('vineta-borrados', leeJson('vineta-borrados', []).filter(x => x !== id));
    }

    const locales = new Map((await DB.comics()).map(c => [c.id, c]));
    const ids = [...new Set([...remotos.keys(), ...locales.keys()])];
    for (const [n, id] of ids.entries()) {
      const local = locales.get(id);
      let remoto = remotos.get(id);
      cambiaEstado(`Sincronizando ${n + 1} de ${ids.length}…`);
      try {
        if (remoto?.meta.borrado) {
          if (!local) continue;
          // Si se restauró desde una copia después de borrarlo, vuelve a subirse
          if (local.paginas.length && revDe(local) > remoto.meta.en) {
            remoto.meta = {};
            await publicar(local, carpeta, remoto);
          } else { await DB.borrar(local); cambios = true; }
        } else if (remoto && local) {
          cambios = await combinar(local, remoto, carpeta) || cambios;
        } else if (remoto) {
          await crearPendiente(remoto, carpeta);
          cambios = true;
        } else if (local.paginas.length) {
          cambiaEstado(`Subiendo «${local.title}» (${n + 1} de ${ids.length})…`);
          await publicar(local, carpeta);
        } else {
          await DB.borrar(local); // ya no está en Drive y aquí no se había descargado
          cambios = true;
        }
      } catch (e) {
        if (!token()) throw e;
        fallos.push(`${local?.title || remoto.meta.title}: ${e.message}`);
      }
    }
    cambiaEstado(`Última sincronización: ${new Date().toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' })}`, fallos.join(' · '));
    return cambios;
  }

  const ocupada = () => !!document.querySelector('.lector, .modal');

  function sincronizar() {
    if (!disponible() || !conectada() || !navigator.onLine) return Promise.resolve();
    if (enCurso) { repetir = true; return enCurso; }
    if (ocupada()) return Promise.resolve(); // no se tocan datos mientras se lee o edita
    enCurso = pasada()
      .then(cambios => { if (cambios) return App.refrescar(); })
      .catch(e => cambiaEstado('', 'No se pudo sincronizar: ' + e.message))
      .finally(() => {
        enCurso = null;
        if (repetir) { repetir = false; programar(); }
      });
    return enCurso;
  }

  function programar() {
    clearTimeout(temporizador);
    temporizador = setTimeout(sincronizar, 2500);
  }

  /* ---------- Descargas y borrados ---------- */
  async function descargar(c) {
    if (!c.nube) throw new Error('Este cómic no está en Drive');
    if (!conectada()) throw new Error('Conecta con Google Drive para descargarlo');
    try {
      avisar(`Descargando «${c.title}»…`, true);
      const paginas = await Importar.paginasDe(await bajar(c.nube.id), t => avisar(t, true));
      if (!paginas.length) throw new Error('El archivo de Drive no tiene páginas');
      await DB.ponerPaginas(c.id, paginas.map(p => ({ ...p, id: uid(), comicId: c.id })));
    } finally { avisar(''); }
  }

  function anotarBorrado(c) {
    if (c.nube) pone('vineta-borrados', [...new Set([...leeJson('vineta-borrados', []), c.id])]);
  }

  function iniciar() {
    if (!disponible()) return;
    cargarGoogle().catch(() => {});
    sincronizar();
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') sincronizar(); });
    window.addEventListener('online', sincronizar);
    setInterval(() => { if (document.visibilityState === 'visible') sincronizar(); }, 120000);
  }

  return { iniciar, disponible, idCliente, conectar, desconectar, conectada, usada, cuenta, sincronizar, programar, descargar, anotarBorrado, estado };
})();
