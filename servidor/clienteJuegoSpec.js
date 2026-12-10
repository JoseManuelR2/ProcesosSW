const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const L = require("../compartido/laberinto.js");

const USUARIO = { email: "ana@test.com", rol: "usuario" };

function cargarJuegoWeb(){
    const ruta = path.join(__dirname, "..", "cliente", "juego.js");
    const contexto = vm.createContext({ window: {} });
    contexto.window.Laberinto = L;
    vm.runInContext(fs.readFileSync(ruta, "utf8"), contexto, { filename: ruta });
    return vm.runInContext("JuegoWeb", contexto);
}

function partida(id, estado, resultado){
    return {
        id: id,
        estado: estado,
        nivel: L.generarNivel({ dificultad: "pequeno", semilla: 1234 }),
        jugadores: [USUARIO.email],
        resultado: resultado
    };
}

describe("JuegoWeb.recibirPartida (editor y partida recibida)", function(){
    let JuegoWeb;
    let juego;

    beforeAll(function(){
        JuegoWeb = cargarJuegoWeb();
    });

    beforeEach(function(){
        juego = Object.create(JuegoWeb.prototype);
        juego.usuario = USUARIO;
        juego.vista = "editor";
        juego.partidaActual = null;
        juego.workspace = { id: "raiz", tipo: "raiz", children: [] };
        juego.abrirEditor = jasmine.createSpy("abrirEditor");
        juego.actualizarEstadoEditor = jasmine.createSpy("actualizarEstadoEditor");
        juego.mostrarResultado = jasmine.createSpy("mostrarResultado");
    });

    it("abre el editor de B programando cuando el editor mostraba A", function(){
        const a = partida("A", "programando");
        const b = partida("B", "programando");
        juego.partidaActual = a;

        juego.recibirPartida(b);

        expect(juego.abrirEditor).toHaveBeenCalledOnceWith(b);
        expect(juego.actualizarEstadoEditor).not.toHaveBeenCalled();
        expect(juego.partidaActual).toBe(b);
    });

    it("abre el editor de B esperando cuando el editor mostraba A", function(){
        const a = partida("A", "programando");
        const b = partida("B", "esperando");
        juego.partidaActual = a;

        juego.recibirPartida(b);

        expect(juego.abrirEditor).toHaveBeenCalledOnceWith(b);
        expect(juego.actualizarEstadoEditor).not.toHaveBeenCalled();
        expect(juego.partidaActual).toBe(b);
    });

    it("mantiene el workspace y refresca cuando llega una actualización de la misma partida", function(){
        const a = partida("A", "programando");
        const aNueva = partida("A", "programando");
        const bloques = [{ id: "b1", tipo: "mv", children: [] }];
        juego.partidaActual = a;
        juego.workspace.children = bloques;

        juego.recibirPartida(aNueva);

        expect(juego.abrirEditor).not.toHaveBeenCalled();
        expect(juego.actualizarEstadoEditor).toHaveBeenCalledTimes(1);
        expect(juego.partidaActual).toBe(aNueva);
        expect(juego.workspace.children).toBe(bloques);
    });

    it("abre el editor desde el lobby sin partida actual", function(){
        const b = partida("B", "programando");
        juego.vista = "lobby";
        juego.partidaActual = null;

        expect(function(){ juego.recibirPartida(b); }).not.toThrow();
        expect(juego.abrirEditor).toHaveBeenCalledOnceWith(b);
        expect(juego.actualizarEstadoEditor).not.toHaveBeenCalled();
        expect(juego.partidaActual).toBe(b);
    });

    it("abre el editor si vista es editor pero no hay partida actual", function(){
        const b = partida("B", "esperando");
        juego.vista = "editor";
        juego.partidaActual = null;

        expect(function(){ juego.recibirPartida(b); }).not.toThrow();
        expect(juego.abrirEditor).toHaveBeenCalledOnceWith(b);
        expect(juego.actualizarEstadoEditor).not.toHaveBeenCalled();
        expect(juego.partidaActual).toBe(b);
    });

    it("sin usuario no muta el estado ni llama a las vistas", function(){
        const a = partida("A", "programando");
        const b = partida("B", "programando");
        juego.usuario = null;
        juego.partidaActual = a;

        juego.recibirPartida(b);

        expect(juego.partidaActual).toBe(a);
        expect(juego.abrirEditor).not.toHaveBeenCalled();
        expect(juego.actualizarEstadoEditor).not.toHaveBeenCalled();
        expect(juego.mostrarResultado).not.toHaveBeenCalled();
    });

    it("muestra el resultado de una partida terminada y no abre el editor", function(){
        const resultado = { ganador: USUARIO.email, jugadores: [USUARIO.email], nivel: {}, pasos: [] };
        const b = partida("B", "terminada", resultado);

        juego.recibirPartida(b);

        expect(juego.mostrarResultado).toHaveBeenCalledOnceWith(resultado);
        expect(juego.abrirEditor).not.toHaveBeenCalled();
        expect(juego.actualizarEstadoEditor).not.toHaveBeenCalled();
    });
});

describe("JuegoWeb (vista previa del programa)", function(){
    let JuegoWeb;
    let juego;
    let vistaPrevia;

    beforeAll(function(){
        const ruta = path.join(__dirname, "..", "cliente", "juego.js");
        const contexto = vm.createContext({
            window: {},
            clearInterval: function(id){ contexto.limpiados.push(id); },
            $: function(){
                return {
                    empty: function(){ vistaPrevia.vaciada++; return this; },
                    html: function(){ return this; },
                    attr: function(){ return this; },
                    text: function(){ return this; },
                    removeClass: function(){ return this; }
                };
            }
        });
        contexto.limpiados = [];
        contexto.window.Laberinto = L;
        vm.runInContext(fs.readFileSync(ruta, "utf8"), contexto, { filename: ruta });
        JuegoWeb = vm.runInContext("JuegoWeb", contexto);
        JuegoWeb.contexto = contexto;
    });

    beforeEach(function(){
        vistaPrevia = { vaciada: 0 };
        JuegoWeb.contexto.limpiados.length = 0;
        juego = Object.create(JuegoWeb.prototype);
        juego.workspace = { id: "raiz", tipo: "raiz", children: [] };
        juego.renderLista = function(){ return ""; };
        juego.actualizarContadores = function(){};
    });

    it("cambiar el programa vacía la vista previa y detiene la animación en curso", function(){
        juego.animacion = 77;
        juego.renderWorkspace();
        expect(vistaPrevia.vaciada).toBe(1);
        expect(juego.animacion).toBeNull();
        expect(JuegoWeb.contexto.limpiados).toEqual([77]);
    });

    it("invalidarVistaPrevia vacía la vista y no detiene nada si no hay animación", function(){
        juego.animacion = null;
        juego.invalidarVistaPrevia();
        expect(vistaPrevia.vaciada).toBe(1);
        expect(JuegoWeb.contexto.limpiados).toEqual([]);
    });
});
