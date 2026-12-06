import puppeteer from 'puppeteer-core';
const b = await puppeteer.launch({ executablePath: '/usr/bin/google-chrome', headless: 'new',
  args: ['--no-sandbox','--disable-dev-shm-usage','--font-render-hinting=none','--hide-scrollbars'] });
const p = await b.newPage();
const errs = [];
p.on('pageerror', e => errs.push('PAGEERROR: ' + e.message));
await p.setViewport({ width: 360, height: 800, deviceScaleFactor: 3, isMobile: true, hasTouch: true });
await p.goto('http://127.0.0.1:8899/index.html', { waitUntil: 'networkidle2' });
await new Promise(r => setTimeout(r, 1000));
await p.evaluate(() => {
  const ids = S.items.map(i => i.id);
  S.recent = [ids[0], ids[1], ids[3], ids[7]];
  S.resume = { [ids[0]]: 96000 };
  S.playlists = [{ id: 'pl1', name: 'قرآن الفجر', ids: [ids[0], ids[2]] }];
  P.prefsSet({ recent: S.recent, resume: S.resume, playlists: S.playlists });
  render();
});
await new Promise(r => setTimeout(r, 2800));
await p.evaluate(() => document.querySelector('#toast').classList.remove('on'));
await p.screenshot({ path: '/downloads/watr-home.png' });
await p.evaluate(() => {
  S.queue = S.items.filter(i => i.kind === 'audio');
  S.qi = 1; S.playing = S.queue[1]; S.isPlaying = true; S.pos = 96000; S.dur = 187000;
  openPlayer();
});
await new Promise(r => setTimeout(r, 1200));
await p.screenshot({ path: '/downloads/watr-player.png' });
console.log('errors:', errs.length ? errs.join(' | ') : 'none');
await b.close();
