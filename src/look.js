import * as T from 'three'

// Lighting state shared by every material in Merrow. A change of hour writes
// these once. Nothing has to be recompiled.
export const light = {
  uTime: {value: 0}, uNight: {value: 0}, uWet: {value: 0},
  uSunDir: {value: new T.Vector3(0, 1, 0)}, uSunTint: {value: new T.Color(1, 1, 1)},
  uHaze: {value: new T.Color(1, 1, 1)}, uHazeSun: {value: new T.Color(1, 1, 1)}, uHazeAmount: {value: .0016},
  uFarMap: {value: null}, uFarMatrix: {value: new T.Matrix4()}, uFarOn: {value: 0}, uCentre: {value: new T.Vector3()}
}

export const NOISE = /* glsl */`
float hash1(float n){return fract(sin(n*17.13)*4391.71);}
float hash2(vec2 p){vec3 q=fract(vec3(p.xyx)*.1031);q+=dot(q,q.yzx+33.33);return fract((q.x+q.y)*q.z);}
vec2 hash22(vec2 p){vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));q+=dot(q,q.yzx+33.33);return fract((q.xx+q.yz)*q.zy);}
float noise2(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
  return mix(mix(hash2(i),hash2(i+vec2(1,0)),f.x),mix(hash2(i+vec2(0,1)),hash2(i+1.),f.x),f.y);}
float fbm2(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*noise2(p);p=mat2(1.6,1.2,-1.2,1.6)*p+7.1;a*=.5;}return s;}
`

const headFragment = /* glsl */`
varying vec3 vWorld;
uniform float uTime,uNight,uWet,uHazeAmount,uFarOn;
uniform vec3 uSunDir,uSunTint,uHaze,uHazeSun,uCentre;
uniform highp sampler2D uFarMap;uniform mat4 uFarMatrix;
${NOISE}
// The near shadow map follows the player. Past its edge, one still map of the
// whole town takes over, so towers a kilometre away keep a lit and a dark side.
float farShade(vec3 w){
  if(uFarOn<.5)return 1.;
  float d=distance(w.xz,uCentre.xz);
  float k=smoothstep(62.,84.,d);
  if(k<=0.)return 1.;
  vec3 c=(uFarMatrix*vec4(w,1.)).xyz;
  if(c.x<0.||c.x>1.||c.y<0.||c.y>1.||c.z>1.)return 1.;
  vec2 px=1./vec2(textureSize(uFarMap,0));
  float s=0.;
  for(int i=0;i<4;i++){
    vec2 o=vec2(float(i%2)-.5,float(i/2)-.5)*1.3;
    s+=step(c.z-.0011,textureLod(uFarMap,c.xy+o*px,0.).r); // explicit level: gradients in a loop compile slowly on Windows
  }
  return mix(1.,s*.25,k);
}
vec3 haze(vec3 c,vec3 w){
  vec3 ray=w-cameraPosition;float d=length(ray);ray/=d;
  // Optical depth through air that thins with height.
  float h0=max(0.,cameraPosition.y),h1=max(0.,w.y);
  float thin=exp(-min(h0,h1)*.0075)*.62+exp(-max(h0,h1)*.0075)*.38;
  float amount=1.-exp(-d*uHazeAmount*thin);
  float toward=max(0.,dot(ray,uSunDir));
  vec3 tint=mix(uHaze,uHazeSun,pow(toward,5.)*.85);
  return mix(c,tint,amount);
}`

const headVertex = `varying vec3 vWorld;\n`

// MeshStandardMaterial with town-wide shade, canyon occlusion and haze.
// `edit` receives hooks for the pieces of the stock shader worth changing.
export function surface(params = {}, edit = {}) {
  const Kind = edit.physical ? T.MeshPhysicalMaterial : T.MeshStandardMaterial
  const m = new Kind({roughness: .82, metalness: 0, ...params})
  m.fog = false
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, light, edit.uniforms)
    s.vertexShader = headVertex + (edit.vertexHead || '') + '\n' + s.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + (edit.vertex || ''))
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n' + (edit.vertexNormal || ''))
      .replace('#include <project_vertex>', `#include <project_vertex>
        vec4 worldAt=vec4(transformed,1.);
        #ifdef USE_INSTANCING
          worldAt=instanceMatrix*worldAt;
        #endif
        vWorld=(modelMatrix*worldAt).xyz;
        ${edit.vertexEnd || ''}`)
    s.fragmentShader = headFragment + '\n' + (edit.head || '') + '\n' + s.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + (edit.color || ''))
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + (edit.rough || ''))
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n' + (edit.metal || ''))
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + (edit.normal || ''))
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + (edit.emissive || ''))
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        float farLit=farShade(vWorld);
        reflectedLight.directDiffuse*=farLit;reflectedLight.directSpecular*=farLit;
        // Streets see less sky than rooftops do.
        float open=${edit.open || 'mix(.56,1.,smoothstep(-2.,46.,vWorld.y))'};
        reflectedLight.indirectDiffuse*=open;reflectedLight.indirectSpecular*=mix(.45,1.,open);
        ${edit.lit || ''}`)
      .replace('#include <opaque_fragment>', `${edit.last || ''}
        #include <opaque_fragment>
        gl_FragColor.rgb=haze(gl_FragColor.rgb,vWorld);`)
    if (edit.fine) { // slivers seen edge-on would otherwise read a position far outside themselves
      for (const k of ['vertexShader', 'fragmentShader']) s[k] = s[k].replace('varying vec3 vWorld;', 'centroid varying vec3 vWorld;')
    }
  }
  // Materials with the same source share a program; different edits must not.
  const id = JSON.stringify([edit.name || '', edit.color || '', edit.vertex || '', edit.last || '', edit.emissive || '', edit.normal || '', edit.rough || '', edit.lit || '', edit.vertexEnd || '', edit.vertexNormal || '', !!edit.fine])
  m.customProgramCacheKey = () => id
  return m
}

// Additive sprites and ribbons skip lighting but still sit in the haze.
export const HAZE_ONLY = headFragment
