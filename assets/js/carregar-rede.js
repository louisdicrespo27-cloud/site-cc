/* Carrega a animação 3D da página inicial (three.js, ~600 KB) só depois de a página
   estar carregada, e não a carrega quando o visitante pediu poupança de dados ou tem
   uma ligação lenta. Nesses casos o espaço da animação é escondido. */
(function () {
  // Pasta assets/js/ a partir do próprio ficheiro, para funcionar em /, /en/ e /fr/.
  var me = document.currentScript && document.currentScript.src;
  var base = me ? me.replace(/carregar-rede\.js.*$/, '') : 'assets/js/';
  var wrap = document.querySelector('.palco-wrap');
  if (!wrap) return;
  var c = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  var lento = c && (c.saveData || /(^|-)2g$|^3g$/.test(c.effectiveType || ''));
  if (lento) { wrap.style.display = 'none'; return; }
  function carregar(src, depois) {
    var s = document.createElement('script');
    s.src = src;
    s.async = false;
    if (depois) s.onload = depois;
    document.body.appendChild(s);
  }
  function iniciar() {
    carregar(base + 'vendor/three.min.js', function () { carregar(base + 'rede-neural.js'); });
  }
  if (document.readyState === 'complete') iniciar();
  else window.addEventListener('load', iniciar);
})();
