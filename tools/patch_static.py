"""Optional static compositor for the pinned upstream engine. FULL and DNW weights unchanged."""
from pathlib import Path
import sys
root=Path(sys.argv[1]); stage=int(sys.argv[2]); assert 1<=stage<=5
def patch(path,pairs):
    p=root/path;s=p.read_text()
    for a,b in pairs:
        assert s.count(a)==1,(path,a[:100],s.count(a))
        s=s.replace(a,b,1)
    p.write_text(s)
shader=r'''
export function prismaStaticShader(): string {
  return PREAMBLE + `
uniform sampler2DArray uDream,uRef,uLive;
uniform vec2 uOutSizeInv;
uniform float uMix,uGain,uSaturation,uThreshold,uMask,uAnimation,uDepth,uTime;
layout(location=0) out vec4 oColor;
void main(){
 vec2 uv=gl_FragCoord.xy*uOutSizeInv;uv.y=1.0-uv.y;
 vec3 live=texture(uLive,vec3(uv,0.)).rgb;
 vec3 ref=texture(uRef,vec3(uv,0.)).rgb;
 vec3 dream=texture(uDream,vec3(uv,0.)).rgb;
 float delta=length(dream-ref);
 float mask=1.-uMask*smoothstep(uThreshold,uThreshold*2.+.015,length(live-ref));
 vec2 offset=(uv-.5)*(sin(uTime*1.4)*.025+.015)*uAnimation*min(delta*2.,1.);
 offset+=vec2(sin(uv.y*22.+uTime),cos(uv.x*22.+uTime))*.005*uDepth*min(delta,1.);
 vec2 q=clamp(uv-offset,vec2(0.),vec2(1.));
 vec3 shifted=texture(uDream,vec3(q,0.)).rgb-texture(uRef,vec3(q,0.)).rgb;
 vec3 color=clamp(live+shifted*uMix*mask,0.,1.)*uGain;
 float luma=dot(color,vec3(.2126,.7152,.0722));
 oColor=vec4(clamp(mix(vec3(luma),color,uSaturation),0.,1.),1.);
}
`;
}
'''
p=root/'src/gpu/shaders.ts';p.write_text(p.read_text()+shader)
patch('src/gpu/ops.ts',[
("  toCanvasShader,\n","  toCanvasShader,\n  prismaStaticShader,\n"),
("  private readonly maxTargets: number;","  private maxTargets: number;\n  private prismaUploadSize = '';\n  prismaReuseUpload = false;\n  setPrismaTargets(n:number){this.maxTargets=Math.max(1,Math.min(n,this.ctx.caps.maxDrawBuffers));}"),
("    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);",
"""    const uploadSize=sourceDimension(source,'width')+'x'+sourceDimension(source,'height');
    if(this.prismaReuseUpload && this.prismaUploadSize===uploadSize){
      gl.texSubImage2D(gl.TEXTURE_2D,0,0,0,gl.RGBA,gl.UNSIGNED_BYTE,source);
    }else{
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      this.prismaUploadSize=uploadSize;
    }"""),
("  /** Blocks until the GPU has finished everything queued. Used only by the benchmark. */",
"""  prismaStaticCanvas(dream:GpuTensor,ref:GpuTensor,live:GpuTensor,w:number,h:number,options:{mix:number,gain:number,saturation:number},threshold:number,mask:number,animation:number,depth:number,time:number){
    const program=this.programs.get(prismaStaticShader());
    this.targets.drawToCanvas(w,h,()=>{program.use().tensor('uDream',dream).tensor('uRef',ref).tensor('uLive',live)
      .vec2('uOutSizeInv',1/w,1/h).float('uMix',options.mix).float('uGain',options.gain).float('uSaturation',options.saturation)
      .float('uThreshold',threshold).float('uMask',mask).float('uAnimation',animation).float('uDepth',depth).float('uTime',time);});
  }

  /** Blocks until the GPU has finished everything queued. Used only by the benchmark. */""")
])
engine=r'''
  readonly prismaStage=STAGE;
  prismaStatic=false;
  prismaSettings={maxFps:3,sensitivity:.2,persistence:.85,animation:.3,depth:.15,targets:4};
  prismaStats={inferences:0,presents:0,skipped:0,motion:0,movingTiles:0,reason:'initial',lastSubmitMs:0};
  private prismaDream:GpuTensor|null=null;
  private prismaRef:GpuTensor|null=null;
  private prismaThumbnail:HTMLCanvasElement|null=null;
  private prismaReference:Uint8ClampedArray|null=null;
  private prismaSample:Uint8ClampedArray|null=null;
  private prismaSampleAt=-Infinity;
  private prismaInferenceAt=-Infinity;
  private prismaKey='';
  private prismaRefine=0;
  setPrismaStatic(enabled:boolean){
    if(this.prismaStatic===enabled)return;
    this.prismaStatic=enabled;
    this.ops.prismaReuseUpload=enabled&&this.prismaStage>=4;
    this.ops.setPrismaTargets(enabled&&this.prismaStage>=4?this.prismaSettings.targets:4);
    this.discardFeedback();
  }
  setPrismaOptions(patch:Partial<typeof this.prismaSettings>){
    this.prismaSettings={...this.prismaSettings,...patch};
    if(this.prismaStage>=4&&this.prismaStatic)this.ops.setPrismaTargets(this.prismaSettings.targets);
  }
  private prismaClear(){
    this.prismaDream?.dispose();this.prismaRef?.dispose();
    this.prismaDream=this.prismaRef=null;
    this.prismaReference=this.prismaSample=null;this.prismaSampleAt=-Infinity;
    this.prismaInferenceAt=-Infinity;this.prismaKey='';this.prismaRefine=0;
  }
  private prismaMotion(frame:TexImageSource,now:number):number{
    if(this.prismaStage<2)return 1;
    if(now-this.prismaSampleAt<160)return this.prismaStats.motion;
    this.prismaSampleAt=now;
    try{
      if(!this.prismaThumbnail){this.prismaThumbnail=document.createElement('canvas');this.prismaThumbnail.width=48;this.prismaThumbnail.height=36;}
      const ctx=this.prismaThumbnail.getContext('2d',{willReadFrequently:true});
      if(!ctx)return 1;
      ctx.drawImage(frame as CanvasImageSource,0,0,48,36);
      const current=ctx.getImageData(0,0,48,36).data;
      this.prismaSample=current;
      if(!this.prismaReference)return 1;
      const old=this.prismaReference;
      let global=0;
      for(let i=0;i<current.length;i+=4)global+=(current[i]+current[i+1]+current[i+2]-old[i]-old[i+1]-old[i+2])/3;
      global/=1728;
      let moved=0,total=0;
      const threshold=8+(1-this.prismaSettings.sensitivity)*24;
      for(let by=0;by<36;by+=6)for(let bx=0;bx<48;bx+=6){
        let diff=0;
        for(let y=by;y<by+6;y++)for(let x=bx;x<bx+6;x++){
          const i=(y*48+x)*4;
          diff+=Math.abs((current[i]+current[i+1]+current[i+2]-old[i]-old[i+1]-old[i+2])/3-global);
        }
        diff/=36;total+=diff;if(diff>threshold)moved++;
      }
      this.prismaStats.movingTiles=moved;
      return Math.max(moved/48,Math.min(1,total/(48*255)));
    }catch{return 1;}
  }
  private drawPrismaStatic(frame:TexImageSource,width:number,height:number){
    const now=performance.now(), opts=this.prismaSettings;
    const source=this.source!, mirror=this.active.mirror??source.defaultMirror;
    const shape={width,height,channels:3};
    const key=JSON.stringify([width,height,source.width,source.height,mirror,this.model?.name,this.active.modelControls,this.active.modelOctaves,this.active.modelScaleMix,this.active.modelOctaveScale,this.active.colorPreservation,this.active.feedback]);
    if(key!==this.prismaKey){this.prismaClear();this.prismaKey=key;this.previousValid=false;}
    const liveW=Math.max(8,Math.min(source.width,1280)),liveH=Math.max(8,Math.round(liveW*height/width));
    const live=this.ops.pool.acquire({width:liveW,height:liveH,channels:3});
    this.ops.fromSource(frame,live,{mirror});
    this.captureWidth=width;this.captureHeight=height;this.resizeCanvas(width,height);
    const motion=this.prismaMotion(frame,now);this.prismaStats.motion=motion;
    const first=!this.prismaDream||!this.prismaRef;
    const interval=1000/Math.max(.2,opts.maxFps);
    const change=this.prismaStage<2||motion>(.012+(1-opts.sensitivity)*.13);
    const refine=this.prismaStage>=2&&this.prismaRefine>0&&now-this.prismaInferenceAt>=700;
    const due=first||(now-this.prismaInferenceAt>=interval&&(change||refine));
    if(due){
      const start=performance.now();
      const captured=this.ops.pool.acquire(shape);
      this.ops.resize(live,captured,'linear');
      const input=this.buildNetworkInput(captured,width,height);
      const result=this.applyColorPreservation(this.process(input,null),captured,width,height);
      if(!this.prismaDream||!this.prismaRef){
        this.prismaDream=new GpuTensor(this.ctx,width,height,3);
        this.prismaRef=new GpuTensor(this.ctx,width,height,3);
      }
      if(this.prismaStage>=3&&!first&&!change&&opts.persistence>0){
        const merged=this.ops.pool.acquire(shape);
        this.ops.combine(merged,[{tensor:this.prismaDream,weight:opts.persistence*.65},{tensor:result,weight:1-opts.persistence*.65}]);
        this.ops.resize(merged,this.prismaDream,'linear');
      }else this.ops.resize(result,this.prismaDream,'linear');
      this.ops.resize(captured,this.prismaRef,'linear');
      this.retainFeedback(result,width,height);
      if(this.prismaSample)this.prismaReference=this.prismaSample.slice();
      this.prismaInferenceAt=now;
      if(first||change)this.prismaRefine=this.prismaStage>=3?Math.round(opts.persistence*3):2;else this.prismaRefine=Math.max(0,this.prismaRefine-1);
      this.prismaStats.inferences++;
      this.prismaStats.lastSubmitMs=performance.now()-start;
      this.prismaStats.reason=first?'initial':change?'motion':'refine';
    }else{this.prismaStats.skipped++;this.prismaStats.reason='hold';}
    const threshold=.04+(1-opts.sensitivity)*.20;
    this.ops.prismaStaticCanvas(this.prismaDream!,this.prismaRef!,live,this.canvas.width,this.canvas.height,this.active.display,threshold,this.prismaStage>=2?1:0,this.prismaStage>=5?opts.animation:0,this.prismaStage>=5?opts.depth:0,now/1000);
    this.prismaStats.presents++;
  }
'''.replace('STAGE',str(stage))
patch('src/pipeline/engine.ts',[
("  private previousValid = false;","  private previousValid = false;\n"+engine),
("    this.previousValid = false;\n  }\n\n  start():","    this.previousValid = false;\n    this.prismaClear();\n  }\n\n  start():"),
("    const { width, height } = this.captureDimensions(source);\n    this.captureWidth = width;","    const { width, height } = this.captureDimensions(source);\n    if(this.prismaStatic&&this.active.processor==='model'&&this.model){this.drawPrismaStatic(frame,width,height);return;}\n    this.captureWidth = width;"),
("    this.previous?.dispose();\n    this.shallow.dispose();","    this.previous?.dispose();\n    this.prismaClear();\n    this.shallow.dispose();")
])
print('PRISMA_STATIC_PATCH',stage)
