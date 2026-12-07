export const vertex = `#version 300 es
out vec2 uv;
void main(){vec2 p=vec2(float((gl_VertexID<<1)&2),float(gl_VertexID&2));uv=p;gl_Position=vec4(p*2.0-1.0,0,1);}
`;
export const ascent = `#version 300 es
precision highp float;
in vec2 uv;out vec4 outColor;
uniform sampler2D image;uniform vec2 pixel;uniform float scale,intensity,detail;
vec3 at(vec2 d){return texture(image,uv+d*pixel*scale).rgb;}
float lum(vec3 c){return dot(c,vec3(.299,.587,.114));}
float grad(float d){return d/(1.0+12.0*d*d);}
void main(){
 vec3 c=at(vec2(0));float l=lum(c);
 float gx=grad(l-lum(at(vec2(1,0))))+grad(l-lum(at(vec2(-1,0))));
 float gy=grad(l-lum(at(vec2(0,1))))+grad(l-lum(at(vec2(0,-1))));
 float gd=grad(l-lum(at(vec2(1,1))))+grad(l-lum(at(vec2(-1,-1))))+grad(l-lum(at(vec2(1,-1))))+grad(l-lum(at(vec2(-1,1))));
 float g=(gx+gy+.5*gd)/6.0;
 // Gradient ascent on a fixed directional filter-bank energy.
 float delta=intensity*mix(1.8,8.0,detail)*g;
 outColor=vec4(clamp(c+vec3(delta),0.0,1.0),1.0);
}`;
export const composite = `#version 300 es
precision highp float;
in vec2 uv;out vec4 outColor;
uniform sampler2D image,original;uniform float mixAmount,color,strength,detail,scale,iterations;
uniform vec2 pixel;
void main(){vec2 q=vec2(uv.x,1.0-uv.y);vec3 c=texture(image,q).rgb,o=texture(original,q).rgb;
 float l=dot(c,vec3(.299,.587,.114));
 float base=dot(o,vec3(.299,.587,.114));
 vec2 d=pixel*scale*2.0;
 float gx=dot(texture(original,q+vec2(d.x,0)).rgb-texture(original,q-vec2(d.x,0)).rgb,vec3(.299,.587,.114));
 float gy=dot(texture(original,q+vec2(0,d.y)).rgb-texture(original,q-vec2(0,d.y)).rgb,vec3(.299,.587,.114));
 float band=sin((l+(l-base)*(.8+iterations*.38))*(6.0+detail*14.0)*3.14159+length(vec2(gx,gy))*8.0);
 vec3 tint=cos(vec3(base*6.283+band)+vec3(0,2.094,4.188))*color*.48*strength;
 c=clamp(c+vec3(band*(.12+.20*strength)*strength*(.25+.75*detail))+tint+(c-vec3(l))*color*strength,0.0,1.0);
 outColor=vec4(mix(o,c,mixAmount*step(.0001,strength)),1.0);}
`;
