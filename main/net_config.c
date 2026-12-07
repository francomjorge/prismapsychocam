#include "net_config.h"
#include "esp_wifi.h"
#include "esp_event.h"
#include "esp_timer.h"
#include "esp_log.h"
#include "esp_system.h"
#include "nvs.h"
#include "cJSON.h"
#include <string.h>
#include <ctype.h>
#include <stdlib.h>
static const char *TAG="PSYCHO_NET";
static esp_netif_t *station;
static esp_timer_handle_t retry_timer,reboot_timer;
static char ssid[33],password[64],saved_host[33];
static bool configured;
static unsigned retry_ms=2000;
static bool valid_host(const char *s){size_t n=s?strlen(s):0;if(!n||n>32||s[0]=='-'||s[n-1]=='-')return false;for(size_t i=0;i<n;i++)if(!((s[i]>='a'&&s[i]<='z')||(s[i]>='0'&&s[i]<='9')||s[i]=='-'))return false;return true;}
esp_err_t net_config_load(char hostname[33],const char *fallback){
 strlcpy(hostname,fallback,33);nvs_handle_t h;esp_err_t e=nvs_open("psycho_net",NVS_READONLY,&h);if(e==ESP_ERR_NVS_NOT_FOUND)return ESP_OK;if(e!=ESP_OK)return e;
 size_t n=sizeof(saved_host);if(nvs_get_str(h,"host",saved_host,&n)==ESP_OK&&valid_host(saved_host))strlcpy(hostname,saved_host,33);
 n=sizeof(ssid);if(nvs_get_str(h,"ssid",ssid,&n)==ESP_OK&&ssid[0]){n=sizeof(password);configured=nvs_get_str(h,"pass",password,&n)==ESP_OK;}nvs_close(h);return ESP_OK;
}
static void retry(void *arg){(void)arg;if(configured)esp_wifi_connect();}
static void reboot(void *arg){(void)arg;esp_restart();}
static void event(void *arg,esp_event_base_t base,int32_t id,void *data){(void)arg;(void)data;
 if(base==WIFI_EVENT&&id==WIFI_EVENT_STA_START&&configured)esp_wifi_connect();
 if(base==WIFI_EVENT&&id==WIFI_EVENT_STA_DISCONNECTED&&configured){if(!esp_timer_is_active(retry_timer))esp_timer_start_once(retry_timer,(uint64_t)retry_ms*1000);retry_ms=retry_ms<15000?retry_ms*2:30000;}
 if(base==IP_EVENT&&id==IP_EVENT_STA_GOT_IP){if(esp_timer_is_active(retry_timer))esp_timer_stop(retry_timer);retry_ms=2000;}
}
esp_err_t net_config_sta_prepare(esp_netif_t *sta){
 station=sta;esp_timer_create_args_t a={.callback=retry,.name="sta_retry"};esp_err_t e=esp_timer_create(&a,&retry_timer);if(e!=ESP_OK)return e;
 a.callback=reboot;a.name="net_reboot";if((e=esp_timer_create(&a,&reboot_timer))!=ESP_OK)return e;
 if((e=esp_event_handler_register(WIFI_EVENT,ESP_EVENT_ANY_ID,event,NULL))!=ESP_OK)return e;
 if((e=esp_event_handler_register(IP_EVENT,IP_EVENT_STA_GOT_IP,event,NULL))!=ESP_OK)return e;
 if(configured){wifi_config_t c={0};memcpy(c.sta.ssid,ssid,strlen(ssid));memcpy(c.sta.password,password,strlen(password));c.sta.pmf_cfg.capable=true;return esp_wifi_set_config(WIFI_IF_STA,&c);}return ESP_OK;
}
static esp_err_t get(httpd_req_t *r){esp_netif_ip_info_t i={0};char ip[16]="";if(station&&esp_netif_get_ip_info(station,&i)==ESP_OK&&i.ip.addr)snprintf(ip,sizeof(ip),IPSTR,IP2STR(&i.ip));cJSON *j=cJSON_CreateObject();if(!j)return ESP_FAIL;cJSON_AddStringToObject(j,"sta_ip",ip);cJSON_AddStringToObject(j,"sta_ssid",ssid);cJSON_AddBoolToObject(j,"configured",configured);char *s=cJSON_PrintUnformatted(j);cJSON_Delete(j);if(!s)return ESP_FAIL;httpd_resp_set_type(r,"application/json");httpd_resp_set_hdr(r,"Cache-Control","no-store");esp_err_t e=httpd_resp_sendstr(r,s);free(s);return e;}
static esp_err_t save(httpd_req_t *r){
 // Explicit JSON only, no credentials echoed or logged. AP is intentionally open; trusted setup network only.
 char type[64];if(httpd_req_get_hdr_value_str(r,"Content-Type",type,sizeof(type))!=ESP_OK||strncmp(type,"application/json",16)!=0)return httpd_resp_send_err(r,HTTPD_400_BAD_REQUEST,"JSON required");
 if(r->content_len==0||r->content_len>512)return httpd_resp_send_err(r,HTTPD_400_BAD_REQUEST,"invalid length");
 char b[513];size_t n=0;while(n<r->content_len){int k=httpd_req_recv(r,b+n,r->content_len-n);if(k<=0)return ESP_FAIL;n+=k;}b[n]=0;
 cJSON *j=cJSON_ParseWithLength(b,n+1);if(!j)return httpd_resp_send_err(r,HTTPD_400_BAD_REQUEST,"invalid JSON");
 cJSON *h=cJSON_GetObjectItemCaseSensitive(j,"hostname"),*s=cJSON_GetObjectItemCaseSensitive(j,"ssid"),*p=cJSON_GetObjectItemCaseSensitive(j,"password");
 if(!cJSON_IsString(h)||!valid_host(h->valuestring)||!cJSON_IsString(s)||strlen(s->valuestring)>32||!cJSON_IsString(p)||strlen(p->valuestring)>63||(strlen(p->valuestring)>0&&strlen(p->valuestring)<8)){cJSON_Delete(j);return httpd_resp_send_err(r,HTTPD_400_BAD_REQUEST,"invalid settings");}
 nvs_handle_t nv;esp_err_t e=nvs_open("psycho_net",NVS_READWRITE,&nv);if(e==ESP_OK){e=nvs_set_str(nv,"host",h->valuestring);if(e==ESP_OK)e=nvs_set_str(nv,"ssid",s->valuestring);if(e==ESP_OK)e=nvs_set_str(nv,"pass",p->valuestring);if(e==ESP_OK)e=nvs_commit(nv);nvs_close(nv);}cJSON_Delete(j);if(e!=ESP_OK)return httpd_resp_send_err(r,HTTPD_500_INTERNAL_SERVER_ERROR,"save failed");
 if(esp_timer_start_once(reboot_timer,1500000)!=ESP_OK)return httpd_resp_send_err(r,HTTPD_500_INTERNAL_SERVER_ERROR,"saved; restart manually");
 httpd_resp_set_type(r,"application/json");return httpd_resp_sendstr(r,"{\"saved\":true,\"reboot\":true}");
}
esp_err_t net_config_register(httpd_handle_t server){httpd_uri_t g={.uri="/api/network",.method=HTTP_GET,.handler=get},p={.uri="/api/network",.method=HTTP_POST,.handler=save};esp_err_t e=httpd_register_uri_handler(server,&g);return e==ESP_OK?httpd_register_uri_handler(server,&p):e;}
