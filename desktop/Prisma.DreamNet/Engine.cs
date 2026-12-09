using System.Diagnostics;
using System.Text.Json;
using Microsoft.ML.OnnxRuntime;
using Microsoft.ML.OnnxRuntime.Tensors;
namespace Prisma.DreamNet;
public sealed record ControlSpec(string Name,string Label,string Description,float Min,float Max,float Default);
public sealed record ModelInfo(string Name,string Input,string Output,ControlSpec[] Controls)
{
    public static ModelInfo Read(string path)=>JsonSerializer.Deserialize<ModelInfo>(File.ReadAllText(Path.ChangeExtension(path,".json")),new JsonSerializerOptions{PropertyNameCaseInsensitive=true})??throw new InvalidDataException("Metadata DNW.");
}
public sealed class Engine:IDisposable
{
    readonly InferenceSession session;
    readonly SessionOptions options;
    public ModelInfo Info{get;}
    public int Width{get;} public int Height{get;}
    public string Provider{get;}
    public Engine(string model,int width,int height,bool directMl,int adapter=0,bool profile=false)
    {
        if(width%8!=0||height%8!=0||width<32||height<24)throw new ArgumentOutOfRangeException(nameof(width));
        Width=width;Height=height;Info=ModelInfo.Read(model);
        options=new SessionOptions{GraphOptimizationLevel=GraphOptimizationLevel.ORT_ENABLE_ALL,ExecutionMode=ExecutionMode.ORT_SEQUENTIAL,EnableMemoryPattern=!directMl,IntraOpNumThreads=directMl?1:4,EnableProfiling=profile};
        try{
            options.AddFreeDimensionOverrideByName("height",height);options.AddFreeDimensionOverrideByName("width",width);
            if(directMl)options.AppendExecutionProvider_DML(adapter);
            Provider=directMl?$"DirectML (adaptador {adapter}; posible fallback por operador)":"CPU";
            session=new InferenceSession(model,options);
        }catch{options.Dispose();throw;}
    }
    public (float[] pixels,double milliseconds) Run(float[] rgb,float[] controls)
    {
        if(rgb.Length!=3*Width*Height||controls.Length!=Info.Controls.Length)throw new ArgumentException("Tamaño de entrada inválido.");
        var input=new List<NamedOnnxValue>{NamedOnnxValue.CreateFromTensor(Info.Input,new DenseTensor<float>(rgb,new[]{1,3,Height,Width}))};
        if(controls.Length>0)input.Add(NamedOnnxValue.CreateFromTensor("controls",new DenseTensor<float>(controls,new[]{1,controls.Length})));
        var start=Stopwatch.GetTimestamp();
        using var result=session.Run(input);
        var t=result.First(x=>x.Name==Info.Output).AsTensor<float>();
        var a=t.ToArray();
        if(a.Length!=rgb.Length||a.Any(x=>!float.IsFinite(x)))throw new InvalidDataException("Salida neuronal inválida.");
        return (a,Stopwatch.GetElapsedTime(start).TotalMilliseconds);
    }
    public void Dispose(){session.Dispose();options.Dispose();}
}
