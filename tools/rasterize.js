// usage: node rasterize.js in.svg out.png  (rasterizes a 4800x3200 sheet)
const { chromium } = require('playwright');
const fs = require('fs');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ viewport: { width: 4800, height: 3200 } });
  for (let i = 2; i < process.argv.length; i += 2) {
    const svg = fs.readFileSync(process.argv[i], 'utf8');
    await p.setContent(`<html><body style="margin:0;background:#fff">${svg}</body></html>`);
    await p.screenshot({ path: process.argv[i + 1], clip: { x: 0, y: 0, width: 4800, height: 3200 } });
  }
  await b.close();
})();
