// Studio3D: a small WebGL renderer for voiceover-tutorials' pages. No libraries.
// Scenes:
//   'mic'      a studio microphone that glows and pulses with the voice level
//   'carousel' a ring of images (video stills) that turns, and can be dragged or clicked
// Usage: const s = Studio3D.create(canvas, { scene, accent: '#ff5a1f', glow: 0..1, images, onPick, onFront });
//        s.setLevel(0..1); s.setState('idle' | 'recording' | 'saved'); s.focus(index); s.destroy();
// Returns null when WebGL is unavailable, so callers can keep a plain fallback.
(function () {
  'use strict';
  if (window.Studio3D) return;

  // ---- small math ----------------------------------------------------------------------
  const M = {
    persp(fov, aspect, near, far) {
      const f = 1 / Math.tan(fov / 2), nf = 1 / (near - far);
      return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0];
    },
    look(eye, at, up) {
      const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
      const norm = (v) => { const l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
      const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
      const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
      const z = norm(sub(eye, at)), x = norm(cross(up, z)), y = cross(z, x);
      return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1];
    },
    mul(a, b) {
      const o = new Array(16);
      for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
        o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
      }
      return o;
    },
    // translate * rotateY * rotateX * rotateZ * scale
    model(t = [0, 0, 0], ry = 0, rx = 0, rz = 0, s = 1) {
      const sy = Math.sin(ry), cy = Math.cos(ry), sx = Math.sin(rx), cx = Math.cos(rx), sz = Math.sin(rz), cz = Math.cos(rz);
      const Ry = [cy, 0, -sy, 0, 0, 1, 0, 0, sy, 0, cy, 0, 0, 0, 0, 1];
      const Rx = [1, 0, 0, 0, 0, cx, sx, 0, 0, -sx, cx, 0, 0, 0, 0, 1];
      const Rz = [cz, sz, 0, 0, -sz, cz, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
      const R = M.mul(M.mul(Ry, Rx), Rz);
      const S = Array.isArray(s) ? s : [s, s, s];
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) R[i * 4 + j] *= S[i];
      R[12] = t[0]; R[13] = t[1]; R[14] = t[2];
      return R;
    },
  };
  const hex = (h) => [1, 3, 5].map((i) => Math.pow(parseInt(h.slice(i, i + 2), 16) / 255, 2.2));   // sRGB → linear
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

  // ---- geometry ------------------------------------------------------------------------
  // revolve a [radius, height] profile around the Y axis
  function lathe(profile, seg = 64) {
    const p = [], n = [], uv = [], idx = [];
    const rows = profile.length;
    for (let i = 0; i < rows; i++) {
      const [r, y] = profile[i];
      const a = profile[Math.max(0, i - 1)], b = profile[Math.min(rows - 1, i + 1)];
      let tr = b[0] - a[0], ty = b[1] - a[1];
      const l = Math.hypot(tr, ty) || 1; tr /= l; ty /= l;
      for (let j = 0; j <= seg; j++) {
        const th = (j / seg) * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
        p.push(r * c, y, r * s);
        n.push(ty * c, -tr, ty * s);   // outward: the profile's tangent turned a quarter clockwise
        uv.push(j / seg, i / (rows - 1));
      }
    }
    for (let i = 0; i < rows - 1; i++) for (let j = 0; j < seg; j++) {
      const a = i * (seg + 1) + j, b = a + seg + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
    return { p, n, uv, idx };
  }
  const arc = (cx, cy, r, from, to, steps) => Array.from({ length: steps + 1 }, (_, k) => {
    const t = from + ((to - from) * k) / steps;
    return [cx + r * Math.cos(t), cy + r * Math.sin(t)];
  });
  function torus(R, r, seg = 96, side = 20) {
    const p = [], n = [], uv = [], idx = [];
    for (let i = 0; i <= seg; i++) {
      const u = (i / seg) * Math.PI * 2;
      for (let j = 0; j <= side; j++) {
        const v = (j / side) * Math.PI * 2;
        const cx = Math.cos(u), sx = Math.sin(u), cv = Math.cos(v), sv = Math.sin(v);
        p.push((R + r * cv) * cx, r * sv, (R + r * cv) * sx);
        n.push(cv * cx, sv, cv * sx);
        uv.push(i / seg, j / side);
      }
    }
    for (let i = 0; i < seg; i++) for (let j = 0; j < side; j++) {
      const a = i * (side + 1) + j, b = a + side + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
    return { p, n, uv, idx };
  }
  const quad = () => ({ p: [-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], n: [0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], uv: [0, 1, 1, 1, 1, 0, 0, 0], idx: [0, 1, 2, 0, 2, 3] });
  const sphere = (r, seg = 32) => lathe(arc(0, 0, r, -Math.PI / 2, Math.PI / 2, seg / 2), seg);

  // ---- shaders -------------------------------------------------------------------------
  const VS = `
attribute vec3 aP; attribute vec3 aN; attribute vec2 aUV;
uniform mat4 uModel, uVP; varying vec3 vP, vN; varying vec2 vUV;
void main() {
  vec4 w = uModel * vec4(aP, 1.0);
  vP = w.xyz; vN = mat3(uModel) * aN; vUV = aUV;
  gl_Position = uVP * w;
}`;
  const FS = `
precision highp float;
varying vec3 vP, vN; varying vec2 vUV;
uniform vec3 uColor, uCam, uAccent, uGlow; uniform float uMetal, uRough, uMode, uEmit, uAlpha, uLevel, uTime;
uniform sampler2D uTex;
vec3 tone(vec3 c) { return (c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14); }
vec3 env(vec3 r) {
  // a studio: dark floor, soft ceiling, two long softboxes, a hint of the accent colour
  vec3 c = mix(vec3(0.015, 0.015, 0.02), vec3(0.32, 0.32, 0.36), smoothstep(-0.3, 0.9, r.y));
  c += vec3(2.2) * smoothstep(0.86, 0.95, r.x) * smoothstep(-0.2, 0.4, r.y);
  c += vec3(1.1) * smoothstep(0.90, 0.97, -r.z) * smoothstep(0.0, 0.6, r.y);
  c += uAccent * 0.22 * smoothstep(0.75, 1.0, -r.x);
  return c;
}
vec3 lit(vec3 base, float metal, float rough, vec3 N, vec3 V) {
  vec3 L1 = normalize(vec3(0.55, 0.85, 0.75)), L2 = normalize(vec3(-0.8, 0.25, -0.35));
  float d1 = max(dot(N, L1), 0.0), d2 = max(dot(N, L2), 0.0);
  float shin = mix(180.0, 10.0, rough);
  float s1 = pow(max(dot(N, normalize(L1 + V)), 0.0), shin) * (shin + 8.0) / 60.0;
  float fres = pow(1.0 - max(dot(N, V), 0.0), 4.0);
  vec3 F0 = mix(vec3(0.04), base, metal);
  vec3 spec = (F0 + (1.0 - F0) * fres) * (s1 + env(reflect(-V, N)) * (1.0 - rough * 0.85));
  vec3 amb = mix(vec3(0.03, 0.03, 0.04), vec3(0.16, 0.16, 0.19), N.y * 0.5 + 0.5);
  vec3 diff = base * (1.0 - metal) * (amb + d1 * 1.1 + d2 * 0.35 * uAccent);
  return diff + spec + uAccent * fres * 0.16;
}
void main() {
  vec3 N = normalize(vN), V = normalize(uCam - vP);
  vec3 col; float a = uAlpha;
  if (uMode < 0.5) {                                     // lit surface
    col = lit(uColor, uMetal, uRough, N, V);
  } else if (uMode < 1.5) {                              // microphone grille: woven wire over a dark, glowing capsule
    float gu = abs(fract(vUV.x * 90.0) - 0.5), gv = abs(fract(vUV.y * 34.0) - 0.5);
    float wire = smoothstep(0.30, 0.42, max(gu, gv));
    vec3 hole = uGlow * (0.06 + uLevel * 1.8) + vec3(0.01);
    col = mix(hole, lit(uColor, 1.0, 0.32, N, V), wire);
  } else if (uMode < 2.5) {                              // glow: halo rings, the LED
    float fres = pow(1.0 - abs(dot(N, V)), 1.5);
    col = uColor * uEmit * (0.55 + fres);
    a *= 0.35 + 0.65 * fres;
  } else if (uMode < 3.5) {                              // soft contact shadow on the floor
    float d = length(vUV - 0.5) * 2.0;
    col = vec3(0.0); a *= (1.0 - smoothstep(0.0, 1.0, d)) * 0.55;
  } else {                                               // an image card with rounded corners
    vec2 q = abs(vUV - 0.5) * 2.0, k = max(q - (1.0 - vec2(0.07, 0.12)), 0.0) / vec2(0.07, 0.12);
    if (length(k) > 1.0) discard;
    vec3 t = pow(texture2D(uTex, vUV).rgb, vec3(2.2));
    float edge = max(smoothstep(0.93, 1.0, q.x), smoothstep(0.88, 1.0, q.y));
    col = mix(t * (0.25 + 0.75 * uEmit), mix(uAccent, vec3(1.0), 0.35) * 1.4, edge * smoothstep(0.9, 1.0, uEmit));
    col += vec3(0.25) * pow(1.0 - abs(dot(N, V)), 3.0);
  }
  gl_FragColor = vec4(pow(tone(col), vec3(1.0 / 2.2)), a);
}`;

  function create(canvas, opts = {}) {
    const gl = canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: false, preserveDrawingBuffer: false });
    if (!gl) return null;
    const accentHex = /^#[0-9a-f]{6}$/i.test(opts.accent || '') ? opts.accent : '#ff5a1f';
    const accent = hex(accentHex);
    const reduce = !!(window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) && !opts.forceMotion;

    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
    gl.useProgram(prog);
    const U = {};
    for (const name of ['uModel', 'uVP', 'uColor', 'uCam', 'uAccent', 'uGlow', 'uMetal', 'uRough', 'uMode', 'uEmit', 'uAlpha', 'uLevel', 'uTime', 'uTex']) U[name] = gl.getUniformLocation(prog, name);
    const A = { aP: gl.getAttribLocation(prog, 'aP'), aN: gl.getAttribLocation(prog, 'aN'), aUV: gl.getAttribLocation(prog, 'aUV') };
    const ext = gl.getExtension('OES_element_index_uint');

    const upload = (g) => {
      const buf = (data, target = gl.ARRAY_BUFFER) => { const b = gl.createBuffer(); gl.bindBuffer(target, b); gl.bufferData(target, data, gl.STATIC_DRAW); return b; };
      const big = g.p.length / 3 > 65535;
      return {
        p: buf(new Float32Array(g.p)), n: buf(new Float32Array(g.n)), uv: buf(new Float32Array(g.uv)),
        i: buf(big && ext ? new Uint32Array(g.idx) : new Uint16Array(g.idx), gl.ELEMENT_ARRAY_BUFFER),
        count: g.idx.length, type: big && ext ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT,
      };
    };
    const draw = (mesh, model, mat) => {
      const bind = (b, loc, size) => { if (loc < 0) return; gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, gl.FLOAT, false, 0, 0); };
      bind(mesh.p, A.aP, 3); bind(mesh.n, A.aN, 3); bind(mesh.uv, A.aUV, 2);
      gl.uniformMatrix4fv(U.uModel, false, model);
      gl.uniform3fv(U.uColor, mat.color || [1, 1, 1]);
      gl.uniform1f(U.uMetal, mat.metal ?? 0); gl.uniform1f(U.uRough, mat.rough ?? 0.5);
      gl.uniform1f(U.uMode, mat.mode ?? 0); gl.uniform1f(U.uEmit, mat.emit ?? 1); gl.uniform1f(U.uAlpha, mat.alpha ?? 1);
      if (mat.tex) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, mat.tex); gl.uniform1i(U.uTex, 0); }
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.i);
      gl.drawElements(gl.TRIANGLES, mesh.count, mesh.type, 0);
    };

    let level = 0, target = Math.max(0, Math.min(1, opts.glow || 0)), stateName = 'idle', raf = 0, alive = true;
    const t0 = performance.now();
    let drag = null, spin = 0, spinV = 0, focusTo = null, carouselR = 2.4;

    // ---- the scenes ----
    let render;
    if ((opts.scene || 'mic') === 'mic') {
      // grille capsule: a short cylinder with a domed top
      const head = upload(lathe([[0.47, 0.42], [0.5, 0.5], ...arc(0, 0.62, 0.5, 0, Math.PI / 2, 22)].map(([r, y]) => [Math.max(r, 0.0001), y]), 72));
      const band = upload(lathe([[0.44, 0.38], [0.52, 0.42], [0.53, 0.5], [0.52, 0.58], [0.44, 0.6]], 72));
      const body = upload(lathe([[0.001, -1.05], ...arc(0, -0.95, 0.1, -Math.PI / 2, 0, 6).map(([r, y]) => [r + 0.2, y]), [0.31, -0.8], [0.36, 0.0], [0.42, 0.38]], 72));
      const led = upload(sphere(0.045, 20));
      const ring = upload(torus(0.86, 0.012));
      const floor = upload(quad());
      const steel = hex('#c9ccd3'), graphite = hex('#3b3d46');
      const colours = { idle: accent, recording: hex('#ff3b3b'), saved: hex('#38d27a') };
      let ledCol = accent;
      render = (t) => {
        const breathe = reduce ? 0 : Math.sin(t * 1.4) * 0.5 + 0.5;
        const turn = reduce ? 0.35 : t * 0.35 + Math.sin(t * 0.5) * 0.25;
        const bob = reduce ? 0 : Math.sin(t * 1.1) * 0.035;
        const pulse = 1 + level * 0.06;
        const tilt = -0.12 + Math.sin(t * 0.7) * (reduce ? 0 : 0.03);
        ledCol = mix(ledCol, colours[stateName] || accent, 0.08);
        gl.uniform1f(U.uLevel, level);
        gl.uniform3fv(U.uGlow, ledCol);
        // floor shadow first (transparent, no depth write)
        gl.depthMask(false);
        draw(floor, M.model([0, -1.16, 0], 0, -Math.PI / 2, 0, [0.9 - bob, 0.9 - bob, 1]), { mode: 3, alpha: 1 });
        gl.depthMask(true);
        const base = (y = 0) => M.model([0, y + bob, 0], turn, tilt, 0, pulse);
        draw(body, base(), { color: graphite, metal: 0.45, rough: 0.3 });
        draw(band, base(), { color: mix(steel, accent, 0.3), metal: 1, rough: 0.2 });
        draw(head, base(), { mode: 1, color: steel });
        // the LED on the front of the body
        const fx = Math.sin(turn) * 0.37, fz = Math.cos(turn) * 0.37;
        const ledOn = stateName === 'recording' ? 0.7 + 0.3 * Math.sin(t * 8) : 0.85;
        gl.depthMask(false);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
        draw(led, M.model([fx, -0.05 + bob, fz], 0, 0, 0, 1), { mode: 2, color: ledCol, emit: 2.4 * ledOn, alpha: 1 });
        // halo rings: they spread and brighten with the voice
        for (let k = 0; k < 3; k++) {
          const phase = (t * 0.45 + k / 3) % 1;
          const grow = reduce ? 0.9 + k * 0.1 : 0.78 + phase * 0.4 + level * 0.15;
          const fade = reduce ? 0.35 : (1 - phase) * (0.25 + level * 1.3 + (stateName === 'recording' ? 0.3 : 0) + breathe * 0.1);
          draw(ring, M.model([0, 0.62 + bob, 0], Math.sin(t * 0.4 + k) * 0.35, Math.PI / 2 - 0.22, 0.2 * k, grow), { mode: 2, color: ledCol, emit: 1.6, alpha: Math.min(1, fade) });
        }
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(true);
      };
    } else {
      // carousel of image cards on a ring
      const images = opts.images || [];
      const card = upload(quad());
      const floor = upload(quad());
      const n = Math.max(images.length, 1);
      const R = Math.max(2.4, (n * 2.7) / (Math.PI * 2));
      carouselR = R;
      const texs = images.map((src) => {
        const tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([30, 30, 36, 255]));
        const img = new Image();
        img.onload = () => {
          gl.bindTexture(gl.TEXTURE_2D, tex);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
          for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
        };
        img.src = src;
        return tex;
      });
      const step = (Math.PI * 2) / n;
      const front = () => ((Math.round(-spin / step) % n) + n) % n;
      let lastFront = -1;
      render = (t) => {
        if (!drag) {
          if (focusTo !== null) {
            let want = -focusTo * step;
            while (want - spin > Math.PI) want -= Math.PI * 2;
            while (want - spin < -Math.PI) want += Math.PI * 2;
            spin += (want - spin) * 0.12;
            if (Math.abs(want - spin) < 0.002) focusTo = null;
          } else {
            spin += spinV; spinV *= 0.94;
            if (!reduce && Math.abs(spinV) < 0.0005) spin -= 0.0016;
          }
        }
        const f = front();
        if (f !== lastFront) { lastFront = f; if (opts.onFront) opts.onFront(f); }
        gl.depthMask(false);
        draw(floor, M.model([0, -0.72, 0], 0, -Math.PI / 2, 0, [R + 1.6, R + 1.6, 1]), { mode: 3, alpha: 0.7 });
        gl.depthMask(true);
        images.forEach((_, i) => {
          const a = i * step + spin;
          const facing = Math.cos(a);
          if (facing < -0.1) return;            // cards turned away from us are not drawn
          const lift = facing > 0.98 ? 0.08 : 0;
          const m = M.model([Math.sin(a) * R, lift, Math.cos(a) * R], a, 0, 0, [1.2, 0.675, 1]);
          draw(card, m, { mode: 4, tex: texs[i], emit: Math.max(0.15, facing), alpha: 1 });
        });
        // mirrored on the floor, faintly
        gl.depthMask(false);
        images.forEach((_, i) => {
          const a = i * step + spin;
          if (Math.cos(a) < -0.1) return;
          const m = M.model([Math.sin(a) * R, -1.44, Math.cos(a) * R], a, 0, 0, [1.2, -0.675, 1]);
          draw(card, m, { mode: 4, tex: texs[i], emit: Math.max(0.15, Math.cos(a)) * 0.18, alpha: 0.18 });
        });
        gl.depthMask(true);
      };
      // drag to spin, tap to pick the front card
      let moved = 0;
      canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, spin }; moved = 0; focusTo = null; canvas.setPointerCapture(e.pointerId); });
      canvas.addEventListener('pointermove', (e) => {
        if (!drag) return;
        const dx = e.clientX - drag.x;
        moved = Math.max(moved, Math.abs(dx));
        const next = drag.spin + dx * 0.006;
        spinV = next - spin; spin = next;
      });
      canvas.addEventListener('pointerup', () => {
        drag = null;
        if (moved < 6 && opts.onPick) { spinV = 0; opts.onPick(front()); }
      });
      canvas.addEventListener('keydown', (e) => {
        if (e.key === 'ArrowLeft') { focusTo = (front() - 1 + n) % n; e.preventDefault(); }
        if (e.key === 'ArrowRight') { focusTo = (front() + 1) % n; e.preventDefault(); }
        if (e.key === 'Enter' && opts.onPick) opts.onPick(front());
      });
    }

    const frame = () => {
      if (!alive) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(canvas.clientWidth * dpr), h = Math.round(canvas.clientHeight * dpr);
      if (w && h && (canvas.width !== w || canvas.height !== h)) { canvas.width = w; canvas.height = h; }
      const t = (performance.now() - t0) / 1000;
      level += (target - level) * (target > level ? 0.35 : 0.08);
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      const aspect = canvas.width / Math.max(1, canvas.height);
      const carousel = opts.scene === 'carousel';
      const eye = carousel ? [0, 0.95, carouselR + 3.9] : [0, 0.3, 5.2];
      const at = carousel ? [0, -0.08, carouselR - 1.2] : [0, -0.05, 0];
      const vp = M.mul(M.persp(carousel ? 0.62 : 0.56, aspect, 0.1, 50), M.look(eye, at, [0, 1, 0]));
      gl.uniformMatrix4fv(U.uVP, false, vp);
      gl.uniform3fv(U.uCam, eye);
      gl.uniform3fv(U.uAccent, accent);
      gl.uniform1f(U.uTime, t);
      render(t);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); alive = false; cancelAnimationFrame(raf); canvas.dispatchEvent(new CustomEvent('studio3d-lost')); });

    return {
      setLevel(v) { target = Math.max(0, Math.min(1, v)); },
      setState(s) { stateName = s; },
      focus(i) { focusTo = i; spinV = 0; },
      destroy() { alive = false; cancelAnimationFrame(raf); },
    };
  }

  window.Studio3D = { create };
})();
