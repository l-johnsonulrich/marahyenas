/*
  ==========================================================================
  MARA HYENA PROJECT: ADOPTION BASKET (several hyenas, gifts, one payment)
  ==========================================================================
  This file adds a basket to the Adopt a Hyena section of donate.html.
  It reuses the hyena cards, story popups and clan picker already on the page,
  so the page's content doesn't need to change. When it is switched on:

    * "Adopt Her" and "Adopt a Clan" add the adoption to a basket instead
      of going straight to PayPal.
    * Each adoption is either for the donor or a gift with the recipient's
      name, email, send date (as soon as possible or a chosen date), an
      optional "from" name and a message.
    * The donor pays for everything as ONE PayPal donation.
    * Just before PayPal, the order (one row per adoption) is saved to the
      team's Google Sheet (see adoptions-sheet-script.gs).

  SAFE TO UPLOAD BEFORE SETUP: until BOTH settings below are filled in, this
  file does nothing and the page keeps using the old PayPal buttons.
  To preview it before setup, open donate.html?basket=preview#adopt
  (in preview mode the Donate button is turned off).

  TO SWITCH IT ON, fill in:
    paypalBusiness: the email address (or Merchant ID, from PayPal >
                    Account Settings > Business information) of the PayPal
                    account that should receive adoptions.
    sheetEndpoint:  the Web app URL from deploying adoptions-sheet-script.gs
                    (it ends in /exec).
  ==========================================================================
*/
(function () {
  'use strict';

  var CONFIG = {
    paypalBusiness: 'S3DDALVP7ZY32',  // 
    sheetEndpoint: 'https://script.google.com/macros/s/AKfycbxsLfY7Zg1HMXWV4NE0TiQxift30KLTBgco3k8IXm8hdJgnBnREH6dN0Nqf8QuhqePT/exec',    // Google Apps Script web app URL ending in /exec
    hyenaPrice: 50,
    clanPrice: 1000,
    paintingValue: 75,              // fair market value of a clan painting (for the tax note)
    // "Cover the processing fee" checkbox in the basket. Set the rate to what
    // PayPal charges your account (Activity > a donation > fee). 1.99% + $0.49
    // is PayPal's confirmed-501(c)(3) rate; the standard rate is 2.89% + $0.49.
    offerFeeCover: true,
    feePercent: 1.99,
    feeFixed: 0.49,
    feeCoverChecked: false,         // true = box starts ticked
    currency: 'USD',
    christmasCutoff: '2026-12-22',  // Christmas note shows until this date
    returnPage: 'completed-adoption.html',
    cancelPage: 'cancel-adoption.html',
    sandbox: false                  // true = PayPal sandbox (needs a sandbox business account)
  };

  // A page can override any setting above by defining window.MHP_ADOPT_CONFIG
  // before loading this file (donate-test.html does this for testing).
  var override = window.MHP_ADOPT_CONFIG || {};
  Object.keys(override).forEach(function (k) { CONFIG[k] = override[k]; });

  var STORE = 'mhpAdoptBasket';
  var preview = /[?&]basket=preview\b/.test(location.search);
  var configured = !!(CONFIG.paypalBusiness && CONFIG.sheetEndpoint);
  if (!configured && !preview) return;
  if (typeof HTMLDialogElement !== 'function') return; // very old browsers keep the old buttons

  /* ---------------- Read the hyenas and clans from the page ---------------- */
  var hyenas = {}, clans = {};
  Array.prototype.forEach.call(document.querySelectorAll('.adopt-card'), function (card) {
    var h3 = card.querySelector('h3'), badge = card.querySelector('.clan-badge'), img = card.querySelector('img');
    if (!h3 || !badge) return;
    var full = h3.textContent.trim();
    var m = full.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
    var name = m ? m[1] : full;
    var code = m ? m[2] : name.replace(/\W/g, '').slice(0, 4).toUpperCase();
    var id = code.toLowerCase();
    hyenas[id] = {
      id: id, name: name, code: code, full: full,
      clan: badge.textContent.trim().replace(/\s*Clan$/i, ''),
      img: img ? img.getAttribute('src') : ''
    };
    card.setAttribute('data-mhpb-id', id);
  });
  var clanSelect = document.getElementById('clan-select');
  var clanImgEl = document.querySelector('#adopt-clan img');
  if (clanSelect) {
    Array.prototype.forEach.call(clanSelect.options, function (o) {
      if (!o.value) return;
      clans[o.value] = { id: o.value, name: o.value, matriarch: o.getAttribute('data-matriarch') || '',
        img: clanImgEl ? clanImgEl.getAttribute('src') : '' };
    });
  }
  if (!Object.keys(hyenas).length) return;

  function product(it) {
    if (!it) return null;
    if (it.kind === 'clan') {
      var c = clans[it.id];
      if (!c) return null;
      return { kind: 'clan', title: c.name + ' Clan', sub: 'Whole-clan adoption, includes an original painting',
        itemTitle: 'Adopt a Clan: ' + c.name + ' Clan', code: c.name, price: CONFIG.clanPrice, img: c.img };
    }
    var h = hyenas[it.id];
    if (!h) return null;
    return { kind: 'hyena', title: h.name, first: h.name.split(' ')[0], sub: 'Queen of ' + h.clan + ' Clan',
      itemTitle: 'Adopt a Hyena: ' + h.full + ', ' + h.clan + ' Clan', code: h.code, price: CONFIG.hyenaPrice, img: h.img };
  }

  /* ---------------- Basket storage ---------------- */
  var basket = [];
  try { basket = JSON.parse(localStorage.getItem(STORE)) || []; } catch (e) { basket = []; }
  basket = basket.filter(function (it) { return product(it); });
  function save() { try { localStorage.setItem(STORE, JSON.stringify(basket)); } catch (e) {} }
  var coverFees = !!CONFIG.feeCoverChecked;
  try { var cf = localStorage.getItem(STORE + 'Fees'); if (cf !== null) coverFees = cf === '1'; } catch (e) {}

  /* ---------------- Helpers ---------------- */
  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function money(n) {
    n = Math.round(Number(n) * 100) / 100;
    return '$' + n.toLocaleString('en-US', n % 1 ? { minimumFractionDigits: 2, maximumFractionDigits: 2 } : {});
  }
  function todayISO() { var d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); }
  function prettyDate(iso) {
    var p = iso.split('-');
    return new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  }
  function clip(s, n) { s = String(s); return s.length > n ? s.slice(0, n - 1) + '\u2026' : s; }
  // Fee that, added to the gift, leaves the project the full amount after PayPal's cut
  function feeFor(amount) {
    if (!amount) return 0;
    var gross = (amount + CONFIG.feeFixed) / (1 - CONFIG.feePercent / 100);
    return Math.ceil((gross - amount) * 100) / 100;
  }
  function totals() {
    var t = 0, clansN = 0;
    basket.forEach(function (it) { var p = product(it); t += p.price; if (p.kind === 'clan') clansN++; });
    var feeAmt = feeFor(t), fee = CONFIG.offerFeeCover && coverFees ? feeAmt : 0;
    return { total: t, fee: fee, feeOffer: feeAmt, grand: Math.round((t + fee) * 100) / 100,
      clans: clansN, hyenas: basket.length - clansN, deductible: t + fee - clansN * CONFIG.paintingValue };
  }
  function thumb(p) {
    return '<span class="mhpb-initial" aria-hidden="true">' + esc(p.title.charAt(0)) + '</span>' +
      (p.img ? '<img src="' + esc(p.img) + '" alt="" onerror="this.remove()">' : '');
  }

  /* ---------------- Styles (scoped to mhpb- classes) ---------------- */
  var css = '' +
    '.mhpb-dlg{max-width:600px}' +
    '.mhpb-dlg form{margin:0}' +
    '.mhpb-head{display:flex;gap:1rem;align-items:center;padding:1.5rem 4rem 1.25rem 1.75rem;border-bottom:1px solid var(--border)}' +
    '.mhpb-thumb{position:relative;flex:none;width:72px;height:72px;border-radius:4px;overflow:hidden;background:var(--green-pale);display:flex;align-items:center;justify-content:center}' +
    '.mhpb-thumb img,.mhpb-item-thumb img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}' +
    '.mhpb-initial{font-family:"EB Garamond",serif;font-size:1.8rem;color:var(--green)}' +
    '.mhpb-kicker{font-size:.72rem;letter-spacing:.14em;text-transform:uppercase;font-weight:600;color:var(--green);margin:0 0 .15rem}' +
    '.mhpb-dlg h3{font-size:1.7rem;margin:0;line-height:1.15}' +
    '.mhpb-sub{font-size:.88rem;color:var(--text-muted);margin:.2rem 0 0}' +
    '.mhpb-body{padding:1.25rem 1.75rem;display:flex;flex-direction:column;gap:1.1rem}' +
    '.mhpb-dlg fieldset{border:0;margin:0;padding:0;min-width:0}' +
    '.mhpb-dlg legend,.mhpb-field>label{display:block;font-size:.88rem;font-weight:500;color:var(--green-dark);margin-bottom:.4rem;padding:0}' +
    '.mhpb-opt{font-weight:400;color:var(--text-muted)}' +
    '.mhpb-seg{display:grid;grid-template-columns:1fr 1fr;border:1.5px solid var(--green);border-radius:3px;overflow:hidden}' +
    '.mhpb-seg label{position:relative;text-align:center;padding:.7rem .5rem;cursor:pointer;font-weight:500;font-size:.95rem;color:var(--green)}' +
    '.mhpb-seg label+label{border-left:1.5px solid var(--green)}' +
    '.mhpb-seg input{position:absolute;opacity:0;pointer-events:none}' +
    '.mhpb-seg label:has(input:checked){background:var(--green);color:var(--white)}' +
    '.mhpb-seg label:has(input:focus-visible){outline:3px solid #8fd1a3;outline-offset:-3px}' +
    '.mhpb-two{display:grid;grid-template-columns:1fr 1fr;gap:1rem}' +
    '@media(max-width:560px){.mhpb-two{grid-template-columns:1fr}}' +
    '.mhpb-dlg input[type=text],.mhpb-dlg input[type=email],.mhpb-dlg input[type=date],.mhpb-dlg textarea{width:100%;box-sizing:border-box;font:inherit;font-size:.95rem;padding:.6rem .75rem;border:1.5px solid var(--border);border-radius:3px;background:var(--white);color:var(--text)}' +
    '.mhpb-dlg input:focus,.mhpb-dlg textarea:focus{outline:none;border-color:var(--green);box-shadow:0 0 0 3px rgba(26,107,53,.15)}' +
    '.mhpb-dlg textarea{resize:vertical}' +
    '.mhpb-dlg .mhpb-bad{border-color:#b3261e!important}' +
    '.mhpb-radios{display:flex;flex-wrap:wrap;gap:.4rem 1.5rem;align-items:center}' +
    '.mhpb-radios label{display:flex;gap:.45rem;align-items:center;font-size:.95rem;cursor:pointer}' +
    '.mhpb-radios input{accent-color:var(--green);width:1.05rem;height:1.05rem;margin:0}' +
    '.mhpb-date-row{display:flex;gap:.5rem;align-items:center;flex-wrap:wrap;margin-top:.6rem}' +
    '.mhpb-date-row input{max-width:13rem}' +
    '.mhpb-chip{font:inherit;font-size:.82rem;padding:.35rem .8rem;border-radius:999px;border:1px solid var(--green);background:var(--white);color:var(--green);cursor:pointer}' +
    '.mhpb-chip:hover{background:var(--green-pale)}' +
    '.mhpb-err{color:#b3261e;font-size:.8rem;margin:.3rem 0 0}' +
    '.mhpb-err:empty{display:none}' +
    '.mhpb-count{font-size:.75rem;color:var(--text-muted);text-align:right;margin:.2rem 0 0}' +
    '.mhpb-note{font-size:.85rem;color:var(--text-muted);margin:0}' +
    '.mhpb-foot{display:flex;justify-content:flex-end;gap:.75rem;flex-wrap:wrap;padding:1rem 1.75rem 1.5rem;border-top:1px solid var(--border)}' +
    '.mhpb-foot .btn-primary{border:0;cursor:pointer;font:inherit;font-weight:500}' +
    '.mhpb-ghost{font:inherit;font-size:.9rem;font-weight:500;padding:.7rem 1.2rem;border:1.5px solid var(--green);border-radius:2px;background:var(--white);color:var(--green);cursor:pointer}' +
    '.mhpb-ghost:hover{background:var(--green-pale)}' +
    '.mhpb-items{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:.75rem}' +
    '.mhpb-item{display:grid;grid-template-columns:52px 1fr auto;gap:.85rem;align-items:start;border:1px solid var(--border);border-radius:4px;padding:.8rem}' +
    '.mhpb-item-thumb{position:relative;width:52px;height:52px;border-radius:3px;overflow:hidden;background:var(--green-pale);display:flex;align-items:center;justify-content:center}' +
    '.mhpb-item-thumb .mhpb-initial{font-size:1.4rem}' +
    '.mhpb-item-title{font-weight:500;color:var(--green-dark)}' +
    '.mhpb-item-who{font-size:.85rem;color:var(--text-muted);margin-top:.15rem;word-break:break-word}' +
    '.mhpb-item-msg{font-size:.85rem;font-style:italic;margin-top:.25rem;word-break:break-word}' +
    '.mhpb-item-acts{display:flex;gap:1rem;margin-top:.4rem}' +
    '.mhpb-link{font:inherit;font-size:.8rem;background:none;border:0;padding:0;color:var(--green);text-decoration:underline;cursor:pointer}' +
    '.mhpb-price{font-weight:500;white-space:nowrap}' +
    '.mhpb-empty{text-align:center;color:var(--text-muted);border:1px dashed var(--border);border-radius:4px;padding:1.25rem;margin:0}' +
    '.mhpb-total{display:flex;justify-content:space-between;align-items:baseline;border-top:1px solid var(--border);padding-top:.9rem;font-size:1.05rem}' +
    '.mhpb-total strong{font-family:"EB Garamond",serif;font-size:1.6rem;font-weight:500;color:var(--green-dark)}' +
    '.mhpb-fine{font-size:.78rem;color:var(--text-muted);margin:0}' +
    '.mhpb-fee{display:flex;gap:.6rem;align-items:flex-start;background:var(--green-pale);border-radius:4px;padding:.75rem .9rem;font-size:.92rem;cursor:pointer;margin:0}' +
    '.mhpb-fee input{accent-color:var(--green);width:1.1rem;height:1.1rem;margin:.15rem 0 0;flex:none}' +
    '.mhpb-fee[hidden]{display:none}' +
    '.mhpb-status{font-size:.88rem;margin:0}' +
    '.mhpb-status:empty{display:none}' +
    '.mhpb-status.mhpb-is-err{color:#b3261e}' +
    '.mhpb-warn{background:#fff6d6;border:1px solid #f2d27a;color:#7a5600;font-size:.82rem;padding:.6rem .8rem;border-radius:3px;margin:0}' +
    '.mhpb-bar{position:fixed;left:0;right:0;bottom:0;z-index:900;background:var(--green-dark);color:var(--white);box-shadow:0 -4px 18px rgba(0,0,0,.18)}' +
    '.mhpb-bar[hidden]{display:none}' +
    '.mhpb-bar-in{max-width:1100px;margin:0 auto;padding:.75rem 1.25rem;display:flex;align-items:center;justify-content:space-between;gap:1rem}' +
    '.mhpb-bar-text{font-size:.95rem}' +
    '.mhpb-bar-text strong{font-weight:500}' +
    '.mhpb-bar .btn-primary{border:0;cursor:pointer;font:inherit;font-weight:500;white-space:nowrap}' +
    '.mhpb-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}' +
    '.mhpb-dlg [hidden]{display:none!important}' +
    '@media(max-width:560px){.mhpb-head{padding:1.25rem 3.5rem 1rem 1.25rem}.mhpb-body{padding:1rem 1.25rem}.mhpb-foot{padding:1rem 1.25rem 1.25rem}.mhpb-foot>*{flex:1 1 100%;text-align:center}}';
  var styleEl = document.createElement('style');
  styleEl.textContent = css;
  document.head.appendChild(styleEl);

  /* ---------------- Markup ---------------- */
  var showXmas = todayISO() <= CONFIG.christmasCutoff;
  var xYear = CONFIG.christmasCutoff.slice(0, 4);
  var wrap = document.createElement('div');
  wrap.innerHTML = '' +
    '<dialog class="adopt-dialog mhpb-dlg" id="mhpb-gift" aria-labelledby="mhpb-gift-title">' +
      '<button type="button" class="dlg-close" id="mhpb-gift-close" aria-label="Close">&times;</button>' +
      '<form id="mhpb-gift-form" novalidate>' +
        '<div class="mhpb-head"><div class="mhpb-thumb" id="mhpb-thumb"></div>' +
          '<div><p class="mhpb-kicker" id="mhpb-kicker">Adopt a Hyena</p><h3 id="mhpb-gift-title"></h3><p class="mhpb-sub" id="mhpb-sub"></p></div></div>' +
        '<div class="mhpb-body">' +
                    '<fieldset><legend>Who is this adoption for?</legend>' +
            '<div class="mhpb-seg">' +
              '<label><input type="radio" name="mhpb-for" value="gift"> \uD83C\uDF81 It\u2019s a gift</label>' +
              '<label><input type="radio" name="mhpb-for" value="self"> It\u2019s for me</label>' +
            '</div></fieldset>' +
          '<div id="mhpb-gift-fields" style="display:flex;flex-direction:column;gap:1.1rem">' +
            '<div class="mhpb-two">' +
              '<div class="mhpb-field"><label for="mhpb-rname">Recipient\u2019s name</label><input type="text" id="mhpb-rname" maxlength="60" autocomplete="off"><p class="mhpb-err" id="mhpb-rname-err"></p></div>' +
              '<div class="mhpb-field"><label for="mhpb-remail">Recipient\u2019s email</label><input type="email" id="mhpb-remail" maxlength="100" autocomplete="off"><p class="mhpb-err" id="mhpb-remail-err"></p></div>' +
            '</div>' +
            '<fieldset><legend>When should we send it?</legend>' +
              '<div class="mhpb-radios">' +
                '<label><input type="radio" name="mhpb-when" value="asap"> As soon as possible</label>' +
                '<label><input type="radio" name="mhpb-when" value="date"> On a specific date</label>' +
              '</div>' +
              '<div class="mhpb-date-row" id="mhpb-date-row" hidden>' +
                '<label for="mhpb-date" class="mhpb-sr">Send date</label><input type="date" id="mhpb-date">' +
                (showXmas ? '<button type="button" class="mhpb-chip" data-date="' + xYear + '-12-24">Dec 24</button><button type="button" class="mhpb-chip" data-date="' + xYear + '-12-25">Dec 25</button>' : '') +
              '</div>' +
              '<p class="mhpb-err" id="mhpb-date-err"></p>' +
            '</fieldset>' +
            '<div class="mhpb-field"><label for="mhpb-from">Sign it from <span class="mhpb-opt">(optional)</span></label><input type="text" id="mhpb-from" maxlength="40" placeholder="e.g. Aunt Rosa"></div>' +
            '<div class="mhpb-field"><label for="mhpb-msg">Gift message <span class="mhpb-opt">(optional)</span></label><textarea id="mhpb-msg" maxlength="150" rows="3" placeholder="Happy holidays! You\u2019re now a hyena queen\u2019s biggest fan."></textarea><p class="mhpb-count"><span id="mhpb-msg-n">0</span>/150</p></div>' +
            '<p class="mhpb-note" id="mhpb-gift-note"></p>' +
          '</div>' +
          '<p class="mhpb-note" id="mhpb-self-note" hidden>Your adoption rewards will be sent to the name and email on your PayPal payment.</p>' +
          '<div class="mhpb-field" id="mhpb-addr-wrap" hidden><label for="mhpb-addr">Mailing address for the painting <span class="mhpb-opt">(optional, we can ask later)</span></label><textarea id="mhpb-addr" maxlength="300" rows="3"></textarea></div>' +
        '</div>' +
        '<div class="mhpb-foot">' +
          '<button type="submit" class="btn-primary" id="mhpb-save">Add to my adoptions</button>' +
        '</div>' +
      '</form>' +
    '</dialog>' +

    '<dialog class="adopt-dialog mhpb-dlg" id="mhpb-basket" aria-labelledby="mhpb-basket-title">' +
      '<button type="button" class="dlg-close" id="mhpb-basket-close" aria-label="Close">&times;</button>' +
      '<div class="mhpb-head"><div><p class="mhpb-kicker">Adopt a Hyena</p><h3 id="mhpb-basket-title">Your adoptions</h3>' +
        '<p class="mhpb-sub">Add as many as you like. Each one can be a gift for someone different.</p></div></div>' +
      '<div class="mhpb-body">' +
        '<ul class="mhpb-items" id="mhpb-items"></ul>' +
        '<p class="mhpb-empty" id="mhpb-empty">No adoptions yet. Choose a queen or a clan to get started.</p>' +
        '<label class="mhpb-fee" id="mhpb-fee-row" hidden><input type="checkbox" id="mhpb-fee"><span id="mhpb-fee-text"></span></label>' +
        '<div class="mhpb-total"><span>Total donation</span><strong id="mhpb-total">$0</strong></div>' +
        '<p class="mhpb-fine" id="mhpb-deduct"></p>' +
        '<p class="mhpb-status" id="mhpb-status" role="status" aria-live="polite"></p>' +
        (configured ? '' : '<p class="mhpb-warn">Preview mode: the Donate button is off until the PayPal account and Google Sheet link are added to js/adopt-basket.js.</p>') +
      '</div>' +
      '<div class="mhpb-foot">' +
        '<button type="button" class="mhpb-ghost" id="mhpb-more">Add another adoption</button>' +
        '<button type="button" class="btn-primary" id="mhpb-pay">Donate with PayPal</button>' +
      '</div>' +
      '<p class="mhpb-fine" style="padding:0 1.75rem 1.5rem;margin-top:-.5rem">Everything goes through as one PayPal donation, paid with a PayPal account or a card. We use recipient details only to deliver your gifts.</p>' +
    '</dialog>' +

    '<div class="mhpb-bar" id="mhpb-bar" hidden><div class="mhpb-bar-in">' +
      '<span class="mhpb-bar-text" id="mhpb-bar-text"></span>' +
      '<button type="button" class="btn-primary" id="mhpb-bar-btn">Review &amp; donate</button>' +
    '</div></div>';
  while (wrap.firstChild) document.body.appendChild(wrap.firstChild);

  var giftDlg = $('mhpb-gift'), basketDlg = $('mhpb-basket');
  function openModal(d) { if (!d.open) d.showModal(); }

  /* ---------------- Rewire the page's existing adopt buttons ---------------- */
  var NOTE = 'Adopt for yourself or as a gift. Add as many adoptions as you like, then pay once through PayPal.';
  var storyDlg = $('adopt-dialog'), storyBtn = $('dlg-adopt'), storyNote = $('dlg-paypal-note');
  var currentStory = null;
  Array.prototype.forEach.call(document.querySelectorAll('.adopt-card[data-mhpb-id]'), function (card) {
    // Runs after the page's own click handler, so it overrides the PayPal note it sets
    card.addEventListener('click', function () {
      currentStory = card.getAttribute('data-mhpb-id');
      if (storyNote) storyNote.textContent = NOTE;
      if (storyBtn) { storyBtn.removeAttribute('target'); storyBtn.textContent = 'Adopt ' + hyenas[currentStory].name; }
    });
  });
  if (storyBtn) storyBtn.addEventListener('click', function (e) {
    if (!currentStory) return;
    e.preventDefault();
    if (storyDlg && storyDlg.open) storyDlg.close();
    openGift({ kind: 'hyena', id: currentStory }, -1);
  });

  var clanBtn = $('clan-adopt-btn'), clanNote = $('clan-paypal-note');
  function clanNoteText() { if (clanNote) clanNote.textContent = NOTE; if (clanBtn) clanBtn.removeAttribute('target'); }
  if (clanSelect && clanBtn) {
    clanNoteText();
    clanSelect.addEventListener('change', clanNoteText);
    clanBtn.addEventListener('click', function (e) {
      if (!clanSelect.value || !clans[clanSelect.value]) return; // page's own handler asks them to pick a clan
      e.preventDefault();
      openGift({ kind: 'clan', id: clanSelect.value }, -1);
    });
  }

  /* ---------------- Gift dialog ---------------- */
  var editing = -1, current = null, lastFrom = '';
  var form = $('mhpb-gift-form');
  function forGift() { return form.querySelector('input[name="mhpb-for"]:checked').value === 'gift'; }
  function when() { return form.querySelector('input[name="mhpb-when"]:checked').value; }
  function setRadio(name, val) { form.querySelector('input[name="' + name + '"][value="' + val + '"]').checked = true; }
  function clearErrors() {
    ['mhpb-rname', 'mhpb-remail', 'mhpb-date'].forEach(function (id) { $(id).classList.remove('mhpb-bad'); $(id + '-err') && ($(id + '-err').textContent = ''); });
    $('mhpb-date-err').textContent = '';
  }
  function syncGiftUI() {
    var g = forGift(), p = product(current);
    $('mhpb-gift-fields').hidden = !g;
    $('mhpb-self-note').hidden = g;
    $('mhpb-date-row').hidden = when() !== 'date';
    $('mhpb-addr-wrap').hidden = !p || p.kind !== 'clan';
    var rn = $('mhpb-rname').value.trim() || 'them';
    $('mhpb-gift-note').textContent = 'We\u2019ll email ' + rn + ' their digital adoption packet and your message ' +
      (when() === 'date' && $('mhpb-date').value ? 'on ' + prettyDate($('mhpb-date').value) : 'on the date you choose') +
      ', then four quarterly updates through the year.' +
      (showXmas ? ' Giving it for Christmas? Adopt by ' + prettyDate(CONFIG.christmasCutoff).replace(/, \d{4}$/, '') + ' and pick Dec 24 or 25.' : '');
  }
  form.addEventListener('change', syncGiftUI);
  // Clear a field's error as soon as the donor fixes it
  ['mhpb-rname', 'mhpb-remail', 'mhpb-date'].forEach(function (id) {
    $(id).addEventListener('input', function () { $(id).classList.remove('mhpb-bad'); $(id + '-err').textContent = ''; });
  });
  form.addEventListener('click', function (e) {
    if (e.target.classList && e.target.classList.contains('mhpb-chip')) { $('mhpb-date').classList.remove('mhpb-bad'); $('mhpb-date-err').textContent = ''; }
  });
  $('mhpb-rname').addEventListener('input', syncGiftUI);
  $('mhpb-msg').addEventListener('input', function () { $('mhpb-msg-n').textContent = this.value.length; });
  Array.prototype.forEach.call(form.querySelectorAll('.mhpb-chip'), function (b) {
    b.addEventListener('click', function () { $('mhpb-date').value = b.getAttribute('data-date'); syncGiftUI(); });
  });
  $('mhpb-gift-close').addEventListener('click', function () { giftDlg.close(); });

  function openGift(item, idx) {
    var p = product(item);
    if (!p) return;
    current = { kind: item.kind, id: item.id };
    editing = idx;
    var it = idx >= 0 ? basket[idx] : item;
    $('mhpb-thumb').innerHTML = thumb(p);
    $('mhpb-kicker').textContent = p.kind === 'clan' ? 'Adopt a Clan' : 'Adopt a Hyena';
    $('mhpb-gift-title').textContent = (p.kind === 'clan' ? 'Adopt the ' : 'Adopt ') + p.title;
    $('mhpb-sub').textContent = p.sub + ' \u00b7 ' + money(p.price) + ' \u00b7 1 year';
    setRadio('mhpb-for', it.gift === false ? 'self' : 'gift');
    $('mhpb-rname').value = it.rName || '';
    $('mhpb-remail').value = it.rEmail || '';
    setRadio('mhpb-when', it.when === 'date' ? 'date' : 'asap');
    $('mhpb-date').value = it.date || '';
    $('mhpb-date').min = todayISO();
    $('mhpb-from').value = idx >= 0 || it.from != null ? (it.from || '') : lastFrom;
    $('mhpb-msg').value = it.msg || '';
    $('mhpb-msg-n').textContent = $('mhpb-msg').value.length;
    $('mhpb-addr').value = it.addr || '';
    $('mhpb-save').textContent = idx >= 0 ? 'Save changes' : 'Add to my adoptions';
    clearErrors();
    syncGiftUI();
    if (basketDlg.open) basketDlg.close();
    openModal(giftDlg);
    setTimeout(function () { (forGift() ? $('mhpb-rname') : $('mhpb-save')).focus(); }, 30);
  }

  function collect() {
    clearErrors();
    var it = { kind: current.kind, id: current.id, gift: forGift() }, ok = true, first = null;
    function bad(id, msg) { $(id).classList.add('mhpb-bad'); $(id + '-err').textContent = msg; ok = false; first = first || $(id); }
    if (it.gift) {
      it.rName = $('mhpb-rname').value.trim();
      it.rEmail = $('mhpb-remail').value.trim();
      it.when = when();
      it.date = it.when === 'date' ? $('mhpb-date').value : '';
      it.from = $('mhpb-from').value.trim();
      it.msg = $('mhpb-msg').value.trim().replace(/\s+/g, ' ');
      if (!it.rName) bad('mhpb-rname', 'Please add the recipient\u2019s name.');
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(it.rEmail)) bad('mhpb-remail', 'Please add a valid email so we can deliver the gift.');
      if (it.when === 'date' && (!it.date || it.date < todayISO())) bad('mhpb-date', 'Please pick today or a later date.');
      lastFrom = it.from;
    }
    if (current.kind === 'clan') it.addr = $('mhpb-addr').value.trim();
    if (!ok) { first.focus(); return null; }
    return it;
  }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    var it = collect();
    if (!it) return;
    if (editing >= 0) basket[editing] = it; else basket.push(it);
    save(); render();
    giftDlg.close();
    openBasket();
  });

  /* ---------------- Basket dialog and bar ---------------- */
  function render() {
    var ul = $('mhpb-items'), t = totals();
    ul.innerHTML = '';
    basket.forEach(function (it, i) {
      var p = product(it);
      var who = it.gift
        ? '\uD83C\uDF81 Gift for <strong>' + esc(it.rName) + '</strong> (' + esc(it.rEmail) + ')<br>Send ' +
          (it.when === 'date' ? 'on ' + esc(prettyDate(it.date)) : 'as soon as possible') + (it.from ? ' \u00b7 From ' + esc(it.from) : '')
        : 'For me';
      var li = document.createElement('li');
      li.className = 'mhpb-item';
      li.innerHTML = '<div class="mhpb-item-thumb">' + thumb(p) + '</div>' +
        '<div><div class="mhpb-item-title">' + esc(p.kind === 'clan' ? p.title + ' (whole clan)' : p.title + ', ' + hyenas[it.id].clan) + '</div>' +
        '<div class="mhpb-item-who">' + who + '</div>' +
        (it.gift && it.msg ? '<div class="mhpb-item-msg">\u201c' + esc(it.msg) + '\u201d</div>' : '') +
        '<div class="mhpb-item-acts">' +
          '<button type="button" class="mhpb-link" data-act="edit" data-i="' + i + '">Edit</button>' +
          '<button type="button" class="mhpb-link" data-act="dup" data-i="' + i + '">Gift another</button>' +
          '<button type="button" class="mhpb-link" data-act="rm" data-i="' + i + '">Remove</button>' +
        '</div></div>' +
        '<div class="mhpb-price">' + money(p.price) + '</div>';
      ul.appendChild(li);
    });
    $('mhpb-empty').hidden = basket.length > 0;
    $('mhpb-fee-row').hidden = !CONFIG.offerFeeCover || !basket.length;
    $('mhpb-fee').checked = coverFees;
    $('mhpb-fee-text').textContent = 'Add ' + money(t.feeOffer) + ' to cover PayPal\u2019s processing fee, so the Mara Hyena Project receives the full ' + money(t.total) + '.';
    $('mhpb-total').textContent = money(t.grand);
    $('mhpb-deduct').textContent = !basket.length ? '' : t.clans
      ? 'Tax-deductible portion: ' + money(t.deductible) + ' (each clan painting has an estimated value of ' + money(CONFIG.paintingValue) + ').'
      : 'Your full donation is tax-deductible.';
    var pay = $('mhpb-pay');
    pay.disabled = !basket.length || !configured;
    pay.textContent = basket.length ? 'Donate ' + money(t.grand) + ' with PayPal' : 'Donate with PayPal';
    var bar = $('mhpb-bar');
    bar.hidden = !basket.length;
    var parts = [];
    if (t.hyenas) parts.push(t.hyenas + ' hyena' + (t.hyenas > 1 ? 's' : ''));
    if (t.clans) parts.push(t.clans + ' clan' + (t.clans > 1 ? 's' : ''));
    $('mhpb-bar-text').innerHTML = 'Your adoptions: <strong>' + esc(parts.join(' + ')) + '</strong> \u00b7 ' + money(t.grand);
    document.body.style.paddingBottom = basket.length ? (bar.offsetHeight || 64) + 'px' : '';
  }
  $('mhpb-fee').addEventListener('change', function () {
    coverFees = this.checked;
    try { localStorage.setItem(STORE + 'Fees', coverFees ? '1' : '0'); } catch (e) {}
    render();
  });
  function openBasket() { setStatus(''); render(); openModal(basketDlg); }

  $('mhpb-items').addEventListener('click', function (e) {
    var b = e.target.closest('[data-act]');
    if (!b) return;
    var i = +b.getAttribute('data-i'), it = basket[i];
    if (!it) return;
    var act = b.getAttribute('data-act');
    if (act === 'rm') { basket.splice(i, 1); save(); render(); }
    else if (act === 'edit') openGift(it, i);
    else if (act === 'dup') openGift({ kind: it.kind, id: it.id, gift: true, when: it.when, date: it.date, from: it.from || '', msg: it.msg }, -1);
  });
  $('mhpb-bar-btn').addEventListener('click', openBasket);
  $('mhpb-basket-close').addEventListener('click', function () { basketDlg.close(); });
  basketDlg.addEventListener('click', function (e) { if (e.target === basketDlg) basketDlg.close(); });
  $('mhpb-more').addEventListener('click', function () {
    basketDlg.close();
    var sec = $('adopt');
    if (sec) sec.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  /* ---------------- Checkout: save to the Google Sheet, then one PayPal donation ---------------- */
  function setStatus(msg, isErr) {
    var el = $('mhpb-status');
    el.textContent = msg || '';
    el.classList.toggle('mhpb-is-err', !!isErr);
  }
  function addField(f, name, value) {
    var i = document.createElement('input');
    i.type = 'hidden'; i.name = name; i.value = value;
    f.appendChild(i);
  }

  $('mhpb-pay').addEventListener('click', function () {
    if (!basket.length || !configured) return;
    var btn = this, t = totals();
    var ref = 'MHP-' + Date.now().toString(36).toUpperCase() + Math.floor(Math.random() * 1296).toString(36).toUpperCase();
    var items = basket.map(function (it, i) {
      var p = product(it);
      return {
        n: i + 1, kind: p.kind, title: p.itemTitle, code: p.code, amount: p.price,
        gift: !!it.gift, recipient_name: it.rName || '', recipient_email: it.rEmail || '',
        send_on: it.gift ? (it.when === 'date' ? it.date : 'ASAP') : '',
        from: it.from || '', message: it.msg || '', mail_address: it.addr || ''
      };
    });
    btn.disabled = true;
    setStatus('Saving your adoption details\u2026');

    var body = new URLSearchParams();
    body.append('order_ref', ref);
    body.append('total', String(t.total));
    body.append('fee_cover', t.fee.toFixed(2));
    body.append('items', JSON.stringify(items));
    body.append('page', location.href.split('#')[0]);

    var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = setTimeout(function () { if (ctrl) ctrl.abort(); }, 20000);
    fetch(CONFIG.sheetEndpoint, { method: 'POST', body: body, signal: ctrl ? ctrl.signal : undefined })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.text();
      })
      .then(function (txt) {
        clearTimeout(timer);
        var res = null;
        try { res = JSON.parse(txt); } catch (e) {}
        if (res && res.ok === false) throw new Error(res.error || 'not saved');
        goToPayPal(ref, t, items);
      })
      .catch(function () {
        clearTimeout(timer);
        btn.disabled = false;
        setStatus('Sorry, we couldn\u2019t save your adoption details, so you haven\u2019t been charged. Please check your connection and try again.', true);
      });
  });

  function goToPayPal(ref, t, items) {
    setStatus('Taking you to PayPal\u2026');
    var summary = [t.hyenas ? t.hyenas + ' hyena' + (t.hyenas > 1 ? 's' : '') : '', t.clans ? t.clans + ' clan' + (t.clans > 1 ? 's' : '') : '']
      .filter(Boolean).join(' + ');
    // Short backup of the order in PayPal's "custom" field (max 256 characters)
    var backup = clip(ref + ' | ' + items.map(function (x) {
      return x.code + '>' + (x.gift ? x.recipient_email + (x.send_on !== 'ASAP' ? ' ' + x.send_on.slice(5) : '') : 'self');
    }).join('; '), 255);
    var f = document.createElement('form');
    f.method = 'post';
    f.action = CONFIG.sandbox ? 'https://www.sandbox.paypal.com/cgi-bin/webscr' : 'https://www.paypal.com/cgi-bin/webscr';
    f.style.display = 'none';
    addField(f, 'cmd', '_donations');
    addField(f, 'business', CONFIG.paypalBusiness);
    addField(f, 'amount', t.grand.toFixed(2));
    addField(f, 'currency_code', CONFIG.currency);
    addField(f, 'item_name', clip('Adopt-a-Hyena: ' + summary + (t.fee ? ' + fee cover' : '') + ' (order ' + ref + ')', 127));
    addField(f, 'item_number', ref);
    addField(f, 'custom', backup);
    addField(f, 'no_note', '1');
    addField(f, 'no_shipping', t.clans ? '0' : '1');
    addField(f, 'charset', 'utf-8');
    addField(f, 'return', new URL(CONFIG.returnPage, location.href).href);
    addField(f, 'cancel_return', new URL(CONFIG.cancelPage, location.href).href);
    document.body.appendChild(f);
    f.submit();
  }

  render();
})();
