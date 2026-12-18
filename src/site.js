(() => {
  // Header border once scrolled
  const header = document.querySelector('.site-header');
  document.body.classList.add('js');
  const hero = document.querySelector('.hero');
  const onScroll = () => {
    if (!header) return;
    header.classList.toggle('is-scrolled', window.scrollY > 8);
    if (hero) header.classList.toggle('is-visible', window.scrollY > hero.offsetHeight - 90);
  };
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });

  // Cover: Photoshop-style liquify. The Portfolio artwork is redrawn in WebGL and the
  // mouse pushes the letters around with a soft falloff; it relaxes back when the mouse stops.
  const word = document.querySelector('.hero-word');
  const fine = matchMedia('(hover: hover) and (pointer: fine) and (min-width: 701px)').matches;
  const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (hero && word && fine && !still) {
    const start = () => {
      const cv = document.createElement('canvas');
      cv.className = 'hero-word-gl';
      cv.setAttribute('aria-hidden', 'true');
      const gl = cv.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: false });
      if (!gl) return;
      const sh = (type, src) => { const o = gl.createShader(type); gl.shaderSource(o, src); gl.compileShader(o); return o; };
      const prog = gl.createProgram();
      gl.attachShader(prog, sh(gl.VERTEX_SHADER, 'attribute vec2 p;varying vec2 uv;void main(){uv=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}'));
      gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, [
        'precision highp float;varying vec2 uv;uniform sampler2D t;uniform vec2 m;uniform vec2 v;uniform float a;uniform float k;uniform float time;',
        'void main(){',
        '  vec2 d=uv-m; d.x*=a; float r=.24; float f=exp(-dot(d,d)/(r*r));',
        '  vec2 swirl=vec2(-d.y,d.x)*f*k*.18;',
        '  vec2 p=v*f*3.6; float pl=length(p); if(pl>.22) p*=.22/pl;',
        '  vec2 q=uv - p + vec2(swirl.x/a,swirl.y) + vec2(sin(uv.y*18.+time)*.004, cos(uv.x*14.+time*1.3)*.004)*f*k;',
        '  vec4 c=texture2D(t,q);',
        '  vec3 film=.5+.5*cos(6.2831*(f*1.2+time*.05+uv.x*.6+vec3(0.,.33,.67)));',
        '  c.rgb=mix(c.rgb, c.rgb*.55+film*.45*c.a, f*k*.55);',
        '  gl_FragColor=c;',
        '}'].join('\n')));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
      gl.useProgram(prog);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(prog, 'p');
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, word);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const U = (n) => gl.getUniformLocation(prog, n);
      const uM = U('m'), uV = U('v'), uA = U('a'), uK = U('k'), uT = U('time');
      gl.uniform1i(U('t'), 0);
      word.after(cv);
      word.classList.add('is-gl');
      let box;
      const size = () => {
        const hr = hero.getBoundingClientRect(), wr = word.getBoundingClientRect();
        const dpr = Math.min(devicePixelRatio || 1, 2);
        box = { x: wr.left - hr.left, y: wr.top - hr.top, w: wr.width, h: wr.height };
        Object.assign(cv.style, { left: box.x + 'px', top: box.y + 'px', width: box.w + 'px', height: box.h + 'px' });
        cv.width = Math.round(box.w * dpr); cv.height = Math.round(box.h * dpr);
        gl.viewport(0, 0, cv.width, cv.height);
        gl.uniform1f(uA, box.w / box.h);
        paint();
      };
      // target mouse (tm), smoothed mouse (m), smoothed velocity (v), hover strength (k)
      let tm = [0.5, 0.5], m = [0.5, 0.5], v = [0, 0], k = 0, tk = 0, raf = 0, last = [0.5, 0.5];
      const t0 = performance.now();
      const paint = () => {
        gl.uniform2f(uM, m[0], m[1]); gl.uniform2f(uV, v[0], v[1]); gl.uniform1f(uK, k);
        gl.uniform1f(uT, (performance.now() - t0) / 1000);
        gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      };
      const step = () => {
        raf = 0;
        m[0] += (tm[0] - m[0]) * 0.07; m[1] += (tm[1] - m[1]) * 0.07;
        const vx = m[0] - last[0], vy = m[1] - last[1];
        last = [m[0], m[1]];
        v[0] += (vx * 6 - v[0]) * 0.045; v[1] += (vy * 6 - v[1]) * 0.045;
        k += (tk - k) * 0.05;
        paint();
        const moving = Math.abs(v[0]) + Math.abs(v[1]) > 1e-5 || Math.abs(tk - k) > 1e-3 || Math.abs(tm[0] - m[0]) + Math.abs(tm[1] - m[1]) > 1e-4;
        if (moving || k > 0.01) raf = requestAnimationFrame(step);
      };
      const kick = () => { if (!raf) raf = requestAnimationFrame(step); };
      hero.addEventListener('pointermove', (e) => {
        tm = [(e.clientX - hero.getBoundingClientRect().left - box.x) / box.w, (e.clientY - hero.getBoundingClientRect().top - box.y) / box.h];
        tk = 1; kick();
      });
      hero.addEventListener('pointerleave', () => { tk = 0; kick(); });
      addEventListener('resize', size);
      size();
    };
    if (word.complete && word.naturalWidth) start(); else word.addEventListener('load', start, { once: true });
  }

  // Click-through prototypes
  document.querySelectorAll('.b-proto').forEach((fig) => {
    const steps = [...fig.querySelectorAll('.proto-step')];
    const dots = [...fig.querySelectorAll('.proto-dots i')];
    let cur = 0;
    const go = (n) => {
      if (n === cur || !steps[n]) return;
      const from = steps[cur], to = steps[n], dir = n > cur ? 1 : -1;
      to.hidden = false;
      to.style.setProperty('--dir', dir);
      to.classList.add('is-on', 'is-entering');
      from.classList.remove('is-on');
      setTimeout(() => { if (from !== steps[0] && !from.classList.contains("is-on")) from.hidden = true; to.classList.remove('is-entering'); }, 320);
      dots.forEach((d, i) => d.classList.toggle('is-on', i === n));
      cur = n;
    };
    fig.addEventListener('click', (e) => {
      const hot = e.target.closest('.proto-hot');
      if (hot) return go(+hot.dataset.to);
      if (e.target.closest('.proto-reset')) return go(0);
      // Tapped outside a tap area: briefly show where you can tap, like Figma's hotspot hints
      if (e.target.closest('.proto-screen')) {
        steps[cur].classList.remove('is-hinting');
        void steps[cur].offsetWidth;
        steps[cur].classList.add('is-hinting');
      }
    });
  });

  // Eyes logo: pupils follow the pointer (at rest they look the way they're drawn)
  const pupils = [...document.querySelectorAll('.eyes .pupil')];
  if (pupils.length && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    let px = null, py = null, queued = false;
    const look = () => {
      queued = false;
      pupils.forEach((p) => {
        const svg = p.ownerSVGElement, r = svg.getBoundingClientRect(), k = r.width / svg.viewBox.baseVal.width;
        // Each eye aims on its own; looking down they also turn towards the nose (a cheeky squint)
        const cx = +p.dataset.cx, cy = +p.dataset.cy, ex = r.left + cx * k, ey = r.top + cy * k;
        const dx = px - ex, dy = py - ey, d = Math.hypot(dx, dy) || 1, f = Math.min(1, d / 120);
        const nose = Math.sign(r.left + r.width / 2 - ex), squint = dy > 0 ? (dy / d) * f * 6 : 0;
        p.setAttribute('cx', (cx + (dx / d) * +p.dataset.mx * f + nose * squint).toFixed(2));
        p.setAttribute('cy', (cy + (dy / d) * +(dy > 0 ? p.dataset.md : p.dataset.my) * f).toFixed(2));
      });
    };
    addEventListener('pointermove', (e) => { px = e.clientX; py = e.clientY; if (!queued) { queued = true; requestAnimationFrame(look); } }, { passive: true });
  }

  // Videos: play only while on screen (and never with reduced motion)
  const vids = [...document.querySelectorAll('video[autoplay]')];
  if (vids.length) {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (still) vids.forEach((v) => { v.removeAttribute('autoplay'); v.pause(); v.controls = true; });
    else if ('IntersectionObserver' in window) {
      const io = new IntersectionObserver((es) => es.forEach((e) => (e.isIntersecting ? e.target.play().catch(() => {}) : e.target.pause())), { rootMargin: '100px' });
      vids.forEach((v) => io.observe(v));
    }
  }

  // Gallery lightbox
  document.querySelectorAll('[data-gallery]').forEach((gal) => {
    const items = [...gal.querySelectorAll('.gal-item')];
    let lb = null, cur = 0, back = null;
    const show = (i) => {
      cur = (i + items.length) % items.length;
      const it = items[cur].dataset, stage = lb.querySelector('.lb-stage');
      stage.textContent = '';
      const m = document.createElement(it.type === 'video' ? 'video' : 'img');
      m.src = it.src;
      if (it.type === 'video') Object.assign(m, { muted: true, loop: true, autoplay: true, playsInline: true, controls: true });
      else m.alt = items[cur].querySelector('img')?.alt || '';
      stage.append(m);
      lb.querySelector('.lb-cap').textContent = it.caption || `${cur + 1} / ${items.length}`;
    };
    const close = () => { if (!lb) return; lb.remove(); lb = null; document.documentElement.style.overflow = ''; back?.focus(); removeEventListener('keydown', key); };
    const key = (e) => { if (e.key === 'Escape') close(); if (e.key === 'ArrowRight') show(cur + 1); if (e.key === 'ArrowLeft') show(cur - 1); };
    const open = (i) => {
      back = document.activeElement;
      lb = document.createElement('div');
      lb.className = 'lb'; lb.setAttribute('role', 'dialog'); lb.setAttribute('aria-modal', 'true'); lb.setAttribute('aria-label', 'Gallery');
      lb.innerHTML = '<div class="lb-stage"></div><div class="lb-bar"><span class="lb-cap"></span><span class="lb-btns"><button type="button" data-a="prev" aria-label="Previous">←</button><button type="button" data-a="next" aria-label="Next">→</button><button type="button" data-a="close" aria-label="Close">✕</button></span></div>';
      lb.addEventListener('click', (e) => { const a = e.target.closest('button')?.dataset.a; if (a === 'prev') show(cur - 1); else if (a === 'next') show(cur + 1); else if (a === 'close' || e.target === lb || e.target.classList.contains('lb-stage')) close(); });
      document.body.append(lb); document.documentElement.style.overflow = 'hidden';
      show(i); requestAnimationFrame(() => lb.classList.add('is-open'));
      lb.querySelector('[data-a="close"]').focus();
      addEventListener('keydown', key);
    };
    items.forEach((b, i) => b.addEventListener('click', () => open(i)));
  });

  // Work filters
  const filters = document.querySelectorAll('[data-filter]');
  const cards = document.querySelectorAll('.card[data-tags]');
  filters.forEach((btn) =>
    btn.addEventListener('click', () => {
      const f = btn.dataset.filter;
      filters.forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
      cards.forEach((c) => (c.hidden = !!f && !c.dataset.tags.split('|').includes(f)));
    })
  );

  // Gentle reveal on scroll
  if ('IntersectionObserver' in window && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    const els = document.querySelectorAll('.card, .b, .case-cover, .testimonial blockquote, .xp li');
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('is-in'); io.unobserve(e.target); } }),
      { rootMargin: '0px 0px -8% 0px' }
    );
    els.forEach((el) => {
      if (el.getBoundingClientRect().top < innerHeight) return; // already visible: no animation
      el.classList.add('reveal');
      io.observe(el);
    });
  }
})();
