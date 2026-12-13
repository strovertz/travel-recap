// Classic (non-module) script loaded synchronously in <head> so the saved theme
// and language apply before first paint. Kept tiny; CSP script-src 'self' allows it.
(function () {
  try {
    var t = localStorage.getItem('travel.theme');
    if (t === 'light' || t === 'dark') document.documentElement.dataset.theme = t;
    var l = localStorage.getItem('travel.lang');
    if (l !== 'en' && l !== 'pt') l = /^pt/i.test(navigator.language || '') ? 'pt' : 'en';
    document.documentElement.lang = l === 'pt' ? 'pt-BR' : 'en-US';
  } catch (e) { /* storage blocked: defaults apply */ }
})();
