// Load a game's inline <script> into this Node process and return the global it exposes.
// Each game file guards its boot() behind `typeof document !== 'undefined'`, so no DOM is needed.
const fs = require('fs');
const path = require('path');
const vm = require('vm');

const ROOT = path.join(__dirname, '..', '..');

function gameScript(dir) {
  const html = fs.readFileSync(path.join(ROOT, dir, 'index.html'), 'utf8');
  const blocks = [...html.matchAll(/<script>\n?([\s\S]*?)<\/script>/g)].map(m => m[1]);
  if (!blocks.length) throw new Error(`${dir}/index.html has no inline <script>`);
  return { html, code: blocks.join('\n;\n') };
}

function loadGame(dir, globalName) {
  const { code } = gameScript(dir);
  vm.runInThisContext(code, { filename: `${dir}/index.html` });
  const g = globalThis[globalName];
  if (!g) throw new Error(`${dir} did not expose globalThis.${globalName}`);
  if (g.headless) g.headless();
  return g;
}

module.exports = { ROOT, gameScript, loadGame };
