"""STATIC1 only: cached DreamNet output with independently composited video."""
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
uniform sampler2DArray uDream,uReference,uLive;
uniform vec2 uOutSizeInv;
uniform float uMix,uGain,uSaturation;
layout(location=0) out vec4 oColor;
void main(){
 vec2 uv=gl_FragCoord.xy*uOutSizeInv;
 uv.y=1.0-uv.y;
 vec3 live=texture(uLive,vec3(uv,0.)).rgb;
 vec3 residual=texture(uDream,vec3(uv,0.)).rgb-texture(uReference,vec3(uv,0.)).rgb;
 vec3 c=clamp(live+uMix*residual,0.,1.)*uGain;
 float luma=dot(c,vec3(.2126,.7152,.0722));
 oColor=vec4(clamp(mix(vec3(luma),c,uSaturation),0.,1.),1.);
}
`;
}
''')
patch('src/gpu/ops.ts','  toCanvasShader,\n','  toCanvasShader,\n  prismaStaticShader,\n')
patch('src/gpu/ops.ts','  /** Blocks until the GPU has finished everything queued. Used only by the benchmark. */',r'''
  prismaStaticCanvas(dream:GpuTensor,reference:GpuTensor,live:GpuTensor,w:number,h:number,options:{mix:number,gain:number,saturation:number}):void {
    const program=this.programs.get(prismaStaticShader());
    this.targets.drawToCanvas(w,h,()=>{program.use().tensor('uDream',dream).tensor('uReference',reference).tensor('uLive',live)
      .vec2('uOutSizeInv',1/w,1/h).float('uMix',options.mix).float('uGain',options.gain).float('uSaturation',options.saturation);});
  }

  /** Blocks until the GPU has finished everything queued. Used only by the benchmark. */''')
patch('src/pipeline/engine.ts','  private previousValid = false;',r'''
  private previousValid = false;
  prismaStatic=false;
  prismaMaxFps=2;
  prismaStats={inferences:0,presents:0,cached:0};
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
    this.prismaLast=-Infinity;this.prismaKey='';
  }
  private drawPrismaStatic(frame:TexImageSource,width:number,height:number):void {
    const now=performance.now(),source=this.source!;
    const mirror=this.active.mirror??source.defaultMirror;
    const key=JSON.stringify([width,height,source.width,source.height,mirror,this.model?.name,this.active.modelControls,this.active.modelOctaves,this.active.modelOctaveScale,this.active.modelScaleMix,this.active.colorPreservation,this.active.feedback]);
    if(key!==this.prismaKey){this.prismaClear();this.prismaKey=key;this.previousValid=false;}
    // The live camera remains at its original aspect and size. The neural input is separate.
    const w=Math.max(8,Math.min(1280,source.width)),h=Math.max(8,Math.round(w*source.height/source.width));
    const live=this.ops.pool.acquire({width:w,height:h,channels:3});
    this.ops.fromSource(frame,live,{mirror});
    this.captureWidth=width;this.captureHeight=height;this.resizeCanvas(w,h);
    if(!this.prismaDream||!this.prismaReference||now-this.prismaLast>=1000/Math.max(1,this.prismaMaxFps)){
      const shape={width,height,channels:3};
      const captured=this.ops.pool.acquire(shape);
      // Use original crop path so the network sees the same image geometry as FULL.
      this.ops.fromSource(frame,captured,{mirror});
      const input=this.buildNetworkInput(captured,width,height);
      const result=this.applyColorPreservation(this.process(input,null),captured,width,height);
      this.prismaDream??=new GpuTensor(this.ctx,width,height,3);
      this.prismaReference??=new GpuTensor(this.ctx,width,height,3);
      this.ops.resize(result,this.prismaDream,'linear');
      this.ops.resize(captured,this.prismaReference,'linear');
      this.retainFeedback(result,width,height);
      this.prismaLast=now;this.prismaStats.inferences++;
    }else this.prismaStats.cached++;
    this.ops.prismaStaticCanvas(this.prismaDream!,this.prismaReference!,live,this.canvas.width,this.canvas.height,this.active.display);
    this.prismaStats.presents++;
  }
''')
# Match live aspect to the existing inference crop; avoid misaligning neural residual.
p=root/'src/pipeline/engine.ts';s=p.read_text().replace('h=Math.max(8,Math.round(w*source.height/source.width))','h=Math.max(8,Math.round(w*height/width))').replace('// The live camera remains at its original aspect and size. The neural input is separate.','// The live image uses the same crop/aspect as the neural input, at higher resolution.')
p.write_text(s)
patch('src/pipeline/engine.ts','    this.previousValid = false;\n  }\n\n  start():','    this.previousValid = false;\n    this.prismaClear();\n  }\n\n  start():')
patch('src/pipeline/engine.ts','    const { width, height } = this.captureDimensions(source);\n    this.captureWidth = width;',"    const { width, height } = this.captureDimensions(source);\n    if(this.prismaStatic&&this.active.processor==='model'&&this.model){this.drawPrismaStatic(frame,width,height);return;}\n    this.captureWidth = width;")
patch('src/pipeline/engine.ts','    this.previous?.dispose();\n    this.shallow.dispose();','    this.previous?.dispose();\n    this.prismaClear();\n    this.shallow.dispose();')
print('STATIC1_PATCH_PASS')
