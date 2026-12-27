// Utilidades compartidas
function h(etiqueta, attrs, ...hijos) {
  const el = document.createElement(etiqueta);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === false || v === null || v === undefined) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const hijo of hijos.flat()) {
    if (hijo === null || hijo === undefined || hijo === false) continue;
    el.append(hijo instanceof Node ? hijo : String(hijo));
  }
  return el;
}

const comparar = new Intl.Collator('es', { numeric: true, sensitivity: 'base' }).compare;

function uid() {
  return crypto.randomUUID ? crypto.randomUUID() : Date.now().toString(36) + Math.random().toString(36).slice(2);
}

let temporizadorAviso;
function avisar(texto, fijo) {
  const el = document.getElementById('aviso');
  el.textContent = texto;
  el.classList.toggle('visible', !!texto);
  clearTimeout(temporizadorAviso);
  if (texto && !fijo) temporizadorAviso = setTimeout(() => el.classList.remove('visible'), 3000);
}

function lienzoABlob(lienzo, tipo = 'image/jpeg', calidad = 0.85) {
  return new Promise((ok, mal) => lienzo.toBlob(b => b ? ok(b) : mal(new Error('No se pudo crear la imagen')), tipo, calidad));
}

// Miniatura y tamaño original de una imagen
async function prepararPagina(blob, nombre) {
  const bmp = await createImageBitmap(blob);
  const ancho = bmp.width, alto = bmp.height;
  const escala = Math.min(1, 360 / ancho);
  const lienzo = document.createElement('canvas');
  lienzo.width = Math.max(1, Math.round(ancho * escala));
  lienzo.height = Math.max(1, Math.round(alto * escala));
  const ctx = lienzo.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, lienzo.width, lienzo.height);
  ctx.drawImage(bmp, 0, 0, lienzo.width, lienzo.height);
  bmp.close();
  return { blob, nombre, ancho, alto, mini: await lienzoABlob(lienzo) };
}

function descargar(blob, nombre) {
  const url = URL.createObjectURL(blob);
  const a = h('a', { href: url, download: nombre.replace(/[\\/:*?"<>|]/g, '_') });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}
