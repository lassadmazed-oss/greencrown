/* Green Crown · two short explainers, one under each box of «كيفاش تخدم الحكاية؟» and «قدّاش باش تكلّفك الزيتونات؟»
   (index.html: <div class="xv" data-xv="use|price">). Animated in code like the films: films.css draws and moves the
   scenes (.sc, .fpc, fx-*), explain.css dresses the pieces and the player.

   You can move freely inside them, with the mouse or a finger:
   · drag the bar: the picture follows to the exact moment, the bubble names the chapter and the time;
   · swipe sideways across the picture (a vertical swipe still scrolls the page);
   · double-tap a side of the picture to jump 5 seconds; tap once to pause or play;
   · arrows ±5 s, Home / End, 0–9 for 0 % – 90 %, Page Up / Page Down from chapter to chapter; the bar marks the
     chapters, and names the one under the pointer.
   Every moment can be reached because each scene's CSS animations are set to the exact time with the
   Web Animations API, and a pause really stops them. */
(window.GCI18N ? GCI18N.ready : Promise.resolve()).then(() => {
  const boxes = [...document.querySelectorAll('.xv[data-xv]')];
  if (!boxes.length) return;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const clamp01 = v => Math.max(0, Math.min(1, v));
  const I18N = window.GCI18N, FRL = !!I18N && I18N.lang === 'fr';
  const RTL = document.documentElement.dir !== 'ltr';
  const pad = n => String(n).padStart(2, '0');
  const mmss = s => { s = Math.max(0, Math.floor(s)); return `${Math.floor(s / 60)}:${pad(s % 60)}`; };
  const fmt = n => Math.round(n).toLocaleString((I18N && I18N.locale) || 'en-US');

  /* ───────── words: written in Derja; French kept here, with the same terms as assets/i18n/fr.js ───────── */
  const NB = ' ';
  const FR = {
    'كيفاش <em>تخدم الحكاية</em>؟': 'Comment <em>ça marche</em> ?',
    'الفكرة الكل، في نصّ دقيقة': 'Toute l’idée, en trente secondes',
    'كيفاش تخدم الحكاية؟ الفكرة الكل، في نصّ دقيقة.': 'Comment ça marche ? Toute l’idée, en trente secondes.',
    'البداية': 'Début', 'الأرض والشجرة': 'La terre et l’arbre', 'الصابة': 'La récolte', 'زيتونات معروفة': 'Des oliviers précis',
    'المدّة': 'La durée', 'العقد': 'Le contrat', 'باختصار': 'En bref',
    'الأرض': 'La terre', 'الشجرة': 'L’arbre', 'يبقاو ملك المشروع': 'Restent au projet',
    'الأرض والشجرة ما تشريهمش: يبقاو ملك المشروع.': 'Vous n’achetez ni la terre ni l’arbre : ils restent au projet.',
    'الزيتونات اللي اخترتهم': 'Les oliviers choisis', 'الصابة من نصيبك': 'Votre part de la récolte',
    'أمّا صابة الزيتونات اللي اخترتهم… من نصيبك إنت.': 'Mais la récolte des oliviers que vous avez choisis… vous revient.',
    'بطاقة زيتونتك': 'La fiche de votre olivier', 'الصف': 'Rang', 'الضيعة': 'Ferme', 'الضيعة النموذجية': 'Ferme pilote',
    'زيتونتك': 'Votre olivier',
    'زيتوناتك معروفة: كل وحدة عندها رقمها وبلاصتها في الضيعة.': 'Vos oliviers sont identifiés : chacun a son numéro et sa place dans la ferme.',
    '10 سنين': '10 ans', '20 سنة': '20 ans', 'سنة إنتاجية': 'ans de production', 'العام 1': 'An 1',
    'المدّة مكتوبة في العقد': 'La durée est écrite dans le contrat',
    'لمدّة محدّدة: 10 ولا 20 سنة إنتاجية، تختارها إنت.': 'Pour une durée fixée : 10 ou 20 ans de production, à vous de choisir.',
    'عقد المشاركة': 'Contrat de participation', 'الزيتونات وأرقامها': 'Les oliviers, numérotés',
    'نصيبك من الصابة': 'Votre part de la récolte', 'الكلفة والمصاريف': 'Le coût et les frais', 'واضح': 'Clair',
    'تقراه قبل ما تمضي': 'Lu avant de signer',
    'وكل شي مكتوب في عقد واضح، تقراه بالراحة قبل ما تمضي.': 'Et tout est écrit dans un contrat clair, à lire tranquillement avant de signer.',
    'الرعاية علينا، <em>والصابة من نصيبك</em>': 'L’entretien pour nous, <em>la récolte pour vous</em>',
    'الغراسة والرعاية': 'Plantation et entretien', 'علينا': 'Pour nous', 'من نصيبك': 'Pour vous',
    'باختصار: الغراسة والرعاية علينا… والصابة من نصيبك.': 'En bref : la plantation et l’entretien pour nous… votre part de la récolte pour vous.',

    'قدّاش <em>باش تخلّص</em>؟': 'Combien <em>allez-vous payer</em> ?',
    'زوز أرقام برك، واضحين من اللول': 'Deux montants, clairs dès le départ',
    'قدّاش باش تخلّص؟ زوز أرقام برك، واضحين من اللول.': 'Combien allez-vous payer ? Deux montants seulement, clairs dès le départ.',
    'زوز أرقام': 'Deux montants', 'مثال': 'Exemple', 'العام الجاي': 'Les années suivantes', 'من غير مفاجآت': 'Sans surprise',
    'وقتاش تخلّص': 'Quand payer', 'احسب الكلفة': 'Calculer le coût', 'احسب قدّاش تكلّفك': 'Calculez votre coût',
    'كلفة المشاركة': 'Coût de participation', 'مرّة وحدة': 'Une seule fois', 'تخلّصو كي تمضي العقد': 'Payé à la signature du contrat',
    'معلوم الرعاية': 'Frais d’entretien', 'كل عام': 'Chaque année', 'السقي، الرعاية والجني': 'Irrigation, soins et récolte',
    'تخلّص حاجتين برك: كلفة المشاركة مرّة وحدة، ومعلوم الرعاية كل عام.': 'Vous payez deux choses : le coût de participation une seule fois, et les frais d’entretien chaque année.',
    'مثال: 5 زيتونات · 20 سنة': 'Exemple : 5 oliviers · 20 ans',
    'الرعاية': 'Entretien', '{0} د.ت × 5 · مرّة وحدة': '{0} DT × 5 · une seule fois', '{0} د.ت × 5 · في العام': '{0} DT × 5 · par an',
    'العام الأوّل': 'La première année', 'د.ت': 'DT',
    'مثال: 5 زيتونات: {0} د.ت مرّة وحدة، و{1} د.ت في العام.': 'Exemple, 5 oliviers : {0} DT une seule fois, et {1} DT par an.',
    'كلفة المشاركة · مرّة وحدة': 'Coût de participation · une fois', 'الرعاية · كل عام': 'Entretien · chaque année', 'العام': 'An',
    'من العام الثاني: {0} د.ت برك': 'Dès la 2e année : {0} DT seulement',
    'العام الأوّل فيه كلفة المشاركة والرعاية. ومن العام الثاني، تخلّص كان الرعاية: {0} د.ت.': 'La première année, le coût de participation et l’entretien. Dès la deuxième, seulement l’entretien : {0} DT.',
    'ملخّص طلبك': 'Récapitulatif', 'الرعاية في العام': 'Entretien par an', 'مصاريف أخرى': 'Autres frais',
    'مصاريف مخبّية': 'frais cachés', 'تشوف كل شي قبل ما تمضي': 'Vous voyez tout avant de signer',
    'ما فمّا حتى مصروف مخبّي: كل شي يبان في الملخّص قبل ما تمضي.': 'Aucun frais caché : tout apparaît dans le récapitulatif avant de signer.',
    'تبعث طلبك': 'Vous envoyez la demande', 'ببلاش، من غير التزام': 'Gratuit, sans engagement',
    'نكلّموك ونمضيو': 'On vous appelle, on signe', 'تقرا العقد وتمضي': 'Vous lisez et signez le contrat',
    'كي تمضي، تخلّص': 'À la signature, vous payez', 'تحويل، كاش ولا شيك': 'Virement, espèces ou chèque',
    'ما تخلّص حتى مليم قبل العقد': 'Pas un millime avant le contrat',
    'تبعث طلبك ببلاش، نكلّموك، وما تخلّص حتى مليم قبل ما تمضي العقد.': 'Vous envoyez votre demande gratuitement, on vous appelle, et vous ne payez rien avant de signer le contrat.',
    'احسب قدّاش <em>تكلّفك</em>': 'Calculez <em>votre coût</em>', 'جرّب المحاكي': 'Essayez le simulateur',
    'حب تعرف قدّاش باش تخلّص إنت؟ جرّب المحاكي، وتعرف في دقيقة.': 'Vous voulez savoir combien vous paierez ? Essayez le simulateur : une minute suffit.',

    'المشاركة، بالساهل': 'La participation, simplement', 'الكلفة، بالساهل': 'Le coût, simplement',
    'فيديو': 'vidéo', 'شغّل': 'Lire', 'وقّف': 'Pause', 'الشاشة الكاملة': 'Plein écran',
    'وين وصلت في الفيديو': 'Position dans la vidéo', 'عاود تفرّج': 'Revoir',
    'الشرح الجاي: الكلفة': 'Ensuite : le coût', 'كمّلت الشرح': 'Explication terminée', 'متوقّف': 'En pause',
    '{0} ثواني': '{0} s',
  };
  const typo = s => s.replace(/\s*([?!:;])(?![^<]*>)/g, `${NB}$1`).replace(/«\s*/g, `«${NB}`).replace(/\s*»/g, `${NB}»`);
  const T = (s, ...a) => {
    let out = FRL ? (FR[s] != null ? typo(FR[s]) : (I18N ? I18N.t(s) : s)) : s;
    a.forEach((v, i) => { out = out.replace(`{${i}}`, v); });
    return out;
  };

  /* ───────── building blocks (the stage is 1600 × 900; HTML pieces sit in % of it) ───────── */
  const P = (x, y, inner, o = {}) =>
    `<div class="fpc ${o.c || ''}" style="--x:${x}%;--y:${y}%;${o.w ? `--w:${o.w}%;` : ''}${o.d != null ? `--d:${o.d}s;` : ''}${o.t ? `--t:${o.t}s;` : ''}">${inner}</div>`;
  const X = x => RTL ? x : 100 - x;                      // pieces that come in order swap sides in French
  // cards that go together (two amounts, the two sides) sit in one row of the same piece: the row follows the
  // page's direction by itself and keeps its cards the same height, whatever the length of their words
  const ic = n => `<img src="assets/icons/${n}.png" alt="">`;
  const use = (id, c = '') => `<svg class="${c}" viewBox="0 0 24 24" aria-hidden="true"><use href="#${id}"/></svg>`;
  const check = use('i-check');
  const logo = (c = '') => `<svg class="f-logo ${c}" viewBox="0 0 100 70" aria-hidden="true"><use href="#logo"/></svg>`;
  const chip = (icon, text, c = '') => `<span class="x-chip ${c}">${icon ? ic(icon) : ''}<span>${T(text)}</span></span>`;
  const tile = (icon, c = '') => `<span class="x-tile ${c}">${ic(icon)}</span>`;
  const count = (from, to, d, t, o = {}) =>
    `<b class="fcount" data-from="${from}" data-to="${to}" data-d="${d}" data-t="${t}"${o.plain ? ' data-plain' : ''}${o.lin ? ' data-lin' : ''}>${o.plain ? to : fmt(to)}</b>`;
  const g = (cls, d, inner, extra = '') => `<g class="${cls}" style="--d:${d}s;${extra}">${inner}</g>`;
  const glow = (x, y, r, id = 'xgGlow') => `<circle cx="${x}" cy="${y}" r="${r}" fill="url(#${id})"/>`;
  const tree = (cx, gy, s) => `<use href="#xm-tree" x="${cx - 180 * s}" y="${gy - 340 * s}" width="${360 * s}" height="${340 * s}"/>`;
  const olive = (x, y, c = '#3f5f2a') => `<ellipse cx="${x}" cy="${y}" rx="10" ry="13" fill="${c}"/><ellipse cx="${x - 3}" cy="${y - 5}" rx="3" ry="4" fill="#fff" opacity=".35"/>`;
  const SUN = (x, y, r = 46) => `${glow(x, y, r * 3)}
    <g class="fx-spin" style="--t:30s">${Array.from({ length: 12 }, (_, i) => {
      const a = i * Math.PI / 6, c = Math.cos(a), s = Math.sin(a);
      return `<path d="M${(x + c * r * 1.3).toFixed(1)} ${(y + s * r * 1.3).toFixed(1)}L${(x + c * r * 1.7).toFixed(1)} ${(y + s * r * 1.7).toFixed(1)}" stroke="#f4c35a" stroke-width="8" stroke-linecap="round"/>`;
    }).join('')}</g><circle cx="${x}" cy="${y}" r="${r}" fill="url(#xgSun)"/>`;
  // far hills with round olive crowns, then soil with a grass edge (surface at y ≈ 696 in the middle)
  const GROUND = `${[[90, 660, 34], [170, 650, 28], [250, 655, 38], [1290, 664, 32], [1380, 658, 40], [1480, 668, 30]].map(([x, y, r]) =>
      `<path d="M${x} ${y + r * .9}V${y + r * .3}" stroke="#93b878" stroke-width="7"/><ellipse cx="${x}" cy="${y}" rx="${r * 1.2}" ry="${r * .85}" fill="#a5c784"/>`).join('')}
    <path d="M0 900V676C240 640 520 628 800 640S1360 676 1600 652V900Z" fill="#d3e5bb"/>
    <path d="M0 900V724C300 696 560 688 800 694S1320 716 1600 706V900Z" fill="url(#xgSoil)"/>
    <path d="M0 726C300 698 560 690 800 696S1320 718 1600 708" fill="none" stroke="#86bf55" stroke-width="12" stroke-linecap="round"/>`;
  const LEAVES = [[170, 190, 20, 1.4], [330, 650, -30, 1], [1260, 170, 140, 1.2], [1430, 630, 200, .9], [1380, 400, 60, 1.1]]
    .map(([x, y, r, s], i) => `<g transform="translate(${x} ${y}) rotate(${r})"><g class="fx-float" style="--d:${-i * .9}s;--t:${5 + i % 3}s"><use href="#leaf-f" x="-30" y="-15" width="${60 * s}" height="${30 * s}" color="#7cbc4f" opacity=".55"/></g></g>`).join('');
  const RING = (cx, cy, r) => `<circle cx="${cx}" cy="${cy}" r="${r}" fill="none" stroke="#a8d77a" stroke-width="3" stroke-linecap="round" pathLength="1" class="fx-draw" style="--d:.2s;--t:1.6s"/>
    <g class="fx-spin" style="--t:40s"><circle cx="${cx}" cy="${cy}" r="${r + 28}" fill="none" stroke="rgba(168,215,122,.28)" stroke-width="2" stroke-dasharray="3 12"/></g>`;
  const crate = (cx, gy, w = 210) => {
    const h = w * .38, x0 = cx - w / 2;
    return `<path d="M${x0} ${gy}L${x0 + w * .07} ${gy - h}H${x0 + w * .93}L${x0 + w} ${gy}Z" fill="#c08d52"/>
      <path d="M${x0 + w * .04} ${gy - h * .36}H${x0 + w * .96}M${x0 + w * .055} ${gy - h * .7}H${x0 + w * .945}" stroke="#9c6d3b" stroke-width="5"/>
      <path d="M${x0 + w * .07} ${gy - h}H${x0 + w * .93}" stroke="#8a5e31" stroke-width="9" stroke-linecap="round"/>`;
  };

  /* the drawings the scenes share: put once in each player (ids start with x, apart from the films' own) */
  const DEFS = `<svg class="f-defs" aria-hidden="true" width="0" height="0"><defs>
    <linearGradient id="xgCan" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#b3d58c"/><stop offset="1" stop-color="#4f8a3c"/></linearGradient>
    <linearGradient id="xgCanD" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#7fb35e"/><stop offset="1" stop-color="#2f6a2e"/></linearGradient>
    <linearGradient id="xgTrunk" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#6e5843"/><stop offset=".5" stop-color="#9a8263"/><stop offset="1" stop-color="#5a4634"/></linearGradient>
    <linearGradient id="xgSoil" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c29e70"/><stop offset="1" stop-color="#8d6c47"/></linearGradient>
    <radialGradient id="xgGlow"><stop offset="0" stop-color="#f7cd6e" stop-opacity=".5"/><stop offset="1" stop-color="#f7cd6e" stop-opacity="0"/></radialGradient>
    <radialGradient id="xgGlowL"><stop offset="0" stop-color="#a8d77a" stop-opacity=".4"/><stop offset="1" stop-color="#a8d77a" stop-opacity="0"/></radialGradient>
    <radialGradient id="xgSun" cx=".4" cy=".35"><stop offset="0" stop-color="#ffe9a8"/><stop offset="1" stop-color="#f0b54a"/></radialGradient>
    <symbol id="xm-tree" viewBox="-180 -340 360 340" overflow="visible">
      <path fill="url(#xgTrunk)" d="M-24 0C-14-30-20-58-42-84-54-98-66-108-80-116L-68-128C-50-116-32-102-18-88-12-104-14-122-24-140L-8-146C6-124 10-102 4-80 16-98 34-110 56-118L62-104C38-94 22-80 16-58 10-36 14-16 28 0Z"/>
      <g fill="url(#xgCanD)" opacity=".9"><ellipse cx="-92" cy="-136" rx="70" ry="34"/><ellipse cx="84" cy="-140" rx="76" ry="36"/></g>
      <g fill="url(#xgCan)">
        <ellipse cx="-96" cy="-164" rx="74" ry="48"/><ellipse cx="90" cy="-170" rx="80" ry="50"/>
        <ellipse cx="-6" cy="-200" rx="98" ry="62"/><ellipse cx="-118" cy="-218" rx="54" ry="40"/>
        <ellipse cx="116" cy="-226" rx="56" ry="40"/><ellipse cx="4" cy="-264" rx="80" ry="52"/>
        <ellipse cx="-62" cy="-284" rx="46" ry="34"/><ellipse cx="68" cy="-288" rx="48" ry="34"/>
      </g>
      <g fill="#e2f0c8" opacity=".38"><ellipse cx="-30" cy="-300" rx="42" ry="14"/><ellipse cx="-128" cy="-236" rx="26" ry="10"/><ellipse cx="60" cy="-236" rx="34" ry="12"/><ellipse cx="-70" cy="-182" rx="30" ry="10"/></g>
    </symbol>
  </defs></svg>`;
  const AMB = `<div class="fp-amb" aria-hidden="true">${Array.from({ length: 10 }, (_, i) =>
    `<i style="--l:${(i * 53 + 7) % 100}%;--s:${(.4 + (i % 4) * .2).toFixed(2)}cqw;--t:${9 + (i % 5) * 2.2}s;--d:${(-i * 1.3).toFixed(1)}s;--dx:${(i % 2 ? 1 : -1) * (2 + i % 3) * 1.5}cqw"></i>`).join('')}</div>`;
  const TITLE = (iconTile, h, s, cap, extra = '') => ({ d: 4.2, sky: 'dark', dk: 1, ch: 'البداية', cap,
    art: `${glow(800, 300, 470)}${LEAVES}${RING(800, 252, 150)}${extra}`,
    html: P(50, 28, iconTile, { c: 'fx-pop', d: .3 }) +
      P(50, 60, `<div class="x-h">${T(h)}</div>`, { c: 'fx-up', d: .75 }) +
      P(50, 80, `<div class="x-s">${T(s)}</div>`, { c: 'fx-up', d: 1.05 }) });

  /* ───────── film A · how taking part works ───────── */
  const OLV = [[600, 470], [660, 430], [750, 450], [810, 490], [540, 520], [880, 530], [690, 520], [620, 560], [780, 560], [500, 470], [900, 470], [720, 390]];
  const PLOT = (() => {                                   // a small plot: 7 × 4 young trees, five of them yours
    const mine = new Set([9, 10, 11, 16, 17]);
    let h = '';
    for (let r = 0; r < 4; r++) for (let c = 0; c < 7; c++) {
      const i = r * 7 + c, x = 880 + c * 95, y = 330 + r * 105, m = mine.has(i), d = (.15 + (r + c) * .06).toFixed(2);
      h += g(`fx-pop ob`, d, `<path d="M${x} ${y + 38}V${y + 12}" stroke="${m ? '#6b5a3f' : '#cbbfa6'}" stroke-width="5" stroke-linecap="round"/>
        <circle cx="${x}" cy="${y}" r="${m ? 27 : 22}" fill="${m ? 'url(#xgCan)' : '#dfe6cf'}"/>`);
      if (m) h += `<circle cx="${x}" cy="${y}" r="40" fill="none" stroke="#7cbc4f" stroke-width="4" pathLength="1" class="fx-draw" style="--d:${(1.5 + [...mine].indexOf(i) * .22).toFixed(2)}s;--t:.7s"/>`;
    }
    return h;
  })();
  const TAG = `<div class="x-tag"><div class="x-tag-h">${logo()}<small>${T('بطاقة زيتونتك')}</small></div>
    <b dir="ltr">GC · 2027 · 000482</b>
    <dl><div><dt>${T('الصف')}</dt><dd dir="ltr">B · 3</dd></div><div><dt>${T('الضيعة')}</dt><dd>${T('الضيعة النموذجية')}</dd></div></dl></div>`;
  const DOC = `<div class="x-doc"><div class="x-doc-h">${logo()}<b>${T('عقد المشاركة')}</b></div>
    <ul>${['الزيتونات وأرقامها', 'المدّة', 'نصيبك من الصابة', 'الكلفة والمصاريف'].map((r, i) =>
      `<li><i class="fx-pop" style="--d:${(1 + i * .5).toFixed(1)}s">${check}</i><span>${T(r)}</span></li>`).join('')}</ul>
    <div class="x-doc-f"><svg class="x-sign" viewBox="0 0 220 54" aria-hidden="true"><path d="M6 38C26 8 40 46 58 26S88 8 98 30 128 44 146 16 182 34 214 18" pathLength="1" class="fx-draw" style="--d:3.3s;--t:1s"/></svg>
      <span class="x-stamp fx-stamp" style="--d:4.3s">${T('واضح')}</span></div></div>`;
  const SIDE = (icon, b, s, d) => `<div class="x-side fx-up" style="--d:${d}s">${tile(icon)}<b>${T(b)}</b><small>${T(s)}</small></div>`;

  const USE = [
    TITLE(tile('key', 'xl'), 'كيفاش <em>تخدم الحكاية</em>؟', 'الفكرة الكل، في نصّ دقيقة', 'كيفاش تخدم الحكاية؟ الفكرة الكل، في نصّ دقيقة.'),

    { d: 6.4, sky: 'day', ch: 'الأرض والشجرة', cap: 'الأرض والشجرة ما تشريهمش: يبقاو ملك المشروع.',
      art: `${SUN(1390, 170)}${GROUND}${g('fx-fade', .05, tree(800, 704, 1.05), '--t:.8s')}`,
      html: P(30, 84, `<span class="x-chip no">${ic('soil')}<span>${T('الأرض')}</span><i class="st fx-growX" style="--d:2s"></i></span>`, { c: 'fx-up', d: .7 }) +
        P(66, 27, `<span class="x-chip no">${ic('trees')}<span>${T('الشجرة')}</span><i class="st fx-growX" style="--d:2.5s"></i></span>`, { c: 'fx-up', d: 1.1 }) +
        P(50, 11, chip('shield', 'يبقاو ملك المشروع', 'lf'), { c: 'fx-pop', d: 3.3 }) },

    { d: 6.6, sky: 'gold', ch: 'الصابة', cap: 'أمّا صابة الزيتونات اللي اخترتهم… من نصيبك إنت.',
      art: `${SUN(230, 160, 40)}${GROUND}${g('fx-fade', 0, tree(700, 704, 1.1), '--t:.6s')}
        ${g('fx-up', 1.2, crate(1180, 706, 230))}
        ${OLV.map(([x, y], i) => {
          const pop = g('fx-pop', (.3 + i * .07).toFixed(2), olive(x, y, i % 3 ? '#3f5f2a' : '#4a3550'));
          if (i >= 6) return pop;
          const tx = 1118 + (i % 3) * 52, ty = 612 - Math.floor(i / 3) * 18;
          return `<g class="fx-fall" style="--d:${(2 + i * .16).toFixed(2)}s;--fx:${tx - x}px;--fy:${ty - y}px">${pop}</g>`;
        }).join('')}`,
      html: P(50, 11, chip('olives', 'الزيتونات اللي اخترتهم'), { c: 'fx-up', d: .4 }) +
        P(72, 89, `<span class="x-chip ok">${check}<span>${T('الصابة من نصيبك')}</span></span>`, { c: 'fx-pop', d: 3.5 }) },

    { d: 6.2, sky: 'cream', ch: 'زيتونات معروفة', cap: 'زيتوناتك معروفة: كل وحدة عندها رقمها وبلاصتها في الضيعة.',
      art: `${glow(1180, 480, 420, 'xgGlowL')}<rect x="820" y="270" width="720" height="470" rx="40" fill="#fff" opacity=".6" class="fx-zoom" style="--d:.05s"/>${PLOT}`,
      html: P(25, 50, TAG, { c: 'fx-swing', w: 38, d: .5 }) +
        P(72.8, 38.5, `<img class="x-pin" src="assets/icons/pin.png" alt="">`, { c: 'fx-drop', d: 2.6 }) },

    { d: 6, sky: 'dawn', ch: 'المدّة', cap: 'لمدّة محدّدة: 10 ولا 20 سنة إنتاجية، تختارها إنت.',
      art: glow(800, 470, 440),
      html: P(50, 14, `<div class="x-pills"><span>${T('10 سنين')}</span><span class="sel">${T('20 سنة')}</span></div>`, { c: 'fx-up', d: .3 }) +
        P(50, 40, `<div class="x-big">${count(1, 20, 1.2, 2.8, { plain: 1, lin: 1 })}<small>${T('سنة إنتاجية')}</small></div>`, { c: 'fx-up', d: .9 }) +
        P(50, 65, `<div class="x-yrs"><i class="fx-growX" style="--d:1.2s;--t:2.8s"></i></div><div class="x-yl"><span>${T('العام 1')}</span><span>10</span><span>20</span></div>`, { c: 'fx-up', w: 66, d: .9 }) +
        P(50, 87, chip('contract', 'المدّة مكتوبة في العقد', 'lf'), { c: 'fx-pop', d: 4.3 }) },

    { d: 6.6, sky: 'cream', ch: 'العقد', cap: 'وكل شي مكتوب في عقد واضح، تقراه بالراحة قبل ما تمضي.',
      art: glow(560, 460, 420, 'xgGlowL'),
      html: P(X(38), 45, DOC, { c: 'fx-zoom', w: 44, d: .2 }) +
        P(X(81), 45, tile('contract', 'lg'), { c: 'fx-pop', d: .6 }) +
        P(50, 90, chip('eye', 'تقراه قبل ما تمضي', 'lf'), { c: 'fx-pop', d: 2.9 }) },

    { d: 5.4, sky: 'dark', dk: 1, ch: 'باختصار', cap: 'باختصار: الغراسة والرعاية علينا… والصابة من نصيبك.',
      art: `${glow(800, 520, 480)}${LEAVES}`,
      html: P(50, 17, `<div class="x-h md">${T('الرعاية علينا، <em>والصابة من نصيبك</em>')}</div>`, { c: 'fx-up', d: .2 }) +
        P(50, 60, `<div class="x-sides">${SIDE('field', 'الغراسة والرعاية', 'علينا', .8)}<span class="x-seal fx-pop" style="--d:1.5s">${logo()}</span>${SIDE('oil', 'الصابة', 'من نصيبك', 1.1)}</div>`, { w: 70 }) },
  ];

  /* ───────── film B · the price, clear from the start. Its numbers are the admin's prices (GC.prices, gc-core.js),
     for an example of 5 trees over 20 years; the scenes that show them are drawn again when they change ───────── */
  const money = () => {
    const p = window.GC && GC.prices ? GC.prices.get() : { term: { 10: 50, 20: 100 }, care: 15 }, pt = +p.term[20], ct = +p.care;
    return { pt, ct, part: pt * 5, care: ct * 5, first: (pt + ct) * 5 };
  };
  const PAY = (icon, t, badge, s, d, loop, up) => `<div class="x-pay fx-up" style="--d:${up}s">${tile(icon, 'sm')}<b>${T(t)}</b>
    <span class="x-badge fx-pop" style="--d:${d}s">${loop ? use('i-loop', 'fx-spin') : '<em>1×</em>'}${T(badge)}</span><small>${T(s)}</small></div>`;
  const DT = `<i>${T('د.ت')}</i>`;
  const RC = m => `<div class="x-rc">
    <div class="r fx-up" style="--d:1s"><span>${T('كلفة المشاركة')}<small>${T('{0} د.ت × 5 · مرّة وحدة', fmt(m.pt))}</small></span><b>${count(0, m.part, 1.1, 1.1)} ${DT}</b></div>
    <div class="r fx-up" style="--d:1.9s"><span>${T('الرعاية')}<small>${T('{0} د.ت × 5 · في العام', fmt(m.ct))}</small></span><b>${count(0, m.care, 2, 1)} ${DT}</b></div>
    <hr class="fx-growX" style="--d:2.9s">
    <div class="r tot fx-up" style="--d:3.2s"><span>${T('العام الأوّل')}</span><b>${count(0, m.first, 3.3, 1.2)} ${DT}</b></div></div>`;
  // the first year, then the care alone: each bar as tall as what it costs
  const BARS = m => { const h = Math.max(4, Math.round(m.care / m.first * 100)); return `<div class="x-bars">${[m.first, m.care, m.care, m.care, m.care].map((v, i) => `<div>
      <small class="fx-up" style="--d:${(1 + i * .35).toFixed(2)}s">${fmt(v)}</small>
      <i class="fx-grow ob" style="--h:${i ? h : 100}%;--d:${(.4 + i * .35).toFixed(2)}s">${i ? '' : `<em style="--h:${h}%"></em>`}</i>
      <b>${T('العام')} ${i + 1}</b></div>`).join('')}<div class="more"><i></i><i></i><i></i></div></div>`; };
  const SUM = m => `<div class="x-sum"><div class="x-sum-h">${logo()}<b>${T('ملخّص طلبك')}</b></div>
    <div class="r"><span>${T('كلفة المشاركة')}</span><b>${fmt(m.part)} ${DT}</b></div>
    <div class="r"><span>${T('الرعاية في العام')}</span><b>${fmt(m.care)} ${DT}</b></div>
    <div class="r z"><span>${T('مصاريف أخرى')}</span><b>0 ${DT}</b></div>
    <span class="x-scan fx-scan">${ic('search')}</span></div>`;
  const PATH = `<div class="x-path"><i class="x-line fx-growX" style="--d:.6s;--t:2.8s"></i>${[
      ['phone', 'تبعث طلبك', 'ببلاش، من غير التزام'], ['contract', 'نكلّموك ونمضيو', 'تقرا العقد وتمضي'], ['coins', 'كي تمضي، تخلّص', 'تحويل، كاش ولا شيك']]
    .map(([i, t, s], k) => `<div class="x-st fx-pop" style="--d:${(.3 + k * 1.2).toFixed(1)}s">${tile(i, 'sm')}<b>${T(t)}</b><small>${T(s)}</small>
      <em class="x-ok fx-pop" style="--d:${(1 + k * 1.2).toFixed(1)}s">${check}</em></div>`).join('')}</div>`;

  const PRICE = [
    TITLE(tile('calculator', 'xl'), 'قدّاش <em>باش تخلّص</em>؟', 'زوز أرقام برك، واضحين من اللول', 'قدّاش باش تخلّص؟ زوز أرقام برك، واضحين من اللول.'),

    { d: 6.6, sky: 'cream', ch: 'زوز أرقام', cap: 'تخلّص حاجتين برك: كلفة المشاركة مرّة وحدة، ومعلوم الرعاية كل عام.',
      art: glow(800, 450, 470, 'xgGlowL'),
      html: P(50, 50, `<div class="x-pays">${PAY('key', 'كلفة المشاركة', 'مرّة وحدة', 'تخلّصو كي تمضي العقد', 1.3, 0, .3)}${PAY('watering-can', 'معلوم الرعاية', 'كل عام', 'السقي، الرعاية والجني', 2.3, 1, 1.3)}</div>`, { w: 77 }) },

    // the scenes with numbers: live(m) gives their pieces, and their caption when it has numbers (in the page's language)
    { d: 7.2, sky: 'cream', ch: 'مثال', art: glow(800, 520, 460, 'xgGlowL'),
      live: m => ({ cap: T('مثال: 5 زيتونات: {0} د.ت مرّة وحدة، و{1} د.ت في العام.', fmt(m.part), fmt(m.care)),
        html: P(50, 12, chip('olives', 'مثال: 5 زيتونات · 20 سنة'), { c: 'fx-up', d: .2 }) +
          P(50, 57, RC(m), { c: 'fx-zoom', w: 52, d: .5 }) }) },

    { d: 6.8, sky: 'day', ch: 'العام الجاي', art: glow(800, 500, 460),
      live: m => ({ cap: T('العام الأوّل فيه كلفة المشاركة والرعاية. ومن العام الثاني، تخلّص كان الرعاية: {0} د.ت.', fmt(m.care)),
        html: P(50, 11, `<div class="x-keys"><span><i class="k1"></i>${T('كلفة المشاركة · مرّة وحدة')}</span><span><i class="k2"></i>${T('الرعاية · كل عام')}</span></div>`, { c: 'fx-up', d: .2 }) +
          P(50, 58, BARS(m), { w: 70 }) +
          P(X(40), 41, `<span class="x-chip ok"><span>${T('من العام الثاني: {0} د.ت برك', fmt(m.care))}</span></span>`, { c: 'fx-pop', d: 3.4 }) }) },

    { d: 6.2, sky: 'cream', ch: 'من غير مفاجآت', cap: 'ما فمّا حتى مصروف مخبّي: كل شي يبان في الملخّص قبل ما تمضي.',
      art: glow(560, 460, 420, 'xgGlowL'),
      live: m => ({ html: P(X(36), 45, SUM(m), { c: 'fx-zoom', w: 40, d: .2 }) +
        P(X(78), 45, `<div class="x-big">${count(3, 0, 1.2, 2, { plain: 1, lin: 1 })}<small>${T('مصاريف مخبّية')}</small></div>`, { c: 'fx-up', d: .8 }) +
        P(50, 87, chip('shield', 'تشوف كل شي قبل ما تمضي', 'lf'), { c: 'fx-pop', d: 3.4 }) }) },

    { d: 6.6, sky: 'dawn', ch: 'وقتاش تخلّص', cap: 'تبعث طلبك ببلاش، نكلّموك، وما تخلّص حتى مليم قبل ما تمضي العقد.',
      art: glow(800, 420, 460),
      html: P(50, 46, PATH, { w: 86 }) +
        P(50, 84, chip('shield', 'ما تخلّص حتى مليم قبل العقد', 'lf'), { c: 'fx-pop', d: 4.3 }) },

    { d: 5, sky: 'dark', dk: 1, ch: 'احسب الكلفة', cap: 'حب تعرف قدّاش باش تخلّص إنت؟ جرّب المحاكي، وتعرف في دقيقة.',
      art: `${glow(800, 300, 470)}${LEAVES}${RING(800, 252, 150)}`,
      html: P(50, 28, tile('calculator', 'xl'), { c: 'fx-pop', d: .2 }) +
        P(50, 60, `<div class="x-h">${T('احسب قدّاش <em>تكلّفك</em>')}</div>`, { c: 'fx-up', d: .6 }) +
        P(50, 80, `<span class="x-cta">${T('جرّب المحاكي')}${use('i-arrow')}</span>`, { c: 'fx-pop', d: 1.2 }) },
  ];

  const FILMS = {
    use: { t: T('المشاركة، بالساهل'), scenes: USE, next: 'price' },
    price: { t: T('الكلفة، بالساهل'), scenes: PRICE },
  };
  Object.values(FILMS).forEach(f => {
    f.scenes.forEach(s => { s.ch = T(s.ch); if (s.cap) s.cap = T(s.cap); if (s.live) Object.assign(s, s.live(money())); });
    f.total = f.scenes.reduce((a, s) => a + s.d, 0);
  });

  /* ───────── the Web Animations side: any moment, really paused ───────── */
  const cssAnims = el => el.getAnimations({ subtree: true }).filter(a => typeof CSSAnimation === 'undefined' || a instanceof CSSAnimation);
  const setAt = (el, ms, run) => cssAnims(el).forEach(a => {
    const end = a.effect ? a.effect.getComputedTiming().endTime : Infinity;
    if (ms >= end) { a.currentTime = end; a.pause(); return; }   // a finished piece rests on its last frame
    a.currentTime = Math.max(0, ms);
    if (run) a.play(); else a.pause();
  });

  /* ───────── one player ───────── */
  const all = [];
  const makePlayer = (box, key) => {
    const F = FILMS[key];
    const starts = []; let acc = 0; F.scenes.forEach(s => { starts.push(acc); acc += s.d; });
    const total = F.total;
    const inner = s => `${s.art ? `<svg class="art" viewBox="0 0 1600 900" preserveAspectRatio="xMidYMid slice" aria-hidden="true">${s.art}</svg>` : ''}${s.html || ''}`;
    const sceneHTML = (s, k) => `<div class="sc${s.dk ? ' dk' : ''}" data-k="${k}">${inner(s)}</div>`;
    const nx = F.next && FILMS[F.next];

    box.innerHTML = `
      <div class="xv-pic">
        <div class="fp-stage xv-stage paused" data-sky="dark">${DEFS}${AMB}${F.scenes.map(sceneHTML).join('')}</div>
        <div class="xv-bub" aria-hidden="true"><b></b><small></small></div>
        <span class="xv-tap" data-side="a" aria-hidden="true"></span><span class="xv-tap" data-side="b" aria-hidden="true"></span>
        <button type="button" class="xv-big" aria-label="${T('شغّل')} · ${F.t}"><span class="xv-big-ic">${use('i-play')}</span></button>
        <div class="xv-held" aria-hidden="true"><span>${use('i-play')}<b>${T('متوقّف')}</b></span></div>
        <div class="xv-end"><div class="xv-end-in">
          <b class="xv-end-t">${T('كمّلت الشرح')}</b>
          <div class="xv-end-row"><button type="button" class="xv-btn" data-replay>${use('i-loop')}${T('عاود تفرّج')}</button>
          ${nx ? `<button type="button" class="xv-btn go" data-next>${use('i-play')}${T('الشرح الجاي: الكلفة')}</button>`
            : `<a class="btn btn-leaf xv-go" href="#how" data-order><span>${T('احسب قدّاش تكلّفك')}</span>${use('i-arrow')}</a>`}</div>
        </div></div>
      </div>
      <div class="xv-cap" aria-live="polite"></div>
      <div class="xv-ctl">
        <button type="button" class="xv-b xv-play" aria-label="${T('شغّل')}">${use('i-play', 'i-pl')}${use('i-pause', 'i-pa')}</button>
        <div class="xv-track" role="slider" tabindex="0" aria-label="${T('وين وصلت في الفيديو')}" aria-valuemin="0" aria-valuemax="${Math.round(total)}" aria-valuenow="0">
          <div class="xv-rail"><i class="xv-fill"></i>${starts.slice(1).map(s => `<i class="xv-tick" style="--at:${(s / total).toFixed(4)}"></i>`).join('')}<span class="xv-knob"></span></div>
          <span class="xv-tip"><small></small><b dir="ltr"></b></span>
        </div>
        <span class="xv-time" dir="ltr">0:00 / ${mmss(total)}</span>
        <button type="button" class="xv-b xv-fs" aria-label="${T('الشاشة الكاملة')}">${use('i-full')}</button>
      </div>`;
    box.tabIndex = 0;
    box.setAttribute('role', 'region');
    box.setAttribute('aria-roledescription', T('فيديو'));
    box.setAttribute('aria-label', F.t);

    const pic = $('.xv-pic', box), stage = $('.xv-stage', box), amb = $('.fp-amb', stage), sceneEls = $$('.sc', stage);
    const cap = $('.xv-cap', box), track = $('.xv-track', box), rail = $('.xv-rail', box), tip = $('.xv-tip', box);
    const time = $('.xv-time', box), playBtn = $('.xv-play', box), fsBtn = $('.xv-fs', box), bub = $('.xv-bub', box);

    let t = 0, si = -1, playing = false, started = false, ended = false, raf = 0, last = 0;
    let counters = [], autoPaused = false, userPaused = false, seenOnce = false, inView = false;

    const sceneAt = v => { let k = 0; for (let j = 0; j < starts.length; j++) if (v >= starts[j]) k = j; return k; };
    const setCap = text => {
      cap.innerHTML = text ? text.split(' ').map((w, i) => `<span style="--i:${i}">${w}</span>`).join(' ') : '';
      cap.classList.remove('in'); void cap.offsetWidth; cap.classList.add('in');
    };

    // still frame: the first scene at rest, its pieces in their final place
    sceneEls[0].classList.add('vis');
    stage.dataset.sky = F.scenes[0].sky;
    setCap(F.scenes[0].cap);

    const activate = k => {
      si = k;
      sceneEls.forEach((el, j) => {
        if (j === k) return;
        if (el.classList.contains('vis')) {                  // fades out, its pieces resting where they ended
          el.classList.remove('vis');
          setTimeout(() => { if (!el.classList.contains('vis')) el.classList.remove('on'); }, 700);
        } else el.classList.remove('on');
      });
      const el = sceneEls[k], s = F.scenes[k];
      el.classList.remove('on'); void el.offsetWidth; el.classList.add('on', 'vis');
      stage.dataset.sky = s.sky;
      setCap(s.cap);
      counters = $$('.fcount', el).map(c => ({ el: c, from: +c.dataset.from, to: +c.dataset.to, d: +c.dataset.d || 0, t: +c.dataset.t || 1.5,
        plain: c.dataset.plain !== undefined, lin: c.dataset.lin !== undefined, last: null }));
    };

    const render = () => {
      const p = clamp01(t / total);
      box.style.setProperty('--p', p.toFixed(4));
      time.textContent = `${mmss(t)} / ${mmss(total)}`;
      track.setAttribute('aria-valuenow', Math.round(t));
      track.setAttribute('aria-valuetext', `${mmss(t)} · ${F.scenes[Math.max(0, si)].ch}`);
      if (si >= 0) {
        const local = t - starts[si];
        counters.forEach(c => {
          const q = reduce ? 1 : clamp01((local - c.d) / c.t), e = c.lin ? q : 1 - Math.pow(1 - q, 3);
          const v = c.from + (c.to - c.from) * e, txt = c.plain ? String(Math.round(v)) : fmt(v);
          if (txt !== c.last) { c.el.textContent = txt; c.last = txt; }
        });
      }
    };

    // move to any moment; run: the picture plays on from there, or rests on that frame
    const seek = (v, run = playing) => {
      if (ended) { ended = false; box.classList.remove('ended'); }
      if (!started) { started = true; box.classList.add('begun'); }
      t = Math.max(0, Math.min(total - .001, v));
      const k = sceneAt(t);
      if (k !== si) activate(k);
      setAt(sceneEls[k], (t - starts[k]) * 1000, run);
      render();
    };

    const tick = now => {
      raf = 0;
      if (!playing) return;
      t += Math.min(.1, (now - last) / 1000);
      last = now;
      if (t >= total) { t = total; render(); return end(); }
      const k = sceneAt(t);
      if (k !== si) { activate(k); setAt(sceneEls[k], (t - starts[k]) * 1000, true); }
      render();
      raf = requestAnimationFrame(tick);
    };

    const play = () => {
      if (ended) { t = 0; ended = false; box.classList.remove('ended'); }
      all.forEach(o => { if (o.box !== box) o.rest(); });       // one explainer at a time
      if (!started) { started = true; box.classList.add('begun'); }
      if (si < 0) activate(sceneAt(t));
      playing = true; userPaused = false; autoPaused = false;
      setAt(sceneEls[si], (t - starts[si]) * 1000, true);
      amb.getAnimations({ subtree: true }).forEach(a => a.play());
      stage.classList.remove('paused');
      box.classList.add('playing');
      playBtn.setAttribute('aria-label', T('وقّف'));
      last = performance.now();
      if (!raf) raf = requestAnimationFrame(tick);
    };
    const pause = auto => {
      if (!playing) return;
      playing = false;
      autoPaused = !!auto;
      if (raf) { cancelAnimationFrame(raf); raf = 0; }
      // the motion stops where it is; a crossfade between two scenes (a CSS transition) still finishes
      cssAnims(stage).forEach(a => { if (a.playState === 'running') a.pause(); });
      stage.classList.add('paused');
      box.classList.remove('playing');
      playBtn.setAttribute('aria-label', T('شغّل'));
    };
    const toggle = () => { if (playing) { pause(); userPaused = true; } else play(); };
    const end = () => {
      pause();
      ended = true;
      box.classList.add('ended');
      $('.xv-end [data-replay]', box).focus({ preventScroll: true });
    };

    /* the bar: press, drag, let go, with a bubble that names the chapter and the time */
    const fracAt = x => { const r = rail.getBoundingClientRect(); return clamp01(RTL ? (r.right - x) / r.width : (x - r.left) / r.width); };
    const showTip = f => {
      const v = f * total;
      tip.style.setProperty('--q', f.toFixed(4));
      $('small', tip).textContent = F.scenes[sceneAt(Math.min(total - .001, v))].ch;
      $('b', tip).textContent = mmss(v);
    };
    let drag = null;
    track.addEventListener('pointerdown', e => {
      if (e.button > 0) return;
      e.preventDefault();
      try { track.setPointerCapture(e.pointerId); } catch (x) {}
      track.focus({ preventScroll: true });
      drag = { was: playing && !ended };
      pause();
      box.classList.add('scrub', 'bar');
      const f = fracAt(e.clientX); showTip(f); seek(f * total, false);
    });
    track.addEventListener('pointermove', e => {
      const f = fracAt(e.clientX);
      showTip(f);
      if (drag) seek(f * total, false);
    });
    const letGo = () => {
      if (!drag) return;
      const was = drag.was; drag = null;
      box.classList.remove('scrub', 'bar');
      if (was) play();
    };
    track.addEventListener('pointerup', letGo);
    track.addEventListener('pointercancel', letGo);
    track.addEventListener('keydown', e => {
      const k = e.key, step = e.shiftKey ? 10 : 5;
      if (k === 'PageUp' || k === 'PageDown') { e.preventDefault(); const c = Math.max(0, si); go(k === 'PageUp' ? Math.min(starts.length - 1, c + 1) : Math.max(0, c - 1)); }
      else if (k === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); seek(t + step); }
      else if (k === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); seek(t - step); }
    });

    /* the picture: tap to pause or play; swipe sideways to move; double-tap a side to jump 5 s */
    const fwdSide = RTL ? 'left' : 'right';
    let gest = null, lastTap = null, tapTimer = 0, bubTimer = 0;
    const bubble = (big, small) => {
      $('b', bub).textContent = big; $('small', bub).textContent = small;
      bub.classList.add('on'); clearTimeout(bubTimer);
      bubTimer = setTimeout(() => bub.classList.remove('on'), 650);
    };
    const jump = (dir, side) => {
      seek(t + dir * 5);
      const el = $(`.xv-tap[data-side="${side === 'left' ? 'a' : 'b'}"]`, pic);
      el.textContent = `${dir > 0 ? '+' : '−'}${T('{0} ثواني', 5)}`;
      el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
    };
    pic.addEventListener('pointerdown', e => {
      if (e.button > 0 || e.target.closest('button, a')) return;
      gest = { id: e.pointerId, x: e.clientX, y: e.clientY, t0: t, moved: false, type: e.pointerType, w: pic.clientWidth };
    });
    pic.addEventListener('pointermove', e => {
      if (!gest || e.pointerId !== gest.id) return;
      const dx = e.clientX - gest.x, dy = e.clientY - gest.y;
      if (!gest.moved) {
        if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) { gest = null; return; }   // up or down: the page scrolls
        if (Math.abs(dx) < 10) return;
        gest.moved = true; gest.was = playing && !ended;
        pause();
        try { pic.setPointerCapture(e.pointerId); } catch (x) {}
        box.classList.add('scrub');
      }
      const v = gest.t0 + (RTL ? -dx : dx) / gest.w * total;
      seek(v, false);
      bubble(mmss(Math.max(0, Math.min(total, v))), F.scenes[Math.max(0, si)].ch);
      clearTimeout(bubTimer);
    });
    const gestEnd = e => {
      if (!gest || e.pointerId !== gest.id) return;
      const g0 = gest; gest = null;
      if (g0.moved) {
        box.classList.remove('scrub');
        bubTimer = setTimeout(() => bub.classList.remove('on'), 400);
        if (g0.was) play();
        return;
      }
      if (e.type === 'pointercancel') return;
      if (!started || ended) return;                      // the big button and the end card take those clicks
      if (g0.type === 'mouse') return toggle();
      const r = pic.getBoundingClientRect(), side = e.clientX < r.left + r.width / 2 ? 'left' : 'right';
      const now = performance.now();
      if (lastTap && now - lastTap.at < 300 && lastTap.side === side) {
        clearTimeout(tapTimer); lastTap = null;
        return jump(side === fwdSide ? 1 : -1, side);
      }
      lastTap = { at: now, side };
      clearTimeout(tapTimer);
      tapTimer = setTimeout(() => { lastTap = null; toggle(); }, 280);
    };
    pic.addEventListener('pointerup', gestEnd);
    pic.addEventListener('pointercancel', gestEnd);

    /* buttons and keys */
    $('.xv-big', box).addEventListener('click', () => { play(); box.focus({ preventScroll: true }); });
    playBtn.addEventListener('click', toggle);
    $('[data-replay]', box).addEventListener('click', () => { t = 0; si = -1; ended = false; box.classList.remove('ended'); play(); });
    const nextBtn = $('[data-next]', box);
    if (nextBtn) nextBtn.addEventListener('click', () => {
      const o = all.find(p => p.key === F.next);
      if (!o) return;
      const r = o.box.getBoundingClientRect();
      if (r.top < 0 || r.bottom > innerHeight) o.box.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'center' });
      o.restart();
    });
    const go = k => { seek(starts[k] + .001); if (!playing && !userPaused) play(); };
    if (box.requestFullscreen) fsBtn.addEventListener('click', () => {
      if (document.fullscreenElement) return document.exitFullscreen();
      box.requestFullscreen().then(() => {
        if (innerHeight > innerWidth && screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(() => {});
      }).catch(() => {});
    });
    else fsBtn.hidden = true;
    const fwdKey = RTL ? 'arrowleft' : 'arrowright', backKey = RTL ? 'arrowright' : 'arrowleft';
    box.addEventListener('keydown', e => {
      if (e.target.closest('button, a') && (e.key === ' ' || e.key === 'Enter')) return;
      const k = e.key.toLowerCase();
      if (k === ' ' || k === 'k') { e.preventDefault(); toggle(); }
      else if (k === fwdKey) { e.preventDefault(); seek(t + 5); }
      else if (k === backKey) { e.preventDefault(); seek(t - 5); }
      else if (k === 'home') { e.preventDefault(); seek(0); }
      else if (k === 'end') { e.preventDefault(); seek(total - .01); }
      else if (/^[0-9]$/.test(k)) { e.preventDefault(); seek(total * +k / 10); }
      else if (k === 'f' && !fsBtn.hidden) fsBtn.click();
    });

    /* plays once on its own when it comes into view (the first one first); rests when it leaves, the tab hides
       or the order popup opens, and plays on when they come back, unless you paused it yourself */
    const resume = () => { if (autoPaused && inView && !userPaused && !ended && !all.some(o => o.playing())) play(); };
    const vio = new IntersectionObserver(([en]) => {
      inView = en.intersectionRatio >= .6;
      if (inView) { if (!seenOnce && !started) autoPick(); else resume(); }
      else if (en.intersectionRatio < .3 && playing) pause(true);
    }, { threshold: [0, .3, .6, 1] });
    vio.observe(box);
    document.addEventListener('visibilitychange', () => { if (document.hidden) { if (playing) pause(true); } else resume(); });
    document.addEventListener('gc:order', e => { if (e.detail) { if (playing) pause(true); } else resume(); });

    if (F.scenes.some(s => s.live)) document.addEventListener('gc:prices', () => {
      const m = money();
      F.scenes.forEach((s, k) => {
        if (!s.live) return;
        Object.assign(s, s.live(m));
        sceneEls[k].innerHTML = inner(s);
        if (k === si) { activate(k); setAt(sceneEls[k], (t - starts[k]) * 1000, playing); render(); }
      });
    });

    // the poster rests on the title's last frame
    requestAnimationFrame(() => { sceneEls[0].classList.add('on'); setAt(sceneEls[0], F.scenes[0].d * 1000, false); amb.getAnimations({ subtree: true }).forEach(a => a.play()); });

    return { box, key, playing: () => playing,
      canAuto: () => inView && !seenOnce && !started,
      auto: () => { seenOnce = true; play(); },
      rest: () => { autoPaused = false; pause(); },          // another explainer starts: this one waits for you
      restart: () => { t = 0; si = -1; ended = false; box.classList.remove('ended'); play(); } };
  };

  // both can come into view at once: the first in the page plays, never two together
  let pickT = 0;
  const autoPick = () => {
    clearTimeout(pickT);
    pickT = setTimeout(() => {
      if (reduce || all.some(o => o.playing())) return;
      const o = all.find(p => p.canAuto());
      if (o) o.auto();
    }, 180);
  };

  boxes.forEach(b => { if (FILMS[b.dataset.xv]) all.push(makePlayer(b, b.dataset.xv)); });
});
