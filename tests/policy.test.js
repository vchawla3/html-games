// Repository mandate (see CONTRIBUTING.md): every game is one self-contained HTML file that needs no network,
// shows no ads, does no tracking, and ships with tests. This file checks it statically.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { ROOT } = require('./helpers/load-game');

const CSP = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">`;
const NOT_GAMES = new Set(['tests', 'node_modules', '_site']);
const MAX_BYTES = 1024 * 1024;
// Strategy references a game may link to from its explanations (CONTRIBUTING.md, "Links out"). Their URLs may
// appear in a game's data and script, because the game builds a link for the exact hand; nothing ever loads them.
const REFERENCE_HOSTS = ['bjtheorem.com'];

const games = fs.readdirSync(ROOT, { withFileTypes: true })
  .filter(d => d.isDirectory() && !d.name.startsWith('.') && !NOT_GAMES.has(d.name))
  .map(d => d.name)
  .filter(d => fs.existsSync(path.join(ROOT, d, 'index.html')));

function walk(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const full = path.join(dir, e.name);
    return e.isDirectory() ? walk(full, base) : [path.relative(base, full).split(path.sep).join('/')];
  });
}

// Everything that matters for the no-network rule, with the reason shown on failure.
const FORBIDDEN = [
  [/<script\b[^>]*\bsrc\s*=/i, 'external script'],
  [/<link\b(?![^>]*\bhref\s*=\s*"data:)[^>]*>/i, '<link> to anything but a data: URL'],
  [/<(iframe|frame|embed|object|portal)\b/i, 'embedded document'],
  [/<(img|audio|video|source|track|input)\b[^>]*\bsrc\s*=\s*["']?(?!data:)/i, 'media loaded from a URL'],
  [/<base\b/i, '<base> tag'],
  [/<form\b[^>]*\baction\s*=/i, 'form that submits somewhere'],
  [/<meta\b[^>]*http-equiv\s*=\s*["']?refresh/i, 'meta refresh'],
  [/@import\b/i, 'CSS @import'],
  [/(?<![\w$])url\(\s*["']?(?!data:|#)/i, 'CSS url() that is not data:'],   // not a name like getUrl(
  [/\bfetch\s*\(/, 'fetch()'],
  [/\bXMLHttpRequest\b/, 'XMLHttpRequest'],
  [/\b(WebSocket|EventSource|WebTransport|RTCPeerConnection)\b/, 'network socket'],
  [/\bsendBeacon\b/, 'navigator.sendBeacon'],
  [/\b(importScripts|SharedWorker|serviceWorker)\b|\bnew\s+Worker\s*\(/, 'workers'],
  [/\bimport\s*\(/, 'dynamic import()'],
  [/\bwindow\.open\s*\(/, 'pop-up window'],
  [/\b(alert|confirm|prompt)\s*\(/, 'blocking browser dialog'],
  [/\bdocument\.cookie\b/, 'cookies'],
  [/\bNotification\b/, 'notifications'],
  [/adsbygoogle|googlesyndication|doubleclick|googletagmanager|google-analytics|\bgtag\s*\(|facebook\.net|hotjar|segment\.io|mixpanel/i, 'ads or tracking']
];

function check(file) {
  const html = fs.readFileSync(path.join(ROOT, file), 'utf8');
  const problems = [];
  if (Buffer.byteLength(html) > MAX_BYTES) problems.push(`larger than ${MAX_BYTES} bytes`);
  if (!/^<!DOCTYPE html>/i.test(html)) problems.push('missing <!DOCTYPE html>');
  if (!/<title>[^<]+<\/title>/.test(html)) problems.push('missing <title>');
  if (!/<meta name="viewport"/.test(html)) problems.push('missing viewport meta');
  const head = html.slice(0, html.indexOf('<style') === -1 ? html.length : html.indexOf('<style'));
  if (!head.includes(CSP)) problems.push('missing the standard Content-Security-Policy meta before any styles or scripts');
  for (const [re, why] of FORBIDDEN) { const m = re.exec(html); if (m) problems.push(`${why}: "${m[0].slice(0, 60)}"`); }
  // The only absolute URLs allowed are plain links the player can choose to follow, and reference-site URLs.
  for (const m of html.matchAll(/(?:https?:)?\/\/([a-z0-9.-]+\.[a-z]{2,})[^\s"'<>)]*/gi)) {
    if (/^https:/i.test(m[0]) && REFERENCE_HOSTS.includes(m[1].toLowerCase())) continue;
    const before = html.slice(Math.max(0, m.index - 300), m.index);
    if (!/<a\b[^>]*\bhref\s*=\s*["']$/i.test(before)) problems.push(`URL outside a link: ${m[0]}`);
  }
  // A link that opens a new tab must not give that page a handle on the game, or tell it where it came from.
  for (const m of html.matchAll(/<a\b[^>]*\btarget\s*=\s*["']?_blank[^>]*>/gi)) {
    if (!/\brel\s*=\s*["'](?=[^"']*\bnoopener\b)(?=[^"']*\bnoreferrer\b)[^"']*["']/i.test(m[0])) problems.push(`new-tab link without rel="noopener noreferrer": ${m[0].slice(0, 60)}`);
  }
  return problems;
}

test('there are games to check', () => {
  assert.ok(games.length >= 4, games.join(','));
});

for (const game of games) {
  test(`${game}: ships exactly one self-contained file`, () => {
    const extra = walk(path.join(ROOT, game)).filter(f =>
      f !== 'index.html' && !f.startsWith('src/') && !f.startsWith('tests/') && !/^[\w-]+\.py$/.test(f) && f !== 'README.md');
    assert.deepEqual(extra, [], `${game}/ may only hold index.html plus src/, tests/, build scripts and a README`);
    const problems = check(`${game}/index.html`);
    assert.deepEqual(problems, [], `${game}/index.html:\n  ${problems.join('\n  ')}`);
  });

  test(`${game}: has a test suite and a ?test self-test`, () => {
    const tests = fs.existsSync(path.join(ROOT, game, 'tests')) ? fs.readdirSync(path.join(ROOT, game, 'tests')).filter(f => f.endsWith('.test.js')) : [];
    assert.ok(tests.length > 0, `${game}/tests/ needs at least one *.test.js`);
    const html = fs.readFileSync(path.join(ROOT, game, 'index.html'), 'utf8');
    assert.match(html, /function selfTest\(/, 'expose a selfTest() for ?test');
    assert.match(html, /q\.has\('test'\)/, 'run the self-test when the URL has ?test');
    assert.match(html, /q\.has\('seed'\)/, 'support ?seed= for reproducible play');
  });

  test(`${game}: is listed on the landing page and in the README`, () => {
    assert.match(fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8'), new RegExp(`href="${game}/"`));
    assert.match(fs.readFileSync(path.join(ROOT, 'README.md'), 'utf8'), new RegExp('`' + game + '/`'));
  });
}

test('landing page follows the same rules', () => {
  const problems = check('index.html');
  assert.deepEqual(problems, [], problems.join('\n'));
});

test('the policy check catches violations', () => {
  const tmp = 'tests/.policy-probe.html';
  const base = `<!DOCTYPE html><html><head><meta charset="utf-8">${CSP}<meta name="viewport" content="x"><title>t</title><style></style></head><body>`;
  const bad = [
    '<script src="https://cdn.example.com/x.js"></script>',
    '<script>fetch("/score")</script>',
    '<link rel="stylesheet" href="style.css">',
    '<img src="ad.png">',
    '<style>body{background:url(https://example.com/a.png)}</style>',
    '<style>body{background:url(a.png)}</style>',
    '<script>alert("hi")</script>',
    '<ins class="adsbygoogle"></ins>',
    '<p>see example.com/page for more at https://example.com/x</p>',
    '<script>new WebSocket("wss://x")</script>',
    '<script>const u = "https://example.com/hands/" + key;</script>',
    '<script>const u = "http://bjtheorem.com/hands";</script>',
    '<a href="https://bjtheorem.com/hands" target="_blank">analysis</a>',
    '<a href="https://bjtheorem.com/hands" target="_blank" rel="noopener">analysis</a>'
  ];
  try {
    for (const b of bad) {
      fs.writeFileSync(path.join(ROOT, tmp), base + b + '</body></html>');
      assert.ok(check(tmp).length > 0, 'not caught: ' + b);
    }
    fs.writeFileSync(path.join(ROOT, tmp), base + '<a href="https://github.com/">source</a><link rel="icon" href="data:,"></body></html>');
    assert.deepEqual(check(tmp), []);
    fs.writeFileSync(path.join(ROOT, tmp), base + '<a target="_blank" rel="noopener noreferrer" href="https://bjtheorem.com/hands"></a><script>const L = {"base":"https://bjtheorem.com"}; getReasoningUrl(x);</script></body></html>');
    assert.deepEqual(check(tmp), [], 'reference-site links and data are allowed');
    fs.writeFileSync(path.join(ROOT, tmp), base.replace(CSP, '') + '</body></html>');
    assert.ok(check(tmp).some(p => /Content-Security-Policy/.test(p)));
  } finally { fs.rmSync(path.join(ROOT, tmp), { force: true }); }
});
