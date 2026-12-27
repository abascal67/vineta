// Guardado local en el navegador (IndexedDB). Nada sale de tu equipo.
const DB = (() => {
  let db, dbFotos;

  function abrirBase(nombre, almacenes) {
    return new Promise((ok, mal) => {
      const r = indexedDB.open(nombre, 1);
      r.onupgradeneeded = () => { for (const [a, clave] of Object.entries(almacenes)) r.result.createObjectStore(a, { keyPath: clave }); };
      r.onsuccess = () => ok(r.result);
      r.onerror = () => mal(r.error);
    });
  }

  async function abrir() {
    db = await abrirBase('vineta-comics', { comics: 'id', paginas: 'id' });
    // Base aparte: así no hay que tocar la de los cómics ya guardados
    dbFotos = await abrirBase('vineta-fotos', { heroes: 'nombre' });
  }

  function tx(almacenes, modo, fn, base = db) {
    return new Promise((ok, mal) => {
      const t = base.transaction(almacenes, modo);
      const salida = fn(t);
      t.oncomplete = () => ok(salida instanceof IDBRequest ? salida.result : salida);
      t.onerror = t.onabort = () => mal(t.error);
    });
  }

  return {
    abrir,
    comics: () => tx('comics', 'readonly', t => t.objectStore('comics').getAll()),
    guardar: comic => tx('comics', 'readwrite', t => { t.objectStore('comics').put(comic); }),
    pagina: id => tx('paginas', 'readonly', t => t.objectStore('paginas').get(id)),
    paginas: ids => Promise.all(ids.map(id => DB.pagina(id))),
    guardarTodo: (comic, nuevas, sobran = []) => tx(['comics', 'paginas'], 'readwrite', t => {
      const p = t.objectStore('paginas');
      nuevas.forEach(n => p.put(n));
      sobran.forEach(id => p.delete(id));
      t.objectStore('comics').put(comic);
    }),
    // Lee y escribe en la misma operación, para no pisar cambios hechos entretanto
    actualizar: (id, fn) => tx('comics', 'readwrite', t => {
      const almacen = t.objectStore('comics');
      const r = almacen.get(id);
      r.onsuccess = () => { if (r.result) { fn(r.result); almacen.put(r.result); } };
    }),
    ponerPaginas: (id, nuevas) => tx(['comics', 'paginas'], 'readwrite', t => {
      const almacen = t.objectStore('comics');
      const r = almacen.get(id);
      r.onsuccess = () => {
        if (!r.result) return;
        nuevas.forEach(n => t.objectStore('paginas').put(n));
        r.result.paginas.forEach(p => t.objectStore('paginas').delete(p));
        r.result.paginas = nuevas.map(n => n.id);
        r.result.total = nuevas.length;
        almacen.put(r.result);
      };
    }),
    // Libera espacio: el cómic sigue en la biblioteca, sin sus páginas
    quitarPaginas: id => tx(['comics', 'paginas'], 'readwrite', t => {
      const almacen = t.objectStore('comics');
      const r = almacen.get(id);
      r.onsuccess = () => {
        if (!r.result) return;
        r.result.paginas.forEach(p => t.objectStore('paginas').delete(p));
        r.result.total = r.result.paginas.length || r.result.total;
        r.result.paginas = [];
        almacen.put(r.result);
      };
    }),
    borrar: comic => tx(['comics', 'paginas'], 'readwrite', t => {
      comic.paginas.forEach(id => t.objectStore('paginas').delete(id));
      t.objectStore('comics').delete(comic.id);
    }),
    // Perfiles: foto { blob, mod } y resumen { texto, fuente, modTexto }; blob nulo = sale la portada
    heroes: () => tx('heroes', 'readonly', t => t.objectStore('heroes').getAll(), dbFotos),
    // Foto y resumen van por separado, y de cada uno gana lo más reciente
    guardarHeroe: cambio => tx('heroes', 'readwrite', t => {
      const almacen = t.objectStore('heroes');
      const r = almacen.get(cambio.nombre);
      r.onsuccess = () => {
        const p = { nombre: cambio.nombre, blob: null, mod: 0, texto: '', fuente: '', modTexto: 0, ...r.result };
        if (cambio.mod > p.mod) Object.assign(p, { blob: cambio.blob, mod: cambio.mod });
        if (cambio.modTexto > p.modTexto) Object.assign(p, { texto: cambio.texto, fuente: cambio.fuente, modTexto: cambio.modTexto });
        almacen.put(p);
      };
    }, dbFotos)
  };
})();
