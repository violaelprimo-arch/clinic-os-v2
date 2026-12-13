// Capture real UI for product videos with Playwright (Chromium).
// node capture.mjs <url> <out_dir> [--w 1440] [--h 900] [--scale 2] [--scroll] [--dark] [--selector ".card,.hero"] [--wait 1500]
import {chromium} from 'playwright';
import fs from 'node:fs';
import path from 'node:path';

const [url, outDir = 'captures', ...rest] = process.argv.slice(2);
if (!url) { console.error('usage: node capture.mjs <url> <out_dir> [flags]'); process.exit(1); }
const flag = (n, d) => { const i = rest.indexOf(`--${n}`); return i === -1 ? d : (rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[i + 1] : true); };
const W = +flag('w', 1440), H = +flag('h', 900), S = +flag('scale', 2), wait = +flag('wait', 1500);
fs.mkdirSync(outDir, {recursive: true});

const browser = await chromium.launch(process.env.CHROME_PATH ? {executablePath: process.env.CHROME_PATH} : {});
const ctx = await browser.newContext({
  viewport: {width: W, height: H}, deviceScaleFactor: S, colorScheme: flag('dark', false) ? 'dark' : 'light',
  recordVideo: flag('scroll', false) ? {dir: outDir, size: {width: W, height: H}} : undefined,
});
const page = await ctx.newPage();
await page.goto(url, {waitUntil: 'networkidle'});
await page.waitForTimeout(wait);
await page.screenshot({path: path.join(outDir, 'viewport.png')});
await page.screenshot({path: path.join(outDir, 'fullpage.png'), fullPage: true});
const sel = flag('selector', '');
if (sel) {
  let i = 0;
  for (const s of String(sel).split(',')) {
    for (const el of await page.locator(s.trim()).all()) await el.screenshot({path: path.join(outDir, `el_${i++}.png`)});
  }
}
if (flag('scroll', false)) {
  const total = await page.evaluate(() => document.body.scrollHeight);
  for (let y = 0; y < total; y += 8) { await page.evaluate((v) => window.scrollTo(0, v), y); await page.waitForTimeout(16); }
}
await ctx.close(); await browser.close();
console.log('captured ->', outDir);
