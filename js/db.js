// Guardado local en el navegador (IndexedDB). Nada sale de tu equipo.
const DB = (() => {
  let db;

  function abrir() {
    return new Promise((ok, mal) => {
      const r = indexedDB.open('vineta-comics', 1);
      r.onupgradeneeded = () => {
        r.result.createObjectStore('comics', { keyPath: 'id' });
        r.result.createObjectStore('paginas', { keyPath: 'id' });
      };
      r.onsuccess = () => { db = r.result; ok(); };
      r.onerror = () => mal(r.error);
    });
  }

  function tx(almacenes, modo, fn) {
    return new Promise((ok, mal) => {
      const t = db.transaction(almacenes, modo);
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
    })
  };
})();
