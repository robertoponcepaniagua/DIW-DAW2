// comprobar.mjs — El comprobador del repaso del Parcial 2 (opcional, no cuenta para nota). Se lanza con:
//     docker compose run --rm web npm run comprobar        (todos los bloques)
//     docker compose run --rm web npm run comprobar 3      (solo el bloque 3)
// Compila tu SCSS y tu Tailwind y lee tus dos páginas como un navegador sin ventana (happy-dom).
// Te dice qué está bien y qué falta, NO la solución. Lo que marca ➕ es opcional.
//
//   node comprobador/comprobar.mjs [N]       → resumen con colores
//   node comprobador/comprobar.mjs --json    → resultado en JSON
import { execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const RAIZ = process.env.RAIZ_KIT ?? join(dirname(fileURLToPath(import.meta.url)), "..");
const JSON_OUT = process.argv.includes("--json");
const SOLO = process.argv.slice(2).find((a) => /^[0-5G]$/i.test(a))?.toUpperCase();
const color = process.stdout.isTTY && !JSON_OUT;
const c = (n, t) => (color ? `\x1b[${n}m${t}\x1b[0m` : t);
const leer = (f) => (existsSync(join(RAIZ, f)) ? readFileSync(join(RAIZ, f), "utf8") : "");
const sinComentarios = (t) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*$/gm, "");

// ───────────── un parser de CSS mínimo (para el CSS «expanded» que genera Sass) ─────────────
function parsear(css) {
  css = css.replace(/\/\*[\s\S]*?\*\//g, "");
  let i = 0;
  const decl = (t) => {
    const k = t.indexOf(":");
    return { tipo: "decl", prop: t.slice(0, k).trim().toLowerCase(), valor: t.slice(k + 1).trim() };
  };
  function bloque() {
    const nodos = [];
    let buf = "";
    while (i < css.length) {
      const ch = css[i++];
      if (ch === "{") {
        const cabeza = buf.trim();
        buf = "";
        if (cabeza.startsWith("@")) {
          const [, nombre, params] = cabeza.match(/^@([\w-]+)\s*(.*)$/s);
          nodos.push({ tipo: "at", nombre, params: params.trim(), hijos: bloque() });
        } else {
          const hijos = bloque();
          nodos.push({
            tipo: "regla",
            selectores: cabeza.split(",").map((s) => s.trim().replace(/\s+/g, " ")),
            decls: hijos.filter((h) => h.tipo === "decl"),
          });
        }
      } else if (ch === "}") {
        if (buf.trim()) nodos.push(decl(buf));
        return nodos;
      } else if (ch === ";") {
        if (buf.trim()) nodos.push(decl(buf));
        buf = "";
      } else buf += ch;
    }
    return nodos;
  }
  return bloque();
}
function aplanar(nodos, ctx = [], salida = []) {
  for (const n of nodos) {
    if (n.tipo === "at") aplanar(n.hijos, [...ctx, n], salida);
    else if (n.tipo === "regla") salida.push({ ...n, ctx });
  }
  return salida;
}

// ───────────── compilar el SCSS (todo, y _oferta.scss por separado) ─────────────
let errorCompilar = null;
let reglas = [];
let css = "";
let reglasOferta = [];
let reglasCartel = [];
try {
  const sass = await import("sass");
  css = sass.compile(join(RAIZ, "scss/main.scss"), { style: "expanded" }).css;
  reglas = aplanar(parsear(css));
  reglasOferta = aplanar(parsear(sass.compile(join(RAIZ, "scss/components/_oferta.scss"), {
    style: "expanded", loadPaths: [join(RAIZ, "scss")],
  }).css));
  reglasCartel = aplanar(parsear(sass.compile(join(RAIZ, "scss/components/_cartel.scss"), {
    style: "expanded", loadPaths: [join(RAIZ, "scss")],
  }).css));
} catch (e) {
  errorCompilar = (e.message ?? String(e)).split("\n").slice(0, 6).join("\n");
}
const fuente = (f) => sinComentarios(leer(`scss/components/${f}`));

const enPx = (a) => {
  const m = a.params.match(/min-width:\s*([\d.]+)(px|rem|em)/);
  return m ? Number(m[1]) * (m[2] === "px" ? 1 : 16) : null;
};
const esMedia = (r) => r.ctx.some((a) => a.nombre === "media");
const sinMedia = (r) => !esMedia(r);
const desde = (px) => (r) => r.ctx.some((a) => a.nombre === "media" && enPx(a) === px);
/** Valor de `prop` en las reglas cuyo selector es exactamente `sel` */
function valor(sel, prop, filtro = sinMedia, lista = reglas) {
  let v = null;
  for (const r of lista) {
    if (!r.selectores.includes(sel) || !filtro(r)) continue;
    for (const d of r.decls) if (d.prop === prop) v = d.valor;
  }
  return v;
}
const areas = (v) => (v ? [...v.matchAll(/"([^"]*)"/g)].map((m) => m[1].trim().split(/\s+/)) : null);
const BP_MD = 768;
const BP_LG = 1200;

// ───────────── HTML (happy-dom: un navegador sin ventana) ─────────────
let Window = null;
try {
  ({ Window } = await import("happy-dom"));
} catch {
  /* sin node_modules: lo avisa la primera prueba */
}
const doms = {};
function dom(pagina) {
  if (!doms[pagina]) doms[pagina] = new new Window().DOMParser().parseFromString(leer(pagina), "text/html");
  return doms[pagina];
}
const $ = (pagina, sel) => dom(pagina).querySelector(sel);
const $$ = (pagina, sel) => [...dom(pagina).querySelectorAll(sel)];
const clases = (el) => [...(el?.classList ?? [])];

// ───────────── Tailwind ─────────────
let twCache = null;
function tailwind() {
  if (twCache) return twCache;
  const bin = join(RAIZ, "node_modules/.bin/tailwindcss");
  if (!existsSync(bin)) return (twCache = { error: "Falta node_modules: docker compose run --rm web npm install" });
  const tmp = mkdtempSync(join(tmpdir(), "tw-"));
  try {
    execFileSync(bin, ["-i", "src/tailwind.css", "-o", join(tmp, "out.css")], { cwd: RAIZ, stdio: "pipe" });
    twCache = { css: readFileSync(join(tmp, "out.css"), "utf8") };
  } catch (e) {
    twCache = { error: String(e.stderr ?? e.message).split("\n").slice(0, 4).join("\n") };
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  return twCache;
}
const theme = () => {
  const m = sinComentarios(leer("src/tailwind.css")).match(/@theme\s*\{([^}]*)\}/);
  return m ? Object.fromEntries([...m[1].matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)].map((x) => [x[1], x[2].trim()])) : {};
};
const clasesTw = () => $$("visitanos.html", "[class]").flatMap(clases);
const sinVariante = (k) => k.split(":").pop();
const coloresTema = () => Object.keys(theme()).filter((k) => k.startsWith("--color-")).map((k) => k.slice(8));
const usaColor = (el, pref) => clases(el).map(sinVariante).some((k) => coloresTema().some((col) => k === `${pref}-${col}`));

// ───────────── imágenes ─────────────
const existe = (url) => existsSync(join(RAIZ, "public", url.replace(/^\//, "")));
const candidatos = (srcset) => (srcset ?? "").split(",").map((t) => t.trim().split(/\s+/)).filter((p) => p[0]);
const portada = () => $("index.html", "main picture");
const ALT_MALO = /^(imagen|foto|fotograf[ií]a|image|img)\b/i;

// Cada prueba: [bloque, texto, función, opcional]. La función devuelve true (bien) o un texto con lo que falla.
const PRUEBAS = [
  // 0 · lo que ya está hecho: si sale en rojo, has roto algo
  ["0", "👀 El SCSS compila sin errores", () => (errorCompilar ? `Sass dice:\n${errorCompilar}` : true)],
  ["0", "👀 El comprobador puede leer el HTML (happy-dom instalado)", () =>
    !!Window || "Falta node_modules: docker compose run --rm web npm install"],
  ["0", "👀 La cabecera: columna en el móvil y fila desde $bp-md (el ejemplo)", () =>
    (valor(".cabecera", "flex-direction") === "column" && valor(".cabecera", "flex-direction", desde(BP_MD)) === "row") ||
    "Has tocado el ejemplo de _cabecera.scss"],
  ["0", "👀 Las fotos de los puestos: width, height y alt (el ejemplo)", () => {
    const imgs = $$("index.html", ".puesto__imagen");
    return (imgs.length === 6 && imgs.every((i) => i.getAttribute("width") && i.getAttribute("height") && i.getAttribute("alt"))) ||
      "Has tocado las fotos de los puestos en index.html";
  }],

  // 1 · el esqueleto
  ["1", "1.1 · .plaza es un grid con grid-template-areas (el mapa del móvil, sin media query)", () =>
    (valor(".plaza", "display") === "grid" && areas(valor(".plaza", "grid-template-areas"))?.length > 0) ||
    "A .plaza le falta display: grid o grid-template-areas FUERA de la media query"],
  ["1", "1.2 · Móvil: una columna, en el orden cabecera / lateral / principal / pie", () => {
    const a = areas(valor(".plaza", "grid-template-areas"));
    if (!a) return "No encuentro el grid-template-areas del móvil";
    if (a.some((f) => f.length !== 1)) return "En el móvil cada fila del mapa lleva UNA sola palabra (una columna)";
    const orden = a.map((f) => f[0]).join(" / ");
    if (orden === "cabecera / principal / lateral / pie") return "Ese es el orden del HTML. En el móvil la oferta del día va ANTES que el principal";
    return orden === "cabecera / lateral / principal / pie" || `Tu orden es «${orden}»`;
  }],
  ["1", "1.3 · Desde $bp-md: cabecera y pie en las dos columnas, principal a la izquierda y lateral a la derecha", () => {
    const a = areas(valor(".plaza", "grid-template-areas", desde(BP_MD)));
    if (!a) return "No hay grid-template-areas dentro de @media (min-width: $bp-md)";
    if (a.some((f) => f.length !== 2)) return "Con dos columnas, CADA fila del mapa lleva dos palabras (\"cabecera cabecera\")";
    const t = a.map((f) => f.join(" ")).join(" / ");
    return t === "cabecera cabecera / principal lateral / pie pie" || `Tu mapa es «${t}»`;
  }],
  ["1", "1.4 · Desde $bp-md: las columnas miden «lo que sobre» y 18rem", () => {
    const v = (valor(".plaza", "grid-template-columns", desde(BP_MD)) ?? "").replace(/\s+/g, " ");
    if (!v) return "Falta grid-template-columns dentro de la media query";
    return /^(1fr|auto|minmax\(0, ?1fr\)) 18rem$/.test(v) || `Tienes «${v}»: la primera columna se queda con lo que sobra (1fr) y la segunda mide 18rem`;
  }],
  ["1", "1.5 · Cada hijo tiene su grid-area, con un nombre del mapa", () => {
    const nombres = new Set((areas(valor(".plaza", "grid-template-areas")) ?? []).flat());
    if (!nombres.size) return "Primero, el mapa";
    const mal = ["cabecera", "principal", "lateral", "pie"].filter((h) => {
      const v = valor(`.${h}`, "grid-area", () => true);
      return v !== h;
    });
    return mal.length === 0 || `Sin grid-area (o con otro nombre): ${mal.map((h) => "." + h).join(", ")}. Si falta una, Grid la mete en el primer hueco libre`;
  }],
  ["1", "1.6 · ➕ Desde $bp-lg: como mucho 75rem de ancho y centrada", () => {
    const max = valor(".plaza", "max-width", desde(BP_LG));
    const centrada = valor(".plaza", "margin-inline", desde(BP_LG)) === "auto" || /^\S+ auto$|^auto$/.test(valor(".plaza", "margin", desde(BP_LG)) ?? "");
    if (max !== "75rem") return "Dentro de @media (min-width: $bp-lg): max-width: 75rem";
    return centrada || "Y para centrarla: margin-inline: auto";
  }, true],

  // 2 · la rejilla y la tarjeta
  ["1", "1.7 · ✍️ Sin mirar · El pie es un grid con áreas: en el móvil, horario / contacto / redes", () => {
    if (valor(".pie", "display") !== "grid") return "A .pie le falta display: grid";
    const a = areas(valor(".pie", "grid-template-areas"));
    if (!a) return "Falta el grid-template-areas del móvil en .pie";
    if (a.some((f) => f.length !== 1)) return "En el móvil, una columna: una palabra por fila";
    const t = a.map((f) => f[0]).join(" / ");
    return t === "horario / contacto / redes" || `Tu orden es «${t}»`;
  }, "sm"],
  ["1", "1.8 · ✍️ Sin mirar · Desde $bp-lg, una sola fila: contacto horario redes, y su grid-template-columns", () => {
    const a = areas(valor(".pie", "grid-template-areas", desde(BP_LG)));
    if (!a) return "No hay grid-template-areas dentro de @media (min-width: $bp-lg) en .pie";
    const t = a.map((f) => f.join(" ")).join(" / ");
    if (t !== "contacto horario redes") return `Tu mapa es «${t}»: una sola fila con tres palabras`;
    const col = (valor(".pie", "grid-template-columns", desde(BP_LG)) ?? "").replace(/\s+/g, " ");
    return col === "2fr 2fr 1fr" || `grid-template-columns es «${col}»: dos columnas iguales y la de redes la mitad (2fr 2fr 1fr)`;
  }, "sm"],
  ["1", "1.9 · ✍️ Sin mirar · Cada parte del pie tiene su grid-area", () => {
    const mal = ["contacto", "horario", "redes"].filter((h) => valor(`.pie__${h}`, "grid-area", () => true) !== h);
    return mal.length === 0 || `Sin grid-area (o con otro nombre): ${mal.map((h) => ".pie__" + h).join(", ")}`;
  }, "sm"],

  ["2", "2.1 · .puestos es un grid", () => valor(".puestos", "display") === "grid" || "Falta display: grid en .puestos"],
  ["2", "2.2 · Columnas automáticas: repeat(auto-fit o auto-fill, minmax(…, 1fr))", () =>
    /^repeat\(\s*auto-(fit|fill)\s*,\s*minmax\(.+,\s*1fr\s*\)\s*\)$/.test(valor(".puestos", "grid-template-columns") ?? "") ||
    "grid-template-columns tiene que ser repeat(auto-fit, minmax(mínimo, 1fr))"],
  ["2", "2.3 · Cada columna, de 15rem como mínimo", () =>
    /minmax\(\s*(min\(\s*15rem\s*,\s*100%\s*\)|15rem)\s*,/.test(valor(".puestos", "grid-template-columns") ?? "") || "El mínimo de minmax tiene que ser 15rem"],
  ["2", "2.4 · Hueco entre tarjetas con gap ($space-lg)", () =>
    valor(".puestos", "gap") === "1.5rem" || (valor(".puestos", "gap") ? "El gap tiene que ser $space-lg" : "Falta gap en .puestos")],
  ["2", "2.5 · _puestos.scss no usa media queries", () => {
    if (valor(".puestos", "display") !== "grid") return "Primero, la rejilla";
    return !/@media|@include\s+desde/.test(fuente("_puestos.scss")) || "Quita la media query: auto-fit ya decide cuántas columnas caben";
  }],
  ["2", "2.6 · .puesto es flex en columna", () =>
    (valor(".puesto", "display") === "flex" && valor(".puesto", "flex-direction") === "column") || "A .puesto le falta display: flex y flex-direction: column"],
  ["2", "2.7 · .puesto__cuerpo es flex en columna y crece", () => {
    const ok = valor(".puesto__cuerpo", "display") === "flex" && valor(".puesto__cuerpo", "flex-direction") === "column";
    const crece = /^1\b/.test(valor(".puesto__cuerpo", "flex") ?? "") || valor(".puesto__cuerpo", "flex-grow") === "1";
    if (!ok) return "A .puesto__cuerpo le falta ser flex en columna";
    return crece || "El cuerpo es flex, pero no crece: flex: 1 (si no, el botón no tiene «fondo» al que bajar)";
  }],
  ["2", "2.8 · El botón, siempre al fondo (margin-top: auto)", () =>
    valor(".puesto__boton", "margin-top") === "auto" || valor(".puesto__boton", "margin-block-start") === "auto" ||
    "Falta margin-top: auto en .puesto__boton"],
  ["2", "2.9 · ➕ En un móvil muy estrecho la columna no se sale: minmax(min(15rem, 100%), 1fr)", () =>
    /minmax\(\s*min\(\s*15rem\s*,\s*100%\s*\)/.test(valor(".puestos", "grid-template-columns") ?? "") ||
    "Con minmax(15rem, …), en una pantalla de 220 px la columna mide 240 px y sale scroll horizontal"],

  // 3 · BEM + SASS
  ["2", "2.10 · ✍️ Sin mirar · .productores: rejilla con auto-fill y un mínimo de min(20rem, 100%)", () => {
    if (valor(".productores", "display") !== "grid") return "Falta display: grid en .productores";
    const v = valor(".productores", "grid-template-columns") ?? "";
    if (/auto-fit/.test(v)) return "Aquí se pide auto-fill: con pocos productores deja el hueco en vez de estirarlos";
    return /^repeat\(\s*auto-fill\s*,\s*minmax\(\s*min\(\s*20rem\s*,\s*100%\s*\)\s*,\s*1fr\s*\)\s*\)$/.test(v) || `Tienes «${v}»`;
  }, "sm"],
  ["2", "2.11 · ✍️ Sin mirar · El hueco de la rejilla es $space-md y no hay media queries", () => {
    if (valor(".productores", "gap") !== "1rem") return "gap: $space-md en .productores";
    return !/@media|@include/.test(fuente("_productores.scss")) || "Sin media queries en _productores.scss";
  }, "sm"],
  ["2", "2.12 · ✍️ Sin mirar · .productor en FILA, centrado en vertical, con hueco", () => {
    if (valor(".productor", "display") !== "flex") return "A .productor le falta display: flex";
    const dir = valor(".productor", "flex-direction");
    if (dir && dir !== "row") return "Esta tarjeta va en fila (la foto a la izquierda del texto)";
    if (valor(".productor", "align-items") !== "center") return "Centrado en vertical: align-items: center";
    return !!valor(".productor", "gap") || "Falta el hueco entre foto y texto (gap)";
  }, "sm"],
  ["2", "2.13 · ✍️ Sin mirar · La foto mide 6rem y no encoge", () => {
    if (valor(".productor__foto", "width") !== "6rem") return "width: 6rem en &__foto";
    const f = valor(".productor__foto", "flex") ?? "";
    return f === "none" || /^0 0\b/.test(f) || valor(".productor__foto", "flex-shrink") === "0" || "Que no encoja: flex: none (o flex-shrink: 0)";
  }, "sm"],

  ["3", "3.1 · Las dos ofertas tienen la clase del bloque (oferta)", () => {
    const arts = $$("index.html", ".lateral article");
    if (arts.length !== 2) return "En .lateral tiene que haber dos <article>";
    const sin = arts.filter((a) => !a.classList.contains("oferta"));
    if (sin.length && sin.some((a) => a.classList.contains("oferta--destacada")))
      return "La destacada solo tiene el modificador: le falta el bloque. Se escriben LOS DOS: class=\"oferta oferta--destacada\"";
    return sin.length === 0 || "A alguna <article> le falta class=\"oferta\"";
  }],
  ["3", "3.2 · Sus elementos: oferta__titulo, oferta__texto, oferta__precio y oferta__boton", () => {
    const arts = $$("index.html", ".lateral article");
    const mal = [];
    for (const a of arts) {
      const [h3, p1, p2, enlace] = [a.querySelector("h3"), ...a.querySelectorAll("p"), a.querySelector("a")];
      if (!h3?.classList.contains("oferta__titulo")) mal.push("el <h3>");
      if (!p1?.classList.contains("oferta__texto")) mal.push("el primer <p>");
      if (!p2?.classList.contains("oferta__precio")) mal.push("el precio");
      if (!enlace?.classList.contains("oferta__boton")) mal.push("el enlace");
    }
    if (arts.some((a) => a.querySelector("[class*='oferta__oferta'], [class*='__titulo__'], .titulo")))
      return "Un elemento es bloque__elemento, nunca bloque__elemento__otro ni el nombre suelto";
    return mal.length === 0 || `Sin su clase BEM: ${[...new Set(mal)].join(", ")}`;
  }],
  ["3", "3.3 · La segunda oferta lleva el modificador: oferta oferta--destacada", () => {
    const arts = $$("index.html", ".lateral article");
    const seg = arts[1];
    if (!seg) return "Falta la segunda oferta";
    if (seg.classList.contains("oferta--destacada") && seg.classList.contains("oferta")) return arts[0].classList.contains("oferta--destacada") ? "Solo la SEGUNDA es la destacada" : true;
    if (seg.classList.contains("oferta--destacada")) return "Le falta el bloque: class=\"oferta oferta--destacada\" (el modificador solo trae lo que cambia)";
    if (clases(seg).some((k) => /destacad/.test(k))) return `Tienes «${seg.className}»: el modificador es bloque--modificador (dos guiones)`;
    return "A la segunda le falta el modificador oferta--destacada";
  }],
  ["3", "3.4 · _oferta.scss: una regla .oferta con los elementos anidados con &__", () => {
    const f = fuente("_oferta.scss");
    const sel = reglasOferta.flatMap((r) => r.selectores);
    const faltan = [".oferta", ".oferta__titulo", ".oferta__texto", ".oferta__precio", ".oferta__boton"].filter((s) => !sel.includes(s));
    if (faltan.length) return `En el CSS que sale de _oferta.scss faltan: ${faltan.join(", ")}`;
    if (/\.oferta__(titulo|texto|precio)\b/.test(f)) return "Funciona, pero has escrito .oferta__… entero: anídalo dentro de .oferta con &__titulo";
    return /&__/.test(f) || "No veo ningún &__ en _oferta.scss";
  }],
  ["3", "3.5 · &--destacada cambia el borde y el fondo (solo lo que cambia)", () => {
    const f = fuente("_oferta.scss");
    const d = reglasOferta.filter((r) => r.selectores.includes(".oferta--destacada")).flatMap((r) => r.decls);
    if (!d.length) return "No sale ninguna regla .oferta--destacada";
    if (!/&--destacada/.test(f)) return "Anida el modificador dentro de .oferta con &--destacada";
    const props = d.map((x) => x.prop);
    if (!props.some((p) => /^border(-color)?$/.test(p)) || !props.some((p) => /^background(-color)?$/.test(p)))
      return "El modificador tiene que cambiar el color del borde y el fondo";
    return props.length <= 4 || "El modificador repite cosas del bloque: lleva SOLO lo que cambia (el bloque ya pone el resto)";
  }],
  ["3", "3.6 · Especificidad plana y con tokens: una clase por selector, sin etiquetas y sin colores a mano", () => {
    const sels = reglasOferta.flatMap((r) => r.selectores);
    if (!sels.length) return "Primero, la regla .oferta";
    const malos = sels.filter((s) => !/^\.oferta(__[a-z-]+|--[a-z-]+)?(:[a-z-]+)?$/.test(s) && s !== ".oferta--destacada .oferta__boton");
    if (malos.length) return `Selectores que pesan de más o con etiquetas: ${malos.join(" · ")}`;
    const f = fuente("_oferta.scss");
    if (/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i.test(f)) return "Hay un color escrito a mano: usa los tokens ($color-…)";
    return (f.match(/\$[\w-]+/g) ?? []).length >= 4 || "Usa los tokens de _tokens.scss ($color-…, $space-…, $radius-…)";
  }],
  ["3", "3.7 · ➕ El botón cambia con :hover y, en la destacada, es naranja", () => {
    if (valor(".oferta__boton:hover", "background", () => true, reglasOferta) == null && valor(".oferta__boton:hover", "background-color", () => true, reglasOferta) == null)
      return "Falta &:hover dentro de &__boton (sale .oferta__boton:hover)";
    const r = reglasOferta.find((x) => x.selectores.includes(".oferta--destacada .oferta__boton"));
    return !!r || "Falta que el botón de la destacada sea naranja: .oferta--destacada .oferta__boton (anidado dentro de &--destacada)";
  }, true],

  // 4 · Tailwind
  ["3", "3.8 · ✍️ Sin mirar · El cartel con sus clases BEM: cartel cartel--festivo, cartel__titulo y cartel__texto", () => {
    const d = $("index.html", ".lateral > div");
    if (!d) return "No encuentro el <div> del cartel en el lateral";
    if (!d.classList.contains("cartel")) return d.classList.contains("cartel--festivo") ? "Falta el bloque: cartel cartel--festivo" : "Falta class=\"cartel …\" en el <div>";
    if (!d.classList.contains("cartel--festivo")) return "Falta el modificador cartel--festivo";
    const mal = [["h3", "cartel__titulo"], ["p", "cartel__texto"]].filter(([e, k]) => !d.querySelector(e)?.classList.contains(k));
    return mal.length === 0 || `Sin su clase: ${mal.map((m) => m[1]).join(", ")}`;
  }, "sm"],
  ["3", "3.9 · ✍️ Sin mirar · _cartel.scss: una regla .cartel con &__titulo, &__texto y &--festivo", () => {
    const sel = reglasCartel.flatMap((r) => r.selectores);
    const faltan = [".cartel", ".cartel__titulo", ".cartel__texto", ".cartel--festivo"].filter((s) => !sel.includes(s));
    if (faltan.length) return `En el CSS de _cartel.scss faltan: ${faltan.join(", ")}`;
    const f = fuente("_cartel.scss");
    if (/\.cartel(__|--)/.test(f)) return "Funciona, pero has escrito .cartel__… o .cartel--… entero: anídalo con &";
    const d = reglasCartel.filter((r) => r.selectores.includes(".cartel--festivo")).flatMap((r) => r.decls.map((x) => x.prop));
    return (d.some((p) => /^border/.test(p)) && d.some((p) => /^background/.test(p))) || "El modificador cambia el borde y el fondo";
  }, "sm"],
  ["3", "3.10 · ✍️ Sin mirar · Una clase por selector y solo tokens", () => {
    const sels = reglasCartel.flatMap((r) => r.selectores);
    if (!sels.length) return "Primero, la regla .cartel";
    const malos = sels.filter((s) => !/^\.cartel(__[a-z-]+|--[a-z-]+)?(:[a-z-]+)?$/.test(s));
    if (malos.length) return `Selectores de más peso o con etiquetas: ${malos.join(" · ")}`;
    return !/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i.test(fuente("_cartel.scss")) || "Hay un color escrito a mano: usa los tokens";
  }, "sm"],

  ["4", "4.1 · <body> con el fondo crema y el texto tinta del tema", () => {
    const b = $("visitanos.html", "body");
    if (!clases(b).length) return "<body> aún no tiene clases";
    if (clases(b).includes("bg-[#fbf6ec]")) return "Ese color ya está en el @theme: bg-crema";
    return (clases(b).includes("bg-crema") && clases(b).includes("text-tinta")) || "<body>: bg-crema y text-tinta";
  }],
  ["4", "4.2 · La <section> es una caja: fondo, rounded-caja, relleno y sombra", () => {
    const k = clases($("visitanos.html", "section"));
    if (!k.length) return "La <section> aún no tiene clases";
    const falta = [["bg-", "fondo (bg-white)"], ["rounded-caja", "radio del tema (rounded-caja)"], ["p-", "relleno (p-6)"], ["shadow", "sombra (shadow)"]]
      .filter(([p]) => !k.some((x) => x === p || x.startsWith(p)));
    return falta.length === 0 || `A la <section> le falta: ${falta.map((x) => x[1]).join(", ")}`;
  }],
  ["4", "4.3 · El <h1>: grande, en negrita y con el color plaza", () => {
    const k = clases($("visitanos.html", "h1"));
    if (!k.length) return "El <h1> aún no tiene clases";
    if (!k.includes("text-plaza")) return "El color: text-plaza (sale de --color-plaza en el @theme)";
    return (k.some((x) => /^text-(xl|[2-9]xl)$/.test(x)) && k.includes("font-bold")) || "Grande (text-3xl) y en negrita (font-bold)";
  }],
  ["4", "4.4 · Horario y Cómo llegar: una columna en el móvil y dos desde md (mobile-first)", () => {
    const d = $("visitanos.html", "section > div");
    const k = clases(d);
    if (!k.length) return "El <div> de Horario y Cómo llegar aún no tiene clases";
    if (clasesTw().some((x) => /^max-\w+:/.test(x))) return "Nada de max-…: en mobile-first la base es el móvil y se AÑADE con md:";
    if (!k.includes("grid")) return "Ese <div> tiene que ser grid";
    if (k.includes("grid-cols-2")) return "grid-cols-2 sin prefijo son dos columnas TAMBIÉN en el móvil: md:grid-cols-2";
    if (!k.includes("md:grid-cols-2")) return "Falta md:grid-cols-2";
    return k.some((x) => x.startsWith("gap-")) || "Falta el hueco entre las dos: gap-6";
  }],
  ["4", "4.5 · El enlace del final, como botón: bg-toldo, texto blanco, relleno, redondeado y hover:", () => {
    const k = clases($("visitanos.html", "section > a"));
    if (!k.length) return "El enlace aún no tiene clases";
    const falta = [["bg-toldo", "bg-toldo"], ["text-white", "text-white"], ["px-", "relleno (px-4 py-2)"], ["rounded", "redondeado"], ["hover:", "un cambio al pasar el ratón (hover:bg-plaza)"]]
      .filter(([p]) => !k.some((x) => x.startsWith(p)));
    return falta.length === 0 || `Al botón le falta: ${falta.map((x) => x[1]).join(", ")}`;
  }],
  ["4", "4.6 · Sin valores sueltos: ni corchetes (p-[13px], bg-[#…]) ni style=\"\" ni <style>", () => {
    const k = clasesTw();
    if (!k.length) return "visitanos.html aún no tiene clases";
    const sueltas = k.filter((x) => x.includes("["));
    if (sueltas.length) return `Valores sueltos: ${sueltas.slice(0, 3).join(" ")}. Si te falta un color, va en el @theme`;
    return $$("visitanos.html", "[style], style").length === 0 || "Hay un style=\"\" o un <style>";
  }],
  ["4", "4.7 · Tailwind compila y genera tus clases del tema", () => {
    if (!clasesTw().includes("bg-toldo")) return "Primero, usa bg-toldo en el botón";
    const r = tailwind();
    if (r.error) return `Tailwind no compila:\n${r.error}`;
    return /\.bg-toldo\s*\{/.test(r.css) || "Compila, pero no sale .bg-toldo: ¿has tocado el @theme?";
  }],
  ["4", "4.8 · ➕ Un color nuevo en el @theme (--color-oliva) usado en el hover del botón", () => {
    if (!theme()["--color-oliva"]) return "Añade --color-oliva al @theme de src/tailwind.css";
    if (!clases($("visitanos.html", "section > a")).includes("hover:bg-oliva")) return "Y úsalo en el botón: hover:bg-oliva";
    const r = tailwind();
    return (!r.error && /hover\\:bg-oliva/.test(r.css)) || "No sale hover:bg-oliva en el CSS: ¿el nombre del @theme es --color-oliva?";
  }, true],

  // 5 · imágenes y SVG
  ["4", "4.9 · ✍️ Sin mirar · La lista: 1 columna, 2 desde md y 4 desde lg, con hueco", () => {
    const u = $("visitanos.html", "section > ul");
    const k = clases(u);
    if (!k.length) return "La lista de «Qué vas a encontrar» aún no tiene clases";
    if (!k.includes("grid")) return "La lista tiene que ser grid";
    if (!k.includes("md:grid-cols-2") || !k.includes("lg:grid-cols-4")) return "md:grid-cols-2 y lg:grid-cols-4";
    if (k.some((x) => /^grid-cols-[2-9]/.test(x))) return "En el móvil, una columna: sin grid-cols-2 sin prefijo";
    return k.some((x) => x.startsWith("gap-")) || "Falta el hueco (gap-…)";
  }, "sm"],
  ["4", "4.10 · ✍️ Sin mirar · Cada elemento: fondo crema, borde toldo, relleno y el radio del tema", () => {
    const lis = $$("visitanos.html", "section > ul > li");
    if (lis.length !== 4) return "No encuentro los cuatro <li>";
    for (const li of lis) {
      const k = clases(li);
      const falta = [];
      if (!k.includes("bg-crema")) falta.push("bg-crema");
      if (!k.includes("border-toldo")) falta.push("border-toldo");
      if (!k.some((x) => /^border(-\d+)?$/.test(x))) falta.push("el grosor del borde (border-2)");
      if (!k.some((x) => /^p-\d/.test(x))) falta.push("relleno (p-4)");
      if (!k.includes("rounded-caja")) falta.push("rounded-caja");
      if (falta.length) return `A «${li.textContent.trim()}» le falta: ${falta.join(", ")}`;
    }
    return true;
  }, "sm"],

  ["5", "5.1 · La foto de la plaza va en un <picture> con su <img> de respaldo al final", () => {
    const p = portada();
    if (!p) return "Aún no hay <picture> en el <main>";
    const ultimo = p.lastElementChild;
    if (ultimo?.tagName !== "IMG") return "Dentro del <picture>, el <img> va el ÚLTIMO (después de los <source>)";
    return $$("index.html", "main > img:not(.interior)").length === 0 || "Sigue estando la <img> vieja suelta en el <main>: bórrala";
  }],
  ["5", "5.2 · Un <source> AVIF y otro WebP, con su type y en ese orden", () => {
    const s = $$("index.html", "main picture source");
    if (!s.length) return "El <picture> no tiene <source>";
    const tipos = s.map((x) => x.getAttribute("type"));
    if (tipos.some((t) => !t)) return "Cada <source> lleva su type (image/avif, image/webp): sin él, el navegador tiene que descargarlo para saber si lo entiende";
    if (tipos.join(" ") === "image/webp image/avif") return "Al revés: el navegador se queda con el PRIMERO que entiende, y casi todos entienden WebP. El AVIF (el que menos pesa) va primero";
    return tipos.join(" ") === "image/avif image/webp" || `Tienes ${tipos.join(", ")}: tiene que ser image/avif y después image/webp`;
  }],
  ["5", "5.3 · Cada srcset ofrece 480w, 960w y 1440w de su formato, y los ficheros existen", () => {
    const s = $$("index.html", "main picture source");
    if (!s.length) return "El <picture> no tiene <source>";
    for (const x of s) {
      const ext = (x.getAttribute("type") ?? "").split("/")[1];
      const cand = candidatos(x.getAttribute("srcset"));
      if (cand.length !== 3) return `El srcset del ${ext ?? "source"} tiene ${cand.length} candidatos: van tres`;
      if (cand.some((p) => !/^\d+w$/.test(p[1] ?? ""))) return "Cada candidato lleva su ancho real con w: /img/plaza-480.avif 480w";
      const malos = cand.filter(([url, w]) => !existe(url) || !url.endsWith(`.${ext}`) || !url.includes(`-${parseInt(w)}.`));
      if (malos.length) return `No existe o no cuadra con su ancho o su formato: ${malos.map((m) => m.join(" ")).join(", ")}`;
    }
    return true;
  }],
  ["5", "5.4 · sizes: todo el ancho en el móvil y unos 70vw desde 48rem", () => {
    const s = $$("index.html", "main picture source");
    if (!s.length) return "El <picture> no tiene <source>";
    for (const x of s) {
      const v = (x.getAttribute("sizes") ?? "").replace(/\s+/g, " ").trim();
      if (!v) return "Cada <source> con srcset de anchos (w) necesita su sizes: sin él, el navegador supone 100vw";
      if (!/\(min-width: ?48rem\) ?[\d.]+vw, ?100vw$/.test(v)) return `Tienes sizes="${v}". Forma: "(min-width: 48rem) 70vw, 100vw" (lo general, al final)`;
    }
    return true;
  }],
  ["5", "5.5 · El <img>: JPG de respaldo, con width y height de la proporción real (2:1) y sin lazy", () => {
    const i = portada()?.querySelector("img");
    if (!i) return "Falta el <img> dentro del <picture>";
    const src = i.getAttribute("src") ?? "";
    if (!src.endsWith(".jpg") || !existe(src)) return "El src del <img> es el JPG de respaldo (/img/plaza-960.jpg): el navegador que no entienda ni AVIF ni WebP se queda con este";
    const w = Number(i.getAttribute("width"));
    const h = Number(i.getAttribute("height"));
    if (!w || !h) return "Faltan width y height: sin ellos, la página salta cuando llega la foto";
    if (Math.abs(w / h - 2) > 0.02) return `width/height = ${w}/${h}, pero la foto es 2:1 (1440 × 720)`;
    return i.getAttribute("loading") !== "lazy" || "Es la primera imagen de la página: con loading=\"lazy\" llega más tarde. Quítalo";
  }],
  ["5", "5.6 · El alt dice lo que se ve (sin «imagen de», sin el nombre del fichero)", () => {
    const i = portada()?.querySelector("img");
    if (!i) return "Falta el <img> dentro del <picture>";
    const alt = (i.getAttribute("alt") ?? "").trim();
    if (!alt) return "La foto de la plaza da información: necesita un alt con texto";
    if (ALT_MALO.test(alt)) return `alt="${alt}": el lector ya dice que es una imagen. Describe lo que se ve`;
    if (/\.(jpe?g|png|webp|avif)$|plaza-\d/i.test(alt)) return "El alt no es el nombre del fichero";
    return alt.split(/\s+/).length >= 4 || `alt="${alt}" se queda corto: ¿qué hay en la foto?`;
  }],
  ["5", "5.7 · El reloj es decorativo: aria-hidden=\"true\" y sin role=\"img\"", () => {
    const s = $("index.html", ".abierto svg");
    if (!s) return "No encuentro el <svg> de .abierto";
    if (s.getAttribute("role") === "img") return "role=\"img\" es para un SVG que SÍ dice algo. Este es adorno: aria-hidden=\"true\"";
    return s.getAttribute("aria-hidden") === "true" || "Falta aria-hidden=\"true\" en el <svg> del reloj";
  }],
  ["5", "5.8 · El logo dice algo: role=\"img\" y un <title> con el nombre como primer hijo", () => {
    const s = $("index.html", ".cabecera svg");
    if (!s) return "No encuentro el <svg> del logo";
    if (s.getAttribute("aria-hidden") === "true") return "Con aria-hidden, el enlace del logo se queda sin nombre: el lector diría solo «enlace»";
    if (s.getAttribute("role") !== "img") return "Falta role=\"img\" en el <svg> del logo";
    const t = s.firstElementChild;
    if (t?.tagName?.toLowerCase() !== "title") return "El <title> va el PRIMERO dentro del <svg>";
    return /plaza/i.test(t.textContent) || "El <title> tiene que decir el nombre: Mercado La Plaza";
  }],
  ["5", "5.9 · ➕ El <svg> del logo apunta a su <title> con aria-labelledby", () => {
    const s = $("index.html", ".cabecera svg");
    const id = s?.getAttribute("aria-labelledby");
    if (!id) return "Ponle un id al <title> y, en el <svg>, aria-labelledby con ese id";
    return s.querySelector("title")?.id === id || `aria-labelledby="${id}", pero el <title> no tiene ese id`;
  }, true],

  ["5", "5.10 · ✍️ Sin mirar · La foto del mostrador: srcset con 360w, 720w y 1080w y sizes de media pantalla desde 48rem", () => {
    const i = $("index.html", "img.interior");
    if (!i) return "No encuentro la <img class=\"interior\">";
    const cand = candidatos(i.getAttribute("srcset"));
    if (cand.length !== 3 || cand.some(([u, w]) => !existe(u) || !/^\d+w$/.test(w ?? "") || !u.includes(`-${parseInt(w)}.`)))
      return "El srcset lleva los tres ficheros /img/mostrador-….jpg, cada uno con su ancho en w";
    const s = (i.getAttribute("sizes") ?? "").replace(/\s+/g, " ").trim();
    return /^\(min-width: ?48rem\) ?50vw, ?100vw$/.test(s) || `sizes="${s}": la mitad de la pantalla desde 48rem y toda por debajo`;
  }, "sm"],
  ["5", "5.11 · ✍️ Sin mirar · Con src de respaldo, width y height 3:2, lazy y un alt que cuente lo que se ve", () => {
    const i = $("index.html", "img.interior");
    if (!i) return "No encuentro la <img class=\"interior\">";
    if (!existe(i.getAttribute("src") ?? "x")) return "El src no existe";
    const w = Number(i.getAttribute("width"));
    const h = Number(i.getAttribute("height"));
    if (!w || !h || Math.abs(w / h - 1.5) > 0.02) return "width y height con la proporción del original (1080 × 720)";
    if (i.getAttribute("loading") !== "lazy") return "Está abajo del todo: esta sí lleva loading=\"lazy\"";
    const alt = (i.getAttribute("alt") ?? "").trim();
    return (alt.split(/\s+/).length >= 4 && !ALT_MALO.test(alt)) || "El alt tiene que contar lo que se ve (y sin «imagen de»)";
  }, "sm"],
  ["5", "5.12 · ✍️ Sin mirar · El icono de «Volver arriba» es lo único del enlace: role=\"img\" y su <title>", () => {
    const s = $("index.html", ".arriba svg");
    if (!s) return "No encuentro el <svg> de .arriba";
    if (s.getAttribute("aria-hidden") === "true") return "Con aria-hidden, el enlace se queda sin nombre";
    if (s.getAttribute("role") !== "img") return "Falta role=\"img\"";
    const t = s.firstElementChild;
    return (t?.tagName?.toLowerCase() === "title" && t.textContent.trim().length > 3) || "Falta el <title> como primer hijo, con lo que hace el enlace";
  }, "sm"],

  // G · reglas generales
  ["G", "Mobile-first: ninguna media query con max-width", () =>
    !/@media[^{]*max-width/.test(css) || "Hay una @media con max-width: en mobile-first solo se usa min-width"],
  ["G", "Los breakpoints salen de las variables ($bp-md y $bp-lg)", () => {
    const bps = new Set(reglas.flatMap((r) => r.ctx.filter((a) => a.nombre === "media").map(enPx)));
    const raros = [...bps].filter((b) => b !== BP_MD && b !== BP_LG);
    return raros.length === 0 || `Hay breakpoints escritos a mano: ${raros.join(", ")} px. Usa @media (min-width: $bp-md)`;
  }],
  ["G", "Sin !important", () => !/!important/.test(css) || "Quita el !important: mira en DevTools qué regla gana y por qué"],
  ["G", "Sin selectores de id (#…)", () =>
    !reglas.some((r) => r.selectores.some((s) => /#[\w-]/.test(s))) || "Hay un selector con #id: usa clases"],
  ["G", "Los colores solo se escriben en _tokens.scss", () => {
    const malos = ["_esqueleto.scss", "_puestos.scss", "_puesto.scss", "_oferta.scss", "_pie.scss", "_productores.scss", "_cartel.scss"].filter((f) => /#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i.test(fuente(f)));
    return malos.length === 0 || `Hay colores escritos a mano en: ${malos.join(", ")}`;
  }],
];

// ───────────── ejecutar y mostrar ─────────────
if (errorCompilar && !JSON_OUT) {
  console.log(`\n${c(31, "✘ Tu SCSS no compila.")} Arregla esto primero (Sass te dice el fichero y la línea):\n`);
  console.log(c(33, errorCompilar));
  console.log("\nPista: suele ser un ; o una } que falta justo antes de la línea que dice.\n");
  process.exit(1);
}
const NOMBRES = {
  0: "👀 0 · Lo que ya está hecho (si sale en rojo, has roto algo)",
  1: "✍️ 1 · El esqueleto con grid-template-areas",
  2: "✍️ 2 · La rejilla de los puestos y la tarjeta con flex",
  3: "✍️ 3 · La oferta del día en BEM + SASS",
  4: "✍️ 4 · «Visítanos» solo con Tailwind",
  5: "✍️ 5 · La foto, el icono y el logo",
  G: "G · Buenas costumbres (todo el proyecto)",
};
const resultados = PRUEBAS.map(([bloque, texto, fn, tipo = false]) => {
  const opcional = tipo === true;
  const sinMirar = tipo === "sm";
  let r;
  try {
    r = errorCompilar && bloque !== "0" ? "No se puede comprobar: el SCSS no compila" : fn();
  } catch (e) {
    r = `Error del comprobador: ${e.message}`;
  }
  return { bloque, texto, opcional, sinMirar, ok: r === true, detalle: r === true ? "" : r };
});

const vistos = resultados.filter((r) => !SOLO || r.bloque === SOLO || r.bloque === "0");
const obligatorias = resultados.filter((r) => !r.opcional && /^[1-5]$/.test(r.bloque));
const opcionales = resultados.filter((r) => r.opcional);
const cuenta = (lista) => ({ verdes: lista.filter((r) => r.ok).length, total: lista.length });

if (JSON_OUT) {
  console.log(JSON.stringify({
    verdes: resultados.filter((r) => r.ok).length, total: resultados.length,
    ejercicios: { verdes: obligatorias.filter((r) => r.ok).length, total: obligatorias.length },
    guiados: cuenta(obligatorias.filter((r) => !r.sinMirar)),
    sinMirar: cuenta(obligatorias.filter((r) => r.sinMirar)),
    opcionales: { verdes: opcionales.filter((r) => r.ok).length, total: opcionales.length },
    resultados,
  }, null, 1));
} else {
  let actual = null;
  for (const r of vistos) {
    if (r.bloque !== actual) {
      actual = r.bloque;
      console.log(`\n${c(1, NOMBRES[actual])}`);
    }
    const marca = r.ok ? c(32, "✔") : r.opcional ? c(36, "·") : c(31, "✘");
    console.log(`  ${marca} ${r.texto}`);
    if (!r.ok) console.log(`      ${c(r.opcional ? 36 : 33, r.detalle.replace(/\n/g, "\n      "))}`);
  }
  const ob = obligatorias.filter((r) => !SOLO || r.bloque === SOLO);
  const op = opcionales.filter((r) => !SOLO || r.bloque === SOLO);
  const v = ob.filter((r) => r.ok).length;
  console.log(`\n${c(1, `Ejercicios: ${v} de ${ob.length} en verde`)}` + (SOLO ? ` (bloque ${SOLO})` : "") +
    ` (guiados ${ob.filter((r) => r.ok && !r.sinMirar).length} de ${ob.filter((r) => !r.sinMirar).length} · sin mirar ${ob.filter((r) => r.ok && r.sinMirar).length} de ${ob.filter((r) => r.sinMirar).length})` +
    `  ·  ➕ opcionales: ${op.filter((r) => r.ok).length} de ${op.length}` + (v === ob.length ? c(32, "  · ¡todo bien!") : ""));
  if (!SOLO && v === ob.length) console.log("Ahora, en el navegador: estrecha la ventana de 1440 a 320 px despacio. ¿Se recoloca todo sin scroll horizontal?");
  console.log("");
}
