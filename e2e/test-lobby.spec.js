// Prueba end-to-end del lobby con el administrador sembrado por playwright.config.js.
// No necesita un segundo jugador: crea una partida, vuelve al lobby y la cancela.
const { test, expect } = require("@playwright/test");

test("el administrador crea una partida, vuelve al lobby y la cancela", async ({ page }) => {
    await page.goto("http://localhost:3000");

    await page.fill("#email", "admin@test.com");
    await page.fill("#password", "adminpass1");
    await page.click("#btnLogin");

    await expect(page.locator("#navJuego")).toBeVisible();
    await page.waitForFunction(function(){
        return window.juegoWeb && window.juegoWeb.socket && window.juegoWeb.socket.connected;
    });

    await page.click("#navJuego");
    await expect(page.locator("#btnCrearPartida")).toBeVisible();

    await page.selectOption("#dificultad", "pequeno");
    await page.click("#btnCrearPartida");

    // El editor aparece cuando el servidor confirma la creación de la partida.
    await expect(page.locator("#btnEnviar")).toBeVisible({ timeout: 10000 });
    await expect(page.locator("#paleta")).toContainText("move");

    // Volver al lobby desde la barra de navegación.
    await page.click("#navJuego");
    await expect(page.locator("#btnCrearPartida")).toBeVisible();

    // El administrador ve la partida en la lista y puede cancelarla.
    let cancelar = page.locator(".btn-cancelar").first();
    await expect(cancelar).toBeVisible({ timeout: 10000 });
    await cancelar.click();
    await expect(page.locator(".btn-cancelar")).toHaveCount(0, { timeout: 10000 });
});

test("el editor muestra la vista previa bajo el laberinto y atajos de movimiento", async ({ page }) => {
    await page.goto("http://localhost:3000");

    await page.fill("#email", "admin@test.com");
    await page.fill("#password", "adminpass1");
    await page.click("#btnLogin");

    await expect(page.locator("#navJuego")).toBeVisible();
    await page.waitForFunction(function(){
        return window.juegoWeb && window.juegoWeb.socket && window.juegoWeb.socket.connected;
    });

    await page.click("#navJuego");
    await page.selectOption("#dificultad", "pequeno");
    await page.click("#btnCrearPartida");
    await expect(page.locator("#btnEnviar")).toBeVisible({ timeout: 10000 });

    // La vista previa de la ejecución vive en el panel derecho, bajo el laberinto.
    await expect(page.locator(".maze-panel #previewLaberinto")).toHaveCount(1);
    await expect(page.locator(".editor-grid > section").nth(1).locator("#previewLaberinto")).toHaveCount(0);

    // Los atajos añaden un move con la dirección ya fijada.
    await page.click('.move-quick[data-dir="up"]');
    await page.click('.move-quick[data-dir="left"]');
    let bloques = page.locator("#workspace .block");
    await expect(bloques).toHaveCount(2);
    await expect(bloques.nth(0).locator("select.block-param")).toHaveValue("up");
    await expect(bloques.nth(1).locator("select.block-param")).toHaveValue("left");
    await expect(page.locator("#contadorPrograma")).toHaveText("2 / 60");

    // El bloque de la paleta sigue añadiendo el movimiento por defecto (right).
    await page.click('.block-palette[data-tipo="mv"]');
    await expect(bloques).toHaveCount(3);
    await expect(bloques.nth(2).locator("select.block-param")).toHaveValue("right");

    await page.click("#navJuego");
    await expect(page.locator("#btnCrearPartida")).toBeVisible();
    let cancelar = page.locator(".btn-cancelar").first();
    await expect(cancelar).toBeVisible({ timeout: 10000 });
    await cancelar.click();
    await expect(page.locator(".btn-cancelar")).toHaveCount(0, { timeout: 10000 });
});
