# ProcesosSW

Aplicación tipo SaaS con arquitectura en capas y gestión de usuarios (Sprints 1 y 2).
El backend sirve el frontend y toda la lógica de negocio y el acceso a datos
residen en el servidor; el cliente solo se comunica mediante una API REST.

## Tecnologías y justificación

| Tecnología | Para qué | Por qué |
| --- | --- | --- |
| Node.js + Express | Backend y API REST | Mismo lenguaje (JavaScript) en cliente y servidor; Express es minimalista y muy extendido. |
| MongoDB + Mongoose | Base de datos | Base de datos real (los datos sobreviven a un reinicio); Mongoose facilita el modelado y la capa de acceso a datos. |
| Passport.js + passport-google-oauth20 | Inicio con Google (OAuth 2.0) | Estrategia estándar y probada para OAuth; Passport solo verifica la identidad y la sesión la abre la aplicación. |
| Google Identity Services + google-auth-library | Google One Tap | API actual de Google (sustituye al antiguo `passport-google-one-tap`); el ID token se verifica en el servidor y se reutiliza el mismo inicio de sesión. |
| Nodemailer | Correo de confirmación | Envío por SMTP autenticado (Gmail con contraseña de aplicación o un servicio transaccional); los proveedores cloud suelen bloquear SMTP directo, así que se usa un servicio con cuenta. |
| express-session | Sesión de usuario | Sesión en el servidor con cookie; el cierre de sesión es inmediato y muy fácil de explicar. |
| bcryptjs | Hash de contraseñas | Nunca se guarda la contraseña en claro; bcryptjs es puro JavaScript (sin compilación nativa). |
| Bootstrap 4 + jQuery | Interfaz de cliente | Rejilla responsive y llamadas AJAX sencillas; la identidad visual propia (tema oscuro, componentes y SVG) vive en `cliente/estilos.css` y `cliente/ui.js`. |
| Jasmine | Pruebas unitarias | Framework de pruebas automatizadas; las pruebas de la capa lógica no necesitan base de datos. |
| Socket.IO | WebSockets (sprint 2) | Comunicación en tiempo real para el juego Maze Duel: partidas, programación y ejecución. |
| GitHub Actions | CI/CD | Integración y despliegue continuos documentados y versionados en el propio repositorio. |
| Google Cloud Run | Despliegue | Capa gratuita y URL pública; el backend escucha en `PORT`. |

## Arquitectura

Cuatro capas claramente separadas en archivos distintos. La frontera entre capas
es el punto donde se puede evaluar el proyecto: la capa lógica no sabe si los
datos están en memoria o en Mongo; solo conoce la interfaz de la CAD.

```mermaid
classDiagram
    class Modelo {
        +registrarUsuario(email, password)
        +crearAdmin(email, password)
        +confirmarCuenta(email)
        +autenticar(email, password)
        +listarUsuarios(solicitante)
        +usuarioActivo(solicitante, email)
        +eliminarUsuario(solicitante, email)
        +evaluarBloqueo(fallos, ahora)
    }
    class Cad {
        <<interfaz>>
        +obtenerUsuario(email)
        +obtenerUsuarios()
        +agregarUsuario(usuario)
        +actualizarUsuario(email, cambios)
        +eliminarUsuario(email)
        +registrarLog(entrada)
    }
    class CadMemoria
    class CadMongo
    class Log
    Modelo --> Cad
    Modelo --> Log
    Cad <|.. CadMemoria
    Cad <|.. CadMongo
```

```mermaid
flowchart LR
    subgraph clienteNodo["Nodo cliente (navegador)"]
        ui["Capa de presentación<br/>controlWeb.js"]
        com["Cliente de comunicación<br/>clienteRest.js"]
        ui --> com
    end
    subgraph servidorNodo["Nodo servidor (Cloud Run)"]
        api["Capa API<br/>api.js (Express)"]
        logica["Capa lógica<br/>modelo.js"]
        cad["Capa de acceso a datos<br/>cad.js"]
        api --> logica --> cad
    end
    db[("MongoDB")]
    com <-->|HTTP / JSON| api
    cad --> db
```

## Estructura

```
index.js                       Punto de entrada: crearServidor() (Express + Socket.IO) y arranque
Dockerfile                     Imagen de contenedor (alternativa a los buildpacks de Cloud Run)
compartido/
  laberinto.js                 Núcleo de Maze Duel compartido por cliente y servidor (niveles, intérprete, carrera, bot)
servidor/
  api.js                       Capa API (rutas REST + revalidación de sesión y rol)
  sockets.js                   Juego en tiempo real (Socket.IO): eventos, temporizador y bot
  juego.js                     Partidas (jugadores, fases, temporizador, limpieza)
  modelo.js                    Capa lógica (reglas de negocio y bloqueo por intentos)
  correo.js                    Envío del correo de confirmación (SMTP)
  oauth.js                     Inicio con Google (Passport) y Google One Tap
  seguridad.js                 Hash de contraseñas (bcryptjs)
  limitador.js                 Límite de peticiones por IP o por usuario
  cabeceras.js                 Cabeceras de seguridad (CSP, X-Frame-Options...)
  log.js                       Registro de actividad (emails enmascarados en consola)
  cad.js                       Selección de la CAD (Mongo o memoria)
  cadMongo.js                  CAD contra MongoDB (Mongoose)
  cadMemoria.js                CAD en memoria (pruebas y desarrollo)
  modeloSpec.js                Pruebas de la capa lógica (usuarios y bloqueo)
  confirmacionSpec.js          Pruebas de confirmación por correo y de OAuth
  oneTapSpec.js                Pruebas de Google One Tap (configuración, CSP y tokens)
  juegoSpec.js                 Pruebas de partidas
  laberintoSpec.js             Pruebas del núcleo del juego (niveles, validación, intérprete, carrera, bot)
  socketsSpec.js               Pruebas de integración con Socket.IO y sesiones reales
cliente/
  index.html                   Página única (SPA)
  estilos.css                  Sistema visual (tema oscuro, componentes y responsive)
  ui.js                        Utilidades visuales compartidas (iconos SVG, avatares, mini laberinto)
  favicon.svg                  Icono de la aplicación
  arranque.js                  Creación de las capas y comprobación de sesión
  clienteRest.js               Capa de comunicación (AJAX)
  controlWeb.js                Capa de presentación (GUI)
  juego.js                     Capa de presentación del juego (editor de bloques, resultado)
e2e/                           Pruebas de navegador (Playwright)
.github/workflows/             CI (ci.yml: Jasmine y e2e) y CD (deploy.yml)
spec/support/jasmine.json      Configuración de Jasmine
.env.example                   Nombres de las variables de entorno (sin valores)
```

## Puesta en marcha en local

Requisitos: Node.js 20+ y una base de datos MongoDB (Atlas, capa gratuita M0, o una
instancia local).

```bash
npm install
cp .env.example .env      # y rellena los valores
npm start                 # http://localhost:3000
```

Si no defines `MONGODB_URI`, la aplicación arranca con la CAD **en memoria**
(los datos no persisten). Es cómodo para una prueba rápida, pero para cumplir el
requisito de persistencia hay que configurar MongoDB.

## Variables de entorno

Los nombres (sin valores) están en `.env.example`. En Cloud Run se configuran en
el propio servicio; nunca se suben al repositorio.

| Variable | Descripción |
| --- | --- |
| `PORT` | Puerto del servidor (Cloud Run lo inyecta). |
| `BASE_URL` | URL pública (enlaces del correo y URL de retorno de Google). En Cloud Run la fija el despliegue. |
| `MONGODB_URI` | Cadena de conexión a MongoDB. |
| `SESSION_SECRET` | Secreto para firmar la cookie de sesión. Obligatorio en producción. |
| `ADMIN_EMAIL` | Email del administrador inicial (semilla al arrancar). |
| `ADMIN_PASSWORD` | Contraseña del administrador inicial. |
| `GOOGLE_CLIENT_ID` | ID de cliente OAuth de Google (también para One Tap). |
| `GOOGLE_CLIENT_SECRET` | Secreto del cliente OAuth de Google (solo lo necesita el botón OAuth). |
| `SMTP_HOST` | Servidor SMTP para el correo de confirmación. Obligatorio en producción. |
| `SMTP_PORT` | Puerto SMTP (por defecto 587; 465 usa TLS directo). |
| `SMTP_USER` / `SMTP_PASS` | Credenciales SMTP. |
| `MAIL_FROM` | Remitente de los correos (p. ej. `ProcesosSW <tu-cuenta@gmail.com>`). |
| `NODE_ENV` | `production` activa cookies seguras (HTTPS) y exige `SESSION_SECRET` y `SMTP_HOST`. |

## Pruebas

```bash
npm test
```

Ejecuta las pruebas unitarias de la capa lógica con Jasmine. Usan la CAD en
memoria, así que **no necesitan base de datos ni conexión de red**. Incluyen
casos de error (email duplicado, cuenta pendiente, contraseña incorrecta, un
usuario normal intentando eliminar a otro, etc.). Las pruebas de la variante 4
(bloqueo por intentos fallidos) llevan la etiqueta `variante4` en el nombre.

```bash
npm run test:e2e
```

Las pruebas end-to-end usan Playwright con Chromium: arrancan el servidor con un
administrador sembrado y comprueban la interfaz real (carga de la página, script
del juego y flujo del lobby). El CI ejecuta las dos suites (`npm test` y
`npx playwright test`).

## API REST

| Método | Ruta | Acceso | Devuelve |
| --- | --- | --- | --- |
| POST | `/api/registro` | público | Crea la cuenta en estado `pendiente`. |
| GET | `/api/confirmarCuenta?token=…` | público (enlace del correo) | Confirma la cuenta y redirige a `/` con el resultado. El token caduca a las 24 h y es de un solo uso. |
| GET | `/api/oauth/config` | público | Client ID público de Google para inicializar One Tap (`null` si no está configurado). |
| POST | `/api/oneTap` | público | Recibe el ID token de Google Identity Services, lo verifica y abre la sesión. |
| GET | `/auth/google` | público | Inicia el acceso con Google (redirige a Google). |
| GET | `/auth/google/callback` | Google | Recibe a Google, abre la sesión y redirige a `/`. |
| POST | `/api/login` | público | Inicia sesión y abre la sesión (cookie). |
| POST | `/api/logout` | sesión | Cierra la sesión. |
| GET | `/api/sesion` | — | Usuario de la sesión actual (mantener sesión al recargar). |
| GET | `/api/usuarios` | administrador | Lista con email, rol y estado. |
| GET | `/api/usuarioActivo/:email` | administrador | `{"activo":true|false}`. |
| DELETE | `/api/usuario/:email` | admin o uno mismo | Elimina la cuenta (borrado lógico: no puede entrar con contraseña). Si la elimina el administrador, tampoco puede reactivarla con Google ni registrarse de nuevo. Si es la propia, cierra la sesión. |
| POST | `/api/prueba/bloqueo` | público | Bloqueo por intentos fallidos (variante 4). |

### Variante 4: bloqueo por intentos fallidos

`POST /api/prueba/bloqueo` (público, no requiere sesión):

```json
{"fallos": ["2026-03-02T10:00:00Z", "..."], "ahora": "2026-03-02T10:10:00Z"}
```

Devuelve `200 {"bloqueado": true, "hasta": "2026-03-02T10:19:00Z"}` cuando los
**5 fallos más recientes** (la lista puede venir desordenada) ocurren como mucho
en 15 minutos: entonces la cuenta queda bloqueada hasta 15 minutos después del
último fallo. Con menos de 5 fallos, con los 5 repartidos en más de 15 minutos o
cuando el bloqueo ya expiró, responde `{"bloqueado": false, "hasta": null}`.
El instante actual lo aporta la petición (`ahora`), no el reloj del sistema, lo
que hace la regla comprobable; una fecha no válida o un campo ausente o de tipo
incorrecto responde `400 {"error": "..."}`.

La regla vive en la capa lógica como la función pura `evaluarBloqueo(fallos, ahora)`
de `servidor/modelo.js` (no accede a la base de datos); la ruta solo lee la
petición, llama a la lógica y devuelve la respuesta.

## Maze Duel: protocolo y lenguaje de bloques

### Eventos de Socket.IO

La conexión exige sesión: el servidor identifica al jugador por la cookie de la
sesión HTTP, nunca por lo que envía el cliente. Cada evento revalida la cuenta
(una cuenta eliminada pierde el acceso en su siguiente acción).

| Cliente → servidor | Datos | Respuesta |
| --- | --- | --- |
| `crearPartida` | `{ dificultad, semilla? }` (`pequeno`, `mediano`, `grande`) | `partidaCreada` `{ id, partida }` |
| `unirsePartida` | `{ id }` | `partidaActualizada` (si ya estabas dentro, devuelve la partida) |
| `programar` | `{ id, programa }` | `programado` `{ comandos }` o `error` |
| `cancelarPartida` | `{ id }` (solo administrador) | `partidaCancelada` |
| `solicitarLista` | — | `listaPartidas` |

| Servidor → cliente | Cuándo |
| --- | --- |
| `partidaActualizada` | Alguien se une, al reconectar o al unirte a una partida en curso |
| `timerInicio` / `timerTick` | Cuando el primer jugador envía su programa (15 s) |
| `resultado` | Ambos han programado o el tiempo ha terminado (incluye `pasos` para animar la carrera) |
| `listaPartidas`, `partidaCancelada`, `error` | Estado del lobby y avisos |

Si nadie se une a una partida en 30 segundos, un bot con la ruta óptima ocupa la
segunda plaza. Las partidas terminadas se borran a los 5 minutos y las que
esperan rival, a los 10.

### Reglas

- Gana quien llega antes a la salida (menos movimientos). Si llegan a la vez con
  el mismo número de movimientos, empate.
- Si nadie llega, gana quien está más cerca **por caminos** (no en línea recta).
- Cada partida usa un laberinto generado proceduralmente. La semilla es opcional:
  con la misma semilla y dificultad se obtiene siempre el mismo nivel.
- Tamaños: Small (11×11), Medium (15×15) y Large (19×19). Los mapas grandes
  tienen más casillas especiales y un límite mayor de movimientos (60, 112 y 150).
- Máximo 60 bloques y 4 niveles de anidamiento.
- Casillas especiales:
  - `❄` hielo: el robot resbala en la misma dirección hasta la siguiente casilla
    libre o la salida.
  - `✖` trampa: el robot vuelve a su casilla de inicio.
  - `◎` teletransporte: el robot pasa a la casilla emparejada.
  - `↑ ↓ ← →` flechas: puertas de un solo sentido; solo se pueden atravesar
    moviéndose en la dirección de la flecha.

### Programa (árbol JSON)

```json
[
  { "tipo": "repeat", "n": 3, "cuerpo": [ { "tipo": "mv", "dir": "down" } ] },
  { "tipo": "while", "cond": "exit visible", "dir": "right", "negada": true, "cuerpo": [ { "tipo": "mv", "dir": "right" } ] },
  { "tipo": "if", "cond": "wall", "dir": "up", "cuerpo": [ { "tipo": "mv", "dir": "left" } ], "otro": [] }
]
```

Condiciones: `wall` (hay pared en la dirección elegida), `exit visible` (la salida
está en línea recta en esa dirección, sin paredes), y `ice`, `trap`, `teleport` y
`arrow` (la casilla vecina en esa dirección es de ese tipo). La dirección se indica
aparte con `"dir": "left" | "right" | "up" | "down"`.

Cualquier condición se puede negar con `"negada": true`. En el editor, el botón `!`
queda a la izquierda de la condición y el desplegable de dirección al final, así que
se puede componer, por ejemplo, `while` + `!` + `trap` + `left` (mientras no haya
una trampa a la izquierda).

El servidor y el navegador usan el mismo intérprete (`compartido/laberinto.js`),
así que lo que ves en "Test" es lo que se ejecuta.

## Acceso como administrador

El primer administrador se crea automáticamente al arrancar a partir de
`ADMIN_EMAIL` y `ADMIN_PASSWORD`. Para la revisión, las credenciales de prueba se
envían junto con la entrega (no se publican en el repositorio).

## Flujo de trabajo y CI/CD

- **GitHub Flow:** cada cambio se desarrolla en su propia rama y se integra en
  `main` mediante un pull request (aunque lo revise el propio autor).
- **CI** (`.github/workflows/ci.yml`): en cada push y pull request ejecuta
  `npm ci`, `npm test` y la suite end-to-end de Playwright. No se integra un PR
  con el CI en rojo.
- **CD** (`.github/workflows/deploy.yml`): cada push a `main` despliega
  automáticamente en Cloud Run. No se despliega a mano.

### Configuración del despliegue en Cloud Run (una sola vez)

El despliegue lo realiza el workflow `deploy.yml` en cada push a `main`. Solo
necesita que existan estos **secretos** en el repositorio
(Settings → Secrets and variables → Actions → New repository secret):

| Secreto | Contenido |
| --- | --- |
| `GCP_SA_KEY` | Clave JSON de la cuenta de servicio de Google Cloud. |
| `MONGODB_URI` | Cadena de conexión a MongoDB. |
| `SESSION_SECRET` | Secreto para firmar la cookie de sesión. |
| `ADMIN_EMAIL` | Email del administrador inicial. |
| `ADMIN_PASSWORD` | Contraseña del administrador inicial. |
| `GOOGLE_CLIENT_ID` | ID de cliente OAuth de Google (producción). |
| `GOOGLE_CLIENT_SECRET` | Secreto del cliente OAuth de Google (producción). |
| `SMTP_HOST` | Servidor SMTP. |
| `SMTP_USER` | Usuario SMTP. |
| `SMTP_PASS` | Contraseña SMTP. |
| `MAIL_FROM` | Remitente de los correos. |

`BASE_URL` no es un secreto: el propio despliegue la fija con la URL de Cloud Run.

Mientras falte alguno de ellos, el paso de despliegue se **omite** (el workflow
queda en verde) y la aplicación no se publica.

Preparación en Google Cloud (con `gcloud` autenticado y facturación activada):

```bash
PROYECTO=mi-proyecto-gcp
gcloud config set project "$PROYECTO"
gcloud services enable run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com

# Cuenta de servicio que usará GitHub Actions
gcloud iam service-accounts create github-deploy --display-name="GitHub Actions"

# Permisos necesarios para desplegar
for ROL in roles/run.admin roles/artifactregistry.admin roles/cloudbuild.builds.editor roles/iam.serviceAccountUser; do
  gcloud projects add-iam-policy-binding "$PROYECTO" \
    --member="serviceAccount:github-deploy@$PROYECTO.iam.gserviceaccount.com" \
    --role="$ROL"
done

# Clave JSON: su contenido se pega en el secreto GCP_SA_KEY
gcloud iam service-accounts keys create clave.json \
  --iam-account="github-deploy@$PROYECTO.iam.gserviceaccount.com"
```

A partir de ahí, cada push a `main` crea o actualiza el servicio `procesossw`
en la región `europe-west1`, inyecta las variables de entorno desde los secretos
y devuelve la URL pública en el resumen del workflow.

> **URL pública (Hito 1 completo):** la aplicación está desplegada en
> <https://procesossw-tctg2penfa-ew.a.run.app>.

## Estado de los hitos

- **Hito 1 — Esqueleto y backend**
  - [x] Capa lógica de gestión de usuarios (en memoria y en MongoDB) y pruebas unitarias.
  - [x] API REST que expone la lógica.
  - [x] CI (`ci.yml`) y CD (`deploy.yml`) incluidos en el repositorio.
  - [x] Flujo de ramas y pull requests (GitHub Flow) reflejado en el historial.
  - [x] Despliegue activo en Cloud Run (URL pública en la sección de despliegue).
- **Hito 2 — Frontend y sesión**
  - [x] Interfaz y capa de comunicación separadas.
  - [x] Registro e inicio de sesión locales con contraseña hasheada.
  - [x] Cierre de sesión y mantenimiento de la sesión entre recargas.
  - [x] Rutas protegidas que rechazan peticiones sin sesión válida.
- **Hito 3 — Persistencia y roles**
  - [x] CAD contra MongoDB (los datos sobreviven a un reinicio).
  - [x] Secretos en variables de entorno (`.env.example`).
  - [x] Roles usuario/administrador con restricciones aplicadas en el servidor.
  - [x] Registro (log) de la actividad relevante.
- **Hito 4 — Servicios externos y cierre**
  - [x] Inicio de sesión con Google (OAuth 2.0 con Passport.js).
  - [x] Google One Tap con Google Identity Services (ID token verificado en el servidor).
  - [x] Confirmación de cuenta por correo electrónico (enlace con token de un solo uso y caducidad de 24 h).
  - [x] Manejo de errores con mensajes claros al usuario (correo fallido, enlace caducado, cuenta pendiente, etc.).
- **Hito 5 — Juego en tiempo real (sprint 2)**
  - [x] Comunicación por WebSockets (Socket.IO) para partidas en tiempo real.
  - [x] Juego Maze Duel: los jugadores programan movimientos y compiten por resolver un laberinto.
  - [x] El administrador puede ver y cancelar todas las partidas en curso.
  - [x] Pruebas unitarias de la lógica del juego (61 specs: 23 de partidas y 38 del núcleo).
  - [x] Pruebas end-to-end del lobby con Playwright, integradas en el CI.

## Configurar Google y el correo

### Inicio con Google

1. Google Cloud Console → menú ☰ → *Google Auth Platform*.
2. *Branding*: nombre `ProcesosSW` y tu email de contacto. Deja la página principal vacía mientras la app esté en modo *Prueba*.
3. *Público*: tipo **Externo** y añade como *Usuarios de prueba* las cuentas que entrarán (la tuya y la del revisor).
4. *Clientes* → *+ Crear cliente* → tipo **Aplicación web**:
   - Orígenes autorizados de JavaScript: `http://localhost:3000` y `https://procesossw-tctg2penfa-ew.a.run.app`
   - URI de redirección autorizados (exactas): `http://localhost:3000/auth/google/callback` y `https://procesossw-tctg2penfa-ew.a.run.app/auth/google/callback`

### Google One Tap

One Tap usa el mismo cliente OAuth que el botón “Entrar con Google”: no necesita
un secreto ni una URI de redirección nuevos. Únicamente hay que asegurarse de que
los **orígenes autorizados de JavaScript** del cliente incluyan las dos URLs del
apartado anterior (`http://localhost:3000` y la URL pública de Cloud Run); sin
ellos Google no muestra el prompt.

El cliente pide `GET /api/oauth/config`, carga `https://accounts.google.com/gsi/client`
y, cuando el usuario elige una cuenta, envía el ID token a `POST /api/oneTap`. El
servidor verifica el token con `google-auth-library` (audiencia = client ID,
email verificado) y abre la misma sesión que el login local. Si One Tap no está
disponible o el usuario lo cancela, el formulario y el botón de Google siguen
funcionando como alternativa.

### Correo de confirmación

En local, si `SMTP_HOST` está vacío, el enlace de confirmación aparece en la consola del servidor
(`[CORREO SIMULADO] …`). Para enviar correos de verdad con Gmail:

1. Activa la verificación en dos pasos de tu cuenta de Google.
2. Crea una *contraseña de aplicación* (Gestionar tu cuenta → Seguridad → Contraseñas de aplicación).
3. Usa `SMTP_HOST=smtp.gmail.com`, `SMTP_PORT=465`, `SMTP_USER=tu-cuenta@gmail.com`,
   `SMTP_PASS=<contraseña de aplicación>` y `MAIL_FROM=ProcesosSW <tu-cuenta@gmail.com>`.

## Notas de seguridad

- Las contraseñas se almacenan con hash bcrypt (nunca en claro ni cifrado reversible).
- Las restricciones de rol y de sesión se aplican en el servidor, no solo ocultando botones.
- La confirmación de cuenta exige el token enviado al correo; nadie puede activar una cuenta sin acceso a su buzón.
- Los usuarios eliminados se conservan como borrado lógico: no pueden entrar con contraseña. Si se eliminaron a sí mismos, pueden re-registrarse o reactivar su cuenta entrando de nuevo con Google. Si los eliminó el administrador, ninguna de las dos cosas es posible (D-0005).
- El servidor sirve únicamente las carpetas `cliente/` y `compartido/` (solo reglas del juego); nunca expone `servidor/` ni `.env`.
- Cabeceras de seguridad con política de contenido (CSP) y SRI en los scripts de CDN.
- Límite de peticiones en login, registro y eventos de juego; bloqueo de la cuenta tras 5 contraseñas incorrectas.
