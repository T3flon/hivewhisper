// Läuft vor dem ersten Bild (kein Modul): gewähltes Farbschema und Leistenfarbe sofort setzen.
// Android übernimmt die Farbe der unteren Leiste (Home/Zurück) nur beim Start der App.
(function () {
  var theme = null;
  try { theme = localStorage.getItem('imker-theme'); } catch (e) { /* ohne Speicher gilt das System */ }
  if (theme !== 'hell' && theme !== 'dunkel') return;
  document.documentElement.setAttribute('data-theme', theme === 'dunkel' ? 'dark' : 'light');
  var metas = document.querySelectorAll('meta[name="theme-color"]');
  for (var i = 0; i < metas.length; i++) metas[i].setAttribute('content', theme === 'dunkel' ? '#181825' : '#e6e9ef');
})();
