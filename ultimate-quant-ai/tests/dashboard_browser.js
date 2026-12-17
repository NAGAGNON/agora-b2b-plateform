/* eslint-disable @typescript-eslint/no-require-imports -- script Node autonome (CommonJS) lancé par pytest ; NODE_PATH ne fonctionne qu'avec require() */
// Contrôles en navigateur réel (Chromium) du tableau de bord. Lancé par tests/test_dashboard_browser.py ; ne sert à rien seul.
// usage : node dashboard_browser.js <base> <token> <live|stale|offline>
const { chromium } = require('playwright');

const [base, token, mode] = process.argv.slice(2);
const PAGES = ['vue', 'marches', 'decisions', 'positions', 'risque', 'journal', 'parametres'];
const failures = [];
const check = (ok, msg) => { if (!ok) failures.push(msg); };

(async () => {
  const browser = await chromium.launch();
  for (const [name, vp, mobile] of [['bureau', { width: 1280, height: 900 }, false], ['telephone', { width: 390, height: 844 }, true]]) {
    const ctx = await browser.newContext({ viewport: vp, hasTouch: mobile, isMobile: mobile });
    const p = await ctx.newPage();
    const errs = [];
    p.on('console', m => { if (m.type() === 'error') errs.push(m.text().slice(0, 160)); });
    p.on('pageerror', e => errs.push('pageerror: ' + e.message));
    await p.goto(base + '/');
    await p.fill('#token', token);
    await p.click('#login-form button[type=submit]');
    await p.waitForSelector('#app:not([hidden])');

    for (const id of PAGES) {
      await p.evaluate(i => { location.hash = '#/' + i; }, id);
      await p.waitForTimeout(900);
      const r = await p.evaluate(() => ({
        overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        text: document.querySelector('#view').innerText,
        pill: document.querySelector('#fresh').textContent,
        stale: document.querySelector('#view').classList.contains('is-stale'),
        banner: document.querySelector('#banner').hidden ? '' : document.querySelector('#banner').textContent,
        env: document.querySelector('#env-top').textContent,
        bottomNav: getComputedStyle(document.querySelector('#nav-bottom')).display,
        sideNav: getComputedStyle(document.querySelector('.sidebar')).display,
      }));
      check(r.overflow <= 1, `${name}/${id}: débordement horizontal de ${r.overflow}px`);
      check(r.text.trim().length > 40, `${name}/${id}: page vide`);
      check(r.env.length > 3, `${name}/${id}: l'environnement n'est pas affiché`);
      if (mobile) check(r.bottomNav !== 'none' && r.sideNav === 'none', `${name}: navigation mobile attendue (barre du bas, pas de menu latéral)`);
      else check(r.sideNav !== 'none' && r.bottomNav === 'none', `${name}: navigation bureau attendue (menu latéral)`);
      if (mode === 'live') {
        check(r.pill.startsWith('En direct'), `${name}/${id}: pastille « En direct » attendue, obtenu « ${r.pill} »`);
        check(!r.stale, `${name}/${id}: page marquée ancienne alors que le robot est en direct`);
      }
      if (mode === 'stale') {
        check(/anciennes/.test(r.pill), `${name}/${id}: pastille « Données anciennes » attendue, obtenu « ${r.pill} »`);
        check(r.stale && /arrêté/.test(r.banner), `${name}/${id}: bandeau « robot arrêté » et atténuation attendus`);
      }
      if (id === 'positions' && mode === 'live') {
        check(r.text.includes('STOP ÉMULÉ — Aucune garantie de protection lorsque le robot est arrêté ou aveugle.'), `${name}: mention obligatoire « STOP ÉMULÉ » absente`);
      }
    }

    if (mode === 'live') {
      // XSS : les charges injectées dans la base (alertes, symboles, décisions) doivent s'afficher comme du texte, sans rien exécuter.
      const xss = await p.evaluate(() => ({ fired: window.__xss === 1, injected: document.querySelectorAll('#view img[src="x"], #view [data-pwn]').length }));
      check(!xss.fired && xss.injected === 0, `${name}: une charge XSS a été interprétée (${JSON.stringify(xss)})`);
      await p.evaluate(() => { location.hash = '#/risque'; });
      await p.waitForTimeout(700);
      const shown = await p.evaluate(() => document.querySelector('#view').innerText);
      check(shown.includes('<img src=x onerror'), `${name}: la charge XSS devrait être visible comme texte brut`);
      // tableau de bord en lecture seule : aucun contrôle de trading ni de contrôle du robot
      for (const id of PAGES) {
        await p.evaluate(i => { location.hash = '#/' + i; }, id);
        await p.waitForTimeout(500);
        const btns = await p.evaluate(() => Array.from(document.querySelectorAll('#view button, #sheet button')).map(b => b.textContent.trim().toLowerCase()));
        for (const b of btns) check(!/(acheter|vendre|retrait|retirer|trading réel|kill|arrêt d'urgence|démarrer|stopper)/.test(b), `${name}/${id}: bouton interdit « ${b} »`);
      }
    }

    if (mode === 'offline') {
      await p.route('**/api/d/**', r => r.abort());
      await p.evaluate(() => { location.hash = '#/risque'; });
      await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
      await p.evaluate(() => window.dispatchEvent(new Event('online')));
      await p.waitForTimeout(1500);
      const pill = await p.evaluate(() => document.querySelector('#fresh').textContent);
      const ban = await p.evaluate(() => document.querySelector('#banner').textContent);
      check(/Connexion indisponible/.test(pill), `${name}: pastille « Connexion indisponible » attendue, obtenu « ${pill} »`);
      check(/anciennes|indisponible/.test(ban), `${name}: bandeau « données anciennes / connexion indisponible » attendu`);
    }

    const real = mode === 'offline' ? errs.filter(e => !/Failed to load resource/.test(e)) : errs;      // en mode hors ligne, les requêtes avortées volontairement sont journalisées par Chromium
    check(real.length === 0, `${name}: erreurs console/CSP : ${JSON.stringify([...new Set(real)].slice(0, 3))}`);
    await ctx.close();
  }
  await browser.close();
  if (failures.length) { console.error(failures.join('\n')); process.exit(1); }
  console.log('OK ' + mode);
})().catch(e => { console.error('CRASH ' + e.message); process.exit(2); });
