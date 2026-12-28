const { test } = require('node:test');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');
const { createContext, runInContext } = require('node:vm');

const browser = createContext({ URL });
for (const file of ['vendor/marked.browser.js', 'markdown.js']) {
  const path = join(__dirname, '../renderer', file);
  runInContext(readFileSync(path, 'utf8'), browser, { filename: path });
}
const render = browser.renderPastedMarkdown;

test('el texto común y las URL sueltas conservan su propio pegado', () => {
  assert.equal(render('Primera línea\nSegunda línea'), '');
  assert.equal(render('Consulta https://example.com para más detalles.'), '');
  assert.equal(render('archivo_con_guiones.txt'), '');
});

test('convierte formato en línea, enlaces, listas, tablas y bloques de código', () => {
  assert.equal(render('**negrita** y *cursiva*'), '<strong>negrita</strong> y <em>cursiva</em>');
  assert.match(render('[Ver nota](https://example.com)'), /href="https:\/\/example\.com\/">Ver nota<\/a>/);
  assert.match(render('# Título\n\n- Paso\n  - Detalle'), /<h1>Título<\/h1>[\s\S]*<ul>[\s\S]*<li>Detalle<\/li>/);
  assert.match(render('| A | B |\n| --- | --- |\n| 1 | 2 |'), /<td>2<\/td>/);
  assert.match(render('~~~html\n<p>Ejemplo</p>\n~~~'), /<pre><code class="language-html">&lt;p&gt;Ejemplo&lt;\/p&gt;/);
});

test('el HTML pegado se muestra como texto y se descartan enlaces incompatibles', () => {
  const html = render('**Ejemplo** con <code><img src="nota.png"></code> y [Archivo](file:///nota.txt)');
  assert.match(html, /&lt;img src=&quot;nota.png&quot;&gt;/);
  assert.match(html, / y Archivo$/);
  assert.doesNotMatch(html, /<(?:img|a)\b/);
});
