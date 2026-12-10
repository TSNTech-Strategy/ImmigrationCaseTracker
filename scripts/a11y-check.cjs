// Automated WCAG 2.1 AA check (axe-core) of the public pages, light and dark.
// Run against a production build: npx next start -p 3100, then npm run a11y.
const { chromium } = require('playwright');
const fs = require('fs');
const axe = fs.readFileSync(process.cwd() + '/node_modules/axe-core/axe.min.js', 'utf8');
const pages = ['/', '/pricing', '/how-it-works', '/privacy', '/terms', '/system-status', '/login', '/signup', '/status-guide', '/resources'];
(async () => {
  const b = await chromium.launch();
  let total = 0;
  for (const scheme of ['light', 'dark']) for (const p of pages) {
    const pg = await b.newPage({ colorScheme: scheme });
    const r = await pg.goto((process.env.A11Y_BASE_URL || 'http://localhost:3100') + p, { waitUntil: 'networkidle' });
    await pg.addScriptTag({ content: axe });
    const res = await pg.evaluate(() => axe.run(document, { runOnly: ['wcag2a', 'wcag2aa', 'wcag21aa'] }));
    const v = res.violations;
    total += v.length;
    console.log(`${scheme} ${p} [${r.status()}]: ${v.length ? v.map(x => `${x.id}(${x.nodes.length}) ${x.nodes[0].target.join(' ')}`).join('; ') : 'ok'}`);
    await pg.close();
  }
  await b.close();
  process.exit(total ? 1 : 0);
})();
