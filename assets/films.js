/* Green Crown · three short films, animated in code: no video files, no sound.
   A scene is an SVG drawing (viewBox 0 0 1600 900) plus a few HTML pieces placed in % of the stage.
   CSS animates them (films.css); this file keeps the time, the chapters, the captions and the counters.
   The words are written in Arabic and go through T(): the page's language (assets/i18n.js), with the films' own
   «film|…» entries first. So the films start once that language's dictionary is in. */
(window.GCI18N ? GCI18N.ready : Promise.resolve()).then(() => {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const player = $('#player');
  if (!player) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp01 = v => Math.max(0, Math.min(1, v));
  const I18N = window.GCI18N;
  const T = (s, n) => I18N ? I18N.t(s, n, 'film') : s;
  // the stage is laid out right to left; pieces that come in order (first, second, third) swap sides in French
  const RTL = document.documentElement.dir !== 'ltr', X = x => RTL ? x : 100 - x;
  const fmt = n => Math.round(n).toLocaleString((I18N && I18N.locale) || 'en-US');
  const pad = n => String(n).padStart(2, '0');
  const mmss = s => { s = Math.max(0, Math.floor(s)); return `${Math.floor(s / 60)}:${pad(s % 60)}`; };

  /* ───────── building blocks ───────── */
  // an HTML piece centred on (x%, y%) of the stage; w = its width in % of the stage
  const P = (x, y, inner, o = {}) =>
    `<div class="fpc ${o.c || ''}" style="--x:${x}%;--y:${y}%;${o.w ? `--w:${o.w}%;` : ''}${o.d != null ? `--d:${o.d}s;` : ''}${o.t ? `--t:${o.t}s;` : ''}">${inner}</div>`;
  const ic = n => `<img src="assets/icons/${n}.png" alt="">`;
  const chip = (icon, text, c = '') => `<span class="f-chip ${c}">${icon ? ic(icon) : ''}<span>${T(text)}</span></span>`;
  const tile = (icon, c = '') => `<span class="f-tile ${c}">${ic(icon)}</span>`;
  const logo = (c = '') => `<svg class="f-logo ${c}" viewBox="0 0 100 70"><use href="#logo"/></svg>`;
  const check = `<svg viewBox="0 0 24 24"><use href="#i-check"/></svg>`;
  // a number that counts while its scene plays (main loop below); it shows the end value when still
  const count = (from, to, d, t, o = {}) =>
    `<b class="fcount${o.c ? ' ' + o.c : ''}" data-from="${from}" data-to="${to}" data-d="${d}" data-t="${t}"${o.plain ? ' data-plain' : ''}${o.lin ? ' data-lin' : ''}>${o.plain ? to : fmt(to)}</b>`;

  // SVG pieces
  const g = (cls, d, inner, extra = '') => `<g class="${cls}" style="--d:${d}s;${extra}">${inner}</g>`;
  const tree = (cx, gy, s) => `<use href="#fm-tree" x="${cx - 180 * s}" y="${gy - 340 * s}" width="${360 * s}" height="${340 * s}"/>`;
  const sap = (cx, gy, s) => `<use href="#fm-sap" x="${cx - 60 * s}" y="${gy - 160 * s}" width="${120 * s}" height="${160 * s}"/>`;
  const sil = (x, y, s, fill) => `<use href="#tree-g" transform="translate(${x} ${y}) scale(${s})" fill="${fill}"/>`;
  const olive = (x, y, c = '#3f5f2a') => `<ellipse cx="${x}" cy="${y}" rx="10" ry="13" fill="${c}"/><ellipse cx="${x - 3}" cy="${y - 5}" rx="3" ry="4" fill="#fff" opacity=".35"/>`;
  const drop = (x, y, w = 14, col = '#7cc6d6') => `<use href="#fm-drop" x="${x - w / 2}" y="${y}" width="${w}" height="${w * 1.4}" color="${col}"/>`;
  const glow = (x, y, r, id = 'fgGlow') => `<circle cx="${x}" cy="${y}" r="${r}" fill="url(#${id})"/>`;

  const BOTTLE = 'M50 0H70V44C70 58 102 70 102 104V282C102 292 94 300 84 300H36C26 300 18 292 18 282V104C18 70 50 58 50 44Z';
  const bottle = (x, y, s, o = {}) => {
    const fill = o.still
      ? `<rect x="0" y="40" width="120" height="260" fill="url(#fgOil)"/>`
      : `<rect class="fx-fill ob" style="--d:${o.d || 0}s;--t:${o.t || 2.4}s" x="0" y="40" width="120" height="260" fill="url(#fgOil)"/>`;
    return `<g transform="translate(${x} ${y}) scale(${s})">
      <rect x="45" y="-20" width="30" height="24" rx="6" fill="#1a4a2d"/>
      <path d="${BOTTLE}" fill="${o.dark ? 'rgba(255,255,255,.1)' : 'rgba(255,255,255,.8)'}"/>
      <g clip-path="url(#fcBottle)">${fill}</g>
      <path d="${BOTTLE}" fill="none" stroke="${o.dark ? 'rgba(255,255,255,.6)' : 'rgba(26,74,45,.3)'}" stroke-width="4"/>
      <path d="M30 118C30 98 40 88 50 84" fill="none" stroke="rgba(255,255,255,.65)" stroke-width="6" stroke-linecap="round"/>
      <rect x="28" y="150" width="64" height="84" rx="10" fill="#f5f2ea"/>
      <use href="#logo" x="38" y="160" width="44" height="31"/>
      <rect x="40" y="202" width="40" height="5" rx="2.5" fill="#1a4a2d" opacity=".55"/>
      <rect x="47" y="214" width="26" height="5" rx="2.5" fill="#1a4a2d" opacity=".3"/>
    </g>`;
  };
  const crate = (cx, gy, w = 200) => {
    const h = w * .38, x0 = cx - w / 2;
    return `<path d="M${x0} ${gy}L${x0 + w * .07} ${gy - h}H${x0 + w * .93}L${x0 + w} ${gy}Z" fill="#c08d52"/>
      <path d="M${x0 + w * .04} ${gy - h * .36}H${x0 + w * .96}M${x0 + w * .055} ${gy - h * .7}H${x0 + w * .945}" stroke="#9c6d3b" stroke-width="5"/>
      <path d="M${x0 + w * .07} ${gy - h}H${x0 + w * .93}" stroke="#8a5e31" stroke-width="9" stroke-linecap="round"/>`;
  };
  const SUN = (x, y, r = 54) => `${glow(x, y, r * 3)}
    <g class="fx-spin" style="--t:30s">${Array.from({ length: 12 }, (_, i) => {
      const a = i * Math.PI / 6, x1 = x + Math.cos(a) * r * 1.3, y1 = y + Math.sin(a) * r * 1.3, x2 = x + Math.cos(a) * r * 1.7, y2 = y + Math.sin(a) * r * 1.7;
      return `<path d="M${x1.toFixed(1)} ${y1.toFixed(1)}L${x2.toFixed(1)} ${y2.toFixed(1)}" stroke="#f4c35a" stroke-width="8" stroke-linecap="round"/>`;
    }).join('')}</g>
    <circle cx="${x}" cy="${y}" r="${r}" fill="url(#fgSun)"/>`;
  // the ground: a hill of olive trees far away, then soil with a grass edge (surface at y ≈ 695 in the middle)
  const GROUND = `${[[70, 680, 1.3], [150, 672, 1.1], [222, 668, 1.4], [300, 664, 1], [1250, 676, 1.2], [1330, 680, 1.4], [1420, 683, 1.1], [1500, 686, 1.3]].map(([x, y, s]) => sil(x, y, s, '#a5c784')).join('')}
    <path d="M0 900V676C240 640 520 628 800 640S1360 676 1600 652V900Z" fill="#d3e5bb"/>
    <path d="M0 900V724C300 696 560 688 800 694S1320 716 1600 706V900Z" fill="url(#fgSoil)"/>
    <path d="M0 726C300 698 560 690 800 696S1320 718 1600 708" fill="none" stroke="#86bf55" stroke-width="12" stroke-linecap="round"/>`;
  const LEAVES = (col = '#7cbc4f') => [[160, 180, 20, 1.4], [320, 640, -30, 1], [1260, 160, 140, 1.2], [1430, 620, 200, .9], [230, 420, -60, .8], [1370, 400, 60, 1.1], [700, 110, 100, .7]]
    .map(([x, y, r, s], i) => `<g transform="translate(${x} ${y}) rotate(${r})"><g class="fx-float" style="--d:${-i * .9}s;--t:${5 + i % 3}s"><use href="#leaf-f" x="-30" y="-15" width="${60 * s}" height="${30 * s}" color="${col}" opacity=".55"/></g></g>`).join('');
  const RING = (cx, cy, r, d = .2, t = 1.6) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#a8d77a" stroke-width="3" stroke-linecap="round" pathLength="1" class="fx-draw" style="--d:${d}s;--t:${t}s"/>
    <g class="fx-spin" style="--t:40s"><circle cx="${cx}" cy="${cy}" r="${r + 28}" fill="none" stroke="rgba(168,215,122,.28)" stroke-width="2" stroke-dasharray="3 12"/></g>`;

  /* the shared drawings, put once at the top of the stage */
  const DEFS = `<svg class="f-defs" aria-hidden="true" width="0" height="0"><defs>
    <linearGradient id="fgCan" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b3d58c"/><stop offset="1" stop-color="#4f8a3c"/></linearGradient>
    <linearGradient id="fgCanD" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7fb35e"/><stop offset="1" stop-color="#2f6a2e"/></linearGradient>
    <linearGradient id="fgTrunk" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#6e5843"/><stop offset=".5" stop-color="#9a8263"/><stop offset="1" stop-color="#5a4634"/></linearGradient>
    <linearGradient id="fgSoil" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c29e70"/><stop offset="1" stop-color="#8d6c47"/></linearGradient>
    <linearGradient id="fgOil" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f7d466"/><stop offset="1" stop-color="#c98a1b"/></linearGradient>
    <radialGradient id="fgGlow"><stop offset="0" stop-color="#f7cd6e" stop-opacity=".5"/><stop offset="1" stop-color="#f7cd6e" stop-opacity="0"/></radialGradient>
    <radialGradient id="fgGlowL"><stop offset="0" stop-color="#a8d77a" stop-opacity=".38"/><stop offset="1" stop-color="#a8d77a" stop-opacity="0"/></radialGradient>
    <radialGradient id="fgSun" cx=".4" cy=".35"><stop offset="0" stop-color="#ffe9a8"/><stop offset="1" stop-color="#f0b54a"/></radialGradient>
    <clipPath id="fcBottle"><path d="${BOTTLE}"/></clipPath>
    <symbol id="fm-tree" viewBox="-180 -340 360 340" overflow="visible">
      <path fill="url(#fgTrunk)" d="M-24 0C-14-30-20-58-42-84-54-98-66-108-80-116L-68-128C-50-116-32-102-18-88-12-104-14-122-24-140L-8-146C6-124 10-102 4-80 16-98 34-110 56-118L62-104C38-94 22-80 16-58 10-36 14-16 28 0Z"/>
      <g fill="url(#fgCanD)" opacity=".9"><ellipse cx="-92" cy="-136" rx="70" ry="34"/><ellipse cx="84" cy="-140" rx="76" ry="36"/></g>
      <g fill="url(#fgCan)">
        <ellipse cx="-96" cy="-164" rx="74" ry="48"/><ellipse cx="90" cy="-170" rx="80" ry="50"/>
        <ellipse cx="-6" cy="-200" rx="98" ry="62"/><ellipse cx="-118" cy="-218" rx="54" ry="40"/>
        <ellipse cx="116" cy="-226" rx="56" ry="40"/><ellipse cx="4" cy="-264" rx="80" ry="52"/>
        <ellipse cx="-62" cy="-284" rx="46" ry="34"/><ellipse cx="68" cy="-288" rx="48" ry="34"/>
      </g>
      <g fill="#e2f0c8" opacity=".38"><ellipse cx="-30" cy="-300" rx="42" ry="14"/><ellipse cx="-128" cy="-236" rx="26" ry="10"/><ellipse cx="60" cy="-236" rx="34" ry="12"/><ellipse cx="-70" cy="-182" rx="30" ry="10"/></g>
    </symbol>
    <symbol id="fm-sap" viewBox="-60 -160 120 160" overflow="visible">
      <ellipse cx="0" cy="-4" rx="24" ry="10" fill="#8a6a45"/>
      <path d="M0-4C-3-44 3-90 0-138" fill="none" stroke="#6b5a3f" stroke-width="6" stroke-linecap="round"/>
      <g fill="url(#fgCanD)">
        <path d="M-1-52C-16-66-36-68-52-58-36-48-16-46-1-52Z"/><path d="M1-74C16-88 36-90 52-80 36-70 16-68 1-74Z"/>
        <path d="M-1-96C-14-108-32-112-46-104-32-94-14-92-1-96Z"/><path d="M1-114C12-126 28-130 42-124 28-114 12-110 1-114Z"/>
        <path d="M0-136C-6-146-4-154 2-160 8-150 6-142 0-136Z"/>
      </g>
    </symbol>
    <symbol id="fm-drop" viewBox="0 0 20 28"><path d="M10 0C14 8 20 14 20 19a10 10 0 0 1-20 0C0 14 6 8 10 0Z" fill="currentColor"/></symbol>
  </defs></svg>`;

  // drifting specks of light, the same in every scene
  const AMB = `<div class="fp-amb" aria-hidden="true">${Array.from({ length: 14 }, (_, i) =>
    `<i style="--l:${(i * 53 + 7) % 100}%;--s:${(.35 + (i % 4) * .18).toFixed(2)}cqw;--t:${9 + (i % 5) * 2.2}s;--d:${(-i * 1.3).toFixed(1)}s;--dx:${(i % 2 ? 1 : -1) * (2 + i % 3) * 1.5}cqw"></i>`).join('')}</div>`;

  /* ───────── film 1 · the story of one olive ───────── */
  const tap = d => `<i class="tap" style="--d:${d}s"></i>`;
  const PHONE = `<div class="ph"><div class="ph-scr">
    <div class="ph-top">${logo()}<span>${T('طلب مشاركة')}</span></div>
    <p class="ph-q">${T('قدّاش من زيتونة؟')}</p>
    <div class="ph-step"><span class="ph-b ph-plus">+${tap(.72)}${tap(1.17)}${tap(1.62)}${tap(2.07)}</span>${count(1, 5, .6, 1.8, { plain: 1, lin: 1, c: 'ph-n' })}<span class="ph-b">−</span></div>
    <p class="ph-q sm">${T('قدّاش من عام؟')}</p>
    <div class="ph-pills"><span>${T('10 سنين')}</span><span class="ph-sel">${T('20 سنة')}${tap(2.85)}</span></div>
    <span class="ph-go">${T('كمّل')}${tap(3.75)}</span>
    <span class="ph-ok fx-fade" style="--d:4.15s"><i class="fx-pop" style="--d:4.25s">${check}</i><b>${T('تمّ')}</b></span>
  </div></div>`;
  const TAG = `<div class="f-tag">${logo()}<div><small>${T('بطاقة زيتونتك')}</small><b dir="ltr">GC · 2027 · 000482</b></div></div>`;
  const OPT = (icon, t, s, d) => `<div class="f-opt fx-up" style="--d:${d}s">${tile(icon)}<b>${T(t)}</b><small>${T(s)}</small></div>`;
  const OLV = [[700, 470], [760, 430], [850, 450], [910, 490], [640, 520], [980, 530], [790, 520], [720, 560], [880, 560], [600, 470], [1000, 470], [820, 390], [680, 410], [930, 420]];

  const F1 = [
    { d: 3.8, sky: 'dark', dk: 1, ch: 'البداية', cap: 'هاذي حكاية زيتونة وحدة… وتنجم تكون زيتونتك.',
      art: `${g('fx-fade', 0, glow(800, 330, 470), '--t:2.4s')}${LEAVES()}${RING(800, 300, 168)}`,
      html: P(50, 33.3, logo(), { c: 'fx-pop', w: 13, d: .35 }) +
        P(50, 63, `<h3 class="f-h">${T('حكاية <em>زيتونة</em>')}</h3>`, { c: 'fx-up', d: .8 }) +
        P(50, 74, `<p class="f-s">${T('من الشتلة للقارورة، في أقلّ من دقيقة')}</p>`, { c: 'fx-up', d: 1.1 }) },

    { d: 5.6, sky: 'cream', ch: 'تختار', cap: 'إنت تختار قدّاش من زيتونة، والمدّة متاع المشاركة: 10 ولا 20 سنة.',
      art: `${glow(480, 420, 330, 'fgGlowL')}
        <rect x="930" y="300" width="560" height="300" rx="40" fill="#fff" opacity=".75" class="fx-zoom" style="--d:.1s"/>
        <path d="M975 548H1445" stroke="#c29e70" stroke-width="14" stroke-linecap="round" class="fx-growX" style="--d:.15s"/>
        ${[.3, .8, 1.25, 1.7, 2.15].map((d, i) => g('fx-pop ob', d, tree(1390 - i * 100, 548, .26))).join('')}`,
      html: P(30, 47, PHONE, { c: 'fx-up', w: 18, d: 0 }) +
        P(75.6, 27, chip('sapling', 'زيتوناتك'), { c: 'fx-up', d: .25 }) +
        P(75.6, 74, `<div class="f-pick"><span class="f-big fx-up" style="--d:.4s"><small>${T('العدد')}</small>${count(1, 5, .6, 1.8, { plain: 1, lin: 1 })}</span><span class="fx-pop" style="--d:3.05s">${chip('calendar', '20 سنة إنتاجية', 'lf')}</span></div>`) },

    { d: 5.4, sky: 'dawn', ch: 'نغرسو', cap: 'نغرسوها في أرض تونسية، وكل زيتونة عندها رقمها وبلاصتها.',
      art: `${glow(1320, 250, 190)}${g('fx-up', .1, `<circle cx="1320" cy="250" r="66" fill="url(#fgSun)"/>`, '--t:1.8s')}${GROUND}
        ${g('fx-pop', .1, `<ellipse cx="800" cy="702" rx="78" ry="17" fill="#5e4632"/>`)}
        ${g('fx-drop', .45, sap(800, 706, 1.55), '--t:.95s')}
        ${[[-60, -10], [-30, -24], [34, -22], [64, -8]].map(([dx, dy], i) => g('fx-puff', 1.02 + i * .03, `<circle cx="${800 + dx}" cy="${700 + dy}" r="${10 + (i % 2) * 4}" fill="#c9ab80"/>`)).join('')}
        ${g('fx-grow ob', 1.15, `<path d="M724 706C752 680 848 680 876 706Z" fill="#9b7a52"/>`, '--t:.5s')}
        <path d="M812 560C880 520 930 500 968 470" fill="none" stroke="#7a6248" stroke-width="3" stroke-linecap="round" pathLength="1" class="fx-draw" style="--d:1.5s;--t:.5s"/>`,
      html: P(66, 47, TAG, { c: 'fx-swing', w: 19, d: 1.7 }) +
        P(28, 34, `<img class="f-pin" src="assets/icons/pin.png" alt="">`, { c: 'fx-drop', d: 2.4 }) +
        P(28, 50, chip('', 'تونس · الضيعة النموذجية'), { c: 'fx-up', d: 2.8 }) },

    { d: 6.4, sky: 'day', ch: 'نرعاو', cap: 'نسقيوها ونرعاوها عام بعد عام، وإنت تتابعها من حسابك.',
      art: `${SUN(250, 180, 46)}${GROUND}
        ${g('fx-out', 1.3, sap(800, 704, 1.55))}
        ${g('fx-growT ob', .9, tree(800, 704, .95), '--t:4.6s')}
        <path d="M360 716H1240" stroke="#2f5d3a" stroke-width="7" stroke-linecap="round" pathLength="1" class="fx-draw" style="--d:.3s;--t:1.2s"/>
        ${[470, 620, 980, 1130].map((x, i) => g('fx-drip', 1 + i * .35, drop(x, 718))).join('')}`,
      html: P(50, 12, `<div class="f-year"><small>${T('العام')}</small>${count(2027, 2030, .7, 4.6, { plain: 1, lin: 1 })}</div>`, { c: 'fx-pop', d: .2 }) +
        P(21, 44, chip('watering-can', 'السقي'), { c: 'fx-l', d: 1.1 }) + P(79, 44, chip('shield', 'الرعاية'), { c: 'fx-r', d: 1.9 }) +
        P(21, 62, chip('eye', 'تتابعها من حسابك'), { c: 'fx-l', d: 2.7 }) + P(79, 62, chip('report', 'تصاور وتقارير'), { c: 'fx-r', d: 3.5 }) },

    { d: 5.4, sky: 'gold', ch: 'الجني', cap: 'بعد 3 – 4 سنين، يجي أوّل جني.',
      art: `${SUN(1380, 160, 42)}${GROUND}${g('fx-fade', 0, tree(800, 704, 1.12), '--t:.6s')}
        ${g('fx-up', 1.3, crate(1120, 704, 200))}
        ${OLV.map(([x, y], i) => {
          const pop = g('fx-pop', (.3 + i * .07).toFixed(2), olive(x, y, i % 3 ? '#3f5f2a' : '#4a3550'));
          if (i >= 6) return pop;
          const tx = 1062 + (i % 3) * 44, ty = 618 - Math.floor(i / 3) * 18;
          return `<g class="fx-fall" style="--d:${(2 + i * .16).toFixed(2)}s;--fx:${tx - x}px;--fy:${ty - y}px">${pop}</g>`;
        }).join('')}`,
      html: P(50, 12, chip('basket', 'أوّل جني بعد 3 – 4 سنين', 'lg'), { c: 'fx-pop', d: .7 }) },

    { d: 5.6, sky: 'ember', dk: 1, ch: 'المعصرة', cap: 'نعصروها ونعبّيوها في تونس، من المعصرة للقارورة.',
      art: `${glow(760, 470, 420)}
        <path d="M120 720H1480" stroke="rgba(168,215,122,.18)" stroke-width="3"/>
        <path d="M220 660L470 430" stroke="#2c5238" stroke-width="26" stroke-linecap="round"/>
        <path d="M220 660L470 430" stroke="#3d6b4a" stroke-width="4" stroke-dasharray="10 14" class="fx-belt"/>
        ${[0, 1, 2, 3].map(i => `<g class="fx-slide" style="--d:${(.3 + i * .45).toFixed(2)}s">${olive(232, 640, i % 2 ? '#4a3550' : '#3f5f2a')}</g>`).join('')}
        ${g('fx-up', .1, crate(220, 720, 180))}
        <path d="M480 470C480 540 520 560 640 560S800 540 800 470Z" fill="#1d3a27"/>
        <ellipse cx="640" cy="470" rx="160" ry="34" fill="#2a5236"/>
        <path d="M520 560L500 720M760 560L780 720" stroke="#1d3a27" stroke-width="16" stroke-linecap="round"/>
        <g class="fx-spin" style="--t:3.2s"><circle cx="640" cy="380" r="110" fill="#e3dccb"/><circle cx="640" cy="380" r="110" fill="none" stroke="#bdb39b" stroke-width="8"/><path d="M530 380H750M640 270V490M562 302L718 458M718 302L562 458" stroke="#cbc1a8" stroke-width="6"/><circle cx="640" cy="380" r="24" fill="#8f846c"/></g>
        <path d="M790 500H1130C1144 500 1150 506 1150 520V530" fill="none" stroke="#c9a24a" stroke-width="12" stroke-linecap="round" pathLength="1" class="fx-draw" style="--d:.6s;--t:.8s"/>
        ${[0, 1, 2].map(i => g('fx-dripB', (1 + i * .45).toFixed(2), drop(1150, 530, 16, '#f0b54a'))).join('')}
        ${bottle(1112.8, 540, .62, { dark: 1, d: 1.2, t: 3.6 })}`,
      html: P(40, 13, chip('press', 'نعصروها في تونس'), { c: 'fx-up', d: .5 }) +
        P(72, 40, chip('oil', 'ونعبّيوها هنا زادة'), { c: 'fx-up', d: 2.2 }) },

    { d: 6.4, sky: 'cream', ch: 'نصيبك', cap: 'تاخو نصيبك زيت، ولا تخلّينا نبيعوهولك، ومعاه تقرير كل موسم.',
      art: `${glow(800, 260, 300, 'fgGlowL')}
        ${g('fx-pop', .15, bottle(762.8, 140, .62, { still: 1 }))}
        <path d="M800 340C800 420 448 400 448 480" fill="none" stroke="#7cbc4f" stroke-width="4" stroke-linecap="round" pathLength="1" class="fx-draw" style="--d:.7s;--t:.9s"/>
        <path d="M800 340C800 420 1152 400 1152 480" fill="none" stroke="#7cbc4f" stroke-width="4" stroke-linecap="round" pathLength="1" class="fx-draw" style="--d:.7s;--t:.9s"/>
        <path d="M800 340V540" fill="none" stroke="#a8d77a" stroke-width="3" stroke-dasharray="2 10" stroke-linecap="round" class="fx-fade" style="--d:1.9s"/>`,
      html: P(50, 64, `<div class="f-opts">${OPT('oil', 'تاخو الزيت', 'نصيبك زيت معبّي في تونس', 1.3)}${OPT('handshake', 'نبيعوهولك', 'نبيعوه، ونحوّلولك الفلوس', 1.6)}</div>`, { w: 67 }) +
        P(50, 64, chip('', 'ولا تقرّر كل موسم', 'mini'), { c: 'fx-pop', d: 2.3 }) +
        P(4, 30, `<div class="f-toast">${ic('bell')}<div><b>${T('تقرير موسم 2030')}</b><small>${T('وصل لحسابك')}</small></div></div>`, { c: 'l fx-l', d: 3 }) },

    { d: 4.8, sky: 'dark', dk: 1, ch: 'كل موسم', cap: 'وهكّا تتعاود كل موسم، طول مدّة العقد.',
      art: `${glow(560, 430, 360)}${RING(560, 430, 190, .3, 1.6)}`,
      html: P(35, 47.8, logo(), { c: 'fx-pop', w: 10, d: .2 }) +
        [[35, 26.7, 'sapling', .8], [46.9, 47.8, 'water', 1.1], [35, 68.9, 'oil', 1.4], [23.1, 47.8, 'report', 1.7]]
          .map(([x, y, i, d]) => P(x, y, tile(i, 'sm'), { c: 'fx-pop', d })).join('') +
        P(70, 42, `<h3 class="f-h md">${T('وهكّا تتعاود<br><em>كل موسم</em>')}</h3>`, { c: 'fx-up', d: .7 }) +
        P(70, 63, `<p class="f-s">${T('طول مدّة العقد: 10 ولا 20 سنة إنتاجية.')}</p>`, { c: 'fx-up', d: 1.1 }) },
  ];

  /* ───────── film 2 · your questions, short answers ───────── */
  const whole = s => s.replace(/[^\s<>]+-[^\s<>]+/g, m => `<span class="nb">${m}</span>`);   // «est-elle» never breaks at its hyphen
  const QA = (q, a, vis, cap) => (q = T(q), a = T(a), {
    d: 6.2, sky: 'cream', ch: q, cap,
    art: glow(400, 440, 340, 'fgGlowL'),
    // the question on top and the answer under it, in one column: a long question wraps and pushes the answer down
    html: `<div class="fpc f-talk" style="--x:50%;--y:22%;--w:43%;">
        <div class="f-q fx-type" style="--d:.25s;--t:.9s"><span class="f-av">${ic('user')}</span><p>${whole(q)}</p></div>
        <div class="f-ans"><div class="f-typing fx-blink" style="--d:1.15s;--t:.8s"><i></i><i></i><i></i></div>
          <div class="f-a fx-up" style="--d:1.9s"><p>${a}</p><span class="f-av lf">${logo()}</span></div></div>
      </div>` + vis,
  });
  const IDCARD = `<div class="f-id"><div class="f-id-ph"><img src="assets/img/orchard-rows.webp" alt=""></div><div class="f-id-b">
    <div class="f-id-top">${logo()}<div><small>${T('بطاقة زيتونتك')}</small><b dir="ltr">GC · 2027 · 000482</b></div></div>
    <dl><div><dt>${T('الموقع')}</dt><dd>${T('الضيعة النموذجية')}</dd></div><div><dt>${T('الصف')}</dt><dd>A · 3</dd></div><div><dt>${T('الغراسة')}</dt><dd>2027</dd></div><div><dt>${T('الحالة')}</dt><dd><i class="f-live"></i>${T('قاعدة تتغرس')}</dd></div></dl>
  </div></div>`;
  const REPORT = `<div class="f-rep"><div class="f-rep-h">${ic('report')}<b>${T('تقرير الموسم')}</b></div><div class="f-bars">${[38, 52, 46, 70, 64].map((h, i) => `<i class="fx-grow ob" style="--h:${h}%;--d:${(2.9 + i * .12).toFixed(2)}s"></i>`).join('')}</div><small>${T('نصيبك، موسم بعد موسم')}</small></div>`;
  const twoPart = s => { const [a, b] = T(s).split(' · '); return b ? `${a}<i> · ${b}</i>` : a; };
  /* the prices are the admin's (GC.prices, gc-core.js): one tree for 10 or 20 years, and its care each year; the
     receipt shows them for an example of 5 trees over 20 years. A scene made with live(m) is drawn again when they
     change. n0: a number as the Arabic writes it (1,250); the language layer rewrites it in French */
  const money = () => {
    const p = window.GC && GC.prices ? GC.prices.get() : { term: { 10: 50, 20: 100 }, care: 15 }, pt = +p.term[20], ct = +p.care;
    return { p, pt, ct, part: pt * 5, care: ct * 5, first: (pt + ct) * 5 };
  };
  const n0 = v => Math.round(v).toLocaleString('en-US');
  const live = make => Object.assign(make(money()), { live: m => { const x = make(m); return { html: x.html, cap: T(x.cap) }; } });
  const RECEIPT = m => `<div class="f-rc"><small>${T('مثال: 5 زيتونات · 20 سنة')}</small>
    <div class="r fx-up" style="--d:2.5s"><span>${twoPart('كلفة المشاركة · مرّة برك')}</span><b>${count(0, m.part, 2.6, 1.1)} ${T('د.ت')}</b></div>
    <div class="r fx-up" style="--d:2.9s"><span>${twoPart('الرعاية · في العام')}</span><b>${count(0, m.care, 3, 1)} ${T('د.ت')}</b></div>
    <div class="r tot fx-up" style="--d:3.5s"><span>${T('المجموع مع أوّل عام')}</span><b>${count(0, m.first, 3.6, 1.1)} ${T('د.ت')}</b></div>
    <span class="f-stamp fx-stamp" style="--d:4.4s">${T('قبل الإمضاء')}</span></div>`;
  const TITLE = (h, s, cap, ch = 'البداية') => ({ d: 3.8, sky: 'dark', dk: 1, ch, cap,
    art: `${glow(800, 330, 470)}${LEAVES()}`, html: h + s });

  const F2 = [
    TITLE(P(50, 31, `<span class="f-qm">${T('؟')}</span>`, { c: 'fx-pop pk', d: .2 }) + P(50, 60, `<h3 class="f-h">${T('أسئلتك <em>وإجاباتنا</em>')}</h3>`, { c: 'fx-up', d: .6 }),
      P(50, 71, `<p class="f-s">${T('7 أسئلة نسمعوهم برشا')}</p>`, { c: 'fx-up', d: .9 }), '7 أسئلة نسمعوهم برشا، وجاوبنا عليهم بكل وضوح.'),
    QA('نشري أرض ولا شجرة؟', 'لا. تشارك معانا في الغراسة، ويكون عندك <b>نصيب من صابة</b> الزيتونات اللي اخترتهم.',
      P(25, 33, tile('key', 'xl'), { c: 'fx-pop', d: 2.3 }) +
      P(25, 58, `<span class="f-chip no"><span>${T('تملك الأرض ولا الشجرة')}</span><i class="strike fx-growX" style="--d:3.1s"></i></span>`, { c: 'fx-up', d: 2.6 }) +
      P(25, 70, `<span class="f-chip lf">${check}<span>${T('نصيب من الصابة')}</span></span>`, { c: 'fx-pop', d: 3.5 }),
      'ما تشريش الأرض ولا الشجرة: عندك نصيب من صابة زيتونات معيّنة، حسب العقد.'),
    QA('شنوّة بالضبط باش يولّي عندك؟', 'عقد مشاركة: زيتونات معروفة <b>برقمها وموقعها</b>، ونصيب من صابتها.',
      P(25, 50, IDCARD, { c: 'fx-zoom', w: 30, d: 2.3 }),
      'كل زيتونة عندها بطاقة خاصة بيها: رقم، تصاور وموقع. تلقاها في حسابك.'),
    QA('قدّاش تدوم المدّة؟', '<b>10 ولا 20 سنة إنتاجية</b>، تختارها إنت وقت الطلب.',
      P(25, 38, `<div class="f-pills"><span>${T('10 سنين')}</span><span class="on">${T('20 سنة')}</span></div>`, { c: 'fx-up', d: 2.3 }) +
      P(25, 58, `<div class="f-years"><i class="fx-growX" style="--d:2.8s;--t:2.2s"></i></div><div class="f-yl"><span>${T('العام 1')}</span><span>10</span><span>20</span></div>`, { c: 'fx-up', w: 34, d: 2.5 }),
      'المدّة تكون مكتوبة في العقد، مع تاريخ البداية.'),
    QA('شكون يتكفّل بالزيتونات؟', '<b>إحنا.</b> الأرض والسقي والرعاية والجني علينا.',
      P(25, 47, `<div class="f-row3">${[['watering-can', 'السقي'], ['sun', 'الرعاية'], ['basket', 'الجني']].map(([i, t], k) => `<div class="fx-pop" style="--d:${(2.3 + k * .3).toFixed(1)}s">${tile(i)}<span>${T(t)}</span></div>`).join('')}</div>`),
      'وإنت تتابع زيتوناتك بالتصاور والتقارير من حسابك.'),
    QA('شنوّة تاخو في المقابل؟', 'نصيبك من <b>الإنتاج الفعلي</b>: تاخذو زيت، ولا تخلّينا نبيعوهولك.',
      P(15.5, 47, tile('oil', 'lg'), { c: 'fx-pop', d: 2.3 }) + P(33, 47, REPORT, { c: 'fx-up', w: 17, d: 2.6 }),
      'ومع كل موسم يوصلك تقرير يورّيك قدّاش أنتجت زيتوناتك وشنوّة نصيبك.'),
    live(m => QA('قدّاش تخلّص؟', '<b>كلفة المشاركة</b> مرّة برك، و<b>معلوم الرعاية</b> كل عام. تشوفهم الزوز قبل ما تلتزم.',
      P(25, 50, RECEIPT(m), { c: 'fx-zoom', w: 31, d: 2.2 }),
      `كلفة المشاركة للزيتونة: ${n0(m.p.term[10])} د.ت لـ 10 سنين، ولا ${n0(m.p.term[20])} د.ت لـ 20 سنة، مرّة برك. والرعاية ${n0(m.ct)} د.ت في العام.`)),
    QA('هل الإنتاج مضمون؟', '<b>لا.</b> الصابة وسوم الزيت يتبدّلو من موسم لموسم، وما نحبّوش نوعدوك بحاجة موش مضمونة.',
      P(25, 42, `<div class="f-chart">${[56, 72, 44, 80, 62, 50].map((h, i) => `<i style="--h:${h}%;--d:${(-i * .4).toFixed(1)}s"></i>`).join('')}</div>`, { c: 'fx-up', w: 26, d: 2.3 }) +
      P(25, 68, chip('shield', 'نحكيو معاك بصراحة', 'lf'), { c: 'fx-pop', d: 3.2 }),
      'كل شي يكون واضح قدّامك قبل ما تمضي، وكل موسم يوصلك تقرير على إنتاج زيتوناتك.'),
    TITLE(P(50, 34, `<h3 class="f-h">${T('عندك سؤال <em>آخر</em>؟')}</h3>`, { c: 'fx-up', d: .2 }) + P(50, 48, `<p class="f-s">${T('جرّب قدّم طلب، من غير ما تخلّص ومن غير حتى التزام.')}</p>`, { c: 'fx-up', d: .5 }),
      P(50, 63, `<span class="f-btn">${T('شارك معانا')}<svg viewBox="0 0 24 24"><use href="#i-arrow"/></svg></span>`, { c: 'fx-pop', d: 1 }),
      'عندك سؤال آخر؟ جرّب قدّم طلب، من غير ما تخلّص ومن غير حتى التزام.', 'عندك سؤال آخر؟'),
  ];

  /* ───────── film 3 · from one sapling to ten million ───────── */
  const ROWS = (() => {
    let h = '';
    for (let r = 0; r < 5; r++) {
      const y = 560 + r * 46, s = .72 + r * .14, cols = 16, step = 1600 / cols;
      for (let c = 0; c < cols; c++) {
        const x = step / 2 + c * step + (r % 2 ? step / 2 : 0) - step / 4;
        const d = .3 + Math.abs(x - 800) / 800 * 1.9 + (4 - r) * .07;
        h += g('fx-pop ob', d.toFixed(2), sil(x.toFixed(0), y, s, ['#5f9a45', '#4e8a3a', '#76ad55'][(r + c) % 3]));
      }
    }
    return h;
  })();
  const PLAN = [['2027', '100 ألف', 2.5], ['2028', '900 ألف', 22.5], ['2029', '2 مليون', 50], ['2030', '3 ملايين', 75], ['2031', '4 ملايين', 100]];
  const WINS = [['win-partners', 'sapling', 'السبب الأوّل', 'شارك في الفلاحة', 75], ['win-tunisia', 'pin', 'السبب الثاني', 'زيتونة تعرفها', 50], ['win-you', 'oil', 'السبب الثالث', 'صابتها من نصيبك', 25]];

  const F3 = [
    TITLE(P(50, 41, `<h3 class="f-h">${T('من شتلة<br><em>لعشرة ملايين</em>')}</h3>`, { c: 'fx-up', d: .3 }),
      P(50, 67, `<p class="f-s">${T('خطة الغراسات 2027 – 2031')}</p>`, { c: 'fx-up', d: .8 }), 'كيفاش زيتونة وحدة… تولّي عشرة ملايين؟'),
    { d: 4.2, sky: 'dawn', ch: 'زيتونة وحدة', cap: 'كل شي يبدأ بزيتونة وحدة.',
      art: `${SUN(1320, 220, 50)}${GROUND}${g('fx-grow ob', .3, sap(800, 704, 1.7), '--t:1.4s')}`,
      html: P(50, 20, `<div class="f-count"><b>1</b><small>${T('زيتونة', 1)}</small></div>`, { c: 'fx-pop', d: 1 }) },
    { d: 5.6, sky: 'day', ch: '2027', cap: 'في 2027 نبدأو بمشروع نموذجي: مية ألف زيتونة.',
      art: `<path d="M0 900V530C400 490 1200 490 1600 530V900Z" fill="#cfe2b2"/>${ROWS}`,
      html: P(50, 12, chip('nursery', '2027 · المشروع النموذجي'), { c: 'fx-pop', d: .2 }) +
        P(50, 31, `<div class="f-count">${count(1, 100000, .4, 3.2)}<small>${T('زيتونة', 100000)}</small></div>`, { c: 'fx-up', d: .3 }) },
    { d: 6.4, sky: 'gold', ch: 'حتى لـ2031', cap: 'وبعد نكبرو عام بعد عام، لين نوصلو لعشرة ملايين زيتونة في 2031.',
      art: glow(800, 420, 480),
      html: P(50, 15, `<div class="f-count sm">${count(100000, 10000000, .6, 4.4, { lin: 1 })}<small>${T('زيتونة مع موفّى 2031')}</small></div>`, { c: 'fx-up', d: .2 }) +
        P(50, 57, `<div class="f-plan">${PLAN.map(([y, n, h], i) => `<div><small class="fx-up" style="--d:${(1 + i * .7).toFixed(1)}s">${T(n)}</small><i class="fx-grow ob" style="--h:${h};--d:${(.6 + i * .7).toFixed(1)}s"></i><b>${y}</b></div>`).join('')}</div>`, { w: 60 }) },
    { d: 6.6, sky: 'dark', dk: 1, ch: 'ثلاثة أسباب', cap: 'وعلاش زيتونة؟ تشارك في الفلاحة، تعرف زيتونتك، وصابتها من نصيبك.',
      art: `${glow(800, 200, 380)}${[1200, 800, 400].map((x, i) => `<path d="M800 180C800 250 ${x} 240 ${x} 305" fill="none" stroke="#a8d77a" stroke-width="3" stroke-linecap="round" pathLength="1" class="fx-draw" style="--d:${(.5 + i * .15).toFixed(2)}s;--t:.8s"/>`).join('')}`,
      html: P(50, 14, `<span class="f-seal">${logo()}</span>`, { c: 'fx-pop', d: .15 }) +
        WINS.map(([img, i, t, h, x], k) => P(X(x), 56, `<div class="f-win"><img src="assets/img/${img}.webp" alt=""><div>${chip(i, t)}<b>${T(h)}</b></div></div>`, { c: 'fx-up', w: 22, d: 1 + k * .4 })).join('') },
    TITLE(P(50, 33, logo(), { c: 'fx-pop', w: 13, d: .2 }) + P(50, 62, `<h3 class="f-h">${T('ثلاثة أسباب <em>باش تشارك</em>')}</h3>`, { c: 'fx-up', d: .6 }),
      P(50, 73, `<p class="f-s">${T('<span lang="en">GREEN CROWN</span> · التاج الأخضر')}</p>`, { c: 'fx-up', d: .9 }), 'عندك ثلاثة أسباب باش تشارك.', 'الخاتمة'),
  ];
  F3[5].art = `${glow(800, 330, 470)}${LEAVES()}${RING(800, 300, 168)}`;

  // each film's poster is one of its own scenes, at rest (only the pieces marked .pk keep their place)
  const FILMS = [
    { t: 'حكاية زيتونة', scenes: F1, poster: { k: 3 } },
    { t: 'أسئلتك وإجاباتنا', scenes: F2, poster: { k: 0, at: [77, 46] } },
    { t: 'من شتلة لعشرة ملايين', scenes: F3, poster: { k: 2, sky: 'gold' } },
  ];
  FILMS.forEach(f => {
    f.t = T(f.t);
    f.scenes.forEach(s => { s.ch = T(s.ch); s.cap = T(s.cap); });
    f.total = f.scenes.reduce((a, s) => a + s.d, 0);
  });

  /* ───────── the player ───────── */
  const stage = $('#fpStage'), cap = $('#fpCap'), segs = $('#fpSegs'), time = $('#fpTime'), chapEl = $('#fpChap'),
    chaps = $('#chaps'), endEl = $('#fpEnd'), big = $('#fpBig'), playBtn = $('#fpPlay'), ccBtn = $('#fpCC'), fsBtn = $('#fpFS'),
    flash = $('#fpFlash'), items = $$('.wl-item');

  let fi = -1, film, starts = [], sceneEls = [], segEls = [], chapBtns = [], counters = [];
  let t = 0, si = -1, playing = false, last = 0, raf = 0, started = false, ended = false;
  let inView = false, autoPaused = false, userPaused = false, endTimer = 0, knob = null, tip = null;

  // the motion of a scene is CSS; the Web Animations API sets it to any moment and really pauses it
  // (a crossfade between two scenes is a CSS transition: it is left to finish)
  const cssAnims = el => el.getAnimations({ subtree: true }).filter(a => typeof CSSAnimation === 'undefined' || a instanceof CSSAnimation);
  const setAt = (el, ms, run) => cssAnims(el).forEach(a => {
    const endT = a.effect ? a.effect.getComputedTiming().endTime : Infinity;
    if (ms >= endT) { a.currentTime = endT; a.pause(); return; }   // a finished piece rests on its last frame
    a.currentTime = Math.max(0, ms);
    if (run) a.play(); else a.pause();
  });
  const sceneAt = v => { let k = 0; for (let j = 0; j < starts.length; j++) if (v >= starts[j]) k = j; return k; };
  // where a moment sits on the bar, in px from its left edge (the segments are apart by small gaps)
  const barX = v => {
    const k = sceneAt(v), b = segEls[k], f = clamp01((v - starts[k]) / film.scenes[k].d);
    return b ? b.offsetLeft + b.offsetWidth * (RTL ? 1 - f : f) : 0;
  };

  // a question that takes two lines: its bubble closes on the words (a box does not shrink to wrapped lines by
  // itself). The width is kept in cqw, so it follows the picture; it is measured again when the picture changes size
  const hug = () => $$('.f-q p', stage).forEach(p => {
    p.style.width = '';
    const r = document.createRange(); r.selectNodeContents(p);
    const rs = [...r.getClientRects()].filter(x => x.width > .5);
    if (!stage.clientWidth || new Set(rs.map(x => Math.round(x.top / 4))).size < 2) return;
    const cs = getComputedStyle(p);
    const w = Math.max(...rs.map(x => x.right)) - Math.min(...rs.map(x => x.left)) + parseFloat(cs.paddingLeft) + parseFloat(cs.paddingRight) + 1;
    p.style.width = `${(w / stage.clientWidth * 100).toFixed(2)}cqw`;
  });
  let hugRaf = 0;
  // the chapter names stay while they all fit on one row; when they don't, the strip keeps the numbers (films.css, .tight)
  const fitChaps = () => { chaps.classList.remove('tight'); chaps.scrollLeft = 0; chaps.classList.toggle('tight', chaps.scrollWidth > chaps.clientWidth + 1); };
  new ResizeObserver(() => { cancelAnimationFrame(hugRaf); hugRaf = requestAnimationFrame(() => { hug(); fitChaps(); }); }).observe(stage);
  if (document.fonts) document.fonts.ready.then(() => { hug(); fitChaps(); });

  const sceneHTML = (s, k, cls = '') =>
    `<div class="sc${s.dk ? ' dk' : ''}${cls}" data-k="${k}">${s.art ? `<svg class="art" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${s.art}</svg>` : ''}${s.html || ''}</div>`;

  /* the list: duration, number of chapters and a poster for each film */
  items.forEach((b, i) => {
    const f = FILMS[i], d = $('.wl-dur', b), n = $('.wl-n', b), art = $('.wl-art', b);
    if (d) d.textContent = mmss(f.total);
    if (n) n.textContent = T(`${f.scenes.length} فصول`);
    if (art) {
      const s = f.scenes[f.poster.k], at = f.poster.at;
      art.dataset.sky = f.poster.sky || s.sky;
      art.innerHTML = sceneHTML(s, f.poster.k, ' vis');
      if (at) $$('.pk', art).forEach(p => { p.style.setProperty('--x', `${at[0]}%`); p.style.setProperty('--y', `${at[1]}%`); });
    }
  });

  const load = (i, play) => {
    clearTimeout(endTimer);
    pause();
    fi = i; film = FILMS[i];
    starts = []; let acc = 0; film.scenes.forEach(s => { starts.push(acc); acc += s.d; });
    stage.innerHTML = DEFS + AMB + film.scenes.map((s, k) => sceneHTML(s, k)).join('');
    sceneEls = $$('.sc', stage);
    hug();
    segs.innerHTML = film.scenes.map((s, k) => `<button type="button" class="fp-seg" style="--g:${s.d}" aria-label="${k + 1}. ${s.ch}"><i></i></button>`).join('') +
      '<span class="fp-knob" aria-hidden="true"></span><span class="fp-tip" aria-hidden="true"><small></small><b></b></span>';
    segEls = $$('.fp-seg', segs);
    knob = $('.fp-knob', segs); tip = $('.fp-tip', segs);
    // a press or a drag on the bar goes to the exact moment (below); a key on a segment goes to its chapter
    segEls.forEach((b, k) => b.addEventListener('click', e => { e.stopPropagation(); if (e.detail === 0) go(k); }));
    chaps.innerHTML = film.scenes.map((s, k) => `<button type="button" class="chap" data-k="${k}" title="${String(s.ch).replace(/"/g, '&quot;')}"><small>${pad(k + 1)}</small><span>${s.ch}</span><span class="vh">: ${s.cap}</span></button>`).join('');
    chapBtns = $$('.chap', chaps);
    fitChaps();
    chapBtns.forEach((b, k) => b.addEventListener('click', () => go(k)));
    items.forEach((b, j) => { b.classList.toggle('on', j === i); b.setAttribute('aria-current', j === i ? 'true' : 'false'); });
    $('#fpBigT').textContent = film.t;
    $('#fpBigDur').textContent = mmss(film.total);
    player.classList.remove('ended', 'counting');
    ended = false; t = 0; si = -1;
    poster();
    render();
    if (play) start();
  };

  // still frame: the first scene at rest (its pieces show their final state)
  const poster = () => {
    sceneEls.forEach(el => el.classList.remove('on', 'vis'));
    sceneEls[0].classList.add('vis');
    stage.dataset.sky = film.scenes[0].sky;
    setCap('');
    chapEl.innerHTML = `<b>${pad(1)}</b>${film.scenes[0].ch}`;
  };

  const activate = k => {
    const prev = si;
    si = k;
    sceneEls.forEach((el, j) => {
      if (j === k) return;
      if (el.classList.contains('vis')) {          // fade out, keeping its pieces where they ended
        el.classList.remove('vis');
        setTimeout(() => { if (!el.classList.contains('vis')) el.classList.remove('on'); }, 800);
      }
    });
    const el = sceneEls[k];
    el.classList.remove('on'); void el.offsetWidth; el.classList.add('on', 'vis');
    const s = film.scenes[k];
    stage.dataset.sky = s.sky;
    setCap(s.cap);
    chapEl.innerHTML = `<b>${pad(k + 1)}</b>${s.ch}`;
    chapBtns.forEach((b, j) => { b.classList.toggle('on', j === k); b.classList.toggle('done', j < k); b.setAttribute('aria-current', j === k ? 'step' : 'false'); });
    counters = $$('.fcount', el).map(c => ({ el: c, from: +c.dataset.from, to: +c.dataset.to, d: +c.dataset.d || 0, t: +c.dataset.t || 1.5,
      plain: c.dataset.plain !== undefined, lin: c.dataset.lin !== undefined, last: null }));
    // keep the lit chapter in view inside its own row (never scrolls the page)
    const c = chapBtns[k];
    if (c && prev !== k) {
      const cr = chaps.getBoundingClientRect(), br = c.getBoundingClientRect();
      chaps.scrollBy({ left: (br.left + br.width / 2) - (cr.left + cr.width / 2), behavior: reduce ? 'auto' : 'smooth' });
    }
  };

  const setCap = text => {
    cap.innerHTML = text ? text.split(' ').map((w, i) => `<span style="--i:${i}">${w}</span>`).join(' ') : '';
    cap.classList.toggle('empty', !text);
    cap.classList.remove('in'); void cap.offsetWidth; cap.classList.add('in');
  };

  const render = () => {
    let k = 0;
    for (let j = 0; j < starts.length; j++) if (t >= starts[j]) k = j;
    if (started && k !== si) activate(k);
    segEls.forEach((b, j) => b.style.setProperty('--f', clamp01((t - starts[j]) / film.scenes[j].d).toFixed(4)));
    if (knob) knob.style.transform = `translateX(${barX(t).toFixed(1)}px)`;
    time.textContent = `${mmss(t)} / ${mmss(film.total)}`;
    if (si >= 0) {
      const local = t - starts[si];
      counters.forEach(c => {
        const p = reduce ? 1 : clamp01((local - c.d) / c.t), e = c.lin ? p : 1 - Math.pow(1 - p, 3);
        const v = c.from + (c.to - c.from) * e, txt = c.plain ? String(Math.round(v)) : fmt(v);
        if (txt !== c.last) { c.el.textContent = txt; c.last = txt; }
      });
    }
    const bar = items[fi] && $('.wl-bar', items[fi]);
    if (bar) bar.style.setProperty('--f', (t / film.total).toFixed(4));
  };

  const tick = now => {
    raf = 0;
    if (!playing) return;
    t += Math.min(.1, (now - last) / 1000);
    last = now;
    if (t >= film.total) { t = film.total; render(); return end(); }
    render();
    raf = requestAnimationFrame(tick);
  };

  const start = () => {
    if (ended) { t = 0; si = -1; ended = false; player.classList.remove('ended', 'counting'); clearTimeout(endTimer); }
    started = true;
    if (si < 0) activate(0);
    playing = true; userPaused = false; autoPaused = false;
    setAt(sceneEls[si], (t - starts[si]) * 1000, true);
    const amb = $('.fp-amb', stage);
    if (amb) cssAnims(amb).forEach(a => a.play());
    stage.classList.remove('paused');
    player.classList.add('playing', 'begun');
    playBtn.setAttribute('aria-label', T('وقّف'));
    last = performance.now();
    if (!raf) raf = requestAnimationFrame(tick);
  };
  function pause() {
    playing = false;
    cssAnims(stage).forEach(a => { if (a.playState === 'running') a.pause(); });   // the picture really stops
    stage.classList.add('paused');
    player.classList.remove('playing');
    playBtn.setAttribute('aria-label', T('شغّل'));
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
  }
  const toggle = () => {
    if (playing) { pause(); userPaused = true; }            // the paused badge shows in the middle (films.css)
    else { start(); showFlash('i-play'); }
  };
  const go = k => {
    if (ended) { ended = false; player.classList.remove('ended', 'counting'); clearTimeout(endTimer); }
    t = starts[k];
    started = true;
    activate(k);
    render();
    if (!playing) start();
  };
  // any moment, from the bar, a swipe or the arrow keys: it plays on from there, or rests on that frame
  const showTip = v => {
    if (!tip) return;
    const x = Math.max(40, Math.min(segs.clientWidth - 40, barX(v)));
    tip.style.transform = `translateX(${x.toFixed(1)}px)`;
    $('small', tip).textContent = film.scenes[sceneAt(Math.min(film.total - .001, v))].ch;
    $('b', tip).textContent = mmss(v);
  };
  const seek = (v, run = playing) => {
    if (ended) { ended = false; player.classList.remove('ended', 'counting'); clearTimeout(endTimer); }
    started = true;
    player.classList.add('begun');
    t = Math.max(0, Math.min(film.total - .001, v));
    const k = sceneAt(t);
    if (k !== si) activate(k);
    setAt(sceneEls[k], (t - starts[k]) * 1000, run);
    showTip(t);
    render();
  };
  const showFlash = id => {
    flash.innerHTML = `<svg><use href="#${id}"/></svg>`;
    flash.classList.remove('on'); void flash.offsetWidth; flash.classList.add('on');
  };

  /* end of a film: what's next, a replay, and the way in */
  const end = () => {
    pause();
    ended = true;
    player.classList.add('ended');
    if (items[fi]) items[fi].classList.add('seen');
    const nx = FILMS[fi + 1];
    endEl.innerHTML = `<div class="fe">
      <p class="fe-k">${T(`كمل «${film.t}»`)}</p>
      ${nx ? `<button type="button" class="fe-next" data-next><span class="fe-ring"><svg viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="21"/></svg><svg class="fe-pl" aria-hidden="true"><use href="#i-play"/></svg></span><span class="fe-txt"><small>${T('الفيديو الجاي')}</small><b>${nx.t}</b></span></button>`
        : `<p class="fe-t">${T('شفت الفيديوات الثلاثة. يعيشك على وقتك.')}</p>`}
      <div class="fe-row">
        <button type="button" class="fe-btn" data-replay><svg aria-hidden="true"><use href="#i-loop"/></svg>${T('عاود تفرّج')}</button>
        <a class="btn btn-leaf fe-cta" href="#how" data-order><span>${T('شارك معانا')}</span><svg aria-hidden="true"><use href="#i-arrow"/></svg></a>
      </div>
    </div>`;
    const next = $('[data-next]', endEl);
    if (next) next.addEventListener('click', () => load(fi + 1, true));
    $('[data-replay]', endEl).addEventListener('click', () => load(fi, true));
    if (nx && !reduce && inView) {
      player.classList.add('counting');
      endTimer = setTimeout(() => load(fi + 1, true), 6000);
    }
  };
  // any click on the end card stops the countdown (the buttons still do their job)
  endEl.addEventListener('pointerdown', () => { clearTimeout(endTimer); player.classList.remove('counting'); });

  /* the bar and the caption step up while the pointer moves over the film, and step back when it rests */
  let idle = 0;
  const wake = () => { player.classList.add('act'); clearTimeout(idle); idle = setTimeout(() => player.classList.remove('act'), 2200); };
  player.addEventListener('pointermove', wake);
  player.addEventListener('pointerdown', wake);
  player.addEventListener('pointerleave', () => { clearTimeout(idle); player.classList.remove('act'); });

  /* controls */
  let swallowUntil = 0;                                      // the click that ends a swipe doesn't pause the film
  stage.addEventListener('click', () => { if (performance.now() > swallowUntil) toggle(); });

  /* the bar: press anywhere on it and drag; the film follows to the exact moment, the bubble names the chapter */
  const timeAtX = x => {
    let best = 0, bd = Infinity;
    segEls.forEach((b, j) => {
      const r = b.getBoundingClientRect(), d = x < r.left ? r.left - x : x > r.right ? x - r.right : 0;
      if (d < bd) { bd = d; best = j; }
    });
    const r = segEls[best].getBoundingClientRect(), f = clamp01(RTL ? (r.right - x) / r.width : (x - r.left) / r.width);
    return starts[best] + f * film.scenes[best].d;
  };
  let drag = null;
  segs.addEventListener('pointerdown', e => {
    if (e.button > 0 || !segEls.length) return;
    e.preventDefault();
    try { segs.setPointerCapture(e.pointerId); } catch (x) {}
    drag = { was: playing };
    if (playing) pause();
    player.classList.add('scrub');
    seek(timeAtX(e.clientX), false);
  });
  segs.addEventListener('pointermove', e => {
    if (!segEls.length) return;
    const v = timeAtX(e.clientX);
    if (drag) seek(v, false); else showTip(v);
  });
  const letGo = () => {
    if (!drag) return;
    const was = drag.was; drag = null;
    player.classList.remove('scrub');
    if (was) start();
  };
  segs.addEventListener('pointerup', letGo);
  segs.addEventListener('pointercancel', letGo);

  /* the picture: a sideways swipe moves through the film (a swipe up or down still scrolls the page) */
  let gest = null;
  stage.addEventListener('pointerdown', e => {
    if (e.button > 0) return;
    gest = { id: e.pointerId, x: e.clientX, y: e.clientY, t0: t, moved: false, w: stage.clientWidth };
  });
  stage.addEventListener('pointermove', e => {
    if (!gest || e.pointerId !== gest.id) return;
    const dx = e.clientX - gest.x, dy = e.clientY - gest.y;
    if (!gest.moved) {
      if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) { gest = null; return; }
      if (Math.abs(dx) < 10) return;
      gest.moved = true; gest.was = playing && !ended;
      if (playing) pause();
      try { stage.setPointerCapture(e.pointerId); } catch (x) {}
      player.classList.add('scrub');
    }
    seek(gest.t0 + (RTL ? -dx : dx) / gest.w * film.total, false);
  });
  const swipeEnd = e => {
    if (!gest || e.pointerId !== gest.id) return;
    const g0 = gest; gest = null;
    if (!g0.moved) return;
    swallowUntil = performance.now() + 400;
    player.classList.remove('scrub');
    if (g0.was) start();
  };
  stage.addEventListener('pointerup', swipeEnd);
  stage.addEventListener('pointercancel', swipeEnd);
  big.addEventListener('click', () => start());
  playBtn.addEventListener('click', e => { e.stopPropagation(); toggle(); });
  ccBtn.addEventListener('click', () => {
    const on = player.classList.toggle('nocc');
    ccBtn.setAttribute('aria-pressed', !on);
  });
  if (player.requestFullscreen) fsBtn.addEventListener('click', () => {
    if (document.fullscreenElement) return document.exitFullscreen();
    // on a phone held upright, full screen turns the film sideways, where it reads best
    player.requestFullscreen().then(() => {
      if (innerHeight > innerWidth && screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {});
    }).catch(() => {});
  });
  else fsBtn.hidden = true;
  document.addEventListener('fullscreenchange', () => {
    if (!document.fullscreenElement && screen.orientation && screen.orientation.unlock) try { screen.orientation.unlock(); } catch (e) {}
  });
  // forward is the way the page reads: left in Arabic, right in French
  const fwdKey = RTL ? 'arrowleft' : 'arrowright', backKey = RTL ? 'arrowright' : 'arrowleft';
  player.addEventListener('keydown', e => {
    if (e.target.closest('button, a') && (e.key === ' ' || e.key === 'Enter')) return;
    const k = e.key.toLowerCase();
    if (k === ' ' || k === 'k') { e.preventDefault(); toggle(); }
    else if (k === fwdKey) { e.preventDefault(); seek(t + 5); }                   // 5 seconds on or back
    else if (k === backKey) { e.preventDefault(); seek(t - 5); }
    else if (k === 'pagedown') { e.preventDefault(); go(Math.min(starts.length - 1, Math.max(si, 0) + 1)); }
    else if (k === 'pageup') { e.preventDefault(); go(Math.max(0, si - 1)); }
    else if (k === 'home') { e.preventDefault(); seek(0); }
    else if (/^[0-9]$/.test(k)) { e.preventDefault(); seek(film.total * +k / 10); }
    else if (k === 'c') ccBtn.click();
    else if (k === 'f' && !fsBtn.hidden) fsBtn.click();
  });

  items.forEach((b, i) => b.addEventListener('click', () => {
    if (i === fi && started && !ended) toggle();                     // the film already on: play or pause it
    else load(i, true);
    const r = player.getBoundingClientRect();
    if (r.top < 0 || r.bottom > innerHeight) player.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
  }));
  // links that ask for a film (the hero's "شوف الحكاية"): play it once the player is in view
  let wantPlay = -1;
  $$('a[data-film]').forEach(a => a.addEventListener('click', () => {
    const n = +a.dataset.film || 0;
    if (inView) load(n, true); else { wantPlay = n; }
  }));

  /* plays on its own when it comes into view, rests when it leaves or the tab hides */
  const vio = new IntersectionObserver(([en]) => {
    inView = en.intersectionRatio >= .5;
    if (inView) {
      if (wantPlay >= 0) { const n = wantPlay; wantPlay = -1; load(n, true); }
      else if (!started && !reduce && !userPaused) start();
      else if (autoPaused) start();
    } else if (en.intersectionRatio < .3) {
      if (playing) { pause(); autoPaused = true; }
      if (endTimer) { clearTimeout(endTimer); endTimer = 0; player.classList.remove('counting'); }
    }
  }, { threshold: [0, .3, .5, .75, 1] });
  vio.observe(player);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { if (playing) { pause(); autoPaused = true; } }
    else if (autoPaused && inView) start();
  });
  /* the admin changed the prices: the scenes that show them are made again; in the film on screen, that scene is drawn
     again too, and if it is the one playing it goes on from the same moment */
  document.addEventListener('gc:prices', () => {
    const m = money();
    FILMS.forEach((f, i) => f.scenes.forEach((s, k) => {
      if (!s.live) return;
      Object.assign(s, s.live(m));
      if (i !== fi || !sceneEls[k]) return;
      // the chapter list says the caption to screen readers: it follows too
      const vh = chapBtns[k] && chapBtns[k].querySelector('.vh');
      if (vh) vh.innerHTML = `: ${s.cap}`;
      const keep = sceneEls[k].className;
      sceneEls[k].outerHTML = sceneHTML(s, k);
      sceneEls = $$('.sc', stage);
      sceneEls[k].className = keep;
      if (k === si) { activate(k); setAt(sceneEls[k], (t - starts[k]) * 1000, playing); render(); }
    }));
  });
  // the order popup covers the page: the film rests while it is open
  document.addEventListener('gc:order', e => {
    if (e.detail) { if (playing) { pause(); autoPaused = true; } }
    else if (autoPaused && inView) start();
  });

  load(0, false);
});
