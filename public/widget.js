/*! Amphora safe-LTV widget. Usage:
 *  <div data-amphora-coin="HYPE" data-theme="light"></div>
 *  <script async src="https://amphora.markets/widget.js"></script>
 */
(function () {
  var s = document.currentScript;
  var origin = s && s.src ? new URL(s.src).origin : "https://amphora.markets";
  function mount() {
    var nodes = document.querySelectorAll("[data-amphora-coin]:not([data-amphora-ready])");
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      el.setAttribute("data-amphora-ready", "1");
      var coin = encodeURIComponent(el.getAttribute("data-amphora-coin") || "HYPE");
      var theme = el.getAttribute("data-theme") === "dark" ? "dark" : "light";
      var f = document.createElement("iframe");
      f.src = origin + "/embed/" + coin + "?theme=" + theme;
      f.title = "Amphora safe LTV for " + decodeURIComponent(coin);
      f.loading = "lazy";
      f.style.cssText = "border:0;width:100%;max-width:" + (el.getAttribute("data-width") || "340") + "px;height:178px;border-radius:18px;background:transparent;color-scheme:normal";
      el.appendChild(f);
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount);
  else mount();
})();
