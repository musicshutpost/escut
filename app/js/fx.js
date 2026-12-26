// One WebGL shader for looks, adjustments, chroma key and effects, so preview and export match exactly.

const KEYS = ['exposure', 'contrast', 'saturation', 'warmth', 'tint', 'fade', 'sharpen', 'blur', 'vignette', 'grain',
  'glitch', 'split', 'scan', 'shake', 'pulse', 'mosaic', 'mirror', 'ripple'];

const VERT = 'attribute vec2 p;varying vec2 v;void main(){v=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}';
const FRAG = `precision highp float;
varying vec2 v;uniform sampler2D tex;uniform vec2 res;uniform float time;
uniform vec3 keyColor;uniform vec3 keySet;
${KEYS.map(k => `uniform float ${k};`).join('')}
float hash(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec2 chroma(vec3 c){return vec2(-.1687*c.r-.3313*c.g+.5*c.b,.5*c.r-.4187*c.g-.0813*c.b);}
vec4 px(vec2 u){return texture2D(tex,clamp(u,.001,.999));}
vec4 soft(vec2 u){
  if(blur<=0.)return px(u);
  vec4 s=vec4(0.);float n=0.;float r=blur*.045*min(res.x,res.y);
  for(int i=0;i<40;i++){float f=float(i);float d=sqrt((f+.5)/40.);float a=f*2.39996;
    vec4 c=px(u+vec2(cos(a),sin(a))*d*r/res);float w=1.-.5*d;s+=vec4(c.rgb*c.a,c.a)*w;n+=w;}
  return vec4(s.rgb/max(s.a,.0001),s.a/n);
}
void main(){
  vec2 u=v;float tick=floor(time*12.);
  if(mirror>0.)u.x=.5-abs(u.x-.5);
  if(shake>0.){u=(u-.5)*(1.-.06*shake)+.5;u+=(vec2(hash(vec2(tick,1.)),hash(vec2(tick,7.)))-.5)*.05*shake;}
  if(pulse>0.)u=(u-.5)*(1.-.1*pulse*pow(1.-fract(time*2.),3.))+.5;
  if(ripple>0.)u+=vec2(sin(u.y*24.+time*5.),cos(u.x*20.+time*4.))*.008*ripple;
  if(mosaic>0.){vec2 g=res/max(2.,mosaic*.035*max(res.x,res.y));u=(floor(u*g)+.5)/g;}
  float sp=split*.008;
  if(glitch>0.){float on=step(.45,hash(vec2(tick,3.)));float row=floor(u.y*18.);
    float h=hash(vec2(row,tick));u.x+=on*step(.7,h)*(hash(vec2(row,tick+9.))-.5)*.18*glitch;sp+=on*.012*glitch;}
  vec4 c=soft(u);
  if(sp>0.){c.r=soft(u+vec2(sp,0.)).r;c.b=soft(u-vec2(sp,0.)).b;}
  if(sharpen>0.){vec2 e=1./res;c.rgb+=(c.rgb*4.-px(u+vec2(e.x,0.)).rgb-px(u-vec2(e.x,0.)).rgb-px(u+vec2(0.,e.y)).rgb-px(u-vec2(0.,e.y)).rgb)*sharpen;}
  if(keySet.x>0.){float d=distance(chroma(c.rgb),chroma(keyColor));float a=smoothstep(keySet.y,keySet.y+keySet.z+.001,d);
    float g=dot(c.rgb,vec3(.299,.587,.114));c.rgb=mix(vec3(g),c.rgb,smoothstep(keySet.y,keySet.y+keySet.z+.12,d));c.a*=a;}
  c.rgb*=pow(2.,exposure*1.5);
  c.rgb+=vec3(warmth*.12,tint*-.08,warmth*-.12)+vec3(tint*.05,0.,tint*.05);
  c.rgb=(c.rgb-.5)*(1.+contrast*(contrast>0.?1.1:.8))+.5;
  c.rgb=mix(vec3(dot(c.rgb,vec3(.299,.587,.114))),c.rgb,1.+saturation);
  c.rgb=mix(c.rgb,c.rgb*.78+.14,fade);
  if(scan>0.)c.rgb*=1.-scan*.22*(.5+.5*sin(v.y*600.))-scan*.12*step(.97,fract(v.y+time*.17));
  if(vignette>0.)c.rgb*=1.-vignette*smoothstep(.32,.95,length((v-.5)*vec2(1.15,1.15)))*1.1;
  if(grain>0.)c.rgb+=(hash(floor(v*res/max(1.,min(res.x,res.y)/720.))+fract(time)*517.)-.5)*.2*grain;
  gl_FragColor=vec4(clamp(c.rgb,0.,1.),c.a);
}`;

let gl, canvas, loc, limit = 4096;
let onMissing = () => {};
/** Called once when the graphics driver offers no WebGL, so looks and effects cannot be shown. */
export const whenUnavailable = fn => { onMissing = fn; };

function init() {
  canvas = document.createElement('canvas');
  gl = canvas.getContext('webgl', { premultipliedAlpha: false, preserveDrawingBuffer: true, antialias: false });
  if (!gl) { onMissing(); onMissing = () => {}; return false; }
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]]) {
    const s = gl.createShader(type);
    gl.shaderSource(s, source);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(program, s);
  }
  gl.linkProgram(program);
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.bindAttribLocation(program, 0, 'p');
  gl.vertexAttribPointer(gl.getAttribLocation(program, 'p'), 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  for (const [k, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, value);
  loc = Object.fromEntries([...KEYS, 'res', 'time', 'keyColor', 'keySet'].map(k => [k, gl.getUniformLocation(program, k)]));
  limit = Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE));
  canvas.addEventListener('webglcontextlost', () => { gl = null; });
  return true;
}

/** Combine parameter sets: sum them, scaled by their amounts. */
export function mix(...sets) {
  const out = {};
  for (const [fx, amount] of sets) for (const k in fx) if (fx[k]) out[k] = (out[k] || 0) + fx[k] * amount;
  return out;
}

export const hasFx = (fx, key) => Boolean(key?.on) || Object.values(fx).some(v => Math.abs(v) > 0.001);

const rgb = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255);

/** Run the shader over a source. The returned canvas is reused by the next call. */
export function applyFx(source, w, h, fx, key, time) {
  if (!gl && !init()) return source;
  const k = Math.min(1, limit / Math.max(w, h));
  const cw = Math.max(1, Math.round(w * k)), ch = Math.max(1, Math.round(h * k));
  if (canvas.width !== cw || canvas.height !== ch) { canvas.width = cw; canvas.height = ch; }
  gl.viewport(0, 0, cw, ch);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  for (const name of KEYS) gl.uniform1f(loc[name], fx[name] || 0);
  gl.uniform2f(loc.res, cw, ch);
  gl.uniform1f(loc.time, time % 1000);
  gl.uniform3fv(loc.keyColor, rgb(key?.color || '#00ff00'));
  gl.uniform3f(loc.keySet, key?.on ? 1 : 0, (key?.tolerance ?? 0.3) * 0.5, (key?.softness ?? 0.2) * 0.4);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  return canvas;
}
