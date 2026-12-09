// Runs in <head> before CSS so the right theme paints first (no flash).
(function () {
  var q = new URLSearchParams(location.search).get('theme');
  var saved = null;
  try { saved = localStorage.getItem('quill-theme'); } catch (e) {}
  var mode = saved || q || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  document.documentElement.setAttribute('data-mode', mode);
  document.documentElement.style.colorScheme = mode;
})();
