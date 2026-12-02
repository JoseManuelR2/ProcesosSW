// Los emails no distinguen mayúsculas ni espacios de alrededor: todas las
// operaciones con "Ana@Test.com" o " ana@test.com " son sobre la misma cuenta.
// Las pruebas de la capa lógica usan la CAD en memoria; las de la API levantan un
// servidor real en un puerto libre, como en oneTapSpec.js.
const { Modelo, normalizarEmail } = require("./modelo.js");
const { CadMemoria } = require("./cadMemoria.js");
const { crearServidor } = require("../index.js");

const ADMIN = { email: "admin@test.com", rol: "administrador" };

function crearModelo(){
    return new Modelo(new CadMemoria());
}

async function tokenDe(modelo, email){
    return (await modelo.cad.obtenerUsuario(email)).tokenConfirmacion;
}

// Registra y confirma una cuenta local.
async function cuentaConfirmada(modelo, email, password){
    await modelo.registrarUsuario(email, password);
    await modelo.confirmarCuenta(await tokenDe(modelo, normalizarEmail(email)));
}

describe("Email sin distinguir mayúsculas (capa lógica)", function(){
    let modelo;

    beforeEach(function(){
        modelo = crearModelo();
    });

    it("normalizarEmail quita los espacios y pasa a minúsculas", function(){
        expect(normalizarEmail("  Ana@Test.COM ")).toBe("ana@test.com");
        expect(normalizarEmail("ana@test.com")).toBe("ana@test.com");
    });

    it("normalizarEmail deja igual lo que no es texto para que lo rechace la validación", function(){
        expect(normalizarEmail(undefined)).toBeUndefined();
        expect(normalizarEmail(null)).toBeNull();
        expect(normalizarEmail(42)).toBe(42);
    });

    it("el registro guarda el email en minúsculas y sin espacios", async function(){
        let res = await modelo.registrarUsuario("  Ana@Test.com ", "contrasena1");
        expect(res.error).toBeUndefined();
        expect(res.email).toBe("ana@test.com");
        expect(Object.keys(modelo.cad.usuarios)).toEqual(["ana@test.com"]);
    });

    it("no se crea una segunda cuenta cambiando las mayúsculas", async function(){
        await cuentaConfirmada(modelo, "Ana@Test.com", "contrasena1");
        let res = await modelo.registrarUsuario("ana@test.com", "otra12345");
        expect(res.error).toBeUndefined();
        expect((await modelo.cad.obtenerUsuarios()).length).toBe(1);
        // La contraseña original sigue siendo la buena.
        expect((await modelo.autenticar("ana@test.com", "contrasena1")).error).toBeUndefined();
        expect((await modelo.autenticar("ana@test.com", "otra12345")).codigo).toBe(401);
    });

    it("un email solo de espacios sigue siendo obligatorio (caso de error)", async function(){
        let res = await modelo.registrarUsuario("   ", "contrasena1");
        expect(res.codigo).toBe(400);
    });

    it("se inicia sesión escribiendo el email con otras mayúsculas", async function(){
        await cuentaConfirmada(modelo, "Ana@Test.com", "contrasena1");
        let res = await modelo.autenticar(" ANA@test.COM", "contrasena1");
        expect(res.error).toBeUndefined();
        expect(res.email).toBe("ana@test.com");
    });

    it("el bloqueo no se esquiva alternando mayúsculas en el email", async function(){
        await cuentaConfirmada(modelo, "ana@test.com", "contrasena1");
        let variantes = ["ana@test.com", "ANA@test.com", "Ana@Test.com", "aNa@TEST.com", " ana@test.com "];
        for (let variante of variantes){
            expect((await modelo.autenticar(variante, "incorrecta")).codigo).toBe(401);
        }
        expect((await modelo.cad.obtenerUsuario("ana@test.com")).fallos.length).toBe(5);
        expect((await modelo.autenticar("ANA@TEST.COM", "contrasena1")).codigo).toBe(429);
    });

    it("Google entra en la cuenta local aunque se registrara con mayúsculas", async function(){
        await cuentaConfirmada(modelo, "Ana@Gmail.com", "contrasena1");
        await modelo.cad.actualizarUsuario("ana@gmail.com", { rol: "administrador" });
        let res = await modelo.iniciarConOAuth("ana@gmail.com", "google");
        expect(res.email).toBe("ana@gmail.com");
        expect(res.rol).toBe("administrador");
        expect((await modelo.cad.obtenerUsuarios()).length).toBe(1);
    });

    it("un email de Google con mayúsculas tampoco duplica la cuenta", async function(){
        await modelo.iniciarConOAuth("Luis@Gmail.com", "google");
        await modelo.iniciarConOAuth("luis@gmail.com", "google");
        let usuarios = await modelo.cad.obtenerUsuarios();
        expect(usuarios.map(function(u){ return u.email; })).toEqual(["luis@gmail.com"]);
    });

    it("usuarioVigente reconoce la cuenta con cualquier combinación de mayúsculas", async function(){
        await cuentaConfirmada(modelo, "ana@test.com", "contrasena1");
        expect(await modelo.usuarioVigente("ANA@TEST.COM")).toEqual({ email: "ana@test.com", rol: "usuario" });
    });

    it("el administrador consulta y elimina sin depender de las mayúsculas", async function(){
        await cuentaConfirmada(modelo, "ana@test.com", "contrasena1");
        expect(await modelo.usuarioActivo(ADMIN, "Ana@Test.com")).toEqual({ activo: true });
        let res = await modelo.eliminarUsuario(ADMIN, " ANA@test.com");
        expect(res).toEqual({ email: "ana@test.com" });
        expect((await modelo.cad.obtenerUsuario("ana@test.com")).estado).toBe("eliminado");
    });

    it("un usuario puede borrarse escribiendo su email con otras mayúsculas", async function(){
        await cuentaConfirmada(modelo, "ana@test.com", "contrasena1");
        let res = await modelo.eliminarUsuario({ email: "ana@test.com", rol: "usuario" }, "Ana@Test.com");
        expect(res.error).toBeUndefined();
        expect(res.email).toBe("ana@test.com");
    });

    it("un usuario sigue sin poder borrar a otro aunque cambie las mayúsculas (caso de error)", async function(){
        await cuentaConfirmada(modelo, "ana@test.com", "contrasena1");
        await cuentaConfirmada(modelo, "luis@test.com", "contrasena1");
        let res = await modelo.eliminarUsuario({ email: "luis@test.com", rol: "usuario" }, "ANA@test.com");
        expect(res.codigo).toBe(403);
        expect((await modelo.cad.obtenerUsuario("ana@test.com")).estado).toBe("confirmado");
    });

    it("el administrador inicial se guarda normalizado", async function(){
        await modelo.crearAdmin(" Admin@Test.com ", "contrasena1");
        expect((await modelo.cad.obtenerUsuario("admin@test.com")).rol).toBe("administrador");
        expect((await modelo.crearAdmin("ADMIN@test.com", "otra12345")).existente).toBeTrue();
    });
});

describe("Email sin distinguir mayúsculas (API)", function(){
    let servidor, url, tokens;

    beforeAll(async function(){
        tokens = {};
        servidor = await crearServidor({
            cad: new CadMemoria(),
            correo: {
                enviarConfirmacion: async function(email, token){ tokens[email] = token; }
            }
        });
        await new Promise(function(resolver){ servidor.server.listen(0, resolver); });
        url = "http://localhost:" + servidor.server.address().port;
    });

    afterAll(async function(){
        await servidor.cerrar();
    });

    function enviarJson(metodo, ruta, cuerpo, cookie){
        let cabeceras = { "Content-Type": "application/json" };
        if (cookie){ cabeceras.cookie = cookie; }
        return fetch(url + ruta, {
            method: metodo,
            headers: cabeceras,
            body: cuerpo ? JSON.stringify(cuerpo) : undefined
        });
    }

    it("registro con mayúsculas, login en minúsculas y baja propia con otras mayúsculas cierra la sesión", async function(){
        let registro = await enviarJson("POST", "/api/registro", { email: "Marta@Test.com", password: "contrasena1" });
        expect(registro.status).toBe(200);
        expect((await registro.json()).email).toBe("marta@test.com");

        let confirmacion = await fetch(url + "/api/confirmarCuenta?token=" + tokens["marta@test.com"], { redirect: "manual" });
        expect(confirmacion.headers.get("location")).toBe("/?confirmacion=ok");

        let login = await enviarJson("POST", "/api/login", { email: "marta@test.com", password: "contrasena1" });
        expect(login.status).toBe(200);
        expect((await login.json()).email).toBe("marta@test.com");
        let cookie = login.headers.get("set-cookie").split(";")[0];

        let baja = await enviarJson("DELETE", "/api/usuario/" + encodeURIComponent("MARTA@test.com"), null, cookie);
        expect(baja.status).toBe(200);

        let sesion = await fetch(url + "/api/sesion", { headers: { cookie: cookie } });
        expect(sesion.status).toBe(401);
    });
});
