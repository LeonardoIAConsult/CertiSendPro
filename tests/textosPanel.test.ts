// El panel tiene que leerse entero en ingles al pulsar EN, incluido lo que ya estaba escrito.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CORREO_INICIAL, dos, verTexto } from "../src/utils/textosPanel";

const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");

test("verTexto sigue al idioma y deja pasar un texto suelto (p. ej. un error del servidor)", () => {
  const t = dos("Hoja", "Sheet");
  assert.equal(verTexto(t, "es"), "Hoja");
  assert.equal(verTexto(t, "en"), "Sheet");
  assert.equal(verTexto("tal cual", "en"), "tal cual");
});

test("el correo de ejemplo conserva {Nombre} en los dos idiomas: es lo que se reemplaza al enviar", () => {
  assert.match(app, /replace\(\/\{Nombre\}\/g/);
  for (const idioma of ["es", "en"] as const) assert.match(CORREO_INICIAL[idioma].cuerpo, /\{Nombre\}/);
});

test("ningun aviso del panel queda escrito en un solo idioma (salvo el Modo Invitado, sin entrada en la UI)", () => {
  const invitado = /Invitado|panel demo|simulad|SIMULACIÓN|Simulación|simulación/;
  // El salto de linea cuenta: el texto puede ir en la linea siguiente a la llamada (asi se escapo el aviso del ZIP).
  const avisos = /(?:addLog\(|triggerBanner\([^,()]*,|set(?:Sheet|Pdf)Error\(|confirm\(|alert\()\s*["`].*/g;
  assert.deepEqual((app.match(avisos) ?? []).filter((l) => !invitado.test(l)), []);
  // El detalle de error de cada tarjeta queda en pantalla: par (`dos`), nunca texto fijo.
  const detalles = app.match(/errorMessage: .*(?:"|`|tx\().*/g) ?? [];
  assert.deepEqual(detalles.filter((l) => !/dos\(/.test(l) && !/un nombre claro con Inteligencia Artificial\."\s*$/.test(l)), []);
});

test("sin cifras fijas de paginas, ni «HOLA» por «HOJA», ni correos de terceros en los textos", () => {
  assert.doesNotMatch(app, /\b127 p[áa]g/);
  assert.doesNotMatch(app, /\[HOLA /);
  assert.deepEqual((app.match(/[\w.]+@[\w-]+(\.\w+)+/g) ?? []).filter((c) => !/@(example\.com|certisend\.pro)$/.test(c)), []);
});
