// Zabbix-thema testen: schermafdrukken + contrastcheck op de belangrijkste pagina's.
//
//   docker compose -f scripts/themes/zabbix/compose.yml up -d     (Zabbix 8.0 op :8089; 7.0/7.4: tag in compose.yml aanpassen)
//   python3 scripts/themes/zabbix/demo.py                          (hosts + problemen van elke ernst)
//   node scripts/themes/zabbix/testen.cjs <label> <blue|dark> themes/modules/alg-kern.css,themes/apps/alg-zabbix.css,themes/algemeen.js
//
// Draai vanuit de repo-root. De stylesheets komen net voor </head>, zoals de sub_filter van NPM.
// Uitvoer: zabbix-test/<label>-<pagina>.png en <label>-contrast.txt (tekst onder 4.5:1).
// Een andere Zabbix: BASE=http://host:poort/ (Admin/zabbix). PAGES=dashboard,problemen beperkt.
const { chromium } = require('playwright'); // of: npx -p playwright node ...
const fs = require('node:fs');
const [label, ztheme, cssArg] = process.argv.slice(2);
const css = (cssArg && cssArg !== '-') ? cssArg.split(',') : [];
const BASE = process.env.BASE || 'http://localhost:8089/';
const pages = {
  dashboard: 'zabbix.php?action=dashboard.view&dashboardid=1',
  problemen: 'zabbix.php?action=problem.view&filter_reset=1',
  hosts: 'zabbix.php?action=host.view',
  latest: 'zabbix.php?action=latest.view&hostids[]=10084&filter_set=1',
  rijen: 'zabbix.php?action=problem.view&filter_set=1&highlight_row=1&compact_view=1&show_timeline=0',
  hostedit: 'zabbix.php?action=host.edit&hostid=10084',
  config: 'zabbix.php?action=host.list',
  items: 'zabbix.php?action=item.list&context=host&filter_set=1&filter_hostids[]=10084',
  trigger: 'zabbix.php?action=trigger.list&context=host&filter_set=1&filter_hostids[]=10084',
  templates: 'zabbix.php?action=template.list',
  mediatypes: 'zabbix.php?action=mediatype.list',
};
const CONTRAST = () => {
  const parse = s => { const m = s.match(/rgba?\(([^)]+)\)/); if (!m) return null; const v = m[1].split(/[ ,\/]+/).filter(Boolean).map(Number); return [v[0],v[1],v[2],v.length>3?v[3]:1]; };
  const lum = c => { const f = x => { x/=255; return x<=0.03928? x/12.92 : Math.pow((x+0.055)/1.055,2.4); }; return 0.2126*f(c[0])+0.7152*f(c[1])+0.0722*f(c[2]); };
  const mix = (top, bot) => [0,1,2].map(i => top[i]*top[3] + bot[i]*(1-top[3])).concat([1]);
  const bgOf = el => { const lagen=[]; let e=el; while (e && e.nodeType===1) { const cs=getComputedStyle(e); if (cs.backgroundImage!=='none' && !/gradient/.test(cs.backgroundImage)) return null; const c=parse(cs.backgroundColor); if (c && c[3]>0) { lagen.push(c); if (c[3]>=0.99) break; } e=e.parentElement; } let b=[20,20,20,1]; for (let i=lagen.length-1;i>=0;i--) b=mix(lagen[i], b); return b; };
  const fout=[]; let n=0;
  for (const el of document.querySelectorAll('body *')) {
    if (el.closest('.leaflet-container, svg, canvas')) continue;
    const eigen=[...el.childNodes].some(t=>t.nodeType===3 && t.textContent.trim()); if (!eigen) continue;
    const r=el.getBoundingClientRect(); if (!r.width || !r.height || r.bottom<0 || r.top>innerHeight) continue;
    const cs=getComputedStyle(el); if (cs.visibility==='hidden' || +cs.opacity===0) continue;
    if (el.matches(':disabled, [disabled], .disabled, .btn:disabled')) continue;
    const fg=parse(cs.color), bg=bgOf(el); if (!fg || !bg) continue; n++;
    const f=mix(fg,bg); const L1=lum(f), L2=lum(bg); const ratio=(Math.max(L1,L2)+0.05)/(Math.min(L1,L2)+0.05);
    if (ratio<4.5) fout.push(ratio.toFixed(1)+' '+el.tagName.toLowerCase()+'.'+[...el.classList].join('.')+' "'+el.textContent.trim().slice(0,30)+'" '+cs.color+' op rgb('+bg.slice(0,3).map(Math.round)+')');
  }
  return {n, fout};
};
const rapport = [];
fs.mkdirSync('zabbix-test', { recursive: true });
(async () => {
  const b = await chromium.launch();
  const ctx = await b.newContext({ viewport: { width: 1600, height: 1000 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  await p.goto(BASE + 'index.php');
  await p.fill('#name', 'Admin'); await p.fill('#password', 'zabbix');
  if (css.length) {
    await ctx.route('**/*', async (route) => {
      const req = route.request();
      const u = req.url();
      if (u.startsWith('http://css.local/')) {
        const f = u.replace('http://css.local/', '');
        return route.fulfill({ path: f, contentType: f.endsWith('.js') ? 'application/javascript' : 'text/css' });
      }
      if (req.resourceType() !== 'document') return route.continue();
      const resp = await route.fetch();
      let body = await resp.text();
      const links = css.filter(f => f.endsWith('.css')).map(f => `<link rel="stylesheet" href="http://css.local/${f}">`).join('');
      const js = css.filter(f => f.endsWith('.js')).map(f => `<script src="http://css.local/${f}" defer></script>`).join('');
      body = body.replace('</head>', links + js + '</head>');
      return route.fulfill({ response: resp, body });
    });
  }
  // login screenshot first
  await p.goto(BASE + 'index.php?reconnect=1').catch(()=>{});
  await p.waitForTimeout(800);
  await p.screenshot({ path: `zabbix-test/${label}-login.png` });
  await p.fill('#name', 'Admin'); await p.fill('#password', 'zabbix');
  await p.click('#enter');
  await p.waitForLoadState('networkidle');
  // thema van de gebruiker zetten via API
  if (ztheme && ztheme !== 'none') {
    const theme = ztheme === 'blue' ? 'blue-theme' : 'dark-theme';
    const tok = await (await ctx.request.post(BASE + 'api_jsonrpc.php', { data: { jsonrpc: '2.0', method: 'user.login', params: { username: 'Admin', password: 'zabbix' }, id: 1 } })).json();
    await ctx.request.post(BASE + 'api_jsonrpc.php', { headers: { Authorization: 'Bearer ' + tok.result }, data: { jsonrpc: '2.0', method: 'user.update', params: { userid: '1', theme }, id: 2 } });
  }
  const only = process.env.PAGES ? process.env.PAGES.split(',') : Object.keys(pages);
  for (const k of only) {
    await p.goto(BASE + pages[k]);
    await p.waitForLoadState('networkidle').catch(()=>{});
    await p.waitForTimeout(2500);
    await p.screenshot({ path: `zabbix-test/${label}-${k}.png` });
    // onderkant met de paginering (lange lijsten zoals templates en latest data)
    const paging = await p.$('.table-paging, .datatable-footer, .paging-btn-container');
    if (paging) {
      await paging.scrollIntoViewIfNeeded();
      await p.screenshot({ path: `zabbix-test/${label}-${k}-onder.png` });
    }
    const slecht = await p.evaluate(CONTRAST);
    rapport.push(`${k}: ${slecht.n} tekstelementen, ${slecht.fout.length} onder 4.5:1` + slecht.fout.slice(0,6).map(f=>'\n   '+f).join(''));
  }
  fs.writeFileSync(`zabbix-test/${label}-contrast.txt`, rapport.join('\n')+'\n'); console.log(rapport.join('\n'));
  await b.close();
})();
