using System.Net;
using System.Runtime.CompilerServices;
using System.Text;
namespace Prisma.Camera;
public sealed class MjpegClient : IDisposable
{
    readonly HttpClient http=new(new SocketsHttpHandler{UseProxy=false,AutomaticDecompression=DecompressionMethods.None}){Timeout=Timeout.InfiniteTimeSpan};
    public async IAsyncEnumerable<byte[]> Frames(Uri uri,[EnumeratorCancellation] CancellationToken token)
    {
        using var connect=CancellationTokenSource.CreateLinkedTokenSource(token);connect.CancelAfter(TimeSpan.FromSeconds(12));
        using var response=await http.GetAsync(uri,HttpCompletionOption.ResponseHeadersRead,connect.Token).ConfigureAwait(false);
        response.EnsureSuccessStatusCode();connect.CancelAfter(Timeout.InfiniteTimeSpan);
        var boundary=response.Content.Headers.ContentType?.Parameters.FirstOrDefault(p=>p.Name.Equals("boundary",StringComparison.OrdinalIgnoreCase))?.Value?.Trim('"');
        if(string.IsNullOrWhiteSpace(boundary))throw new IOException("Respuesta no es MJPEG multipart.");
        var marker="--"+boundary.TrimStart('-'); // device boundary is alphanumeric
        using var stream=await response.Content.ReadAsStreamAsync(token).ConfigureAwait(false);
        var reader=new BufferedReader(stream);
        while(!token.IsCancellationRequested)
        {
            string? line;
            do{line=await reader.Line(token).ConfigureAwait(false);if(line is null)yield break;}while(line!=marker&&line!=marker+"--");
            if(line.EndsWith("--"))yield break;
            int size=0,headers=0;
            while(true){line=await reader.Line(token).ConfigureAwait(false);if(line is null)yield break;if(line.Length==0)break;if(++headers>64)throw new IOException("Demasiados headers MJPEG.");
                if(line.StartsWith("Content-Length:",StringComparison.OrdinalIgnoreCase)&&!int.TryParse(line[15..].Trim(),out size))throw new IOException("Content-Length inválido.");
            }
            if(size<4||size>4*1024*1024)throw new IOException("Tamaño JPEG inválido: "+size);
            var jpeg=await reader.Bytes(size,token).ConfigureAwait(false);
            if(jpeg[0]==0xff&&jpeg[1]==0xd8&&jpeg[^2]==0xff&&jpeg[^1]==0xd9)yield return jpeg;
        }
    }
    public void Dispose()=>http.Dispose();
    sealed class BufferedReader(Stream stream)
    {
        readonly byte[] buffer=new byte[64*1024];int pos,end;
        async ValueTask<bool> Fill(CancellationToken ct)
        {
            pos=0;end=await stream.ReadAsync(buffer.AsMemory(),ct).AsTask().WaitAsync(TimeSpan.FromSeconds(15),ct).ConfigureAwait(false);return end>0;
        }
        public async ValueTask<string?> Line(CancellationToken ct)
        {
            using var b=new MemoryStream();
            while(true){if(pos==end&&!await Fill(ct).ConfigureAwait(false))return b.Length==0?null:Encoding.ASCII.GetString(b.ToArray()).TrimEnd('\r');
                int lf=Array.IndexOf(buffer,(byte)10,pos,end-pos);int count=lf<0?end-pos:lf-pos;
                b.Write(buffer,pos,count);pos+=count;if(b.Length>8192)throw new IOException("Línea MJPEG excesiva.");
                if(lf>=0){pos++;return Encoding.ASCII.GetString(b.ToArray()).TrimEnd('\r');}}
        }
        public async ValueTask<byte[]> Bytes(int size,CancellationToken ct)
        {
            var a=new byte[size];int offset=0;
            while(offset<size){if(pos==end&&!await Fill(ct).ConfigureAwait(false))throw new EndOfStreamException("JPEG incompleto.");
                int n=Math.Min(end-pos,size-offset);Buffer.BlockCopy(buffer,pos,a,offset,n);pos+=n;offset+=n;}
            return a;
        }
    }
}
