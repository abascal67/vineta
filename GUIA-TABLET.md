# Viñeta en el PC y en la tablet

Tres pasos, una sola vez. Los nombres de los menús de GitHub y Google pueden cambiar un poco.

## 1. Poner la app en internet (GitHub, gratis)

Solo se sube la app. **Tus cómics no.** La app será visible para quien tenga la dirección.

1. Crea una cuenta en https://github.com
2. Botón **+** (arriba a la derecha) > **New repository**. Nombre: `vineta`. Déjalo en **Public**. Pulsa **Create repository**.
3. Pulsa **uploading an existing file** y arrastra **todo el contenido** de la carpeta `VinetaComics` (archivos y carpetas). No subas archivos de cómics. Pulsa **Commit changes**.
4. **Settings** > **Pages** > en *Branch* elige `main` y `/ (root)` > **Save**.
5. A los pocos minutos tu app estará en `https://TU-USUARIO.github.io/vineta/`

## 2. Dar permiso a la app para usar tu Drive (Google, gratis)

1. Entra en https://console.cloud.google.com y crea un proyecto llamado `Vineta`.
2. **APIs y servicios** > **Biblioteca** > busca **Google Drive API** > **Habilitar**.
3. Abre https://console.cloud.google.com/auth/overview y completa lo básico: nombre `Viñeta`, tu correo, público **Externo**.
4. En **Público** (Audience) pulsa **Publicar la aplicación**. Si la dejas en pruebas, el acceso caduca cada 7 días.
5. En **Clientes** (Clients) > **Crear cliente** > tipo **Aplicación web**.
   - En *Orígenes de JavaScript autorizados* añade `https://TU-USUARIO.github.io` (sin `/vineta` al final).
6. Copia el **ID de cliente** (termina en `.apps.googleusercontent.com`). No es una contraseña. **No** copies ni compartas el *secreto del cliente*.
7. Pon el ID en `config.js`, entre las comillas, y vuelve a subir ese archivo a GitHub. O pásame el ID y lo pongo yo.

No borres la cuenta de Google con la que creas el proyecto, aunque luego uses otra para tus cómics.

## 3. Instalar

Abre `https://TU-USUARIO.github.io/vineta/` y después:

- **PC (Chrome o Edge):** icono de instalar en la barra de direcciones.
- **Android (Chrome):** menú ⋮ > **Instalar aplicación** o **Añadir a pantalla de inicio**.
- **iPad (Safari):** botón compartir > **Añadir a pantalla de inicio**.

En cada dispositivo: **☁ Drive** > **Conectar con Google Drive**.

Si Google avisa de que la app no está verificada, es tu propia app: **Configuración avanzada** > **Ir a Viñeta**.

## Uso

- Añade los CBR en el PC. Se suben solos a la carpeta **Viñeta Comics** de tu Drive.
- En la tablet aparecen las portadas. Toca un cómic para descargarlo; después se lee sin internet.
- **Quitar descarga** libera espacio sin borrar el cómic. **Eliminar** lo borra de todos los dispositivos.
- Borra los cómics desde la app, no desde Drive: si quitas un archivo a mano, el PC lo volverá a subir.
- Google pide volver a entrar cada cierto tiempo: toca el aviso rojo.

## Si ya tenías cómics en la versión de doble clic

La versión web tiene su propia biblioteca. En la de doble clic: **Mi biblioteca** > **Guardar copia de todo**. En la web: **Mi biblioteca** > **Restaurar una copia**.
