using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using System.Windows.Forms;
using Prisma.Camera;
using Prisma.DreamNet;
using Prisma.Effects;

namespace Prisma.Desktop;

internal static class Program
{
    [STAThread]
    static int Main(string[] args)
    {
        if(args.Contains("--self-test")){
            var file=Path.Combine(AppContext.BaseDirectory,"self-test.json");
            try{var result=SelfTest().GetAwaiter().GetResult();File.WriteAllText(file,JsonSerializer.Serialize(result,new JsonSerializerOptions{WriteIndented=true}));return 0;}
            catch(Exception e){File.WriteAllText(file,JsonSerializer.Serialize(new{pass=false,error=e.ToString()}));return 1;}
        }
        ApplicationConfiguration.Initialize();
        Application.Run(new MainForm());
        return 0;
    }

    static async Task<object> SelfTest()
    {
        var tests=new List<object>();
        foreach(var name in new[]{"pandas","four","eyeballs"}){
            var path=Path.Combine(AppContext.BaseDirectory,"models",name+".onnx");
            using var engine=new Engine(path,32,24,false);
            var rng=new Random(123);var input=Enumerable.Range(0,32*24*3).Select(_=>(float)rng.NextDouble()).ToArray();
            var c=engine.Info.Controls.Select(x=>x.Min+.37f*(x.Max-x.Min)).ToArray();
            var r=engine.Run(input,c);
            using var b=Images.FromTensor(r.pixels,32,24);
            var back=Images.ToTensor(b,32,24);
            if(back.Length!=input.Length||r.pixels.Min()<-.001||r.pixels.Max()>1.001)throw new Exception("Salida inválida: "+name);
            tests.Add(new{model=name,ms=r.milliseconds,range=new[]{r.pixels.Min(),r.pixels.Max()},pass=true});
        }
        // Multipart reader: two valid JPEGs over a local fragmented connection.
        using var picture=new Bitmap(16,16);using(var g=Graphics.FromImage(picture))g.Clear(Color.Orange);
        using var mem=new MemoryStream();picture.Save(mem,ImageFormat.Jpeg);byte[] jpeg=mem.ToArray();
        using var listener=new TcpListener(IPAddress.Loopback,0);listener.Start();
        int port=((IPEndPoint)listener.LocalEndpoint).Port;
        using var cts=new CancellationTokenSource(TimeSpan.FromSeconds(10));
        var server=Task.Run(async()=>{
            using var peer=await listener.AcceptTcpClientAsync(cts.Token);using var s=peer.GetStream();
            var buf=new byte[1];var header=new StringBuilder();
            while(!header.ToString().EndsWith("\r\n\r\n")){if(await s.ReadAsync(buf,cts.Token)==0)throw new IOException();header.Append((char)buf[0]);if(header.Length>16384)throw new IOException();}
            await s.WriteAsync(Encoding.ASCII.GetBytes("HTTP/1.1 200 OK\r\nContent-Type: multipart/x-mixed-replace; boundary=prismatest\r\nConnection: close\r\n\r\n"),cts.Token);
            for(int i=0;i<2;i++){
                var h=Encoding.ASCII.GetBytes("--prismatest\r\nContent-Type: image/jpeg\r\nContent-Length: "+jpeg.Length+"\r\n\r\n");
                await s.WriteAsync(h,cts.Token);await s.WriteAsync(jpeg.AsMemory(0,7),cts.Token);await s.WriteAsync(jpeg.AsMemory(7),cts.Token);await s.WriteAsync(Encoding.ASCII.GetBytes("\r\n"),cts.Token);
            }
            await s.WriteAsync(Encoding.ASCII.GetBytes("--prismatest--\r\n"),cts.Token);
        },cts.Token);
        int frames=0;using(var camera=new MjpegClient())await foreach(var b in camera.Frames(new Uri($"http://127.0.0.1:{port}/stream"),cts.Token)){if(!b.SequenceEqual(jpeg))throw new IOException("JPEG alterado");frames++;}
        await server;if(frames!=2)throw new IOException("MJPEG self-test: "+frames);
        return new{build="DESKTOP01",pass=true,models=tests,mjpegFrames=frames};
    }
}

internal sealed record Frame(byte[] Jpeg,long Sequence);
internal sealed record Result(float[] Pixels,int Width,int Height,string Key,double InferenceMs,double TotalMs,long FrameId);
internal sealed record Options(string Model,int Width,int Height,bool Dml,bool Effect,int Rate,float Mix,float Feedback,float Zoom,float[] Controls,int Reset)
{
    public string SessionKey=>$"{Model}|{Width}x{Height}|{Dml}";
    public string Key=>SessionKey+"|"+string.Join(",",Controls.Select(v=>v.ToString("R",System.Globalization.CultureInfo.InvariantCulture)))+"|"+Feedback.ToString("R",System.Globalization.CultureInfo.InvariantCulture)+"|"+Zoom.ToString("R",System.Globalization.CultureInfo.InvariantCulture)+"|"+Reset;
}
internal sealed class MainForm:Form
{
    readonly string modelDir=Path.Combine(AppContext.BaseDirectory,"models");
    readonly TextBox address=new(){Text="http://192.168.4.1:81/stream",Width=240};
    readonly Button connect=new(){Text="CONECTAR",AutoSize=true},fullscreen=new(){Text="FULLSCREEN · F11",AutoSize=true},reset=new(){Text="RECALCULAR",AutoSize=true},save=new(){Text="EXPORTAR LOG",AutoSize=true};
    readonly ComboBox model=new(){DropDownStyle=ComboBoxStyle.DropDownList,Width=110},backend=new(){DropDownStyle=ComboBoxStyle.DropDownList,Width=120},size=new(){DropDownStyle=ComboBoxStyle.DropDownList,Width=75},mode=new(){DropDownStyle=ComboBoxStyle.DropDownList,Width=100};
    readonly NumericUpDown rate=new(){Minimum=0,Maximum=30,Value=3,Width=55},mix=new(){Minimum=0,Maximum=100,Value=100,Width=55},feedback=new(){Minimum=0,Maximum=75,Value=24,Width=55},zoom=new(){Minimum=98,Maximum=104,Value=102,Width=55};
    readonly FlowLayoutPanel controls=new(){AutoSize=true,Dock=DockStyle.Fill,WrapContents=true},bar=new(){AutoSize=true,Dock=DockStyle.Fill,WrapContents=true};
    readonly TableLayoutPanel layout=new(){Dock=DockStyle.Fill,ColumnCount=1,RowCount=4};
    readonly Label status=new(){AutoSize=true,Dock=DockStyle.Fill,Padding=new Padding(8),ForeColor=Color.FromArgb(203,194,161)};
    readonly View canvas=new(){Dock=DockStyle.Fill};
    readonly System.Windows.Forms.Timer timer=new(){Interval=33};
    readonly List<(ControlSpec Spec,NumericUpDown Input)> modelControls=[];
    Options? opts;
    Frame? latest;
    Result? result;
    CancellationTokenSource? stop;
    Task? capture,processing;
    string streamState="Desconectado",engineState="Sin motor",lastError="";
    long rxCount,inferCount,shownFrame=-1,shownResult=-1,lastRx,lastInf,lastPaint;
    string shownKey="";
    int resetId;
    bool closing,full,initializing=true;
    FormWindowState oldState;
    Rectangle oldBounds;
    readonly Stopwatch clock=Stopwatch.StartNew();
    long lastStats;
    double rxFps,infFps,paintFps,decodeMs;
    readonly List<object> samples=[];
    public MainForm()
    {
        Text="PRISMA PSYCHO CAM · DESKTOP01";
        BackColor=Color.FromArgb(17,20,16);ForeColor=Color.FromArgb(222,212,184);
        MinimumSize=new Size(780,450);Size=new Size(1180,780);StartPosition=FormStartPosition.CenterScreen;KeyPreview=true;
        model.Items.AddRange(new object[]{"eyeballs","four","pandas"});model.SelectedIndex=0;
        backend.Items.AddRange(new object[]{"DirectML","CPU"});backend.SelectedIndex=0;
        size.Items.AddRange(new object[]{"64","96","128","160","192","256"});size.SelectedItem="128";
        mode.Items.AddRange(new object[]{"ORIGINAL","DNET"});mode.SelectedIndex=0;
        void Add(string text,Control c){bar.Controls.Add(new Label{Text=text,AutoSize=true,Margin=new Padding(8,10,2,0)});bar.Controls.Add(c);}
        Add("Fuente",address);bar.Controls.Add(connect);Add("Motor",mode);Add("Modelo",model);Add("Backend",backend);Add("Px",size);Add("Inferencias/s (0 HOLD)",rate);Add("Mix %",mix);Add("Feedback %",feedback);Add("Zoom %",zoom);bar.Controls.Add(reset);bar.Controls.Add(fullscreen);bar.Controls.Add(save);
        bar.Padding=new Padding(6);controls.Padding=new Padding(6);layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));layout.RowStyles.Add(new RowStyle(SizeType.Percent,100));layout.RowStyles.Add(new RowStyle(SizeType.AutoSize));
        layout.Controls.Add(bar,0,0);layout.Controls.Add(controls,0,1);layout.Controls.Add(canvas,0,2);layout.Controls.Add(status,0,3);Controls.Add(layout);
        model.SelectedIndexChanged+=(_,_)=>{LoadControls();Publish();};
        foreach(var c in new[]{backend,size,mode})c.SelectedIndexChanged+=(_,_)=>Publish();
        foreach(var n in new[]{rate,mix,feedback,zoom})n.ValueChanged+=(_,_)=>Publish();
        connect.Click+=async(_,_)=>{connect.Enabled=false;try{if(stop!=null)await Disconnect();else Connect();}catch(Exception e){lastError=e.Message;}finally{connect.Enabled=true;}};
        fullscreen.Click+=(_,_)=>ToggleFull();canvas.DoubleClick+=(_,_)=>ToggleFull();
        reset.Click+=(_,_)=>{resetId++;Publish();};
        save.Click+=(_,_)=>Save();
        KeyDown+=(_,e)=>{if(e.KeyCode==Keys.F11){ToggleFull();e.Handled=true;}else if(e.KeyCode==Keys.Escape&&full){ToggleFull();e.Handled=true;}};
        timer.Tick+=(_,_)=>Tick();
        LoadControls();initializing=false;Publish();timer.Start();
        FormClosing+=(_,_)=>{closing=true;timer.Stop();stop?.Cancel();};
    }
    void LoadControls()
    {
        controls.SuspendLayout();foreach(Control c in controls.Controls.Cast<Control>().ToArray())c.Dispose();controls.Controls.Clear();modelControls.Clear();
        try{
            var m=ModelInfo.Read(Path.Combine(modelDir,model.Text+".onnx"));
            foreach(var spec in m.Controls){
                var value=new NumericUpDown{DecimalPlaces=2,Increment=.05m,Minimum=(decimal)spec.Min,Maximum=(decimal)spec.Max,Value=Math.Clamp((decimal)spec.Default,(decimal)spec.Min,(decimal)spec.Max),Width=64};
                controls.Controls.Add(new Label{Text=spec.Label,AutoSize=true,Margin=new Padding(8,9,2,0)});controls.Controls.Add(value);modelControls.Add((spec,value));value.ValueChanged+=(_,_)=>Publish();
            }
        }catch(Exception e){lastError=e.Message;}
        controls.ResumeLayout();
    }
    void Publish()
    {
        if(initializing)return;
        int w=int.Parse(size.Text);int h=Math.Max(64,(int)Math.Round(w*.75/8)*8);
        var o=new Options(model.Text,w,h,backend.Text=="DirectML",mode.Text=="DNET",(int)rate.Value,(float)mix.Value/100,(float)feedback.Value/100,(float)zoom.Value/100,modelControls.Select(x=>(float)x.Input.Value).ToArray(),resetId);
        Volatile.Write(ref opts,o);canvas.Effect=o.Effect;canvas.Mix=o.Mix;canvas.Invalidate();
    }
    void Connect()
    {
        if(!Uri.TryCreate(address.Text.Trim(),UriKind.Absolute,out var uri)||uri.Scheme!="http")throw new ArgumentException("URL MJPEG HTTP inválida.");
        Volatile.Write(ref latest,null);Volatile.Write(ref result,null);shownFrame=shownResult=-1;shownKey="";canvas.Clear();lastError="";streamState="Conectando…";engineState="Esperando video";
        stop=new CancellationTokenSource();var ct=stop.Token;
        connect.Text="DESCONECTAR";address.Enabled=false;
        capture=Task.Run(()=>Capture(uri,ct));processing=Task.Run(()=>Process(ct));
    }
    async Task Disconnect()
    {
        var s=stop;if(s is null)return;s.Cancel();try{await Task.WhenAll(capture??Task.CompletedTask,processing??Task.CompletedTask);}catch(OperationCanceledException){}finally{s.Dispose();stop=null;capture=processing=null;connect.Text="CONECTAR";address.Enabled=true;streamState="Desconectado";engineState="Detenido";}
    }
    async Task Capture(Uri uri,CancellationToken ct)
    {
        try{using var c=new MjpegClient();await foreach(var jpeg in c.Frames(uri,ct)){var n=Interlocked.Increment(ref rxCount);Volatile.Write(ref latest,new Frame(jpeg,n));streamState="MJPEG conectado";}if(!ct.IsCancellationRequested)streamState="Stream finalizado · reconectar";}
        catch(OperationCanceledException)when(ct.IsCancellationRequested){}
        catch(Exception e){streamState="Stream interrumpido · reconectar";lastError=e.Message;}
    }
    async Task Process(CancellationToken ct)
    {
        Engine? engine=null;string sessionKey="",lastKey="",failedKey="";long lastSeq=-1;float[]? previous=null;long previousRun=0;
        try{
            while(!ct.IsCancellationRequested){
                var o=Volatile.Read(ref opts);var f=Volatile.Read(ref latest);
                if(o is null||f is null||!o.Effect){if(o?.Effect==false){engineState="ORIGINAL · sin inferencia";previous=null;lastKey="";}await Task.Delay(20,ct);continue;}
                string key=o.Key;bool changed=key!=lastKey;
                if(failedKey==key){await Task.Delay(100,ct);continue;}
                if(!changed&&(o.Rate==0||f.Sequence==lastSeq||Stopwatch.GetElapsedTime(previousRun).TotalMilliseconds<1000.0/o.Rate)){await Task.Delay(10,ct);continue;}
                try{
                    if(engine is null||sessionKey!=o.SessionKey){
                        engine?.Dispose();engine=null;engineState="Cargando "+o.Model+" "+o.Width+"×"+o.Height;
                        engine=new Engine(Path.Combine(modelDir,o.Model+".onnx"),o.Width,o.Height,o.Dml);sessionKey=o.SessionKey;changed=true;
                    }
                    if(changed)previous=null;
                    engineState=engine.Provider;
                    previousRun=Stopwatch.GetTimestamp();var begin=previousRun;
                    using var b=Images.Decode(f.Jpeg);var a=Images.ToTensor(b,o.Width,o.Height);Images.Feedback(a,previous,o.Width,o.Height,o.Feedback,o.Zoom);
                    var r=engine.Run(a,o.Controls);previous=r.pixels;
                    Volatile.Write(ref result,new Result(r.pixels,o.Width,o.Height,key,r.milliseconds,Stopwatch.GetElapsedTime(begin).TotalMilliseconds,f.Sequence));
                    Interlocked.Increment(ref inferCount);lastSeq=f.Sequence;lastKey=key;failedKey="";
                }catch(Exception e){engineState="Error del motor";lastError=e.Message;failedKey=key;engine?.Dispose();engine=null;previous=null;}
                await Task.Yield();
            }
        }catch(OperationCanceledException)when(ct.IsCancellationRequested){}finally{engine?.Dispose();}
    }
    void Tick()
    {
        if(closing)return;
        var f=Volatile.Read(ref latest);var o=Volatile.Read(ref opts);var r=Volatile.Read(ref result);
        try{
            if(f!=null&&f.Sequence!=shownFrame){var t=Stopwatch.GetTimestamp();canvas.SetLive(Images.Decode(f.Jpeg));decodeMs=Stopwatch.GetElapsedTime(t).TotalMilliseconds;shownFrame=f.Sequence;}
            if(o?.Effect==true&&r!=null&&r.Key==o.Key){
                if(shownResult!=r.FrameId||shownKey!=r.Key){canvas.SetDream(Images.FromTensor(r.Pixels,r.Width,r.Height));shownResult=r.FrameId;shownKey=r.Key;}
            }else if(canvas.HasDream){canvas.SetDream(null);shownResult=-1;shownKey="";}
        }catch(Exception e){lastError=e.Message;}
        if(clock.ElapsedMilliseconds-lastStats>=1000){
            double dt=(clock.ElapsedMilliseconds-lastStats)/1000.0;lastStats=clock.ElapsedMilliseconds;
            long rx=Interlocked.Read(ref rxCount),inf=Interlocked.Read(ref inferCount),paint=canvas.PaintCount;
            rxFps=(rx-lastRx)/dt;infFps=(inf-lastInf)/dt;paintFps=(paint-lastPaint)/dt;lastRx=rx;lastInf=inf;lastPaint=paint;
            status.Text=$"DESKTOP01 · {streamState} | {engineState} | RX {rxFps:F1} · DNET {infFps:F1} · PAINT {paintFps:F1} FPS | JPEG {decodeMs:F1} ms | Run {r?.InferenceMs??0:F1} ms | Total {r?.TotalMs??0:F1} ms"+(lastError.Length>0?" | "+lastError:"");
            samples.Add(new{utc=DateTime.UtcNow,rxFps,infFps,paintFps,decodeMs,runMs=r?.InferenceMs,totalMs=r?.TotalMs,streamState,engineState,lastError,settings=o});
            if(samples.Count>600)samples.RemoveAt(0);
        }
    }
    void ToggleFull()
    {
        if(!full){oldBounds=Bounds;oldState=WindowState;WindowState=FormWindowState.Normal;FormBorderStyle=FormBorderStyle.None;Bounds=Screen.FromControl(this).Bounds;TopMost=true;bar.Visible=controls.Visible=status.Visible=false;full=true;}
        else{TopMost=false;FormBorderStyle=FormBorderStyle.Sizable;Bounds=oldBounds;WindowState=oldState;bar.Visible=controls.Visible=status.Visible=true;full=false;}
        canvas.Focus();
    }
    void Save()
    {
        using var d=new SaveFileDialog{Filter="JSON|*.json",FileName="PRISMA-DESKTOP01.json"};
        if(d.ShowDialog(this)==DialogResult.OK)try{File.WriteAllText(d.FileName,JsonSerializer.Serialize(new{build="DESKTOP01",rxCount,inferCount,paintCount=canvas.PaintCount,streamState,engineState,lastError,samples},new JsonSerializerOptions{WriteIndented=true}));}catch(Exception e){lastError=e.Message;}
    }
}
internal sealed class View:Control
{
    Bitmap? live,dream;
    public bool Effect{get;set;}
    public float Mix{get;set;}=1;
    public long PaintCount{get;private set;}
    public bool HasDream=>dream!=null;
    public View(){DoubleBuffered=true;ResizeRedraw=true;BackColor=Color.Black;}
    public void SetLive(Bitmap? b){live?.Dispose();live=b;Invalidate();}
    public void SetDream(Bitmap? b){dream?.Dispose();dream=b;Invalidate();}
    public void Clear(){SetLive(null);SetDream(null);}
    protected override void OnPaint(PaintEventArgs e)
    {
        base.OnPaint(e);PaintCount++;if(live==null||Width<1||Height<1)return;
        float aspect=Effect&&dream!=null?(float)dream.Width/dream.Height:(float)live.Width/live.Height;
        float w=Math.Min(Width,Height*aspect),h=w/aspect;var rect=new RectangleF((Width-w)/2,(Height-h)/2,w,h);
        e.Graphics.InterpolationMode=InterpolationMode.HighQualityBilinear;
        e.Graphics.DrawImage(live,rect,Images.Crop(live.Size,aspect),GraphicsUnit.Pixel);
        if(Effect&&dream!=null&&Mix>0){
            using var attr=new ImageAttributes();var matrix=new ColorMatrix{Matrix33=Mix};attr.SetColorMatrix(matrix);
            e.Graphics.DrawImage(dream,Rectangle.Round(rect),0,0,dream.Width,dream.Height,GraphicsUnit.Pixel,attr);
        }
    }
    protected override void Dispose(bool disposing){if(disposing){live?.Dispose();dream?.Dispose();}base.Dispose(disposing);}
}
