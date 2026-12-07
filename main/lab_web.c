#include "lab_web.h"
#include <string.h>
typedef struct {const char *uri,*mime;const unsigned char *data;size_t size;} lab_asset_t;
#include "lab_assets.inc"
static esp_err_t serve_lab(httpd_req_t *r){
 for(size_t i=0;i<sizeof(lab_assets)/sizeof(lab_assets[0]);i++){
  const lab_asset_t *a=&lab_assets[i];if(strcmp(r->uri,a->uri)==0){httpd_resp_set_type(r,a->mime);httpd_resp_set_hdr(r,"Cache-Control","no-store");return httpd_resp_send(r,(const char*)a->data,a->size);}
 }
 return httpd_resp_send_err(r,HTTPD_404_NOT_FOUND,"Lab asset not found");
}
esp_err_t lab_web_register(httpd_handle_t server){httpd_uri_t u={.uri="/lab/*",.method=HTTP_GET,.handler=serve_lab};return httpd_register_uri_handler(server,&u);}
