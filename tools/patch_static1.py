"""STATIC2: animated neural residual, temporal crossfade, persistent live texture."""
from pathlib import Path
import sys
root=Path(sys.argv[1])
def patch(path,old,new):
    p=root/path;s=p.read_text()
    assert s.count(old)==1,(path,old[:100],s.count(old))
    p.write_text(s.replace(old,new,1))
# Use upstream GPU operations unchanged. The extra shader adds the neural residual to the
# latest camera frame; it never reads the result back into CPU memory.
p=root/'src/gpu/shaders.ts'
p.write_text(p.read_text()+r'''
export function prismaStaticShader():string {
 return PREAMBLE + `
uniform sampler2DArray uDream,uReference,uLive,uOldDream,uOldReference;
uniform vec2 uOutSizeInv;
uniform float uMix,uGain,uSaturation,uTime,uSpeed,uExpansion,uFlow,uIntensity,uDepth,uTransition;
layout(location=0) out vec4 oColor;
void main(){
 vec2 uv=gl_FragCoord.xy*uOutSizeInv;
 uv.y=1.0-uv.y;
 vec3 live=texture(uLive,vec3(uv,0.)).rgb;
 // Animate only the neural residual: never zoom or distort the original camera frame.
 vec2 p=uv-.5;
 float t=uTime*uSpeed;
 vec3 base=texture(uDream,vec3(uv,0.)).rgb-texture(uReference,vec3(uv,0.)).rgb;
 float strength=smoothstep(.015,.22,length(base));
 float phase=sin(t*2.0+length(p)*7.);
 vec2 radial=p*(.065*uExpansion*(.65+.35*phase));
 vec2 organic=vec2(sin(p.y*13.+t*1.7)+.4*sin(p.x*19.-t),cos(p.x*15.-t*1.3)+.4*cos(p.y*21.+t))*.022*uFlow;
 vec2 q=clamp(uv-uIntensity*(radial+organic)*(.35+.65*strength),vec2(0.),vec2(1.));
 vec3 current=texture(uDream,vec3(q,0.)).rgb-texture(uReference,vec3(q,0.)).rgb;
 vec3 previous=texture(uOldDream,vec3(q,0.)).rgb-texture(uOldReference,vec3(q,0.)).rgb;
 vec3 residual=mix(previous,current,uTransition);
 // A subtle directional luminance derivative gives apparent relief, not a 3D mesh.
 vec2 r=clamp(q+vec2(.004,-.004),vec2(0.),vec2(1.));
 vec3 edge=texture(uDream,vec3(r,0.)).rgb-texture(uReference,vec3(r,0.)).rgb-current;
 float light=dot(edge,vec3(.2126,.7152,.0722))*uDepth*uIntensity*.8;
 vec3 c=clamp(live+uMix*(residual+vec3(light)),0.,1.)*uGain;
 float luma=dot(c,vec3(.2126,.7152,.0722));
 oColor=vec4(clamp(mix(vec3(luma),c,uSaturation),0.,1.),1.);
}
`;
}
''')
patch('src/gpu/ops.ts','  toCanvasShader,\n','  toCanvasShader,\n  prismaStaticShader,\n')
patch('src/gpu/ops.ts','  /** Blocks until the GPU has finished everything queued. Used only by the benchmark. */',r'''
  prismaStaticCanvas(dream:GpuTensor,reference:GpuTensor,live:GpuTensor,oldDream:GpuTensor,oldReference:GpuTensor,w:number,h:number,options:{mix:number,gain:number,saturation:number},animation:{time:number,speed:number,expansion:number,flow:number,intensity:number,depth:number,transition:number}):void {
    const program=this.programs.get(prismaStaticShader());
    this.targets.drawToCanvas(w,h,()=>{program.use().tensor('uDream',dream).tensor('uReference',reference).tensor('uLive',live).tensor('uOldDream',oldDream).tensor('uOldReference',oldReference)
      .vec2('uOutSizeInv',1/w,1/h).float('uMix',options.mix).float('uGain',options.gain).float('uSaturation',options.saturation).float('uTime',animation.time).float('uSpeed',animation.speed).float('uExpansion',animation.expansion).float('uFlow',animation.flow).float('uIntensity',animation.intensity).float('uDepth',animation.depth).float('uTransition',animation.transition);});
  }

  /** Blocks until the GPU has finished everything queued. Used only by the benchmark. */''')
patch('src/pipeline/engine.ts','  private previousValid = false;',r'''
  private previousValid = false;
  prismaStatic=false;
  prismaMaxFps=1;
  prismaAnimation={speed:1,expansion:.85,flow:.65,intensity:.85,depth:.25,displayScale:1};
  prismaStats={inferences:0,presents:0,cached:0,uploads:0,animated:0};
  private prismaOldDream:GpuTensor|null=null;
  private prismaOldReference:GpuTensor|null=null;
  private prismaLive:GpuTensor|null=null;
  private prismaLiveFrame:TexImageSource|null=null;
  private prismaLiveTime=-1;
  private prismaAnimStart=performance.now();
  private prismaDream:GpuTensor|null=null;
  private prismaReference:GpuTensor|null=null;
  private prismaLast=-Infinity;
  private prismaKey='';
  setPrismaStatic(on:boolean):void {
    if(on===this.prismaStatic)return;
    this.prismaStatic=on;this.discardFeedback();
  }
  private prismaClear():void {
    this.prismaDream?.dispose();this.prismaReference?.dispose();
    this.prismaDream=this.prismaReference=null;
    this.prismaOldDream?.dispose();this.prismaOldReference?.dispose();this.prismaLive?.dispose();
    this.prismaOldDream=this.prismaOldReference=this.prismaLive=null;this.prismaLiveFrame=null;this.prismaLiveTime=-1;
    this.prismaLast=-Infinity;this.prismaKey='';
  }
  private drawPrismaStatic(frame:TexImageSource,width:number,height:number):void {
    const now=performance.now(),source=this.source!;
    const mirror=this.active.mirror??source.defaultMirror;
    const key=JSON.stringify([width,height,source.width,source.height,mirror,this.model?.name,this.active.modelControls,this.active.modelOctaves,this.active.modelOctaveScale,this.active.modelScaleMix,this.active.colorPreservation,this.active.feedback]);
    if(key!==this.prismaKey){this.prismaClear();this.prismaKey=key;this.previousValid=false;}
    // The live camera remains at its original aspect and size. The neural input is separate.
    const w=Math.max(8,Math.min(1280,source.width)),h=Math.max(8,Math.round(w*source.height/source.width));
    if(!this.prismaLive||this.prismaLive.width!==w||this.prismaLive.height!==h){
      this.prismaLive?.dispose();this.prismaLive=new GpuTensor(this.ctx,w,h,3);this.prismaLiveFrame=null;
    }
    const live=this.prismaLive;
    const videoTime=frame instanceof HTMLVideoElement?frame.currentTime:-1;
    if(frame!==this.prismaLiveFrame||videoTime!==this.prismaLiveTime){
      this.ops.fromSource(frame,live,{mirror});this.prismaLiveFrame=frame;this.prismaLiveTime=videoTime;this.prismaStats.uploads++;
    }
    this.captureWidth=width;this.captureHeight=height;this.resizeCanvas(w,h);
    if(!this.prismaDream||!this.prismaReference||(this.prismaMaxFps>0&&now-this.prismaLast>=1000/this.prismaMaxFps)){
      const shape={width,height,channels:3};
      const captured=this.ops.pool.acquire(shape);
      // Use original crop path so the network sees the same image geometry as FULL.
      this.ops.resize(live,captured,'linear');
      const input=this.buildNetworkInput(captured,width,height);
      const result=this.applyColorPreservation(this.process(input,null),captured,width,height);
      const had=!!this.prismaDream;
      this.prismaDream??=new GpuTensor(this.ctx,width,height,3);
      this.prismaReference??=new GpuTensor(this.ctx,width,height,3);
      this.prismaOldDream??=new GpuTensor(this.ctx,width,height,3);
      this.prismaOldReference??=new GpuTensor(this.ctx,width,height,3);
      if(had){this.ops.resize(this.prismaDream,this.prismaOldDream,'linear');this.ops.resize(this.prismaReference,this.prismaOldReference,'linear');}
      this.ops.resize(result,this.prismaDream,'linear');
      this.ops.resize(captured,this.prismaReference,'linear');
      if(!had){this.ops.resize(this.prismaDream,this.prismaOldDream,'linear');this.ops.resize(this.prismaReference,this.prismaOldReference,'linear');}
      this.retainFeedback(result,width,height);
      this.prismaLast=now;this.prismaStats.inferences++;
    }else this.prismaStats.cached++;
    const transition=Math.min(1,(now-this.prismaLast)/350);
    this.ops.prismaStaticCanvas(this.prismaDream!,this.prismaReference!,live,this.prismaOldDream!,this.prismaOldReference!,this.canvas.width,this.canvas.height,this.active.display,{...this.prismaAnimation,time:(now-this.prismaAnimStart)/1000,transition:transition*transition*(3-2*transition)});
    if(this.prismaAnimation.intensity>0&&this.prismaAnimation.speed>0)this.prismaStats.animated++;
    this.prismaStats.presents++;
  }
''')
# Match live aspect to the existing inference crop; avoid misaligning neural residual.
p=root/'src/pipeline/engine.ts';s=p.read_text().replace('h=Math.max(8,Math.round(w*source.height/source.width))','h=Math.max(8,Math.round(w*height/width))').replace('// The live camera remains at its original aspect and size. The neural input is separate.','// The live image uses the same crop/aspect as the neural input, at higher resolution.')
p.write_text(s)
patch('src/pipeline/engine.ts','    this.previousValid = false;\n  }\n\n  start():','    this.previousValid = false;\n    this.prismaClear();\n  }\n\n  start():')
patch('src/pipeline/engine.ts','    const { width, height } = this.captureDimensions(source);\n    this.captureWidth = width;',"    const { width, height } = this.captureDimensions(source);\n    if(this.prismaStatic&&this.active.processor==='model'&&this.model){this.drawPrismaStatic(frame,width,height);return;}\n    this.captureWidth = width;")
patch('src/pipeline/engine.ts','    this.previous?.dispose();\n    this.shallow.dispose();','    this.previous?.dispose();\n    this.prismaClear();\n    this.shallow.dispose();')
patch('src/pipeline/engine.ts','const dpr = Math.min(window.devicePixelRatio || 1, 2);','const dpr = this.prismaStatic&&this.config.processor===\'model\'?Math.min(window.devicePixelRatio||1,this.prismaAnimation.displayScale):Math.min(window.devicePixelRatio || 1, 2);')
print('STATIC2_PATCH_PASS')
