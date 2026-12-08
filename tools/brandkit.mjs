// Brand kit extractor: opens a company's website in headless Edge and saves what
// TheBar needs to make on-brand samples for them.
//
//   node tools/brandkit.mjs <website-url> <slug>
//
// Writes playbook/companies/assets/<slug>/:
//   brand.json     name, logo file, colours (with roles), fonts, tagline, nav items
//   logo.svg|png   the site's logo (inline SVG serialized, or the <img> downloaded)
//   homepage.jpg   above-the-fold screenshot (reference for style and layout)
//   fullpage.jpg   full-page screenshot, capped in height
//
// Only reads public pages, like a normal visitor. No logins, no forms.
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [url, slug] = process.argv.slice(2);
if (!url || !slug) {
  console.error('usage: node tools/brandkit.mjs <website-url> <slug>');
  process.exit(1);
}
const OUT = path.join(ROOT, 'playbook/companies/assets', slug);
fs.mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ channel: 'msedge' });
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
  deviceScaleFactor: 2,
  userAgent:
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 Edg/140.0',
});
const page = await context.newPage();

try {
  await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(1500); // let intro animations settle
  // close the most common cookie banners without accepting tracking when a "reject" exists
  for (const label of ['Reject all', 'Reject', 'Decline', 'Necessary only', 'Only necessary', 'Close']) {
    const btn = page.getByRole('button', { name: label, exact: false }).first();
    if (await btn.isVisible().catch(() => false)) { await btn.click().catch(() => {}); break; }
  }

  const data = await page.evaluate(() => {
    const vis = (el) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none' && +s.opacity > 0.05;
    };
    const abs = (u) => { try { return new URL(u, location.href).href; } catch { return null; } };

    // ---- logo -------------------------------------------------------------
    // score every visible image/svg near the top: logos sit top-left, link home,
    // are wide-ish and short, and often say "logo" somewhere
    const looksLogo = (el) => /logo|brand/i.test([el.id, el.className?.baseVal ?? el.className, el.getAttribute('alt'), el.getAttribute('src'), el.getAttribute('aria-label'), el.closest('a')?.className, el.closest('a')?.getAttribute('aria-label')].join(' '));
    const homeLink = (el) => {
      const a = el.closest('a'); if (!a) return false;
      try { const u = new URL(a.href, location.href); return u.host === location.host && (u.pathname === '/' || u.pathname === '' || /^\/(index|home)/i.test(u.pathname)); } catch { return false; }
    };
    const scored = [...document.querySelectorAll('img, svg')]
      .filter((el) => vis(el) && !el.parentElement?.closest('svg'))
      .map((el) => {
        const r = el.getBoundingClientRect();
        if (r.top > 160 || r.width < 24 || r.height < 10 || r.width > 480 || r.height > 160) return null;
        let s = 0;
        if (homeLink(el)) s += 5;
        if (looksLogo(el)) s += 3;
        if (r.left < innerWidth * 0.35) s += 3;
        if (r.top < 90) s += 2;
        if (r.width >= 60 && r.width <= 420 && r.height <= 140) s += 2;
        if (r.width / r.height > 1.8) s += 1; // wordmarks are wide
        return { el, s, area: r.width * r.height };
      })
      .filter(Boolean)
      .sort((a, b) => b.s - a.s || b.area - a.area);
    // an svg icon next to a wordmark: if the best hit sits inside a home link, capture the whole link
    let logoEl = scored[0]?.el || null;
    let boxEl = logoEl;
    if (logoEl && homeLink(logoEl)) {
      const a = logoEl.closest('a'); const ar = a.getBoundingClientRect();
      if (ar.width < 480 && ar.height < 160) boxEl = a;
    }
    // no image/svg logo (CSS background, mask or styled text): use the top-left home link itself
    if (!logoEl) {
      const link = [...document.querySelectorAll('a')].filter((x) => vis(x) && homeLink(x)).map((x) => ({ x, r: x.getBoundingClientRect() }))
        .filter(({ r }) => r.top < 160 && r.left < innerWidth * 0.4 && r.width >= 24 && r.width <= 480 && r.height <= 160)
        .sort((p, q) => p.r.top - q.r.top || p.r.left - q.r.left)[0];
      if (link) { boxEl = link.x; logoEl = link.x; }
    }
    let logo = null;
    if (logoEl) {
      const r = logoEl.getBoundingClientRect();
      // the clip used for the pixel-exact screenshot of the logo (always made)
      boxEl.setAttribute('data-bk-logo', '1');
      const br = boxEl.getBoundingClientRect();
      window.__logoBox = { x: br.left + scrollX, y: br.top + scrollY, width: br.width, height: br.height };
      // what's behind it, so TheBar knows if the logo is a light-on-dark version
      let bgEl = boxEl, bg = 'rgba(0, 0, 0, 0)';
      while (bgEl && /rgba\(0, 0, 0, 0\)|transparent/.test(bg)) { bg = getComputedStyle(bgEl).backgroundColor; bgEl = bgEl.parentElement; }
      const m = bg.match(/\d+/g); const onDark = m ? (0.2126 * m[0] + 0.7152 * m[1] + 0.0722 * m[2]) / 255 < 0.4 : false;
      if (logoEl.tagName.toLowerCase() === 'svg') {
        const clone = logoEl.cloneNode(true);
        clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        // Framer/Webflow logos often <use href="#id"> a symbol defined elsewhere: inline it
        for (const use of clone.querySelectorAll('use')) {
          const id = (use.getAttribute('href') || use.getAttribute('xlink:href') || '').replace(/^#/, '');
          const ref = id && document.getElementById(id);
          if (!ref) continue;
          const g = document.createElementNS('http://www.w3.org/2000/svg', 'g');
          g.innerHTML = ref.tagName.toLowerCase() === 'symbol' ? ref.innerHTML : ref.outerHTML;
          use.replaceWith(g);
        }
        clone.removeAttribute('style');
        clone.setAttribute('width', Math.round(r.width));
        clone.setAttribute('height', Math.round(r.height));
        // bake the computed fill into the clone so the file isn't black when CSS is gone
        const fill = getComputedStyle(logoEl).fill || getComputedStyle(logoEl).color;
        if (!clone.getAttribute('fill') && fill && fill !== 'none') clone.setAttribute('fill', fill);
        if (!clone.getAttribute('viewBox')) clone.setAttribute('viewBox', `0 0 ${Math.round(r.width)} ${Math.round(r.height)}`);
        logo = { kind: 'svg', svg: clone.outerHTML, width: r.width, height: r.height, onDark };
      } else if (logoEl.tagName.toLowerCase() === 'a') {
        logo = { kind: 'link', text: logoEl.innerText.trim(), width: r.width, height: r.height, onDark };
      } else {
        logo = { kind: 'img', src: abs(logoEl.currentSrc || logoEl.src), alt: logoEl.alt || '', width: r.width, height: r.height, onDark };
      }
    }
    const icons = [...document.querySelectorAll('link[rel*="icon" i]')].map((l) => ({ rel: l.rel, sizes: l.sizes?.value || '', href: abs(l.href) }));
    const meta = (n) => document.querySelector(`meta[property="${n}"], meta[name="${n}"]`)?.content || '';

    // ---- colours, weighted by visible area -------------------------------
    const parse = (c) => {
      const m = c && c.match(/rgba?\(([^)]+)\)/);
      if (!m) return null;
      const [r, g, b, a = 1] = m[1].split(/[ ,/]+/).filter(Boolean).map(Number);
      if (a < 0.5) return null;
      return [r, g, b];
    };
    const hex = ([r, g, b]) => '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
    const tally = {};
    const add = (c, w, role) => {
      const p = parse(c); if (!p) return;
      const h = hex(p);
      tally[h] ??= { hex: h, weight: 0, roles: {} };
      tally[h].weight += w;
      tally[h].roles[role] = (tally[h].roles[role] || 0) + w;
    };
    const vh = innerHeight * 3; // first three screens
    for (const el of document.querySelectorAll('body *')) {
      if (!vis(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.top > vh) continue;
      const s = getComputedStyle(el);
      const area = Math.min(r.width * r.height, innerWidth * innerHeight) / 1000;
      add(s.backgroundColor, area, 'background');
      const isBtn = el.matches('button, a[class*="btn" i], a[class*="button" i], [role="button"], input[type="submit"]');
      if (isBtn) add(s.backgroundColor, 400, 'button');
      if (el.matches('a')) add(s.color, 30, 'link');
      if (el.matches('h1,h2,h3')) add(s.color, 60, 'heading');
      if (el.matches('p, li')) add(s.color, Math.min(el.innerText.length, 400) / 10, 'text');
      if (s.borderTopWidth !== '0px' && s.borderTopStyle !== 'none') add(s.borderTopColor, 2, 'border');
    }
    add(getComputedStyle(document.body).backgroundColor, 5000, 'page');
    const themeColor = meta('theme-color');

    // ---- fonts ------------------------------------------------------------
    const fontOf = (sel) => { const el = document.querySelector(sel); return el && vis(el) ? getComputedStyle(el).fontFamily : null; };
    const fonts = {
      body: fontOf('main p, section p, p') || getComputedStyle(document.body).fontFamily,
      loaded: [...new Set([...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replace(/["']/g, '')))].slice(0, 12),
      h1: fontOf('h1'), h2: fontOf('h2'), nav: fontOf('nav a, header a'), button: fontOf('button, a[class*="btn" i]'),
    };
    const fontLinks = [...document.querySelectorAll('link[href*="fonts.googleapis"], link[href*="typekit"], link[href*="fonts.bunny"]')].map((l) => l.href);
    const radius = (() => { const b = document.querySelector('button, a[class*="btn" i]'); return b ? getComputedStyle(b).borderRadius : null; })();

    // ---- copy ---------------------------------------------------------------
    const text = (sel, n = 6) => [...document.querySelectorAll(sel)].filter(vis).map((e) => e.innerText.trim().replace(/\s+/g, ' ')).filter((t) => t && t.length < 140).slice(0, n);
    return {
      url: location.href,
      title: document.title,
      description: meta('description') || meta('og:description'),
      siteName: meta('og:site_name'),
      ogImage: abs(meta('og:image')),
      themeColor,
      logo, icons,
      colors: Object.values(tally).sort((a, b) => b.weight - a.weight).slice(0, 24),
      fonts, fontLinks, buttonRadius: radius,
      h1: text('h1', 3), h2: text('h2', 8), nav: text('header nav a, nav a', 10), buttons: text('button, a[class*="btn" i], a[class*="button" i]', 8),
    };
  });

  // ---- classify colours into a palette ------------------------------------
  const lum = (h) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16) / 255); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const sat = (h) => { const v = [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)); return (Math.max(...v) - Math.min(...v)) / 255; };
  // greys, near-black "ink" and near-white are not accents
  const neutral = (h) => sat(h) < 0.12 || lum(h) < 0.05 || lum(h) > 0.93;
  const byRole = (role) => data.colors.filter((c) => c.roles[role]).sort((a, b) => b.roles[role] - a.roles[role]);
  const accents = data.colors.filter((c) => !neutral(c.hex)).sort((a, b) => (b.roles.button || 0) + b.weight / 10 - ((a.roles.button || 0) + a.weight / 10));
  const palette = {
    background: byRole('page')[0]?.hex || byRole('background')[0]?.hex,
    text: byRole('text')[0]?.hex,
    heading: byRole('heading')[0]?.hex,
    primary: accents[0]?.hex || byRole('button')[0]?.hex || null,
    secondary: accents.find((c) => c.hex !== accents[0]?.hex && Math.abs(lum(c.hex) - lum(accents[0].hex)) > 0.08)?.hex || null,
    button: byRole('button')[0]?.hex || null,
    link: byRole('link').find((c) => !neutral(c.hex))?.hex || byRole('link')[0]?.hex || null,
    darkSurface: data.colors.filter((c) => c.roles.background && lum(c.hex) < 0.2).sort((a, b) => b.roles.background - a.roles.background)[0]?.hex || null,
    allAccents: accents.slice(0, 6).map((c) => c.hex),
  };

  // ---- logo file -----------------------------------------------------------
  let logoFile = null;
  if (data.logo?.kind === 'svg') {
    logoFile = 'logo.svg';
    fs.writeFileSync(path.join(OUT, logoFile), data.logo.svg);
  } else if (data.logo?.src) {
    const res = await context.request.get(data.logo.src).catch(() => null);
    if (res?.ok()) {
      const type = res.headers()['content-type'] || '';
      const ext = type.includes('svg') ? 'svg' : type.includes('webp') ? 'webp' : type.includes('jpeg') ? 'jpg' : 'png';
      logoFile = `logo.${ext}`;
      fs.writeFileSync(path.join(OUT, logoFile), await res.body());
    }
  }
  // the logo exactly as the site shows it (2x): the most reliable copy
  const logoLoc = page.locator('[data-bk-logo]').first();
  if (await logoLoc.count()) {
    await page.evaluate(() => scrollTo(0, 0));
    await logoLoc.screenshot({ path: path.join(OUT, 'logo_onsite.png') }).catch((e) => console.error('logo crop failed:', e.message));
  }
  // a rendered PNG of the logo file (transparent background)
  if (logoFile) {
    const lp = await context.newPage();
    const src = 'data:' + (logoFile.endsWith('svg') ? 'image/svg+xml' : 'image/' + logoFile.split('.').pop()) + ';base64,' + fs.readFileSync(path.join(OUT, logoFile)).toString('base64');
    await lp.setContent(`<html><body style="margin:0;background:transparent"><img id="l" src="${src}" style="height:160px;width:auto;display:block"></body></html>`);
    await lp.waitForTimeout(300);
    const el = await lp.$('#l');
    if (el) await el.screenshot({ path: path.join(OUT, 'logo_render.png'), omitBackground: true }).catch(() => {});
    await lp.close();
  }

  await page.evaluate(() => scrollTo(0, 0));
  await page.screenshot({ path: path.join(OUT, 'homepage.jpg'), type: 'jpeg', quality: 70, scale: 'css' });
  const fullHeight = await page.evaluate(() => Math.min(document.documentElement.scrollHeight, 7000));
  await page.setViewportSize({ width: 1440, height: fullHeight });
  await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(OUT, 'fullpage.jpg'), type: 'jpeg', quality: 60, scale: 'css' });

  const cleanFont = (f) => f && f.split(',')[0].replace(/["']/g, '').trim();
  const brand = {
    company_slug: slug,
    extracted_at: new Date().toISOString(),
    url: data.url,
    title: data.title,
    site_name: data.siteName,
    description: data.description,
    logo: data.logo ? {
      file: logoFile,
      png: logoFile && fs.existsSync(path.join(OUT, 'logo_render.png')) ? 'logo_render.png' : null,
      onsite: fs.existsSync(path.join(OUT, 'logo_onsite.png')) ? 'logo_onsite.png' : null,
      on_dark_background: data.logo.onDark ?? null,
      kind: data.logo.kind,
      text: data.logo.text || data.logo.alt || '',
      source: data.logo.kind === 'svg' ? 'inline svg' : data.logo.kind === 'link' ? 'home link (CSS logo)' : data.logo.src,
    } : null,
    og_image: data.ogImage,
    icons: data.icons,
    palette,
    theme_color: data.themeColor || null,
    fonts: {
      heading: cleanFont(data.fonts.h1 || data.fonts.h2),
      body: cleanFont(data.fonts.body),
      stacks: data.fonts,
      sources: data.fontLinks,
    },
    button_radius: data.buttonRadius,
    copy: { h1: data.h1, h2: data.h2, nav: data.nav, buttons: data.buttons },
    raw_colors: data.colors.map((c) => ({ hex: c.hex, weight: Math.round(c.weight), roles: Object.keys(c.roles) })),
  };
  fs.writeFileSync(path.join(OUT, 'brand.json'), JSON.stringify(brand, null, 2));
  console.log(JSON.stringify({ out: path.relative(ROOT, OUT), logo: brand.logo?.file || null, palette, fonts: { heading: brand.fonts.heading, body: brand.fonts.body } }, null, 2));
} finally {
  await browser.close();
}
