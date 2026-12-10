// Capa lógica de negocio.
// NO sabe si los datos están en memoria o en MongoDB: recibe la CAD por
// inyección de dependencias (patrón que permite cambiar de implementación sin
// tocar la lógica).
const crypto = require("crypto");
const seguridad = require("./seguridad.js");

const ROL_USUARIO = "usuario";
const ROL_ADMIN = "administrador";
const ESTADO_PENDIENTE = "pendiente";
const ESTADO_CONFIRMADO = "confirmado";
// Borrado lógico: la cuenta se conserva y no puede entrar con contraseña. Si la
// eliminó su titular, puede reactivarse al registrarse o entrar con Google; si la
// eliminó el administrador, no (D-0005).
const ESTADO_ELIMINADO = "eliminado";
const ELIMINADO_POR_ADMIN = "administrador";
const ORIGEN_LOCAL = "local";
const HORAS_CADUCIDAD_CONFIRMACION = 24;
const EXPIRA_CONFIRMACION_MS = HORAS_CADUCIDAD_CONFIRMACION * 60 * 60 * 1000;

const RE_EMAIL = /^[^\s@<>"'()\[\],;:\\]+@[^\s@<>"'()\[\],;:\\]+\.[^\s@<>"'()\[\],;:\\]+$/;
const LONGITUD_MINIMA_PASSWORD = 8;
const MAX_FALLOS_GUARDADOS = 20;

// --- Variante 4: bloqueo por intentos fallidos de inicio de sesión ---
const FALLOS_NECESARIOS = 5;
const MINUTOS_BLOQUEO = 15;
const INTERVALO_MAXIMO_MS = MINUTOS_BLOQUEO * 60 * 1000;

// Un email identifica la misma cuenta sin importar las mayúsculas ni los espacios
// de alrededor ("  Ana@Gmail.com " es "ana@gmail.com"). Se normaliza siempre en la
// capa lógica, antes de consultar la CAD, para que no haya cuentas duplicadas ni se
// pueda esquivar el bloqueo por intentos fallidos cambiando las mayúsculas.
// Lo que no es texto se devuelve tal cual y lo rechaza la validación de cada caso.
function normalizarEmail(email){
    return typeof email === "string" ? email.trim().toLowerCase() : email;
}

// Hash de una contraseña aleatoria: se compara cuando el usuario no existe para
// que el tiempo de respuesta no revele si la cuenta existe.
let hashFicticioPromesa = null;
function hashFicticio(){
    if (!hashFicticioPromesa){
        hashFicticioPromesa = seguridad.hashear(crypto.randomBytes(16).toString("hex"));
    }
    return hashFicticioPromesa;
}

// Convierte un instante ISO 8601 en milisegundos. Devuelve null si no es válida:
// así la capa lógica puede rechazar el dato sin depender de la CAD ni del reloj.
function parsearInstante(valor){
    if (typeof valor !== "string" || valor.trim() === ""){
        return null;
    }
    let ms = Date.parse(valor);
    return isNaN(ms) ? null : ms;
}

// Instante en ISO 8601, sin los milisegundos cuando son cero
// ("...T10:19:00Z" y no "...T10:19:00.000Z").
function formatearInstante(ms){
    return new Date(ms).toISOString().replace(/\.000Z$/, "Z");
}

// Regla de negocio (función propia de la capa lógica):
//   * se consideran los 5 fallos más recientes (la lista puede venir desordenada);
//   * con menos de 5 fallos no hay bloqueo;
//   * si entre el primero y el último de esos 5 hay como mucho 15 minutos, la
//     cuenta queda bloqueada hasta 15 minutos después del último fallo;
//   * "ahora" lo aporta quien llama (no se usa el reloj del sistema), y si el
//     bloqueo ya ha expirado se responde como no bloqueado.
// No accede a la base de datos: es una función pura, probable con Jasmine.
function evaluarBloqueo(fallos, ahora){
    if (!Array.isArray(fallos)){
        return { error: "El campo fallos debe ser una lista de instantes ISO 8601", codigo: 400 };
    }
    let instantes = [];
    for (let i = 0; i < fallos.length; i++){
        let ms = parsearInstante(fallos[i]);
        if (ms === null){
            return { error: "Hay una fecha no válida en fallos: se espera un instante ISO 8601", codigo: 400 };
        }
        instantes.push(ms);
    }
    let cuando = parsearInstante(ahora);
    if (cuando === null){
        return { error: "El campo ahora debe ser un instante ISO 8601 válido", codigo: 400 };
    }

    if (instantes.length < FALLOS_NECESARIOS){
        return { bloqueado: false, hasta: null };
    }

    instantes.sort(function(a, b){ return a - b; });
    let cinco = instantes.slice(-FALLOS_NECESARIOS);
    let primero = cinco[0];
    let ultimo = cinco[cinco.length - 1];
    if (ultimo - primero > INTERVALO_MAXIMO_MS){
        return { bloqueado: false, hasta: null };
    }

    let hasta = ultimo + INTERVALO_MAXIMO_MS;
    if (cuando >= hasta){
        return { bloqueado: false, hasta: null };
    }
    return { bloqueado: true, hasta: formatearInstante(hasta) };
}

function Modelo(cad, log, correo){
    this.cad = cad;
    this.log = log || { registrar: async function(){} };
    // La capa lógica solo conoce la interfaz de envío (enviarConfirmacion).
    this.correo = correo || { enviarConfirmacion: async function(){} };

    // Variante 4: se expone sobre el modelo para que la capa API la llame
    // (ruta de prueba), y el propio login la aplica a las cuentas reales.
    this.evaluarBloqueo = evaluarBloqueo;

    // Datos vigentes de un usuario para revalidar una sesión: null si la cuenta
    // ya no existe, está eliminada o no está confirmada.
    this.usuarioVigente = async function(email){
        email = normalizarEmail(email);
        let usuario = await this.cad.obtenerUsuario(email);
        if (!usuario || usuario.estado !== ESTADO_CONFIRMADO){
            return null;
        }
        return { email: usuario.email, rol: usuario.rol };
    };

    // Registro local: crea la cuenta en estado "pendiente" hasta que se confirme.
    // Respuesta neutra: si el email ya tiene cuenta confirmada no se revela y no se
    // envía correo. Una cuenta pendiente se reemplaza (así se recupera un enlace caducado).
    this.registrarUsuario = async function(email, password){
        email = normalizarEmail(email);
        if (!email || !password){
            return { error: "El email y la contraseña son obligatorios", codigo: 400 };
        }
        if (!RE_EMAIL.test(email)){
            return { error: "El email no tiene un formato válido", codigo: 400 };
        }
        if (password.length < LONGITUD_MINIMA_PASSWORD){
            return { error: "La contraseña debe tener al menos " + LONGITUD_MINIMA_PASSWORD + " caracteres", codigo: 400 };
        }
        let existente = await this.cad.obtenerUsuario(email);
        if (existente && existente.estado === ESTADO_CONFIRMADO){
            await this.log.registrar("registro_duplicado", { email: email });
            return { email: email, estado: ESTADO_PENDIENTE };
        }
        if (existente && existente.estado === ESTADO_ELIMINADO){
            if (existente.eliminadoPor === ELIMINADO_POR_ADMIN){
                await this.log.registrar("registro_bloqueado", { email: email });
                return { email: email, estado: ESTADO_PENDIENTE };
            }
            await this.cad.eliminarUsuario(email);
            existente = null;
        }
        let hash = await seguridad.hashear(password);
        let token = crypto.randomBytes(32).toString("hex");
        let datos = {
            password: hash,
            rol: ROL_USUARIO,
            estado: ESTADO_PENDIENTE,
            origen: ORIGEN_LOCAL,
            tokenConfirmacion: token,
            expiraConfirmacion: Date.now() + EXPIRA_CONFIRMACION_MS,
            fallos: []
        };
        if (existente){
            await this.cad.actualizarUsuario(email, datos);
        } else {
            await this.cad.agregarUsuario(Object.assign({ email: email }, datos));
        }
        try{
            await this.correo.enviarConfirmacion(email, token);
        }
        catch(e){
            if (!existente){
                await this.cad.eliminarUsuario(email);
            }
            await this.log.registrar("correo_fallido", { email: email, error: e.message });
            return { error: "No se pudo enviar el correo de confirmación. Inténtalo de nuevo más tarde.", codigo: 503 };
        }
        await this.log.registrar("registro", { email: email, reenvio: !!existente });
        return { email: email, estado: ESTADO_PENDIENTE };
    };

    // Crea el administrador inicial si no existe (semilla desde variables de entorno).
    this.crearAdmin = async function(email, password){
        email = normalizarEmail(email);
        if (!email || !password){
            return { error: "Faltan ADMIN_EMAIL o ADMIN_PASSWORD", codigo: 400 };
        }
        let existente = await this.cad.obtenerUsuario(email);
        if (existente){
            return { email: email, existente: true };
        }
        let hash = await seguridad.hashear(password);
        await this.cad.agregarUsuario({
            email: email,
            password: hash,
            rol: ROL_ADMIN,
            estado: ESTADO_CONFIRMADO,
            fallos: []
        });
        await this.log.registrar("alta_admin", { email: email });
        return { email: email, creado: true };
    };

    // Confirmación de cuenta: el enlace del correo lleva un token de un solo uso
    // que caduca a las 24 horas.
    this.confirmarCuenta = async function(token){
        if (typeof token !== "string" || token === ""){
            return { error: "El enlace de confirmación no es válido", codigo: 400 };
        }
        let usuario = await this.cad.obtenerUsuarioPorToken(token);
        if (!usuario){
            return { error: "El enlace de confirmación no es válido o ya se ha usado", codigo: 404 };
        }
        if (Date.now() > usuario.expiraConfirmacion){
            return { error: "El enlace de confirmación ha caducado. Regístrate de nuevo.", codigo: 410 };
        }
        await this.cad.actualizarUsuario(usuario.email, {
            estado: ESTADO_CONFIRMADO,
            tokenConfirmacion: null,
            expiraConfirmacion: null
        });
        await this.log.registrar("confirmacion_cuenta", { email: usuario.email });
        return { email: usuario.email, estado: ESTADO_CONFIRMADO };
    };

    // Inicio de sesión local (email + contraseña) con bloqueo por intentos fallidos.
    this.autenticar = async function(email, password){
        email = normalizarEmail(email);
        let usuario = await this.cad.obtenerUsuario(email);
        let existe = !!usuario && usuario.estado !== ESTADO_ELIMINADO && !!usuario.password;
        let fallos = existe ? (usuario.fallos || []) : [];
        let ahora = new Date().toISOString();

        if (existe){
            let bloqueo = evaluarBloqueo(fallos, ahora);
            if (bloqueo.bloqueado){
                await this.log.registrar("login_bloqueado", { email: email, hasta: bloqueo.hasta });
                return { error: "Cuenta bloqueada por demasiados intentos. Inténtalo más tarde.", codigo: 429 };
            }
        }

        let correcta = await seguridad.verificar(String(password || ""), existe ? usuario.password : await hashFicticio());
        if (!existe || !correcta){
            if (existe){
                await this.cad.actualizarUsuario(email, { fallos: fallos.concat(ahora).slice(-MAX_FALLOS_GUARDADOS) });
            }
            await this.log.registrar("login_fallido", { email: email, motivo: existe ? "password" : "no_existe" });
            return { error: "Credenciales incorrectas", codigo: 401 };
        }
        if (usuario.estado !== ESTADO_CONFIRMADO){
            await this.log.registrar("login_fallido", { email: email, motivo: "pendiente" });
            return { error: "La cuenta todavía no está confirmada", codigo: 403 };
        }
        if (fallos.length > 0){
            await this.cad.actualizarUsuario(email, { fallos: [] });
        }
        await this.log.registrar("login", { email: email });
        return { email: usuario.email, rol: usuario.rol };
    };

    // Inicio de sesión con un proveedor OAuth (Google). El email del proveedor ya está verificado, así que
    // la cuenta queda confirmada. Una cuenta eliminada por su titular se reactiva al entrar de nuevo;
    // una eliminada por el administrador no (D-0005).
    this.iniciarConOAuth = async function(email, proveedor){
        email = normalizarEmail(email);
        if (!email || !RE_EMAIL.test(email)){
            return { error: "El proveedor no ha devuelto un email válido", codigo: 400 };
        }
        let usuario = await this.cad.obtenerUsuario(email);
        if (usuario && usuario.estado === ESTADO_ELIMINADO){
            if (usuario.eliminadoPor === ELIMINADO_POR_ADMIN){
                await this.log.registrar("acceso_bloqueado", { email: email, origen: proveedor });
                return { error: "Esta cuenta ha sido eliminada por el administrador", codigo: 403 };
            }
            // Reactivar la cuenta eliminada por su titular al entrar con OAuth.
            await this.cad.actualizarUsuario(email, {
                estado: ESTADO_CONFIRMADO,
                origen: proveedor,
                password: null,
                fallos: [],
                tokenConfirmacion: null,
                expiraConfirmacion: null,
                eliminadoPor: null
            });
            usuario = await this.cad.obtenerUsuario(email);
            await this.log.registrar("reactivacion", { email: email, origen: proveedor });
        }
        if (!usuario){
            await this.cad.agregarUsuario({
                email: email,
                password: null,
                rol: ROL_USUARIO,
                estado: ESTADO_CONFIRMADO,
                origen: proveedor,
                fallos: [],
                tokenConfirmacion: null,
                expiraConfirmacion: null
            });
        }
        else if (usuario.estado !== ESTADO_CONFIRMADO){
            // Google demuestra que el email es de esta persona: se quita la contraseña
            // local que pudo dejar alguien que se registró con ese email sin confirmarlo.
            await this.cad.actualizarUsuario(email, {
                estado: ESTADO_CONFIRMADO,
                password: null,
                tokenConfirmacion: null,
                expiraConfirmacion: null
            });
        }
        usuario = await this.cad.obtenerUsuario(email);
        await this.log.registrar("login", { email: email, origen: proveedor });
        return { email: usuario.email, rol: usuario.rol };
    };

    // Listado de usuarios: solo el administrador.
    this.listarUsuarios = async function(solicitante){
        if (!solicitante || solicitante.rol !== ROL_ADMIN){
            await this.log.registrar("acceso_denegado", { operacion: "listarUsuarios" });
            return { error: "Se requiere rol de administrador", codigo: 403 };
        }
        let usuarios = await this.cad.obtenerUsuarios();
        let lista = usuarios
            .filter(function(u){ return u.estado !== ESTADO_ELIMINADO; })
            .map(function(u){
            return { email: u.email, rol: u.rol, estado: u.estado };
        });
        return { usuarios: lista };
    };

    // Comprobar si un usuario está activo: solo el administrador.
    // Activo = cuenta confirmada (en este proyecto no significa "conectado ahora").
    this.usuarioActivo = async function(solicitante, email){
        if (!solicitante || solicitante.rol !== ROL_ADMIN){
            await this.log.registrar("acceso_denegado", { operacion: "usuarioActivo" });
            return { error: "Se requiere rol de administrador", codigo: 403 };
        }
        let usuario = await this.cad.obtenerUsuario(normalizarEmail(email));
        return { activo: !!usuario && usuario.estado === ESTADO_CONFIRMADO };
    };

    // Eliminar usuario: el administrador a cualquiera; un usuario, solo a sí mismo.
    this.eliminarUsuario = async function(solicitante, email){
        if (!solicitante){
            return { error: "Se requiere iniciar sesión", codigo: 401 };
        }
        email = normalizarEmail(email);
        let esAdmin = solicitante.rol === ROL_ADMIN;
        let esUnoMismo = normalizarEmail(solicitante.email) === email;
        if (!esAdmin && !esUnoMismo){
            await this.log.registrar("acceso_denegado", { operacion: "eliminarUsuario", email: email });
            return { error: "Solo puedes eliminar tu propia cuenta", codigo: 403 };
        }
        let usuario = await this.cad.obtenerUsuario(email);
        if (!usuario || usuario.estado === ESTADO_ELIMINADO){
            return { error: "No existe ninguna cuenta con ese email", codigo: 404 };
        }
        let eliminadoPor = esAdmin && !esUnoMismo ? ELIMINADO_POR_ADMIN : ROL_USUARIO;
        await this.cad.actualizarUsuario(email, { estado: ESTADO_ELIMINADO, eliminadoPor: eliminadoPor, password: null, fallos: [], tokenConfirmacion: null, expiraConfirmacion: null });
        await this.log.registrar("eliminar_usuario", { email: email, por: solicitante.email });
        return { email: email };
    };
}

module.exports = {
    Modelo,
    evaluarBloqueo,
    normalizarEmail,
    ROL_USUARIO,
    ROL_ADMIN,
    ESTADO_PENDIENTE,
    ESTADO_CONFIRMADO,
    ESTADO_ELIMINADO
};
