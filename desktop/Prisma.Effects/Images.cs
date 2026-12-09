using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
namespace Prisma.Effects;
public static class Images
{
    public static Bitmap Decode(byte[] jpeg){using var ms=new MemoryStream(jpeg,false);using var image=Image.FromStream(ms,true,true);return new Bitmap(image);}
    public static RectangleF Crop(Size size,float aspect)
    {
        float w=size.Width,h=size.Height;
        if(w/h>aspect)w=h*aspect;else h=w/aspect;
        return new RectangleF((size.Width-w)/2,(size.Height-h)/2,w,h);
    }
    public static float[] ToTensor(Bitmap source,int w,int h)
    {
        using var resized=new Bitmap(w,h,PixelFormat.Format24bppRgb);
        using(var g=Graphics.FromImage(resized)){g.InterpolationMode=InterpolationMode.HighQualityBilinear;g.DrawImage(source,new RectangleF(0,0,w,h),Crop(source.Size,(float)w/h),GraphicsUnit.Pixel);}
        var a=new float[w*h*3];var bits=resized.LockBits(new Rectangle(0,0,w,h),ImageLockMode.ReadOnly,PixelFormat.Format24bppRgb);
        try{var row=new byte[w*3];for(int y=0;y<h;y++){Marshal.Copy(IntPtr.Add(bits.Scan0,y*bits.Stride),row,0,row.Length);for(int x=0;x<w;x++){int p=y*w+x,j=x*3;a[p]=row[j+2]/255f;a[p+w*h]=row[j+1]/255f;a[p+2*w*h]=row[j]/255f;}}}finally{resized.UnlockBits(bits);}return a;
    }
    public static Bitmap FromTensor(float[] a,int w,int h)
    {
        var b=new Bitmap(w,h,PixelFormat.Format24bppRgb);var bits=b.LockBits(new Rectangle(0,0,w,h),ImageLockMode.WriteOnly,PixelFormat.Format24bppRgb);
        try{var row=new byte[w*3];for(int y=0;y<h;y++){for(int x=0;x<w;x++){int p=y*w+x,j=x*3;row[j+2]=Byte(a[p]);row[j+1]=Byte(a[p+w*h]);row[j]=Byte(a[p+2*w*h]);}Marshal.Copy(row,0,IntPtr.Add(bits.Scan0,y*bits.Stride),row.Length);}}finally{b.UnlockBits(bits);}return b;
    }
    static byte Byte(float v)=>(byte)Math.Clamp((int)MathF.Round(v*255),0,255);
    // Inference input feedback, not a full clone of upstream's color/octave pipeline.
    public static void Feedback(float[] input,float[]? previous,int w,int h,float amount,float zoom)
    {
        if(previous is null||previous.Length!=input.Length||amount<=0)return;int n=w*h;
        for(int y=0;y<h;y++)for(int x=0;x<w;x++){
            float sx=Math.Clamp((x-(w-1)*.5f)/zoom+(w-1)*.5f,0,w-1),sy=Math.Clamp((y-(h-1)*.5f)/zoom+(h-1)*.5f,0,h-1);
            int x0=(int)sx,y0=(int)sy,x1=Math.Min(x0+1,w-1),y1=Math.Min(y0+1,h-1);float dx=sx-x0,dy=sy-y0;
            for(int c=0;c<3;c++){int o=c*n,p=o+y*w+x;float a=previous[o+y0*w+x0]*(1-dx)+previous[o+y0*w+x1]*dx,b=previous[o+y1*w+x0]*(1-dx)+previous[o+y1*w+x1]*dx;input[p]=input[p]*(1-amount)+(a*(1-dy)+b*dy)*amount;}
        }
    }
}
