#include "camera_controls.h"
#include "cJSON.h"
#include <stdio.h>
#include <string.h>
static esp_err_t read_controls(httpd_req_t *r){
 camera_controls_t c;if(camera_controls_get(&c)!=ESP_OK)return httpd_resp_send_err(r,HTTPD_500_INTERNAL_SERVER_ERROR,"camera unavailable");
 char b[320];snprintf(b,sizeof(b),"{\"quality\":%d,\"brightness\":%d,\"contrast\":%d,\"saturation\":%d,\"exposure\":%d,\"auto_exposure\":%d,\"hmirror\":%d,\"vflip\":%d,\"width\":640,\"height\":480}",c.quality,c.brightness,c.contrast,c.saturation,c.exposure,c.auto_exposure,c.hmirror,c.vflip);
 httpd_resp_set_type(r,"application/json");httpd_resp_set_hdr(r,"Cache-Control","no-store");return httpd_resp_sendstr(r,b);
}
static esp_err_t write_control(httpd_req_t *r){
 char type[64];if(httpd_req_get_hdr_value_str(r,"Content-Type",type,sizeof(type))!=ESP_OK||strncmp(type,"application/json",16))return httpd_resp_send_err(r,HTTPD_400_BAD_REQUEST,"JSON required");
 if(!r->content_len||r->content_len>160)return httpd_resp_send_err(r,HTTPD_400_BAD_REQUEST,"invalid length");
 char b[161];size_t n=0;while(n<r->content_len){int k=httpd_req_recv(r,b+n,r->content_len-n);if(k<=0)return ESP_FAIL;n+=k;}b[n]=0;
 cJSON *j=cJSON_ParseWithLength(b,n+1);if(!j)return httpd_resp_send_err(r,HTTPD_400_BAD_REQUEST,"invalid JSON");
 cJSON *key=cJSON_GetObjectItemCaseSensitive(j,"key"),*v=cJSON_GetObjectItemCaseSensitive(j,"value");esp_err_t e=ESP_ERR_INVALID_ARG;
 if(cJSON_IsString(key)&&cJSON_IsNumber(v)&&v->valuedouble==v->valueint)e=camera_control_set(key->valuestring,v->valueint);
 cJSON_Delete(j);if(e!=ESP_OK)return httpd_resp_send_err(r,e==ESP_ERR_INVALID_ARG?HTTPD_400_BAD_REQUEST:HTTPD_500_INTERNAL_SERVER_ERROR,esp_err_to_name(e));return read_controls(r);
}
esp_err_t camera_controls_register(httpd_handle_t server){httpd_uri_t g={.uri="/api/camera",.method=HTTP_GET,.handler=read_controls},p={.uri="/api/camera",.method=HTTP_POST,.handler=write_control};esp_err_t e=httpd_register_uri_handler(server,&g);return e==ESP_OK?httpd_register_uri_handler(server,&p):e;}
