/*
 * Animated dither background (raw WebGL, no dependencies).
 * Ported from Scout's DitherBackground: domain-warped Perlin noise, pixelated,
 * then an 8x8 Bayer dither turns its density into on/off dots. Only the dots are
 * drawn; the canvas is transparent elsewhere so the CSS background shows through.
 */
(function () {
  var canvas = document.getElementById("dither");
  if (!canvas) return;
  var gl = canvas.getContext("webgl", { antialias: false, alpha: true, premultipliedAlpha: false });
  if (!gl) return; // the plain dark background stays

  var VERT = "attribute vec2 position;void main(){gl_Position=vec4(position,0.0,1.0);}";
  var FRAG = [
    "precision highp float;",
    "uniform vec2 uResolution;uniform float uTime;uniform vec3 uColor;uniform float uOpacity;",
    "uniform float uDensity;uniform float uCutoff;uniform float uPixelSize;",
    "vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}",
    "vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}",
    "vec2 fade(vec2 t){return t*t*t*(t*(t*6.0-15.0)+10.0);}",
    "float cnoise(vec2 P){",
    " vec4 Pi=floor(P.xyxy)+vec4(0.0,0.0,1.0,1.0);vec4 Pf=fract(P.xyxy)-vec4(0.0,0.0,1.0,1.0);",
    " Pi=mod289(Pi);vec4 ix=Pi.xzxz;vec4 iy=Pi.yyww;vec4 fx=Pf.xzxz;vec4 fy=Pf.yyww;",
    " vec4 i=permute(permute(ix)+iy);vec4 gx=fract(i*(1.0/41.0))*2.0-1.0;vec4 gy=abs(gx)-0.5;",
    " vec4 tx=floor(gx+0.5);gx=gx-tx;",
    " vec2 g00=vec2(gx.x,gy.x);vec2 g10=vec2(gx.y,gy.y);vec2 g01=vec2(gx.z,gy.z);vec2 g11=vec2(gx.w,gy.w);",
    " vec4 norm=1.79284291400159-0.85373472095314*vec4(dot(g00,g00),dot(g01,g01),dot(g10,g10),dot(g11,g11));",
    " g00*=norm.x;g01*=norm.y;g10*=norm.z;g11*=norm.w;",
    " float n00=dot(g00,vec2(fx.x,fy.x));float n10=dot(g10,vec2(fx.y,fy.y));",
    " float n01=dot(g01,vec2(fx.z,fy.z));float n11=dot(g11,vec2(fx.w,fy.w));",
    " vec2 f=fade(Pf.xy);vec2 nx=mix(vec2(n00,n01),vec2(n10,n11),f.x);return 2.3*mix(nx.x,nx.y,f.y);}",
    "float fbm(vec2 p){float v=0.0;float a=1.0;for(int i=0;i<4;i++){v+=a*abs(cnoise(p));p*=3.0;a*=0.3;}return v;}",
    "float pattern(vec2 p){vec2 p2=p-uTime*0.05;return fbm(p+fbm(p2));}",
    "float bayer2(vec2 a){a=floor(a);return fract(a.x/2.0+a.y*a.y*0.75);}",
    "float bayer4(vec2 a){return bayer2(0.5*a)*0.25+bayer2(a);}",
    "float bayer8(vec2 a){return bayer4(0.5*a)*0.25+bayer2(a);}",
    "void main(){",
    " vec2 cell=floor(gl_FragCoord.xy/uPixelSize);vec2 center=(cell+0.5)*uPixelSize;",
    " vec2 uv=center/uResolution-0.5;uv.x*=uResolution.x/uResolution.y;",
    " float v=clamp(pattern(uv)*uDensity-uCutoff,0.0,1.0);",
    " float on=step(bayer8(cell)+0.02,v);",
    " gl_FragColor=vec4(uColor,on*uOpacity);}"
  ].join("\n");

  function compile(type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src);
    gl.compileShader(s);
    return gl.getShaderParameter(s, gl.COMPILE_STATUS) ? s : null;
  }
  var vs = compile(gl.VERTEX_SHADER, VERT);
  var fs = compile(gl.FRAGMENT_SHADER, FRAG);
  if (!vs || !fs) return;
  var prog = gl.createProgram();
  gl.attachShader(prog, vs);
  gl.attachShader(prog, fs);
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
  gl.useProgram(prog);

  // One oversized triangle covers the viewport.
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  var loc = gl.getAttribLocation(prog, "position");
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

  function u(n) { return gl.getUniformLocation(prog, n); }
  var uRes = u("uResolution");
  var uTime = u("uTime");
  gl.uniform3f(u("uColor"), 0.86, 0.87, 0.9); // soft silver dots
  gl.uniform1f(u("uOpacity"), 0.62);
  gl.uniform1f(u("uDensity"), 1.3);
  gl.uniform1f(u("uCutoff"), 0.5);
  gl.uniform1f(u("uPixelSize"), 2);

  // Render at CSS-pixel resolution (not device pixels): cheaper, and pixelSize stays in CSS px.
  function resize() {
    var w = Math.max(1, Math.round(canvas.clientWidth));
    var h = Math.max(1, Math.round(canvas.clientHeight));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
    }
    gl.uniform2f(uRes, w, h);
  }

  var reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var start = performance.now();
  var raf = 0;
  var visible = true;

  function draw() {
    resize();
    gl.uniform1f(uTime, reduce ? 12 : (performance.now() - start) / 1000);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  function loop() {
    draw();
    if (!reduce && visible) raf = requestAnimationFrame(loop);
  }

  draw();
  canvas.setAttribute("data-ready", "");
  if (!reduce) raf = requestAnimationFrame(loop);

  // Stop animating once the hero scrolls out of view.
  new IntersectionObserver(function (entries) {
    var was = visible;
    visible = entries[0].isIntersecting;
    if (visible && !was && !reduce) raf = requestAnimationFrame(loop);
    if (!visible) cancelAnimationFrame(raf);
  }).observe(canvas);

  if (reduce) new ResizeObserver(draw).observe(canvas);
})();
