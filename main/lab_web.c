#include "lab_web.h"
#include <string.h>
#include "app.h"
typedef struct {const char *uri,*mime;const unsigned char *data;size_t size;} lab_asset_t;
#include "lab_assets.inc"
extern const unsigned char dreamnet_start[] asm("_binary_dreamnet_mjs_start"),dreamnet_end[] asm("_binary_dreamnet_mjs_end");
extern const unsigned char dreamnet_gz_start[] asm("_binary_dreamnet_mjs_gz_start"),dreamnet_gz_end[] asm("_binary_dreamnet_mjs_gz_end");
extern const unsigned char four_start[] asm("_binary_four_dnw_start"),four_end[] asm("_binary_four_dnw_end");
extern const unsigned char eyeballs_start[] asm("_binary_eyeballs_dnw_start"),eyeballs_end[] asm("_binary_eyeballs_dnw_end");
extern const unsigned char pandas_start[] asm("_binary_pandas_dnw_start"),pandas_end[] asm("_binary_pandas_dnw_end");
static esp_err_t serve_model(httpd_req_t *r,const unsigned char *start,const unsigned char *end){
 httpd_resp_set_type(r,"application/octet-stream");
 httpd_resp_set_hdr(r,"Cache-Control","public, max-age=31536000, immutable");
 while(start<end){size_t n=(size_t)(end-start);if(n>16384)n=16384;esp_err_t e=httpd_resp_send_chunk(r,(const char*)start,n);if(e!=ESP_OK)return e;start+=n;}
 return httpd_resp_send_chunk(r,NULL,0);
}
static esp_err_t serve_lab(httpd_req_t *r){
 if(strcmp(r->uri,"/lab/ui/")==0||strcmp(r->uri,"/lab/ui/dream.html")==0){httpd_resp_set_status(r,"302 Found");httpd_resp_set_hdr(r,"Location","/prisma-psycho-cam");return httpd_resp_send(r,NULL,0);}
 if(strcmp(r->uri,"/lab/ui/dreamnet.mjs")==0){
  char encoding[128]={0},match[64]={0};bool gz=httpd_req_get_hdr_value_str(r,"Accept-Encoding",encoding,sizeof(encoding))==ESP_OK&&strstr(encoding,"gzip")&&!strstr(encoding,"gzip;q=0");
  const char *tag=gz?"\"" APP_BUILD "-gpu-gz\"":"\"" APP_BUILD "-gpu-js\"";
  httpd_resp_set_hdr(r,"ETag",tag);httpd_resp_set_hdr(r,"Vary","Accept-Encoding");httpd_resp_set_hdr(r,"Cache-Control","no-cache");
  if(httpd_req_get_hdr_value_str(r,"If-None-Match",match,sizeof(match))==ESP_OK&&strcmp(match,tag)==0){httpd_resp_set_status(r,"304 Not Modified");return httpd_resp_send(r,NULL,0);}
  httpd_resp_set_type(r,"application/javascript; charset=utf-8");if(gz){httpd_resp_set_hdr(r,"Content-Encoding","gzip");return httpd_resp_send(r,(const char*)dreamnet_gz_start,dreamnet_gz_end-dreamnet_gz_start);}
  return httpd_resp_send(r,(const char*)dreamnet_start,dreamnet_end-dreamnet_start);
 }
 if(strcmp(r->uri,"/lab/models/bbc1049/pandas.dnw")==0)return serve_model(r,pandas_start,pandas_end);
 if(strcmp(r->uri,"/lab/models/bbc1049/four.dnw")==0)return serve_model(r,four_start,four_end);
 if(strcmp(r->uri,"/lab/models/bbc1049/eyeballs.dnw")==0)return serve_model(r,eyeballs_start,eyeballs_end);
 for(size_t i=0;i<sizeof(lab_assets)/sizeof(lab_assets[0]);i++){
  const lab_asset_t *a=&lab_assets[i];if(strcmp(r->uri,a->uri)==0||(strcmp(r->uri,"/prisma-psycho-cam")==0&&strcmp(a->uri,"/lab/ui/dream.html")==0)){httpd_resp_set_type(r,a->mime);httpd_resp_set_hdr(r,"Cache-Control","no-store");return httpd_resp_send(r,(const char*)a->data,a->size);}
 }
 return httpd_resp_send_err(r,HTTPD_404_NOT_FOUND,"Lab asset not found");
}
esp_err_t lab_web_register(httpd_handle_t server){httpd_uri_t u={.uri="/lab/*",.method=HTTP_GET,.handler=serve_lab};esp_err_t e=httpd_register_uri_handler(server,&u);if(e!=ESP_OK)return e;u.uri="/prisma-psycho-cam";return httpd_register_uri_handler(server,&u);}
