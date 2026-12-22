import { spawn } from 'node:child_process';
import { webkit } from 'playwright';
const U = 'http://localhost:4199/so-tay/';
const server = spawn('node', ['probe/server.mjs'], { stdio: 'inherit' });
await new Promise((r) => setTimeout(r, 1000));
const open = () => webkit.launchPersistentContext('/tmp/wk', {});
let c = await open();
let p = await c.newPage();
p.on('console', (m) => console.log('CONSOLE', m.text()));
p.on('pageerror', (e) => console.log('ERR', e.message));
await p.goto(U);
await p.waitForTimeout(4000);
console.log('SW', JSON.stringify(await p.evaluate(async () => {
  const g = await navigator.serviceWorker?.getRegistration();
  const o = {};
  for (const k of await caches.keys()) o[k] = (await (await caches.open(k)).keys()).length;
  return { has: 'serviceWorker' in navigator, active: g?.active?.state, waiting: g?.waiting?.state, installing: g?.installing?.state, caches: o };
})));
server.kill();
await new Promise((r) => setTimeout(r, 500));
for (const mode of ['cùng phiên', 'mở lại trình duyệt']) {
  if (mode !== 'cùng phiên') { await c.close(); c = await open(); }
  p = await c.newPage();
  p.on('pageerror', (e) => console.log('ERR', e.message));
  let e = 'ok';
  await p.goto(U, { timeout: 10000 }).catch((x) => { e = x.message.split('\n')[0]; });
  await p.waitForTimeout(1500);
  console.log('OFFLINE', mode, e, JSON.stringify((await p.locator('body').innerText().catch(String)).slice(0, 120)));
}
await c.close();
