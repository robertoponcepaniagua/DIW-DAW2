# Repaso para el Parcial 2 · DIW (UD4–UD6) — Mercado La Plaza

Opcional: **no se entrega y no cuenta para la nota**. La explicación de cada bloque, las pistas si te atascas y el
**test de autoevaluación** están en la web de DIW, en «🏋️ Practicar → Repaso del Parcial 2».

Se trabaja **igual que en la práctica**: con `docker compose`, y Node y las herramientas dentro del contenedor. Necesitas
**Docker**; en tu ordenador no se instala nada más.

```bash
cd repaso-parcial2                                # dentro de tu repo de DIW (ver la web)
docker compose run --rm web npm install           # 1 vez, con internet
docker compose run --rm web npm run comprobar     # todos los bloques (al principio, 0 de 50)
docker compose run --rm web npm run comprobar 3   # solo el bloque 3
docker compose up                                 # la página en http://localhost:5173 (Ctrl+C para pararla)
code .
```

| Bloque | Qué | Dónde (busca `✍️`) |
|---|---|---|
| 1 | El esqueleto con `grid-template-areas` y una media query | `scss/components/_esqueleto.scss` |
| 2 | La rejilla de los puestos sin media queries y la tarjeta con flex | `_puestos.scss` · `_puesto.scss` |
| 3 | La oferta del día en BEM + SASS | `index.html` (las clases) · `_oferta.scss` |
| 4 | «Visítanos» solo con Tailwind | `visitanos.html` (`src/tailwind.css` ya tiene el `@theme`) |
| 5 | La foto con `<picture>`, el icono decorativo y el logo | `index.html` |

- 👀 Ya hechos, para leerlos: `_cabecera.scss` (flex + media query), `_puesto.scss` (BEM anidado con `&__`) y las
  fotos de los puestos en `index.html` (`width`, `height`, `loading="lazy"` y `alt`).
- Al final de cada bloque, un **✍️ Ahora sin mirar** (busca `✍️ SIN MIRAR`): `_pie.scss`, `_productores.scss`,
  `_cartel.scss`, la lista de `visitanos.html` y la foto del mostrador. Sus enunciados están en la web, sin pistas.
- Se trabaja dentro de tu repositorio de DIW, en la rama `baterias` y en la carpeta `repaso-parcial2/`, con un commit
  por bloque (`R1: …` a `R5: …`) y `S: simulacro` al final. Los pasos, en la web.
- Lo que sale con ➕ es opcional: para cuando el resto ya esté en verde.
- La segunda página está en http://localhost:5173/visitanos.html
- `docker/como-tu.mjs` hace que Docker trabaje con tu usuario: no se toca.
