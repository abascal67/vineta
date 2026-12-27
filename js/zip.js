// Lectura y creación de archivos CBZ/ZIP sin librerías externas
const Zip = (() => {
  const tabla = new Uint32Array(256).map((_, n) => {
    for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1;
    return n >>> 0;
  });

  function crc32(bytes) {
    let c = 0xFFFFFFFF;
    for (let i = 0; i < bytes.length; i++) c = tabla[(c ^ bytes[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  const vista = async blob => new DataView(await blob.arrayBuffer());

  async function leer(blob) {
    const cola = await vista(blob.slice(Math.max(0, blob.size - 66000)));
    let fin = -1;
    for (let i = cola.byteLength - 22; i >= 0; i--) {
      if (cola.getUint32(i, true) === 0x06054b50) { fin = i; break; }
    }
    if (fin < 0) throw new Error('No es un CBZ/ZIP válido');
    const total = cola.getUint16(fin + 10, true);
    const tam = cola.getUint32(fin + 12, true);
    const inicio = cola.getUint32(fin + 16, true);
    if (total === 0xFFFF || inicio === 0xFFFFFFFF) throw new Error('ZIP demasiado grande (ZIP64 no soportado)');

    const dir = await vista(blob.slice(inicio, inicio + tam));
    const texto = new TextDecoder();
    const entradas = [];
    let p = 0;
    for (let i = 0; i < total; i++) {
      const cifrado = dir.getUint16(p + 8, true) & 1;
      const metodo = dir.getUint16(p + 10, true);
      const comprimido = dir.getUint32(p + 20, true);
      const nLargo = dir.getUint16(p + 28, true);
      const extra = dir.getUint16(p + 30, true);
      const coment = dir.getUint16(p + 32, true);
      const local = dir.getUint32(p + 42, true);
      const nombre = texto.decode(new Uint8Array(dir.buffer, p + 46, nLargo));
      p += 46 + nLargo + extra + coment;
      if (nombre.endsWith('/')) continue;
      entradas.push({
        nombre,
        async leer(tipo = '') {
          if (cifrado || (metodo !== 0 && metodo !== 8)) throw new Error('Compresión o contraseña no soportada');
          const cab = await vista(blob.slice(local, local + 30));
          const desde = local + 30 + cab.getUint16(26, true) + cab.getUint16(28, true);
          let datos = blob.slice(desde, desde + comprimido);
          if (metodo === 8) {
            datos = await new Response(datos.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
          }
          return datos.slice(0, datos.size, tipo);
        }
      });
    }
    return entradas;
  }

  // archivos: [{ nombre, blob }] — se guardan sin recomprimir (las imágenes ya lo están)
  async function crear(archivos) {
    const partes = [], central = [];
    const codificar = new TextEncoder();
    let posicion = 0;
    for (const { nombre, blob } of archivos) {
      const n = codificar.encode(nombre);
      const crc = crc32(new Uint8Array(await blob.arrayBuffer()));
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true);
      local.setUint16(4, 20, true);
      local.setUint16(6, 0x0800, true);
      local.setUint16(12, 0x21, true);
      local.setUint32(14, crc, true);
      local.setUint32(18, blob.size, true);
      local.setUint32(22, blob.size, true);
      local.setUint16(26, n.length, true);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true);
      c.setUint16(4, 20, true);
      c.setUint16(6, 20, true);
      c.setUint16(8, 0x0800, true);
      c.setUint16(14, 0x21, true);
      c.setUint32(16, crc, true);
      c.setUint32(20, blob.size, true);
      c.setUint32(24, blob.size, true);
      c.setUint16(28, n.length, true);
      c.setUint32(42, posicion, true);
      partes.push(local, n, blob);
      central.push(c, n);
      posicion += 30 + n.length + blob.size;
      if (posicion > 0xFFFF0000) throw new Error('La copia supera 4 GB; exporta los cómics por separado');
    }
    const tamCentral = central.reduce((s, x) => s + x.byteLength, 0);
    const fin = new DataView(new ArrayBuffer(22));
    fin.setUint32(0, 0x06054b50, true);
    fin.setUint16(8, archivos.length, true);
    fin.setUint16(10, archivos.length, true);
    fin.setUint32(12, tamCentral, true);
    fin.setUint32(16, posicion, true);
    return new Blob([...partes, ...central, fin], { type: 'application/zip' });
  }

  return { leer, crear };
})();
