// One continuous flight from Hyderabad to San Francisco, over real places.
//
//   data     OpenStreetMap streets and buildings, 135,000 towns with their populations, satellite land and clouds
//   camera   real latitude, longitude and height, from rooftop level to orbit
//   rides    a small dispatcher: cars drive San Francisco's real street graph and are matched by travel time
//
// The dispatcher is a demo written for this page. It contains no employer's code or data.
{
  const stage = document.querySelector('#view'), canvas = stage.querySelector('canvas'), calm = matchMedia('(prefers-reduced-motion: reduce)'), T = window.THREE;
  let gl = null; try { gl = T && new T.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }); } catch (e) { gl = null; }
  if (gl) start(); else document.documentElement.classList.add('still');

  function start() {
    const mix = (a, b, t) => a + (b - a) * t, clamp = (v, a, b) => Math.min(b, Math.max(a, v)), ease = t => t * t * (3 - 2 * t), ramp = (a, b, v) => ease(clamp((v - a) / (b - a), 0, 1));
    const rng = s => () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    const rand = rng(11), small = Math.min(innerWidth, innerHeight) < 560;
    gl.autoClear = false; gl.setClearColor(0, 1);

    // ---------- the globe, in metres ----------
    const RE = 6371000, RAD = Math.PI / 180, dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], unit = a => { const l = Math.hypot(...a); return a.map(v => v / l); };
    const up = (la, lo) => [Math.cos(la * RAD) * Math.cos(lo * RAD), Math.sin(la * RAD), -Math.cos(la * RAD) * Math.sin(lo * RAD)];
    const frame = (la, lo) => { const u = up(la, lo), e = [-Math.sin(lo * RAD), 0, -Math.cos(lo * RAD)], n = cross(u, e); return { u, e, s: n.map(v => -v), n, o: u.map(v => v * RE), la, lo }; };
    const HYD = frame(17.4180, 78.4700), SF = frame(37.785, -122.415);
    const cam = new T.PerspectiveCamera(38, 1, 10, 1e6), scene = new T.Scene(); cam.matrixAutoUpdate = false; scene.matrixAutoUpdate = false;
    const U = {
      time: { value: 0 }, px: { value: 900 }, gain: { value: 1 }, dawn: { value: 0 }, sun: { value: new T.Vector3(0, 0, 1) },
      camPos: { value: new T.Vector3() }, turn: { value: new T.Matrix3() }, zenith: { value: new T.Vector3(0, 1, 0) }, height: { value: 1 }, unproj: { value: new T.Matrix4() }
    };
    const NOISE = `
      float sq(float x){ return x * x; }
      float h11(float p){ p = fract(p * .1031); p *= p + 33.33; p *= p + p; return fract(p); }
      float h21(vec2 p){ vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f); return mix(mix(h21(i), h21(i+vec2(1,0)), f.x), mix(h21(i+vec2(0,1)), h21(i+vec2(1,1)), f.x), f.y); }`;
    const LOW = `vec3 lowland(float km, float dawn){ return mix(mix(vec3(.020, .0135, .0105), vec3(.0016, .0019, .0027), exp(-km / 40.)), mix(vec3(.200, .105, .070), vec3(.026, .026, .038), exp(-km / 26.)), dawn); }`;
    const mat = (vert, frag, uniforms = {}, opts = {}) => new T.ShaderMaterial({ uniforms: { ...U, ...uniforms }, vertexShader: NOISE + vert, fragmentShader: 'precision highp float;' + NOISE + LOW + frag, ...opts });
    const add = { transparent: true, depthWrite: false, blending: T.AdditiveBlending };
    const group = f => { const g = new T.Group(); g.matrixAutoUpdate = false; g.visible = false; g.frame = f; g.eye = { value: new T.Vector3() }; scene.add(g); return g; };
    const put = (g, m, order = 0) => { m.frustumCulled = false; m.matrixAutoUpdate = false; m.renderOrder = order; g.add(m); return m; };
    const pic = (url, opt = {}) => { const t = new T.TextureLoader().load(url, () => { t.ready = true; dirty = true; }); t.colorSpace = T.NoColorSpace; t.generateMipmaps = true; t.minFilter = T.LinearMipmapLinearFilter; t.anisotropy = 8; Object.assign(t, opt); return t; };
    let dirty = true;

    // ---------- earth and sky, for every height ----------
    const sky = new T.Mesh(new T.PlaneGeometry(2, 2), mat(`varying vec2 q; void main(){ q = position.xy; gl_Position = vec4(position.xy, 1., 1.); }`, `
      uniform sampler2D land, cloud; uniform mat4 unproj; uniform mat3 turn; uniform vec3 zenith, sun; uniform float height, time, dawn; varying vec2 q;
      const float R = 6371.;
      vec2 geo(vec3 n){ return vec2(atan(-n.z, n.x) / 6.2831853 + .5, asin(clamp(n.y, -1., 1.)) / 3.14159265 + .5); }
      void main(){
        vec4 v = unproj * vec4(q, 1., 1.); vec3 d = normalize(v.xyz / v.w), e = normalize(transpose(turn) * d);       // e: the same ray in earth axes
        float h = height, mu = dot(d, zenith), r0 = R + h, b = r0 * mu, c = h * (2. * R + h), disc = b * b - c; vec3 u = normalize(transpose(turn) * zenith), col = vec3(0.);
        float high = smoothstep(14., 120., h);
        if (disc > 0. && b < 0.) {
          float t = c / (-b + sqrt(disc)); vec3 n = normalize(u * r0 + e * t); vec2 g = geo(n); vec2 dx = dFdx(g), dy = dFdy(g); if (abs(dx.x) > .5) dx = vec2(0.); if (abs(dy.x) > .5) dy = vec2(0.);
          vec3 a = textureGrad(land, g, dx, dy).rgb; a *= a; float lum = dot(a, vec3(.35, .55, .10)), wet = smoothstep(.010, .055, a.b - a.r * 1.15); a = min(mix(vec3(lum), a, .30 * (1. - smoothstep(.12, .4, lum))), .24) * (1. - wet * .86); float w = textureGrad(cloud, g, dx, dy).r; w = smoothstep(.18, .95, w) * (.25 + .75 * smoothstep(250., 1400., h));
          float moon = .35 + .65 * max(dot(n, normalize(u + vec3(.2, .5, .3))), 0.); float graze = max(dot(n, -e), 0.);
          col = (a * vec3(.040, .050, .070) * 1.15 + vec3(.0008, .0013, .0026)) * moon; col += w * vec3(.013, .017, .025) * moon * .55;
          float tw = smoothstep(-.10, .22, dot(n, sun)); col += a * tw * vec3(.30, .20, .13) * .5;
          col += vec3(.010, .022, .055) * exp(-graze * 7.) * (.35 + 3.4 * smoothstep(-.32, .10, dot(n, sun))); col += vec3(.028, .040, .018) * exp(-graze * 16.) * .5; col *= high;
          vec3 far = lowland(t, dawn);
          if (dawn > 0.) { float az = max(dot(normalize(e - u * dot(e, u) + 1e-5), normalize(sun - u * dot(sun, u) + 1e-5)), 0.), dip = max(asin(clamp(-mu, 0., 1.)) - acos(R / r0), 0.);
            far = mix(far, vec3(.070, .062, .088) + vec3(1., .36, .10) * pow(az, 4.) * .42 + vec3(.26, .10, .09) * pow(az, 2.) * .42, dawn * exp(-dip * 34.) * .96); }
          col += (1. - high) * far;
        } else {
          float p = mu > 0. ? h : sqrt(max(r0 * r0 * (1. - mu * mu), 0.)) - R; p = max(p, 0.); vec3 n = normalize(u * r0 + e * max(-b, 0.)); float tw = smoothstep(-.34, .08, dot(n, sun));
          vec3 space = vec3(.05, .13, .34) * exp(-p / 13.) * (.10 + 2.2 * tw) + vec3(1., .42, .13) * exp(-p / 7.) * tw * tw * 1.1;
          space += vec3(.20, .26, .085) * exp(-sq((p - 95.) / 6.5)) * .22 + vec3(.13, .07, .035) * exp(-sq((p - 190.) / 70.)) * .035 + vec3(.09, .11, .04) * exp(-p / 60.) * .10;
          vec3 k = e * 340.; vec3 ip = floor(k); float s = h21(ip.xy + ip.z * 37.1), st = step(.9965, s) * smoothstep(.55, .0, length(fract(k) - .5)) * (.12 + pow(h11(s * 991.), 5.) * 1.7); space += st * mix(vec3(1., .82, .66), vec3(.72, .84, 1.), h11(s * 77.)) * smoothstep(40., 130., p) * .8;
          float m = max(mu, 0.), az = max(dot(normalize(e - u * dot(e, u) + 1e-5), normalize(sun - u * dot(sun, u) + 1e-5)), 0.);
          vec3 low = mix(vec3(.030, .021, .019), vec3(.0035, .0050, .0105), 1. - exp(-m * 7.)) + st * smoothstep(.10, .5, m) * .22;
          vec3 day = mix(vec3(.070, .062, .088), vec3(.008, .020, .058), 1. - exp(-m * 6.)) + vec3(1., .36, .10) * exp(-m * 17.) * pow(az, 4.) * .42 + vec3(.26, .10, .09) * exp(-m * 7.) * pow(az, 2.) * .42;
          float cl = noise(vec2(atan(e.x, e.z) * 9., m * 46.) + 3.) * .6 + noise(vec2(atan(e.x, e.z) * 21., m * 120.)) * .4; day = mix(day, day * .55 + vec3(.30, .13, .09) * pow(az, 3.) * .35, smoothstep(.50, .8, cl) * smoothstep(.02, .07, m) * smoothstep(.36, .16, m) * .8);
          col = mix(mix(low, day, dawn), space, high);
        }
        gl_FragColor = vec4(col, 1.); }`, { land: { value: pic('earth-land.jpg', { wrapS: T.RepeatWrapping }) }, cloud: { value: pic('earth-clouds.jpg', { wrapS: T.RepeatWrapping }) } }, { depthTest: false, depthWrite: false }));
    sky.frustumCulled = false; sky.renderOrder = -10; scene.add(sky);

    // ---------- lights ----------
    // every lamp is a point with a real size in metres. Below a pixel it dims instead of shrinking, the way a lens would see it
    const POINT = `uniform float px, gain, time, height; attribute vec4 look; varying vec3 c; const float LEAST = 1.5;
      vec3 bulb(float t){ return t < .52 ? mix(vec3(1., .50, .17), vec3(1., .62, .30), t / .52) : t < .86 ? mix(vec3(1., .72, .44), vec3(1., .86, .68), (t - .52) / .34) : mix(vec3(.72, .86, 1.), vec3(.92, .96, 1.), (t - .86) / .14); }
      float size(float metres, float d){ float s = metres * px / d; gl_PointSize = clamp(s, LEAST, 24.); return pow(min(1., s / LEAST), mix(1.35, .80, smoothstep(14., 70., height))); }`;
    const SPOT = `varying vec3 c; void main(){ float r = length(gl_PointCoord - .5) * 2.; float a = exp(-r * r * 2.6) * 1.15 - .08; if (a < 0.) discard; gl_FragColor = vec4(c * a, 1.); }`;
    const points = (g, P, L, extra, vert, uniforms, order = 5) => {
      const b = new T.BufferGeometry(); b.setAttribute('position', new T.BufferAttribute(P, 3)); b.setAttribute('look', new T.BufferAttribute(L, 4, true)); for (const k in extra) b.setAttribute(k, extra[k]);
      return put(g, new T.Points(b, mat(POINT + vert, SPOT, uniforms, add)), order);
    };
    const grow = n => { let A = new Float32Array(n * 3), L = new Uint8Array(n * 4), W = new Float32Array(n), i = 0; return { push(x, y, z, size, bright, tint, w = 0) { if (i >= n) return; A[i * 3] = x; A[i * 3 + 1] = y; A[i * 3 + 2] = z; L[i * 4] = size; L[i * 4 + 1] = bright; L[i * 4 + 2] = tint * 255; L[i * 4 + 3] = rand() * 255; W[i++] = w; }, done: () => [A.subarray(0, i * 3), L.subarray(0, i * 4), W.subarray(0, i)], get n() { return i; } }; };
    const get = async url => { const r = await fetch(url); if (!r.ok) throw Error(url + ' ' + r.status); const s = atob((await r.json()).data), n = s.length, b = new Uint8Array(n); for (let i = 0; i < n; i++) b[i] = s.charCodeAt(i); return b.buffer; };
    const breathe = () => new Promise(r => setTimeout(r, 0));

    // the world's towns, seen from orbit
    const world = new T.Group(); world.matrixAutoUpdate = false; scene.add(world); world.visible = false;
    const loadEarth = async () => {
      const b = await get('earth-lights.json'), n = b.byteLength / 5, d = new DataView(b), P = new Float32Array(n * 3), L = new Uint8Array(n * 4);
      for (let i = 0; i < n; i++) { const lo = d.getUint16(i * 5, true) / 65535 * 360 - 180, la = 90 - d.getUint16(i * 5 + 2, true) / 65535 * 180, u = up(la, lo); P.set(u, i * 3); L.set([0, d.getUint8(i * 5 + 4), rand() * 255, rand() * 255], i * 4); }
      points(world, P, L, {}, `uniform mat3 turn; uniform vec3 camPos, hide0, hide1; void main(){ vec3 n = position; vec3 v = turn * (n * ${RE}. - camPos); gl_Position = projectionMatrix * vec4(v, 1.); gl_Position.z = 0.; float d = length(v);
          float face = dot(n, normalize(camPos - n * ${RE}.)); float k = size(mix(1100., 2900., look.y) * mix(.055, 1., smoothstep(120., 1500., height)), d) * mix(.6, 1.15, smoothstep(60., 300., height)) * (1. + 1.8 * smoothstep(60., 180., height) * (1. - smoothstep(600., 1500., height))); float tw = .88 + .12 * sin(time * (1.5 + look.w * 3.) + look.w * 60.);
          float clear = (1. - smoothstep(.99999, .999996, dot(n, hide0))) * (1. - smoothstep(.99999, .999996, dot(n, hide1))); clear = mix(clear, 1., smoothstep(140., 420., height));
          c = bulb(.18 + look.z * .74) * k * (.16 + 3.6 * look.y) * smoothstep(-.005, .10, face) * tw * gain * clear * step(0., -v.z); }`, { hide0: { value: new T.Vector3(...HYD.u) }, hide1: { value: new T.Vector3(...SF.u) } });
      world.visible = true; dirty = true;
    };

    // ---------- Hyderabad: 183,922 stretches of street ----------
    const hyd = group(HYD), reach = { value: 0 }; let hydReady = false, born = 0;
    const loadHyd = async () => {
      const b = await get('hyd-streets.json'), d = new DataView(b), n = d.getUint32(0, true), lamps = grow(330000), rooms = grow(120000), segs = []; let o = 4;
      const gap = [34, 34, 36, 40, 46, 74], size = [62, 62, 58, 50, 46, 38], glow = [250, 245, 225, 190, 165, 150];
      for (let i = 0; i < n; i++) {
        const ty = d.getUint8(o), k = d.getUint8(o + 1), a = d.getUint16(o + 2, true), z = d.getUint16(o + 4, true); o += 6; let total = 0; const p = []; for (let j = 0; j < k; j++, o += 4) { p.push([d.getInt16(o, true) * .6, d.getInt16(o + 2, true) * .6]); if (j) total += Math.hypot(p[j][0] - p[j - 1][0], p[j][1] - p[j - 1][1]); }
        let run = 0, next = rand() * gap[ty], tint = ty < 3 ? (rand() < .72 ? .62 + rand() * .30 : .25 + rand() * .25) : rand() < .36 ? .56 + rand() * .42 : rand() * .5;
        for (let j = 1; j < k; j++) {
          const [x0, z0] = p[j - 1], [x1, z1] = p[j], l = Math.hypot(x1 - x0, z1 - z0) || 1e-3, dx = (x1 - x0) / l, dz = (z1 - z0) / l, when = mix(a, z, (run + l / 2) / total);
          while (next < run + l) { const t = next - run, side = ty < 3 ? 9 * (rand() < .5 ? 1 : -1) : 0; lamps.push(x0 + dx * t - dz * side, 8, z0 + dz * t + dx * side, size[ty] * (.8 + rand() * .4), glow[ty] * (.55 + rand() * .6), clamp(tint + (rand() - .5) * .1, 0, 1), mix(a, z, next / total)); next += gap[ty] * (.8 + rand() * .4); }
          if (ty === 5 && rand() < .55) { const t = rand() * l, s = (12 + rand() * 26) * (rand() < .5 ? 1 : -1); rooms.push(x0 + dx * t - dz * s, 6 + rand() * 9, z0 + dz * t + dx * s, 30 + rand() * 24, 40 + rand() * 130, .35 + rand() * .65, when); }
          if (ty < 4 && l > 40) segs.push([x0, z0, x1, z1, ty, when, l]);
          run += l;
        }
        if (i % 30000 === 29999) await breathe();
      }
      const wave = `attribute float when; uniform float reach; float lit(){ float x = reach - when; return smoothstep(0., 260., x) * (1. + 2.6 * exp(-max(x, 0.) / 900.)); }`;
      for (const [set, f] of [[lamps, 1], [rooms, .8]]) { const [P, L, W] = set.done(); points(hyd, P, L, { when: new T.BufferAttribute(W, 1) }, wave + `void main(){ vec4 v = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * v; float d = -v.z, k = size(look.x * 25.5 * .55, d); c = bulb(look.z) * k * look.y * ${f.toFixed(1)} * 6.5 * lit() * (1. - .86 * smoothstep(50., 230., height)) * gain * (.93 + .07 * sin(time * 5. + look.w * 300.)); }`, { reach }); }
      // the glow that lamps throw on the road, and the traffic
      const plane = new T.PlaneGeometry(38000, 38000); plane.rotateX(-Math.PI / 2);
      put(hyd, new T.Mesh(plane, mat(`varying vec2 q; varying vec2 xz; void main(){ q = uv; xz = position.xz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`, `uniform sampler2D glow; uniform float gain, reach, height; varying vec2 q, xz; void main(){ float g = texture2D(glow, q).r; float x = reach * .74 - length(xz - vec2(6262., 498.)); vec3 warm = mix(vec3(1., .43, .13), vec3(1., .66, .38), smoothstep(.3, .9, g)); gl_FragColor = vec4(warm * (g * g * .070 + g * .0075) * (1. + 5. * smoothstep(14., 70., height)) * (1. - .93 * smoothstep(55., 260., height)) * smoothstep(0., 1500., x) * gain * (1. - smoothstep(17000., 19000., max(abs(xz.x), abs(xz.y)))), 1.); }`, { glow: { value: pic('hyd-glow.jpg') }, reach }, add)), 2);
      traffic(hyd, segs, 26000, { reach }, 1.35); await breathe();
      hydReady = true; dirty = true;
    };

    // cars as pairs of lights that keep to their side of each stretch of road
    function traffic(g, segs, n, uniforms, scale) {
      const sum = []; let t = 0; for (const s of segs) sum.push(t += s[6] * [2.6, 2.2, 1.6, 1, .6][s[4]]); const P = new Float32Array(n * 3), Q = new Float32Array(n * 4), L = new Uint8Array(n * 4), W = new Float32Array(n);
      for (let i = 0; i < n; i++) { const r = rand() * t; let a = 0, b = sum.length - 1; while (a < b) { const m = a + b >> 1; sum[m] < r ? a = m + 1 : b = m; } const s = segs[a], w = rand() < .5, off = (s[4] < 2 ? 4 + 3.5 * (rand() * 3 | 0) : 2.4 + 3.2 * (rand() * 2 | 0)), dx = (s[2] - s[0]) / s[6], dz = (s[3] - s[1]) / s[6], y = s[7] || 0; const A = w ? [s[0], s[1]] : [s[2], s[3]], sg = w ? 1 : -1; P.set([A[0] - dz * off * sg, y + 1.4, A[1] + dx * off * sg], i * 3); Q.set([dx * s[6] * sg, (s[8] || 0) * sg, dz * s[6] * sg, (s[4] < 2 ? 21 : 11) * (.75 + rand() * .5) / s[6]], i * 4); L.set([40, 150 + rand() * 105, 0, rand() * 255], i * 4); W[i] = s[5]; }
      points(g, P, L, { go: new T.BufferAttribute(Q, 4), when: new T.BufferAttribute(W, 1) }, `attribute vec4 go; attribute float when; uniform float reach; void main(){ float f = fract(look.w * 7.31 + position.x * .013 + time * go.w); vec3 p = position + go.xyz * f; vec4 v = modelViewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * v; float d = -v.z, k = size(${(4.4 * scale).toFixed(2)}, d); vec3 dir = mat3(modelViewMatrix) * go.xyz; float toward = dot(normalize(dir), normalize(-v.xyz));
          c = mix(vec3(1., .09, .035) * .85, vec3(1., .90, .74) * 1.5, smoothstep(-.15, .25, toward)) * k * look.y * 2.6 * gain * smoothstep(0., .06, f) * smoothstep(1., .94, f) * smoothstep(0., 300., reach - when); }`, { reach: { value: 1e9 }, ...uniforms }, 6);
    }

    // ---------- San Francisco: 72,000 real buildings ----------
    const sf = group(SF), eventsOn = { value: 0 }, pool = { value: 1 }, eventGap = { value: 60 }; let sfReady = false, graph = null;
    const KX = 111320 * Math.cos(37.785 * RAD), KZ = 110540, at = (la, lo) => [(lo + 122.415) * KX, (37.785 - la) * KZ];
    // the hills, from their summits: place, height, and how broad they are
    const HILLS = [[37.7521, -122.4476, 265, 640], [37.7583, -122.4575, 250, 560], [37.7383, -122.4545, 265, 600], [37.7430, -122.4370, 140, 520], [37.7682, -122.4415, 140, 340], [37.7650, -122.4387, 125, 260], [37.7925, -122.4370, 98, 680], [37.8010, -122.4190, 82, 430], [37.7930, -122.4150, 92, 430], [37.8025, -122.4058, 76, 230], [37.7585, -122.4000, 82, 500], [37.7430, -122.4150, 118, 390], [37.7890, -122.4600, 88, 850], [37.7785, -122.4520, 80, 420], [37.7560, -122.4300, 78, 380], [37.8100, -122.3660, 88, 250], [37.7765, -122.4345, 60, 380]].map(([a, b, h, s]) => [...at(a, b), h, s]);
    const land = (x, z) => { let s = 0; for (const [a, b, h, r] of HILLS) { const e = h * Math.exp(-((x - a) ** 2 + (z - b) ** 2) / (r * r)); s += e * e * e; } return 3 + Math.cbrt(s); };
    const AIR = `uniform vec3 eye; uniform float dawn, gain, pool; vec3 air(vec3 col, vec3 p){ float d = length(p - eye); float k = 1. - exp(-d / mix(15000., 9000., dawn) * mix(1.1, .5, clamp(p.y / 260., 0., 1.))); return mix(col, mix(vec3(.020, .0145, .0135), vec3(.120, .078, .078), dawn), k * .85); }
      vec3 sky(vec3 n){ return mix(vec3(.0065, .0070, .0100), vec3(.050, .055, .085), dawn) * (.6 + .4 * n.y); }`;
    const loadSF = async () => {
      const eye = { eye: sf.eye, pool }, [bB, bR, bG, bO] = await Promise.all(['sf-buildings.json', 'sf-roads.json', 'sf-graph.json', 'sf-outer.json'].map(get)); await breathe();
      const ground = pic('sf-ground.jpg', { flipY: false });
      { // ground and water
        const n = 150, g = new T.PlaneGeometry(16384, 16384, n, n); g.rotateX(-Math.PI / 2); const p = g.attributes.position; for (let i = 0; i < p.count; i++) p.setY(i, land(p.getX(i), p.getZ(i)) - 3.4);
        put(sf, new T.Mesh(g, mat(`varying vec3 p; void main(){ p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`, AIR + `
          uniform sampler2D ground; uniform float time, height; varying vec3 p; void main(){ vec2 q = (p.xz + 8192.) / 16384.; vec3 g = texture2D(ground, q).bgr; float in_ = step(max(abs(p.x), abs(p.z)), 8188.); vec3 v = normalize(p - eye); float d = length(p - eye);
            vec3 warm = mix(vec3(1., .46, .16), vec3(1., .70, .42), smoothstep(.35, .95, g.r)); vec3 c = mix(vec3(.0052, .0046, .0044), vec3(.0024, .0034, .0024), g.g) * (1. + dawn * 5.) + warm * mix(.06, 1., pool) * (g.r * g.r * .20 + g.r * .030) * (1. + 4. * smoothstep(14., 70., height)) * (1. - .9 * smoothstep(55., 260., height)) * (1. - .55 * g.g) * gain;
            if (g.b > .01) { float near = 1. - textureLod(ground, q, 5.).r, mid = 1. - textureLod(ground, q, 6.4).r, spill = textureLod(ground, q, 5.6).b;
              float th = atan(p.x - eye.x, p.z - eye.z), rip = noise(p.xz * .045 + time * .35) * .6 + noise(p.xz * .13 - time * .5) * .4, fr = .03 + .97 * pow(clamp(1. - abs(v.y), 0., 1.), 5.);
              float st = smoothstep(.42, .95, noise(vec2(th * 260., d * .0016)) * .75 + noise(vec2(th * 900., d * .004 + time * .15)) * .45) * (.35 + 1.1 * rip); float glint = smoothstep(.70, .95, noise(p.xz * vec2(.21, .21) + time * .8)) * rip;
              vec3 s = mix(vec3(.0016, .0024, .0040), vec3(.030, .032, .048), dawn) * (.55 + .45 * rip) + mix(vec3(.010, .009, .010), vec3(.30, .16, .11), dawn) * fr * (.5 + .5 * rip);
              s += mix(vec3(1., .56, .26), vec3(1., .80, .58), h11(floor(th * 130.))) * (pow(near, 1.3) * 2.0 + mid * .30) * (.12 + spill) * (st * 1.6 + glint * .6) * gain * (1. - .6 * dawn); c = mix(c, s, g.b); }
            float high = smoothstep(14., 120., height); gl_FragColor = vec4(mix(mix(air(c, p), c, high), lowland(d / 1000., dawn) * (1. - high) + vec3(.0022, .0026, .0036) * high, max(smoothstep(6400., 8100., max(abs(p.x), abs(p.z))), 1. - in_)), 1.); }`, { ...eye, ground: { value: ground }, pool })), 0);
      }
      const roads = []; { const d = new DataView(bR), n = d.getUint32(0, true); let o = 4; for (let i = 0; i < n; i++) { const ty = d.getUint8(o), ln = d.getUint8(o + 1), fl = d.getUint8(o + 2), k = d.getUint8(o + 3), p = []; o += 4; for (let j = 0; j < k; j++) p.push([d.getInt16(o + j * 4, true) / 4, 0, d.getInt16(o + j * 4 + 2, true) / 4]); o += 4 * k; for (let j = 0; j < k; j++) { const y = d.getUint8(o + j); p[j][1] = land(p[j][0], p[j][2]) + y; p[j][3] = y; } o += k + k % 2; roads.push({ ty, ln, fl, p }); } }
      { // buildings: one instance per wall, one mesh for all the roofs
        const d = new DataView(bB), n = d.getUint32(0, true), nw = d.getUint32(4, true), S = new Int16Array(nw * 4), I = new Int16Array(nw * 4), F = new Uint8Array(nw * 4), RP = new Float32Array(nw * 3), RL = new Uint8Array(nw * 4), RI = []; let o = 8, w = 0; const beacons = grow(900), ledge = grow(9000), reachM = small ? 3300 : 9999;
        for (let i = 0; i < n; i++) {
          const c = d.getUint8(o), ty = d.getUint8(o + 1), h = d.getUint16(o + 2, true) / 10, mh = d.getUint16(o + 4, true) / 10, t = d.getUint8(o + 6), seed = d.getUint8(o + 7); o += 8; let cx = 0, cz = 0; const at0 = o; for (let j = 0; j < c; j++) { cx += d.getInt16(at0 + j * 4, true); cz += d.getInt16(at0 + j * 4 + 2, true); } cx /= 4 * c; cz /= 4 * c; const tri = at0 + 4 * c; o = tri + 3 * t; o += o % 2 ? 1 : 0;
          if (Math.hypot(cx - 700, cz + 200) > reachM) continue;
          const e = land(cx, cz), lo = Math.round((mh > 0 ? e + mh : e - 9) * 10), hi = Math.round((e + h) * 10), w0 = w;
          for (let j = 0; j < c; j++, w++) { const a = at0 + j * 4, b = at0 + (j + 1) % c * 4; S[w * 4] = d.getInt16(a, true); S[w * 4 + 1] = d.getInt16(a + 2, true); S[w * 4 + 2] = d.getInt16(b, true); S[w * 4 + 3] = d.getInt16(b + 2, true); I[w * 4] = lo; I[w * 4 + 1] = hi; I[w * 4 + 2] = Math.round(e * 10); I[w * 4 + 3] = Math.min(32000, Math.round(h * 10)); F[w * 4] = seed; F[w * 4 + 1] = ty; F[w * 4 + 2] = j * 37 % 256; RP[w * 3] = S[w * 4] / 4; RP[w * 3 + 1] = hi / 10; RP[w * 3 + 2] = S[w * 4 + 1] / 4; RL[w * 4] = seed; RL[w * 4 + 1] = Math.min(255, h); RL[w * 4 + 2] = ty; }
          for (let j = 0; j < 3 * t; j++) RI.push(w0 + d.getUint8(tri + j));
          if (h > 105 && mh < h * .8 && (seed & 3) === 0) beacons.push(cx, e + h + 2, cz, 80, 230, 0);
          if (i % 12000 === 11999) await breathe();
        }
        const q = new T.InstancedBufferGeometry(); q.setAttribute('position', new T.BufferAttribute(new Float32Array([0, 0, 0, 1, 0, 0, 0, 1, 0, 1, 1, 0]), 3)); q.setIndex([0, 1, 2, 1, 3, 2]); q.setAttribute('seg', new T.InstancedBufferAttribute(S.subarray(0, w * 4), 4)); q.setAttribute('tall', new T.InstancedBufferAttribute(I.subarray(0, w * 4), 4)); q.setAttribute('kind', new T.InstancedBufferAttribute(F.subarray(0, w * 4), 4)); q.instanceCount = w;
        put(sf, new T.Mesh(q, mat(`attribute vec4 seg, tall, kind; uniform vec3 eye; varying vec3 p; flat varying vec3 n; flat varying vec4 k; varying vec2 w;
          void main(){ vec2 a = seg.xy * .25, b = seg.zw * .25, s = b - a; float l = length(s); s /= max(l, .01); n = vec3(s.y, 0., -s.x); vec2 g = mix(a, b, position.x); float y = mix(tall.x, tall.y, position.y) * .1; p = vec3(g.x, y, g.y); w = vec2(position.x * l + kind.z * 3.7, y - tall.z * .1); k = vec4(kind.x / 255., tall.w * .1, kind.y, l);
            gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); if (dot(n, eye - p) < 0.) gl_Position = vec4(2., 2., 2., 1.); }`, AIR + `
          varying vec3 p; flat varying vec3 n; flat varying vec4 k; varying vec2 w;
          void main(){ float s = k.x, h = k.y; vec3 v = normalize(p - eye); float tower = smoothstep(26., 60., h), home = step(k.z, 1.5) * (1. - tower), glass = step(.36, h11(s * 71.)) * tower;
            vec3 stone = mix(vec3(.150, .128, .108), vec3(.085, .088, .096), h11(s * 37.)); stone = mix(stone, vec3(.150, .085, .066), step(.80, h11(s * 53.)) * (1. - tower)); vec3 alb = mix(stone, vec3(.018, .022, .029), glass);
            float base = max(w.y, 0.); vec3 col = alb * (sky(n) * 3.4 + vec3(1., .62, .36) * (.95 * exp(-base / 8.) + .20 * exp(-base / 60.)) * gain + dawn * vec3(.55, .26, .13) * max(dot(n, vec3(.80, 0., -.60)), 0.));
            float fr = .05 + .95 * pow(clamp(1. - abs(dot(v, n)), 0., 1.), 4.); col += sky(vec3(0., 1., 0.)) * fr * mix(.3, 1.6, glass) + dawn * vec3(.32, .16, .10) * glass * fr;
            vec2 cell = mix(vec2(3.1, 3.3), mix(vec2(1.7, 3.9), vec2(3.0, 3.7), h11(s * 11.)), tower), q0 = vec2(w.x, w.y - .7) / cell + vec2(s * 50., 0.), f0 = fwidth(q0) + 1e-4; vec2 lx = log2(f0 * 2.1); float dl = floor(lx.x - lx.y + .5), lod = (lx.x - dl + lx.y) * .5, l0 = floor(lod), sd = s * 400. + floor(k.w * 1.7), inside = step(w.y, h - .9) * step(1.2, w.y);
            vec2 hf = mix(vec2(.19, .24), mix(vec2(.36, .31), vec2(.47, .35), glass), tower); float share = mix(mix(.12, .30, h11(s * 5.)), mix(.035, .30, pow(h11(s * 5.3), 1.8)), tower); vec3 lit = vec3(0.);
            for (int z = 0; z < 2; z++) { vec2 mm = max(exp2(l0 + float(z) + vec2(dl, 0.)), 1.); float m = mm.y, big = clamp(log2(mm.x * mm.y) * .5, 0., 4.), part = z == 0 ? 1. - fract(lod) : fract(lod); vec2 q = q0 / mm, id = floor(q), f = fract(q), fw = f0 / mm, half_ = mix(hf, vec2(.38), min(big, 1.)), e = smoothstep(half_ + fw, half_ - fw * .3, abs(f - .5));
              float r = h21(id + sd + m + mm.x * 3.), fl = step(.86, h21(vec2(id.y * m, s * 90.))) * tower, on = max(step(1. - share, r), fl * step(.25, r)), br = .22 + 1.3 * pow(h21(id * 1.7 + s + m), 1.6); br *= br * 1.15; vec3 tint = mix(vec3(1., .60, .27), vec3(1., .83, .61), h21(id + 9.)); tint = mix(tint, vec3(.80, .90, 1.), step(mix(.95, .70, tower), h21(vec2(floor(id.x * m / 7.), id.y) + 21.)) * .7);
              lit += part * tint * min(br, 1.8) * on * e.x * e.y * mix(1., .70, min(big * .5, 1.)); }
            col += lit * inside * mix(1., .72, dawn) * mix(1.15, .95, tower) * gain * mix(.05, 1., pool); col += vec3(1., .80, .56) * step(.42, h21(vec2(floor(w.x / 5.), s))) * smoothstep(4.2, 3.4, w.y) * smoothstep(.3, 1.1, w.y) * step(1.5, k.z) * .55 * gain;
            gl_FragColor = vec4(air(col, p), 1.); }`, eye, { side: T.DoubleSide })), 1);
        await breathe();
        const r = new T.BufferGeometry(); r.setAttribute('position', new T.BufferAttribute(RP.subarray(0, w * 3), 3)); r.setAttribute('kind', new T.BufferAttribute(RL.subarray(0, w * 4), 4)); r.setIndex(new T.BufferAttribute(new Uint32Array(RI), 1));
        put(sf, new T.Mesh(r, mat(`attribute vec4 kind; varying vec3 p; flat varying vec3 k; void main(){ p = position; k = kind.xyz; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`, AIR + `varying vec3 p; flat varying vec3 k; void main(){ float s = k.x / 255., h = k.y; float m = .7 + .5 * noise(p.xz * .16 + s * 90.) * (.6 + .4 * noise(p.xz * .9)); vec3 c = mix(vec3(.085, .080, .076), vec3(.130, .118, .104), h11(s * 23.)) * m * (sky(vec3(0., 1., 0.)) * 2.4 + vec3(1., .62, .34) * .022 * exp(-h / 26.) * gain); 
          vec2 u = floor(p.xz / 6.), g = abs(fract(p.xz / 6.) - .5); float w = fwidth(p.x) + fwidth(p.z); c += step(.972, h21(u + s * 60.)) * step(max(g.x, g.y), .13) * (1. - smoothstep(1.5, 4., w)) * vec3(1., .82, .6) * .5 * gain; gl_FragColor = vec4(air(c, p), 1.); }`, eye, { side: T.DoubleSide })), 1);
        { const [P, L] = beacons.done(); points(sf, P, L, {}, `void main(){ vec4 v = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * v; float k = size(7., -v.z); c = vec3(1., .10, .05) * k * 2.6 * (.35 + .65 * pow(.5 + .5 * sin(time * 2.2 + look.w * 6.3), 6.)); }`, {}, 7); }
      }
      await breathe();
      { // street lights, the lights of the rest of the bay, and traffic
        const gap = [38, 32, 30, 31, 33, 38, 52, 44, 38, 34], size = [60, 58, 56, 52, 50, 46, 40, 40, 52, 48], glow = [215, 225, 230, 205, 190, 165, 110, 130, 190, 185], S = grow(90000), segs = [], deck = [];
        for (const { ty, fl, p } of roads) {
          let run = 0, next = rand() * gap[ty], side = 1; const tint = rand() < .74 ? .58 + rand() * .22 : .1 + rand() * .3, off = ty < 2 ? 9 : ty < 5 ? 7.5 : 4.5;
          for (let j = 1; j < p.length; j++) { const a = p[j - 1], b = p[j], l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1e-3, dx = (b[0] - a[0]) / l, dz = (b[2] - a[2]) / l; while (next < run + l) { const t = (next - run) / l; S.push(mix(a[0], b[0], t) - dz * off * side, mix(a[1], b[1], t) + 8.5, mix(a[2], b[2], t) + dx * off * side, size[ty] * (.85 + rand() * .3), glow[ty] * (.7 + rand() * .5), clamp(tint + (rand() - .5) * .08, 0, 1)); side = -side; next += gap[ty]; } run += l;
            if (ty < 5 && !(fl & 4)) { const o = [a[0], a[2], b[0], b[2], ty, 0, l, a[1], b[1] - a[1]]; if (l > 26) segs.push(o); } if (a[3] > 9 || b[3] > 9) deck.push([a, b]); }
        }
        const O = new Int16Array(bO); for (let i = 0; i < O.length; i += 2) S.n < 90000 && 0; const far = grow(O.length / 2); for (let i = 0; i < O.length; i += 2) far.push(O[i], land(O[i], O[i + 1]) + 6, O[i + 1], 62, 120 + rand() * 120, rand() < .6 ? .5 + rand() * .3 : rand() * .4);
        for (const [set, m] of [[S, 1], [far, 1.15]]) { const [P, L] = set.done(); points(sf, P, L, {}, `uniform float eventsOn, eventGap, pool; void main(){ vec4 v = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * v; float d = -v.z, since = fract(time / eventGap + look.w * 13.7 + fract(position.x * .137 + position.z * .071)) * eventGap, f = eventsOn * exp(-since / .24);
            float k = size(look.x * 25.5 * ${(.52 * m).toFixed(2)}, d); gl_PointSize = max(gl_PointSize, f * 13. * px / 1200.); c = bulb(look.z) * k * look.y * 5.2 * gain * exp(-d / 30000.) * (pool > .999 ? 1. : smoothstep(0., .03, pool - fract(look.w * 5.13 + position.x * .391 + position.z * .173))) * mix(1., .38, eventsOn) + vec3(.70, .88, 1.) * f * 5.; }`, { eventsOn, eventGap, pool }); }
        eventGap.value = S.n / (1e8 / 86400);              // so that exactly 1,157 lamps flash each second
        traffic(sf, segs, 17000, {}, 1);
        // the bridge: roadway, two suspension spans back to back, and their lights
        const V = [], X = []; for (const [a, b] of deck) { const l = Math.hypot(b[0] - a[0], b[2] - a[2]) || 1, nx = -(b[2] - a[2]) / l * 9, nz = (b[0] - a[0]) / l * 9, i = V.length / 3; V.push(a[0] + nx, a[1], a[2] + nz, a[0] - nx, a[1], a[2] - nz, b[0] + nx, b[1], b[2] + nz, b[0] - nx, b[1], b[2] - nz); X.push(i, i + 1, i + 2, i + 1, i + 3, i + 2); }
        const steel = mat(`varying vec3 p; void main(){ p = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`, AIR + `varying vec3 p; void main(){ gl_FragColor = vec4(air(vec3(.030, .024, .021) + dawn * vec3(.04, .035, .04) + vec3(.10, .06, .03) * exp(-abs(p.y - 62.) / 14.) * gain, p), 1.); }`, eye, { side: T.DoubleSide });
        const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(new Float32Array(V), 3)); g.setIndex(X); put(sf, new T.Mesh(g, steel), 1);
        const E = [4196, -2546], A = [2170, -168], L = Math.hypot(E[0] - A[0], E[1] - A[1]), ux = (E[0] - A[0]) / L, uz = (E[1] - A[1]) / L, s0 = L - 2824 - 20, spot = s => [A[0] + ux * (s0 + s), A[1] + uz * (s0 + s)], cable = grow(6000), T4 = [354, 1058, 1766, 2470], TOP = 158, box = (x, y, z, w, h, e, turn) => { const b = new T.BoxGeometry(w, h, e); b.rotateY(turn); b.translate(x, y + h / 2, z); put(sf, new T.Mesh(b, steel), 1); }, turn = -Math.atan2(uz, ux);
        for (const s of T4) { for (const side of [-11, 11]) { const [x, z] = spot(s); box(x - uz * side, 0, z + ux * side, 7, TOP, 5, turn); } const [x, z] = spot(s); for (const y of [92, 122, 152]) box(x, y, z, 5, 4, 24, turn); cable.push(x, TOP + 4, z, 120, 240, 0); }
        { const [x, z] = spot(1412); box(x, 0, z, 34, 66, 28, turn); }
        const sag = s => { const k = [[0, 354, 0], [354, 1058, 1], [1058, 1412, 2], [1412, 1766, 0], [1766, 2470, 1], [2470, 2824, 2]].find(k => s <= k[1]) || [2470, 2824, 2], u = (s - k[0]) / (k[1] - k[0]); return k[2] === 1 ? 70 + (TOP - 70) * (2 * u - 1) ** 2 : k[2] ? 64 + (TOP - 64) * (1 - u) ** 1.7 : 64 + (TOP - 64) * u ** 1.7; };
        for (let s = 0; s <= 2824; s += 9) for (const side of [-11, 11]) { const [x, z] = spot(s); cable.push(x - uz * side, sag(s), z + ux * side, 34, 170, .9); if (side < 0 && s % 36 === 0) for (let y = 66; y < sag(s) - 4; y += 7) cable.push(x - uz * side, y, z + ux * side, 26, 110, .95); }
        { const [P, L2] = cable.done(); points(sf, P, L2, {}, `void main(){ vec4 v = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * v; float d = -v.z, k = size(look.x * .1 * 25.5 * .5, d); float r = .55 + .45 * sin(position.x * .03 + position.y * .05 - time * .9); c = (look.z < .01 ? vec3(1., .10, .05) * 2. : vec3(.92, .95, 1.) * r) * k * look.y * 1.25 * gain; }`, {}, 6); }
      }
      await breathe();
      { const d = new DataView(bG), n = d.getUint32(0, true), m = d.getUint32(4, true), X = new Float32Array(n), Y = new Float32Array(n), Z = new Float32Array(n); for (let i = 0; i < n; i++) { X[i] = d.getInt16(8 + i * 4, true) / 4; Z[i] = d.getInt16(10 + i * 4, true) / 4; Y[i] = land(X[i], Z[i]) + 2.5; } const o = 8 + n * 4, e = []; for (let i = 0; i < m; i++) e.push([d.getUint16(o + i * 4, true), d.getUint16(o + i * 4 + 2, true), d.getUint8(o + m * 4 + i * 2), d.getUint8(o + m * 4 + i * 2 + 1)]); graph = { n, X, Y, Z, e }; }
      rides = dispatcher(graph); sfReady = true; dirty = true;
    };

    // ---------- the dispatcher ----------
    // riders ask, the search runs outward along real streets until it meets free cars, the quickest is claimed, and a claimed car cannot be offered again
    let rides = null; const board = document.querySelector('#rides');
    function dispatcher({ n, X, Y, Z, e }) {
      const SPEED = [25, 15, 12.5, 11, 9.5, 7.5, 5, 5, 13, 9.5], WARP = 14, FLEET = 84, out = Array.from({ length: n }, () => []), back = Array.from({ length: n }, () => []);
      for (const [a, b, ty, one] of e) { const l = Math.hypot(X[a] - X[b], Z[a] - Z[b]), t = l / SPEED[ty]; if (one !== 3) { out[a].push([b, t, l]); back[b].push([a, t, l]); } if (one !== 1) { out[b].push([a, t, l]); back[a].push([b, t, l]); } }
      const cost = new Float32Array(n), via = new Int32Array(n), mark = new Int32Array(n), shut = new Int32Array(n); let tick = 0;
      // Dijkstra from one node; visit() is told each node in order of travel time and can stop the search
      const search = (from, links, visit) => {
        tick++; const H = [[0, from]]; cost[from] = 0; via[from] = -1; mark[from] = tick;
        const push = v => { let i = H.push(v) - 1; while (i) { const p = i - 1 >> 1; if (H[p][0] <= H[i][0]) break; [H[p], H[i]] = [H[i], H[p]]; i = p; } }, pop = () => { const r = H[0], l = H.pop(); if (H.length) { H[0] = l; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= H.length) break; if (c + 1 < H.length && H[c + 1][0] < H[c][0]) c++; if (H[i][0] <= H[c][0]) break; [H[i], H[c]] = [H[c], H[i]]; i = c; } } return r; };
        while (H.length) { const [t, u] = pop(); if (shut[u] === tick) continue; shut[u] = tick; if (visit(u, t)) return true; for (const [v, w] of links[u]) if (mark[v] !== tick || t + w < cost[v]) { cost[v] = t + w; via[v] = u; mark[v] = tick; push([t + w, v]); } }
        return false;
      };
      const r = rng(5), core = []; for (let i = 0; i < n; i++) if (Math.hypot(X[i] - 700, Z[i] + 250) < 2500) core.push(i); const pick = () => core[r() * core.length | 0];
      const cars = Array.from({ length: FLEET }, () => { const a = pick(); return { a, b: a, f: 1, l: 1, sp: 8, path: [], job: null, x: X[a], y: Y[a], z: Z[a], old: -1 }; }), open = []; let wait = 0, matched = 0, seconds = 0, twice = 0, shown = 0;
      const next = c => { const p = c.path.shift(); let to = p; if (to === undefined) { const L = out[c.b], k = L.filter(v => v[0] !== c.a); if (!L.length) return; to = (k.length ? k : L)[r() * (k.length || L.length) | 0][0]; } const L = out[c.b].find(v => v[0] === to); if (!L) { c.path = []; return; } c.a = c.b; c.b = to; c.f = 0; c.l = Math.max(L[2], .5); c.sp = L[2] / Math.max(L[1], .05); };
      const ask = () => {
        const at = pick(), free = new Map(); for (const c of cars) if (!c.job) (free.get(c.b) || free.set(c.b, []).get(c.b)).push(c); const near = [];
        search(at, back, (u, t) => { for (const c of free.get(u) || []) near.push([t + c.l * (1 - c.f) / c.sp, c, u]); return near.length >= 3 || t > 900; });
        if (!near.length) return; near.sort((a, b) => a[0] - b[0]); const [eta, car, from] = near[0], path = []; for (let u = via[from]; u !== -1; u = via[u]) path.push(u);
        if (car.job) twice++; const ride = { at, car, eta, age: 0, stage: 0 }; car.job = ride; car.path = path; open.push(ride); matched++; seconds += eta;
      };
      const drop = ride => { const c = ride.car, far = pick(); if (!search(c.b, out, u => u === far)) { c.job = null; return; } const p = []; for (let u = far; u !== c.b && u !== -1; u = via[u]) p.push(u); c.path = p.reverse(); };
      const MAX = 5200, seg = new Float32Array(MAX * 6), fade = new Float32Array(MAX), CP = new Float32Array(FLEET * 3), CL = new Uint8Array(FLEET * 4), RP = new Float32Array(64 * 3), RL = new Uint8Array(64 * 4);
      const show = { value: 0 }, lines = new T.InstancedBufferGeometry(); lines.setAttribute('position', new T.BufferAttribute(new Float32Array([0, -1, 0, 1, -1, 0, 0, 1, 0, 1, 1, 0]), 3)); lines.setIndex([0, 1, 2, 1, 3, 2]); const inter = new T.InstancedInterleavedBuffer(seg, 6), fa = new T.InstancedBufferAttribute(fade, 1); lines.setAttribute('a', new T.InterleavedBufferAttribute(inter, 3, 0)); lines.setAttribute('b', new T.InterleavedBufferAttribute(inter, 3, 3)); lines.setAttribute('fade', fa);
      put(sf, new T.Mesh(lines, mat(`attribute vec3 a, b; attribute float fade; uniform vec2 screen; varying float e, k; void main(){ vec4 A = projectionMatrix * modelViewMatrix * vec4(a, 1.), B = projectionMatrix * modelViewMatrix * vec4(b, 1.); vec2 d = normalize((B.xy / B.w - A.xy / A.w) * screen + 1e-6); vec4 P = mix(A, B, position.x); P.xy += vec2(-d.y, d.x) * position.y * 3.4 / screen * 2. * P.w; if (A.w < 1. || B.w < 1.) P = vec4(2., 2., 2., 1.); e = position.y; k = fade; gl_Position = P; }`, `uniform float show; varying float e, k; void main(){ float x = abs(e); gl_FragColor = vec4(vec3(.30, .80, 1.) * (smoothstep(.55, .15, x) * 1.35 + (1. - x) * .22) * k * show, 1.); }`, { show, screen: { value: new T.Vector2(1, 1) } }, { ...add, depthTest: false, side: T.DoubleSide })), 8);
      const car = points(sf, CP, CL, {}, `uniform float show; void main(){ vec4 v = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * v; float d = -v.z, s = max(13. * px / d, 4.6 * px / 900.); gl_PointSize = min(s, 22.); c = mix(vec3(.62, .84, 1.) * .9, vec3(.45, .90, 1.) * 3.2, look.y) * show; }`, { show }, 9); car.material.depthTest = false;
      const ringG = new T.BufferGeometry(); ringG.setAttribute('position', new T.BufferAttribute(RP, 3)); ringG.setAttribute('look', new T.BufferAttribute(RL, 4, true)); const ring = put(sf, new T.Points(ringG, mat(`uniform float px; attribute vec4 look; varying float g, k; void main(){ vec4 v = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * v; gl_PointSize = 34. * px / 900.; g = look.x; k = look.y; }`, `uniform float show, time; varying float g, k; void main(){ float r = length(gl_PointCoord - .5) * 2., w = fract(time * .8 + g * 7.); float c = smoothstep(.30, .16, r) * 1.6 + smoothstep(.07, .0, abs(r - .2 - w * .75)) * (1. - w) * 1.2; gl_FragColor = vec4(vec3(1., .97, .92) * c * k * show, 1.); }`, { show }, { ...add, depthTest: false })), 10);
      return {
        lines, show, get screen() { return lines; }, stats: () => ({ matched, mean: matched ? seconds / matched : 0, twice }),
        step(dt, on) {
          show.value += ((on ? 1 : 0) - show.value) * Math.min(1, dt * 3); if (show.value < .003 && !on) return; const t = dt * WARP; wait -= dt; if (wait < 0 && open.length < 80) { ask(); wait = .34; }
          for (const c of cars) { let left = t; for (let g = 0; g < 40 && left > 0; g++) { if (c.f >= 1) { if (c.job && !c.path.length && c.b === (c.job.stage ? c.job.to : c.job.at)) break; next(c); if (c.f >= 1) break; } const need = (1 - c.f) * c.l / c.sp; if (need > left) { c.f += left * c.sp / c.l; left = 0; } else { c.f = 1; left -= need; } } c.x = mix(X[c.a], X[c.b], c.f); c.y = mix(Y[c.a], Y[c.b], c.f); c.z = mix(Z[c.a], Z[c.b], c.f); }
          for (let i = open.length; i--;) { const q = open[i]; q.age += dt; if (q.stage === 0 && !q.car.path.length && q.car.f >= 1) { q.stage = 1; q.hold = .5; drop(q); q.to = q.car.path.length ? q.car.path[q.car.path.length - 1] : q.car.b; } else if (q.stage === 1 && (!q.car.path.length && q.car.f >= 1 || !q.car.job)) { q.car.job = null; open.splice(i, 1); } else if (q.age > 90) { q.car.job = null; q.car.path = []; open.splice(i, 1); } }
          let s = 0, k = 0; for (const q of open) if (q.stage === 0) { const c = q.car, f = Math.min(1, q.age * 2.5); let x = c.x, y = c.y, z = c.z; for (const u of [c.b, ...c.path]) { if (s >= MAX) break; seg[s * 6] = x; seg[s * 6 + 1] = y; seg[s * 6 + 2] = z; seg[s * 6 + 3] = x = X[u]; seg[s * 6 + 4] = y = Y[u]; seg[s * 6 + 5] = z = Z[u]; fade[s++] = f; } if (k < 64) { RP.set([X[q.at], Y[q.at] + 6, Z[q.at]], k * 3); RL.set([q.at * 37 % 256, 255 * f, 0, 0], k * 4); k++; } }
          lines.instanceCount = s; inter.needsUpdate = fa.needsUpdate = true; ringG.setDrawRange(0, k); ringG.attributes.position.needsUpdate = ringG.attributes.look.needsUpdate = true;
          cars.forEach((c, i) => { CP[i * 3] = c.x; CP[i * 3 + 1] = c.y + 2; CP[i * 3 + 2] = c.z; CL[i * 4 + 1] = c.job ? 255 : 0; }); car.geometry.attributes.position.needsUpdate = car.geometry.attributes.look.needsUpdate = true;
          shown -= dt; if (board && shown < 0) { shown = .25; const [a, b, c] = board.querySelectorAll('b'), m = seconds / Math.max(1, matched); a.textContent = matched; b.textContent = Math.floor(m / 60) + ' min ' + String(Math.round(m % 60)).padStart(2, '0') + ' s'; c.textContent = twice; }
        }
      };
    }

    // ---------- the flight ----------
    // two keys for each section: where the camera looks, from how far, facing which way, and how steeply down
    const K = (la, lo, far, face, tilt, more = {}) => ({ la, lo, far, face, tilt, tall: 0, gain: 1, dawn: 0, off: .17, rise: 0, sun: [0, -1, 0], ...more });
    const keys = [
      K(17.4080, 78.4900, 13200, -38, 25, { gain: 1.6, off: .15, rise: -.05 }), K(17.4100, 78.4900, 11200, -44, 27, { gain: 1.55, off: .16, rise: -.03 }),
      K(17.4190, 78.5040, 7800, -66, 30, { gain: 1.3 }), K(17.4210, 78.4980, 6600, -84, 31, { gain: 1.3 }),
      K(21, 79, 4600000, -18, 58, { gain: 1.5, sun: [.35, .25, -.9] }), K(44, 18, 4300000, -52, 50, { gain: 1.5, sun: [.5, .55, -.65] }),
      K(31.4, -97.4, 1500000, -8, 46, { gain: 1.45, sun: [.2, .55, -.8] }), K(31.0, -96.9, 1150000, 8, 48, { gain: 1.45, sun: [.2, .55, -.8] }),
      K(37.7885, -122.4010, 2700, 46, 17.5, { tall: 90 }), K(37.7890, -122.4000, 2300, 62, 16.5, { tall: 90 }),
      K(37.7950, -122.3830, 2700, 64, 15, { tall: 70 }), K(37.7965, -122.3810, 2300, 80, 13.5, { tall: 75 }),
      K(37.7790, -122.4180, 7200, 24, 57, { gain: 1.15 }), K(37.7800, -122.4170, 6400, 34, 60, { gain: 1.15 }),
      K(37.7770, -122.4230, 8600, 8, 50, { gain: 1.25 }), K(37.7780, -122.4220, 8000, -6, 47, { gain: 1.3 }),
      K(37.7935, -122.3990, 3300, 214, 17, { tall: 60 }), K(37.7930, -122.4000, 2900, 236, 16, { tall: 70 }),
      K(37.7915, -122.3950, 3900, 60, 9.5, { tall: 120, dawn: 1, gain: .80, off: .12, rise: .03 }), K(37.7920, -122.3940, 3500, 66, 9, { tall: 125, dawn: 1, gain: .76, off: .12, rise: .03 })
    ];
    let W = 0, H = 0, goal = 0, now = 0, sway = [0, 0], swayTo = [0, 0], spin = 0;
    const basis = (F, right, u, backw, C) => { const o = [F.o[0] - C[0], F.o[1] - C[1], F.o[2] - C[2]]; return [right, u, backw].map(r => [dot(r, F.e), dot(r, F.u), dot(r, F.s), dot(r, o)]); };
    function pose(s) {
      const i = clamp(Math.floor(s), 0, keys.length - 2), t = clamp(s - i, 0, 1), hop = i % 2, u = hop ? ease(t) : t, a = keys[i], b = keys[i + 1], phone = W < 900;
      const A = up(a.la, a.lo), B = up(b.la, b.lo), g = Math.acos(clamp(dot(A, B), -1, 1)), G = g < 1e-7 ? A : unit(A.map((v, k) => v * Math.sin((1 - u) * g) / Math.sin(g) + B[k] * Math.sin(u * g) / Math.sin(g)));
      const la = Math.asin(G[1]) / RAD, lo = Math.atan2(-G[2], G[0]) / RAD, L = Math.log(b.far / a.far), big = Math.abs(L) > 4;
      // long climbs leave the ground first and turn later; long descents do the reverse
      const move = big ? (L > 0 ? ease(clamp((t - .30) / .70, 0, 1)) : ease(clamp(t / .5, 0, 1))) : u, rise = big ? (L > 0 ? 1 - (1 - t) ** 2.0 : t ** 1.7) : u;
      const T0 = big ? up(...(() => { const m = g < 1e-7 ? A : unit(A.map((v, k) => v * Math.sin((1 - move) * g) / Math.sin(g) + B[k] * Math.sin(move * g) / Math.sin(g))); return [Math.asin(m[1]) / RAD, Math.atan2(-m[2], m[0]) / RAD]; })()) : G;
      const la1 = Math.asin(T0[1]) / RAD, lo1 = Math.atan2(-T0[2], T0[0]) / RAD, F = frame(la1, lo1); let far = a.far * Math.exp(L * rise); const hopUp = hop && !big ? 1 + .5 * Math.sin(Math.PI * t) : 1; far *= hopUp * (phone ? 1.42 : 1) * (1 + .012 * Math.sin(U.time.value * .11));
      let turn = b.face - a.face; turn -= 360 * Math.round(turn / 360); const slow = far > 60000 ? .15 : 1, face = (a.face + turn * u + spin * slow + sway[0] * 2.2 * slow) * RAD, tilt = clamp(mix(a.tilt, b.tilt, u) + sway[1] * 1.2 * slow + (big ? 24 * Math.sin(Math.PI * clamp(rise, 0, 1)) * (far < 9e5 ? 1 : Math.max(0, 1 - (far - 9e5) / 2e6)) : 0), 5, 88) * RAD;
      const look = F.n.map((v, k) => v * Math.cos(face) + F.e[k] * Math.sin(face)), right = F.e.map((v, k) => v * Math.cos(face) - F.n[k] * Math.sin(face)), fw = look.map((v, k) => v * Math.cos(tilt) - F.u[k] * Math.sin(tilt)), upv = cross(right, fw), tall = mix(a.tall, b.tall, u), C = F.o.map((v, k) => v + F.u[k] * tall - fw[k] * far), bk = fw.map(v => -v), alt = Math.max(30, Math.hypot(...C) - RE);
      cam.near = clamp(alt * .04, 3, 20000); cam.far = far < 2e5 ? 90000 : 2e7; const off = phone ? 0 : mix(a.off, b.off, u), ry = phone ? (i < 1 ? .13 : .20) : mix(a.rise, b.rise, u); cam.setViewOffset(W, H, -off * W, ry * H, W, H); cam.updateProjectionMatrix();
      U.unproj.value.copy(cam.projectionMatrixInverse); U.zenith.value.set(...[right, upv, bk].map(r => dot(r, unit(C)))); U.height.value = alt / 1000; U.camPos.value.set(...C); U.turn.value.set(...right, ...upv, ...bk); U.gain.value = mix(a.gain, b.gain, u); U.dawn.value = mix(a.dawn, b.dawn, u); U.sun.value.set(...unit(a.sun.map((v, k) => mix(v, b.sun[k], u) + 1e-6)));
      if (U.dawn.value > 0) { const e = .06, f = SF, az = 74 * RAD; U.sun.value.set(...f.u.map((v, k) => v * e + f.e[k] * Math.sin(az) + f.n[k] * Math.cos(az))).normalize(); }
      for (const g of [hyd, sf]) { const f = g.frame, d = Math.hypot(f.o[0] - C[0], f.o[1] - C[1], f.o[2] - C[2]); g.visible = d < 700000; if (!g.visible) continue; const m = basis(f, right, upv, bk, C); g.matrix.set(...m[0], ...m[1], ...m[2], 0, 0, 0, 1); g.matrixWorldNeedsUpdate = true; const r = [C[0] - f.o[0], C[1] - f.o[1], C[2] - f.o[2]]; g.eye.value.set(dot(r, f.e), dot(r, f.u), dot(r, f.s)); }
      eventsOn.value = ramp(11.55, 12, s) * (1 - ramp(13, 13.45, s)); pool.value = s < 13.2 || s > 15.3 ? 1 : s < 14.12 ? 1 - .975 * ramp(13.2, 13.75, s) : .025 + .975 * ramp(14.12, 14.78, s); marks(s, C, right, upv, bk);
    }

    // ---------- names on the map ----------
    const names = [
      ['Osmania University', 17.4135, 78.5290, 0, 0, 3.3], ['Hussain Sagar', 17.4239, 78.4738, 0, 0, 3.3], ['Charminar', 17.3616, 78.4747, 0, 0, 3.3], ['HITEC City', 17.4474, 78.3762, 0, .6, 3.3],
      ['Hyderabad', 17.385, 78.487, 0, 3.75, 4.7], ['Delhi', 28.61, 77.21, 0, 3.75, 4.7], ['Mumbai', 19.07, 72.87, 0, 3.75, 4.7], ['Dubai', 25.2, 55.27, 0, 4.1, 5], ['Istanbul', 41.01, 28.97, 0, 4.4, 5.3], ['London', 51.51, -.13, 0, 4.6, 5.4], ['Paris', 48.86, 2.35, 0, 4.6, 5.4],
      ['College Station', 30.628, -96.334, 0, 5.7, 7.35, 1], ['Dallas', 32.78, -96.8, 0, 5.7, 7.35], ['Houston', 29.76, -95.37, 0, 5.7, 7.35], ['Austin', 30.27, -97.74, 0, 5.7, 7.35], ['San Antonio', 29.42, -98.49, 0, 5.7, 7.35],
      ['Bay Bridge', 37.7985, -122.3777, 165, 7.7, 11.3], ['Salesforce Tower', 37.7898, -122.3969, 330, 7.7, 9.3], ['Oakland', 37.8044, -122.2712, 0, 7.7, 11.3], ['Treasure Island', 37.8235, -122.3705, 0, 9.7, 11.3], ['Twin Peaks', 37.7521, -122.4476, 280, 15.8, 17.3]
    ].map(([t, la, lo, h, a, b, key]) => { const el = document.createElement('span'); el.className = key ? 'mark key' : 'mark'; el.textContent = t; stage.append(el); const u = up(la, lo); return { el, p: u.map(v => v * (RE + h)), u, a, b }; });
    const marks = (s, C, right, u, bk) => { const f = 1 / Math.tan(cam.fov * RAD / 2), v = cam.view; for (const m of names) { let on = s >= m.a && s <= m.b && (hydReady || s > 3.5); if (on) { const d = [m.p[0] - C[0], m.p[1] - C[1], m.p[2] - C[2]], x = dot(d, right), y = dot(d, u), z = -dot(d, bk), X = (x / z * f / cam.aspect * .5 + .5) * W - v.offsetX, Y = (.5 - y / z * f * .5) * H - v.offsetY; on = z > 0 && dot(m.u, d) < 0 && X > (W < 900 ? 12 : W * .44) && X < W - 110 && Y > 84 && Y < H * (W < 900 ? .5 : .94); if (on) m.el.style.transform = `translate(${X.toFixed(1)}px,${Y.toFixed(1)}px)`; } m.el.style.opacity = on ? 1 : 0; } };

    // ---------- picture: bloom, tone, grain ----------
    const half = { type: T.HalfFloatType, minFilter: T.LinearFilter, magFilter: T.LinearFilter, depthBuffer: false };
    const main = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples: 4 }), levels = [0, 1, 2, 3, 4].map(() => [new T.WebGLRenderTarget(4, 4, half), new T.WebGLRenderTarget(4, 4, half)]);
    const quad = new T.Mesh(new T.PlaneGeometry(2, 2)), flatScene = new T.Scene(), flatCam = new T.Camera(); quad.frustumCulled = false; flatScene.add(quad);
    const pass = (frag, uniforms) => new T.ShaderMaterial({ uniforms, depthTest: false, depthWrite: false, vertexShader: `varying vec2 q; void main(){ q = uv; gl_Position = vec4(position.xy, 0., 1.); }`, fragmentShader: `precision highp float; varying vec2 q; ${frag}` });
    const down = pass(`uniform sampler2D src; uniform vec2 px; uniform float cut; void main(){ vec3 c = vec3(0.); for(int x=-1;x<=1;x+=2) for(int y=-1;y<=1;y+=2){ vec3 s = texture2D(src, q + vec2(x,y) * px * .75).rgb; c += s.r + s.g + s.b < 1e5 ? min(s, vec3(10.)) : vec3(0.); } c *= .25; float l = max(c.r, max(c.g, c.b)); c *= mix(1., smoothstep(.35, 1.4, l), cut); gl_FragColor = vec4(c, 1.); }`, { src: { value: null }, px: { value: new T.Vector2() }, cut: { value: 0 } });
    const blur = pass(`uniform sampler2D src; uniform vec2 px; void main(){ vec3 c = texture2D(src, q).rgb * .227; c += (texture2D(src, q + px * 1.385).rgb + texture2D(src, q - px * 1.385).rgb) * .316; c += (texture2D(src, q + px * 3.231).rgb + texture2D(src, q - px * 3.231).rgb) * .0703; gl_FragColor = vec4(c, 1.); }`, { src: { value: null }, px: { value: new T.Vector2() } });
    const grade = pass(`uniform sampler2D src, b0, b1, b2, b3, b4; uniform float time; uniform vec2 size; vec3 aces(vec3 x){ return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14), 0., 1.); }
      void main(){ vec3 c = texture2D(src, q).rgb; if (!(c.r + c.g + c.b < 1e5)) c = texture2D(b0, q).rgb; vec3 b = texture2D(b0, q).rgb * .24 + texture2D(b1, q).rgb * .20 + texture2D(b2, q).rgb * .17 + texture2D(b3, q).rgb * .15 + texture2D(b4, q).rgb * .13;
        c += b * .85; vec2 v = q - .5; c *= 1. - dot(v, v) * .55; c = aces(c * 1.12); c = pow(c, vec3(1. / 2.2)); float g = fract(sin(dot(floor(q * size) + mod(time, 9.) * 61., vec2(12.9898, 78.233))) * 43758.5453); c += (g - .5) * .020; gl_FragColor = vec4(c, 1.); }`, { src: { value: null }, b0: { value: null }, b1: { value: null }, b2: { value: null }, b3: { value: null }, b4: { value: null }, time: U.time, size: { value: new T.Vector2() } });
    const run = (m, to) => { quad.material = m; gl.setRenderTarget(to); gl.render(flatScene, flatCam); };
    let quality = 1;
    // Sharpness. If frames are slow, try a much smaller picture for a moment. Keep a smaller one only if that really was faster:
    // browsers saving power hold every page to 30 frames a second, and then a smaller picture gains nothing.
    let avg = 0, seen = 0, was = 0, kept = 1, fails = 0, rest = 0;
    function tune(gap) {
      if (gap >= 300 || fails > 1) return false; if (rest > 0) { rest--; return false; }
      if (++seen <= 15) { avg = gap; return false; } avg += (gap - avg) * .08;
      if (was) { if (seen < 45) return false; const helped = avg < was * .85; quality = helped ? kept * .82 : kept; if (!helped) { fails++; rest = 1200; } was = 0; seen = 0; return true; }
      if (seen < 75 || avg <= 26 || quality <= .5) return false;
      was = avg; kept = quality; quality *= .55; seen = 0; return true;
    }
    function fit() {
      const b = stage.getBoundingClientRect(); W = b.width; H = b.height; if (!W || !H) return; const r = Math.min(devicePixelRatio || 1, small ? 2 : 1.75) * quality; gl.setPixelRatio(r); gl.setSize(W, H, false); const w = Math.max(2, W * r | 0), h = Math.max(2, H * r | 0);
      main.setSize(w, h); levels.forEach((l, i) => l.forEach(t => t.setSize(Math.max(2, w >> i + 1), Math.max(2, h >> i + 1)))); grade.uniforms.size.value.set(w, h); cam.aspect = W / H; cam.fov = W / H > 1.2 ? 36 : W / H > .8 ? 44 : 52; U.px.value = h / (2 * Math.tan(cam.fov * RAD / 2)); screen.set(w, h); dirty = true;
    }
    const screen = new T.Vector2(1, 1), shots = [...document.querySelectorAll('[data-shot]')];
    function read() { let s = 0; for (let i = 0; i < shots.length; i++) { const r = shots[i].getBoundingClientRect(), pin = Math.max(1, r.height - innerHeight), next = shots[i + 1]; if (r.top <= 0) s = 2 * i + clamp(-r.top / pin, 0, 1); const gone = innerHeight - r.bottom; if (gone > 0 && next) s = 2 * i + 1 + clamp(gone / Math.max(1, next.getBoundingClientRect().top - r.bottom + innerHeight), 0, 1); } return s; }
    function render() {
      if (rides) { const l = sf.children.find(m => m.material.uniforms.screen); if (l) l.material.uniforms.screen.value.copy(screen); }
      gl.setRenderTarget(main); gl.clear(); gl.render(scene, cam);
      levels.forEach((l, i) => { const s = i ? levels[i - 1][0] : main; down.uniforms.src.value = s.texture; down.uniforms.px.value.set(1 / s.width, 1 / s.height); down.uniforms.cut.value = i ? 0 : 1; run(down, l[0]); blur.uniforms.src.value = l[0].texture; blur.uniforms.px.value.set(1 / l[0].width, 0); run(blur, l[1]); blur.uniforms.src.value = l[1].texture; blur.uniforms.px.value.set(0, 1 / l[0].height); run(blur, l[0]); });
      grade.uniforms.src.value = main.texture; levels.forEach((l, i) => grade.uniforms['b' + i].value = l[0].texture); run(grade, null);
    }
    const opened = performance.now(), tally = document.querySelector('#events');
    function step(dt) {
      U.time.value += dt; if (hydReady) born += dt; goal = read(); now += (goal - now) * (1 - Math.exp(-dt * 3.4)); if (Math.abs(goal - now) < .0005) now = goal; spin = Math.sin(U.time.value * .05) * 5;
      sway[0] += (swayTo[0] - sway[0]) * Math.min(1, dt * 2); sway[1] += (swayTo[1] - sway[1]) * Math.min(1, dt * 2); reach.value = 46000 * (1 - Math.pow(1 - clamp(born / 6.5, 0, 1), 1.8)); pose(now); if (rides) rides.step(dt, now > 7.75 && now < 9.6 || now > 15.7 && now < 17.4);
      if (tally && now > 11 && now < 14) tally.textContent = Math.floor((performance.now() - opened) / 1000 * 1e8 / 86400).toLocaleString('en-US');
    }
    let last = 0, raf = 0; const cover = document.querySelector('#work'), hidden = () => { const r = cover.getBoundingClientRect(); return r.top <= 0 && r.bottom >= innerHeight; };
    function frameLoop(t) { raf = 0; const dt = Math.min(.05, (t - last) / 1000 || .016), gap = t - last; last = t; const shown = !hidden(); if (shown && tune(gap)) fit(); step(dt); if (shown) render(); if (hydReady) stage.classList.add('live'); wake(); }
    const wake = () => { if (!raf && !document.hidden && !calm.matches) raf = requestAnimationFrame(frameLoop); };
    const still = () => { born = 99; step(1); now = goal; U.time.value = 6; step(0); if (rides && now > 7.7) for (let i = 0; i < 120; i++) rides.step(.05, true); render(); if (hydReady) stage.classList.add('live'); };
    addEventListener('pointermove', e => { if (e.pointerType === 'mouse') swayTo = [e.clientX / innerWidth * 2 - 1, e.clientY / innerHeight * 2 - 1]; }, { passive: true });
    const watch = new ResizeObserver(() => { fit(); if (calm.matches) still(); }); watch.observe(stage); addEventListener('scroll', () => { if (calm.matches) still(); }, { passive: true });
    document.addEventListener('visibilitychange', () => { last = performance.now(); wake(); }); calm.addEventListener('change', wake); canvas.addEventListener('webglcontextlost', () => document.documentElement.classList.add('still'));
    const loaded = (async () => { await loadHyd(); if (calm.matches) still(); await loadEarth(); if (calm.matches) still(); await loadSF(); if (calm.matches) still(); stage.dataset.ready = 1; })();
    loaded.catch(e => { console.error(e); if (!hydReady) document.documentElement.classList.add('still'); });
    fit(); now = goal = read(); if (calm.matches) still(); else wake();
  }
}
