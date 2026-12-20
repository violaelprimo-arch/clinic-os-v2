/**
 * Runs inside the isolated print iframe of the A4/A5 prescription.
 *
 * The sheet is a fixed paper-size box (overflow hidden), so a long prescription
 * used to be cut at the bottom of page 1. This script measures the sheet after
 * fonts and images load and, while it overflows, moves trailing blocks
 * (follow-up, notes, instructions, radiology) and then drug cards to a new
 * sheet that repeats the header and patient strip. Every page keeps the
 * signature footer and gets a "page x of n" tag.
 *
 * It exposes window.__ycPrintReady (a Promise) which printHtmlViaIframe awaits
 * before opening the print dialog.
 *
 * Plain ES5 string: it is injected into the generated HTML, not bundled.
 */
export const RX_PRINT_PAGINATION_CSS = `
    .prescription-sheet.rx-measuring .main-body { flex: 0 0 auto !important; }
    .prescription-sheet.rx-has-next {
      page-break-after: always !important;
      break-after: page !important;
    }
    html.rx-multi-page, html.rx-multi-page body {
      height: auto !important;
      overflow: visible !important;
    }
    .rx-page-tag {
      display: inline-block;
      margin-inline-start: 8px;
      padding: 1px 8px;
      border-radius: 999px;
      background: #f1f5f9;
      border: 1px solid #e2e8f0;
      color: #475569;
      font-size: 7.5pt;
      font-weight: 800;
      white-space: nowrap;
    }
    .rx-continue-note {
      margin-top: 6px;
      text-align: left;
      font-size: 8pt;
      font-weight: 800;
      color: #64748b;
    }
`

export const RX_PRINT_PAGINATION_SCRIPT = `
(function () {
  var MAX_PAGES = 6;
  function overflows(sheet) {
    sheet.classList.add('rx-measuring');
    var over = sheet.scrollHeight > sheet.clientHeight + 2;
    sheet.classList.remove('rx-measuring');
    return over;
  }
  function trailingBlocks(body) {
    var list = [];
    var drugs = body.querySelector('.drugs-container');
    var started = false;
    for (var i = 0; i < body.children.length; i++) {
      var el = body.children[i];
      if (el === drugs) { started = true; continue; }
      if (started) list.push(el);
    }
    return list;
  }
  function movables(sheet) {
    var body = sheet.querySelector('.main-body');
    if (!body) return [];
    var drugs = body.querySelector('.drugs-container');
    var cards = drugs ? Array.prototype.slice.call(drugs.querySelectorAll(':scope > .drug-card')) : [];
    var rest = trailingBlocks(body).filter(function (el) { return !el.classList.contains('rx-continue-note'); });
    return cards.concat(rest);
  }
  function buildNext(sheet) {
    var next = sheet.cloneNode(true);
    next.classList.add('rx-continued');
    var body = next.querySelector('.main-body');
    // Drop everything after the rx bar; keep header + patient strip + rx bar.
    var drugs = body.querySelector('.drugs-container');
    var started = false;
    var kids = Array.prototype.slice.call(body.children);
    for (var i = 0; i < kids.length; i++) {
      var el = kids[i];
      if (el === drugs) { started = true; }
      if (started) body.removeChild(el);
      else if (el.classList.contains('diagnosis-strip') || el.classList.contains('vitals-strip')) body.removeChild(el);
    }
    var container = document.createElement('div');
    container.className = 'drugs-container';
    body.appendChild(container);
    // The page we split from now ends with a "continues" note (measured with it).
    var note = document.createElement('div');
    note.className = 'rx-continue-note';
    note.textContent = 'يتبع في الصفحة التالية ←';
    sheet.querySelector('.main-body').appendChild(note);
    sheet.classList.add('rx-has-next');
    sheet.parentNode.insertBefore(next, sheet.nextSibling);
    return next;
  }
  function moveToFront(item, nextSheet) {
    var body = nextSheet.querySelector('.main-body');
    var container = body.querySelector('.drugs-container');
    if (item.classList.contains('drug-card')) {
      container.insertBefore(item, container.firstChild);
    } else {
      // trailing blocks keep their order after the drugs container
      var after = container.nextSibling;
      var firstTrailing = null;
      while (after) { if (after.nodeType === 1) { firstTrailing = after; break; } after = after.nextSibling; }
      body.insertBefore(item, firstTrailing);
    }
  }
  function paginate() {
    var first = document.querySelector('.prescription-sheet');
    if (!first || !overflows(first)) return;
    document.documentElement.classList.add('rx-multi-page');
    var guides = first.querySelector('.ruled-guidelines');
    if (guides && guides.parentNode) guides.parentNode.removeChild(guides);
    // Page tag goes in first so every measurement already includes it.
    var bar = first.querySelector('.rx-bar');
    if (bar) {
      var tag0 = document.createElement('span');
      tag0.className = 'rx-page-tag';
      tag0.textContent = 'صفحة 1 من 1';
      bar.appendChild(tag0);
    }
    var sheet = first;
    var pages = 1;
    while (sheet && overflows(sheet) && pages < MAX_PAGES) {
      var items = movables(sheet);
      var cards = items.filter(function (el) { return el.classList.contains('drug-card'); });
      if (items.length <= 1 || (cards.length <= 1 && items.length - cards.length === 0)) break;
      var next = buildNext(sheet);
      pages++;
      while (overflows(sheet)) {
        items = movables(sheet);
        cards = items.filter(function (el) { return el.classList.contains('drug-card'); });
        var last = items[items.length - 1];
        // keep at least one drug on every page
        if (!last || (last.classList.contains('drug-card') && cards.length <= 1)) break;
        moveToFront(last, next);
      }
      // Never start a page with only notes under an empty drug list:
      // carry the last drug over with them.
      if (!next.querySelector('.drug-card')) {
        var left = sheet.querySelectorAll('.drugs-container > .drug-card');
        if (left.length > 1) {
          // keep reading order: every block after that drug goes with it
          var tail = movables(sheet).filter(function (el) { return !el.classList.contains('drug-card'); });
          for (var t = tail.length - 1; t >= 0; t--) moveToFront(tail[t], next);
          moveToFront(left[left.length - 1], next);
        }
      }
      sheet = next;
    }
    var sheets = document.querySelectorAll('.prescription-sheet');
    for (var s = 0; s < sheets.length; s++) {
      var tag = sheets[s].querySelector('.rx-page-tag');
      if (tag) tag.textContent = 'صفحة ' + (s + 1) + ' من ' + sheets.length;
    }
  }
  function waitImages() {
    var imgs = Array.prototype.slice.call(document.images || []);
    return Promise.all(imgs.map(function (img) {
      if (img.complete) return null;
      return new Promise(function (resolve) { img.onload = img.onerror = resolve; });
    }));
  }
  var fonts = (document.fonts && document.fonts.ready) ? document.fonts.ready : Promise.resolve();
  window.__ycPrintReady = Promise.race([
    Promise.all([fonts, waitImages()]),
    new Promise(function (resolve) { setTimeout(resolve, 1800); })
  ]).then(function () {
    try { paginate(); } catch (e) { console.error('rx pagination failed', e); }
  });
})();
`
