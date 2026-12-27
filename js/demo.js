// Cómic de ejemplo dibujado al vuelo, para probar la app sin subir nada
async function crearEjemplo() {
  const colores = ['#e63946', '#1d3557', '#f4a261', '#2a9d8f', '#6d597a', '#457b9d'];
  const disposiciones = [
    [[0, 0, 1, 1]],
    [[0, 0, 1, .4], [0, .4, .5, .6], [.5, .4, .5, .6]],
    [[0, 0, .5, .5], [.5, 0, .5, .5], [0, .5, 1, .5]],
    [[0, 0, 1, .33], [0, .33, 1, .34], [0, .67, 1, .33]],
    [[0, 0, .6, .4], [.6, 0, .4, .4], [0, .4, .4, .6], [.4, .4, .6, .6]],
    [[0, 0, 1, .65], [0, .65, 1, .35]]
  ];
  const frases = ['¡LA CIUDAD ME NECESITA!', '¿Qué es esa luz?', '¡ZAS!', 'No tan rápido…', '¡Al tejado!', 'Continuará…'];
  const paginas = [];
  let k = 0;

  for (let n = 0; n < disposiciones.length; n++) {
    const c = document.createElement('canvas');
    c.width = 1000;
    c.height = 1500;
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 1000, 1500);
    for (const [x, y, w, alto] of disposiciones[n]) {
      const px = 30 + x * 940 + 10, py = 30 + y * 1440 + 10, pw = w * 940 - 20, ph = alto * 1440 - 20;
      const fondo = g.createLinearGradient(px, py, px + pw, py + ph);
      fondo.addColorStop(0, colores[k % 6]);
      fondo.addColorStop(1, '#14141c');
      g.fillStyle = fondo;
      g.fillRect(px, py, pw, ph);
      // silueta del héroe
      const cx = px + pw / 2, cy = py + ph * .62, u = Math.min(pw, ph) / 10;
      g.fillStyle = '#e8b500';
      g.beginPath(); g.moveTo(cx - u, cy - u); g.lineTo(cx - 3 * u, cy + 2.6 * u); g.lineTo(cx + u, cy + u); g.fill();
      g.fillStyle = '#fff';
      g.fillRect(cx - u, cy - u, 2 * u, 2.6 * u);
      g.beginPath(); g.arc(cx, cy - 1.9 * u, .8 * u, 0, Math.PI * 2); g.fill();
      // bocadillo
      const tam = Math.max(22, Math.min(44, pw / 16));
      g.font = `bold ${tam}px "Comic Sans MS", sans-serif`;
      const texto = frases[k % frases.length];
      const bw = Math.min(pw - 30, g.measureText(texto).width + 40);
      g.fillStyle = '#fff';
      g.fillRect(px + 15, py + 15, bw, tam * 1.9);
      g.fillStyle = '#111';
      g.fillText(texto, px + 35, py + 15 + tam * 1.3, bw - 40);
      k++;
    }
    if (n === 0) {
      g.font = '900 130px Impact, sans-serif';
      g.textAlign = 'center';
      g.fillStyle = '#fff';
      g.strokeStyle = '#111';
      g.lineWidth = 14;
      g.strokeText('CENTELLA', 500, 330);
      g.fillText('CENTELLA', 500, 330);
    }
    paginas.push(await prepararPagina(await lienzoABlob(c, 'image/png'), `pagina-${n + 1}.png`));
  }

  await Importar.guardarComic({
    title: 'Centella: El origen', series: 'Centella', number: '1', heroes: ['Centella'],
    category: 'Ejemplo', year: String(new Date().getFullYear()),
    description: 'Cómic de prueba para estrenar el lector. Puedes eliminarlo cuando quieras.'
  }, paginas);
}
