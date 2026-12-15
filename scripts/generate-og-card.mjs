import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { chromium } from 'playwright'

const root = process.cwd()
const logo = (await readFile(resolve(root, 'public/yeti-logo.png'))).toString('base64')
const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><style>
  *{box-sizing:border-box} html,body{margin:0;width:1200px;height:630px;overflow:hidden}
  body{font-family:"Plus Jakarta Sans",Arial,sans-serif;color:#0c2d48;background:linear-gradient(128deg,#effaff 0%,#dff3ff 52%,#f9fdff 100%)}
  .glow{position:absolute;border-radius:50%;filter:blur(2px);background:#bae6fd;opacity:.42}
  .glow.a{width:290px;height:290px;right:72px;top:-95px}.glow.b{width:220px;height:220px;left:-88px;bottom:-100px}
  .card{position:absolute;inset:30px;border:1px solid rgba(125,211,252,.8);border-radius:34px;background:rgba(255,255,255,.86);box-shadow:0 24px 70px rgba(56,150,195,.16);padding:50px 58px;overflow:hidden}
  .brand{display:flex;align-items:center;gap:20px}.logo{width:104px;height:104px;object-fit:contain;border-radius:27px;background:#f0f9ff;padding:8px}
  .eyebrow{font-size:17px;font-weight:800;letter-spacing:1.8px;color:#0284c7;text-transform:uppercase}
  h1{font-size:58px;line-height:1.03;letter-spacing:-1.8px;margin:12px 0 10px;font-weight:800}
  .subtitle{font-size:23px;color:#476b8a;font-weight:600;margin:0}
  .rule{width:90px;height:5px;border-radius:4px;background:linear-gradient(90deg,#0ea5e9,#38bdf8);margin:30px 0 25px}
  .badges{display:flex;gap:10px;flex-wrap:wrap;max-width:930px}.badge{border:1px solid #bae6fd;border-radius:999px;background:#f3fbff;color:#176b91;padding:11px 15px;font-size:15px;font-weight:800}
  .foot{position:absolute;left:58px;bottom:37px;color:#476b8a;font-size:15px;font-weight:700;letter-spacing:.1px}
  .snow{position:absolute;color:#7dd3fc;opacity:.65;font-size:26px}.s1{right:95px;top:160px}.s2{right:210px;bottom:112px;font-size:18px}.s3{left:660px;top:62px;font-size:18px}
</style></head><body>
<div class="glow a"></div><div class="glow b"></div><main class="card">
  <div class="brand"><img class="logo" src="data:image/png;base64,${logo}" alt="YetiPure Yeti logo"><div class="eyebrow">A global Yeti community</div></div>
  <h1>YetiPure — Proof of Purity</h1><p class="subtitle">Global community impact feed on Sui &amp; Walrus · Live Pilot #1</p><div class="rule"></div>
  <div class="badges"><span class="badge">Sui Move 2024</span><span class="badge">Walrus Storage</span><span class="badge">Post-Quantum Ready</span><span class="badge">8 Languages</span></div>
  <div class="foot">Clean water. Cleaner communities. Proof anyone can check.</div>
  <span class="snow s1">❄</span><span class="snow s2">✦</span><span class="snow s3">✧</span>
</main></body></html>`

const browser = await chromium.launch({ headless: true })
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 })
  await page.setContent(html, { waitUntil: 'load' })
  await page.locator('.logo').waitFor({ state: 'visible' })
  await page.screenshot({ path: resolve(root, 'public/og-card.png'), type: 'png' })
  const dimensions = await page.locator('body').evaluate((element) => ({ width: element.clientWidth, height: element.clientHeight }))
  if (dimensions.width !== 1200 || dimensions.height !== 630) throw new Error('OpenGraph card has unexpected dimensions.')
  console.log('Generated public/og-card.png at 1200×630.')
} finally {
  await browser.close()
}
