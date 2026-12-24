// Light snowfall for the seasonal theme. Skipped when the user prefers reduced motion.
(function () {
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  var c = document.createElement('canvas');
  c.className = 'snow';
  c.setAttribute('aria-hidden', 'true');
  document.body.appendChild(c);
  var ctx = c.getContext('2d');
  var dpr = Math.min(window.devicePixelRatio || 1, 2);
  var w, h, flakes = [];
  function resize() {
    w = window.innerWidth; h = window.innerHeight;
    c.width = w * dpr; c.height = h * dpr; c.style.width = w + 'px'; c.style.height = h + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    var n = Math.round(Math.min(70, w / 18));
    while (flakes.length < n) flakes.push(make(true));
    flakes.length = n;
  }
  function make(anywhere) {
    return { x: Math.random() * w, y: anywhere ? Math.random() * h : -6, r: 0.8 + Math.random() * 2.2,
      vy: 0.25 + Math.random() * 0.6, sway: Math.random() * Math.PI * 2, a: 0.35 + Math.random() * 0.45 };
  }
  var last = 0, running = true;
  function frame(t) {
    if (!running) return;
    var dt = Math.min((t - last) / 16.7 || 1, 3); last = t;
    ctx.clearRect(0, 0, w, h);
    for (var i = 0; i < flakes.length; i++) {
      var f = flakes[i];
      f.y += f.vy * dt; f.sway += 0.01 * dt; f.x += Math.sin(f.sway) * 0.3 * dt;
      if (f.y > h + 6) flakes[i] = f = make(false);
      ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(176,141,87,' + f.a + ')'; // gold-tinted so it shows on the ivory background
      ctx.fill();
    }
    requestAnimationFrame(frame);
  }
  document.addEventListener('visibilitychange', function () {
    running = !document.hidden; if (running) { last = 0; requestAnimationFrame(frame); }
  });
  window.addEventListener('resize', resize);
  resize(); requestAnimationFrame(frame);
})();
