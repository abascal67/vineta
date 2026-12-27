// Lectura de CBR (RAR) con UnRAR, y elección de formato según el contenido
const Archivo = (() => {
  const ERRORES = {
    ERAR_MISSING_PASSWORD: 'está protegido con contraseña',
    ERAR_BAD_PASSWORD: 'está protegido con contraseña',
    ERAR_BAD_DATA: 'está dañado o incompleto',
    ERAR_EREAD: 'está dañado o incompleto',
    ERAR_BAD_ARCHIVE: 'no es un archivo RAR válido',
    ERAR_EOPEN: 'parece una parte de un RAR dividido en varios archivos',
    ERAR_NO_MEMORY: 'es demasiado grande para la memoria del navegador'
  };

  // Cede el turno para que la pantalla se actualice (sin el frenazo de setTimeout en segundo plano)
  const respirar = () => new Promise(ok => {
    const canal = new MessageChannel();
    canal.port1.onmessage = ok;
    canal.port2.postMessage(0);
  });

  let binario;
  const wasm = () => binario || (binario = Uint8Array.from(atob(window.UNRAR_WASM), c => c.charCodeAt(0)).buffer);

  async function leerRar(blob, progreso) {
    const entradas = [];
    try {
      const extractor = await Unrar.crear(await blob.arrayBuffer(), wasm());
      // Solo se descomprime lo que la app usa
      const { files } = extractor.extract({ files: f => !f.flags.directory && /\.(jpe?g|png|gif|webp|avif|bmp)$|(comicinfo\.xml|meta\.json)$/i.test(f.name) });
      for (const { fileHeader, extraction } of files) {
        if (!extraction) continue;
        const nombre = fileHeader.name.replace(/\\/g, '/');
        const contenido = new Blob([extraction]);
        entradas.push({ nombre, leer: async (tipo = '') => contenido.slice(0, contenido.size, tipo) });
        delete extractor.dataFiles[extractor.getExtractedFileName(fileHeader.name)];
        progreso(`Descomprimiendo ${entradas.length}…`);
        await respirar();
      }
    } catch (e) {
      Unrar.reiniciar();
      throw new Error(ERRORES[e.reason] ? 'El archivo ' + ERRORES[e.reason] : 'No se pudo abrir el CBR (' + (e.reason || e.message) + ')');
    }
    return entradas;
  }

  // La extensión engaña a menudo: un .cbr puede ser un ZIP y un .cbz un RAR
  async function leer(blob, progreso = () => {}) {
    return await blob.slice(0, 4).text() === 'Rar!' ? leerRar(blob, progreso) : Zip.leer(blob);
  }

  return { leer };
})();
