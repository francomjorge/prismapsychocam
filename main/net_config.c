#include "net_config.h"
#include "esp_wifi.h"
#include "esp_event.h"
#include "esp_timer.h"
#include "esp_log.h"
#include "esp_system.h"
#include "nvs.h"
#include "cJSON.h"
#include <string.h>
#include <stdio.h>
#include <ctype.h>
#include <stdlib.h>
#include "app.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
static const char *TAG="PSYCHO_NET";
static esp_netif_t *station;
static esp_timer_handle_t retry_timer,reboot_timer,lan_timer;
static char ssid[33],password[64],saved_host[33];
static bool configured,force_ap;
static uint8_t ap_channel=6;
static int8_t tx_limit=80;
static uint32_t sta_disconnects,ap_disconnects,sta_retries;
static uint16_t last_sta_reason;
static uint32_t ap_start_ms,last_association_ms,last_dhcp_ms;
uint32_t net_config_ap_start_ms(void){return ap_start_ms;}
uint32_t net_config_last_association_ms(void){return last_association_ms;}
uint32_t net_config_last_dhcp_ms(void){return last_dhcp_ms;}
bool net_config_use_sta(void){return configured&&!force_ap;}
uint8_t net_config_channel(void){return ap_channel;}
int8_t net_config_tx_power(void){return tx_limit;}
uint32_t net_config_sta_disconnects(void){return sta_disconnects;}
uint32_t net_config_ap_disconnects(void){return ap_disconnects;}
uint16_t net_config_last_sta_reason(void){return last_sta_reason;}
uint32_t net_config_sta_retries(void){return sta_retries;}
static bool valid_channel(int n){return n==1||n==6||n==11;}
static bool valid_power(int n){return n==44||n==60||n==72||n==80;}
void net_config_radio_apply(bool use_sta){
 esp_err_t e=esp_wifi_set_ps(WIFI_PS_NONE);if(e!=ESP_OK)ESP_LOGW(TAG,"PS_NONE: %s",esp_err_to_name(e));
 e=esp_wifi_set_bandwidth(WIFI_IF_AP,WIFI_BW_HT20);if(e!=ESP_OK)ESP_LOGW(TAG,"AP HT20: %s",esp_err_to_name(e));
 if(use_sta){e=esp_wifi_set_bandwidth(WIFI_IF_STA,WIFI_BW_HT20);if(e!=ESP_OK)ESP_LOGW(TAG,"STA HT20: %s",esp_err_to_name(e));}
 wifi_country_t country={0};int8_t requested=tx_limit,actual=0;
 // Respect current country/driver limit, never change regulatory country to raise power.
 if(esp_wifi_get_country(&country)==ESP_OK&&country.max_tx_power>0&&country.max_tx_power*4<requested)requested=country.max_tx_power*4;
 e=esp_wifi_set_max_tx_power(requested);esp_wifi_get_max_tx_power(&actual);ESP_LOGI(TAG,"radio mode=%s channel=%u requested=%d effective=%d (quarter dBm) status=%s",use_sta?"APSTA":"AP",ap_channel,requested,actual,esp_err_to_name(e));
}
static unsigned retry_ms=2000;
static portMUX_TYPE scan_lock=portMUX_INITIALIZER_UNLOCKED;
static net_scan_view_t scan_view={0};
static bool scan_active=false;
static volatile bool sta_associated=false;
static volatile bool lan_only=false;
static volatile bool saving=false;
static bool scan_busy(void){portENTER_CRITICAL(&scan_lock);bool b=scan_active;portEXIT_CRITICAL(&scan_lock);return b;}
static volatile bool sta_has_ip=false;
bool net_config_sta_ip(char ip[16]){
 ip[0]=0;esp_netif_ip_info_t i={0};
 if(!sta_has_ip||!station||esp_netif_get_ip_info(station,&i)!=ESP_OK||!i.ip.addr)return false;
 snprintf(ip,16,IPSTR,IP2STR(&i.ip));return true;
}
void net_config_scan_snapshot(net_scan_view_t *out){
 portENTER_CRITICAL(&scan_lock);memcpy(out,&scan_view,sizeof(*out));portEXIT_CRITICAL(&scan_lock);
}
static void scan_worker(void *unused){
 (void)unused;net_scan_view_t result={.state=3,.error=ESP_FAIL};
 wifi_mode_t prior=WIFI_MODE_NULL;esp_err_t e=esp_wifi_get_mode(&prior);
 bool temporary=false;
 if(e!=ESP_OK)goto finish;
 if(prior==WIFI_MODE_AP){
  if(!station){station=esp_netif_create_default_wifi_sta();if(!station){e=ESP_ERR_NO_MEM;goto finish;}esp_netif_set_hostname(station,app_hostname());}
  e=esp_wifi_set_mode(WIFI_MODE_APSTA);if(e!=ESP_OK)goto finish;temporary=true;
 }
 wifi_scan_config_t cfg={.show_hidden=false,.scan_type=WIFI_SCAN_TYPE_ACTIVE,.scan_time.active={.min=30,.max=60}};
 e=esp_wifi_scan_start(&cfg,true);if(e==ESP_OK){
  wifi_ap_record_t *records=calloc(NET_SCAN_MAX,sizeof(*records));uint16_t count=NET_SCAN_MAX;
  if(!records){esp_wifi_clear_ap_list();e=ESP_ERR_NO_MEM;}
  else {e=esp_wifi_scan_get_ap_records(&count,records);
   if(e==ESP_OK)for(int j=0;j<count;j++){
    if(!records[j].ssid[0]) { continue; }
    bool duplicate=false;
    for(int k=0;k<result.count;k++)if(!strncmp(result.items[k].ssid,(char*)records[j].ssid,32))duplicate=true;
    if(duplicate) { continue; }
    net_scan_item_t *item=&result.items[result.count++];
    memcpy(item->ssid,records[j].ssid,32);item->ssid[32]=0;item->rssi=records[j].rssi;item->open=records[j].authmode==WIFI_AUTH_OPEN;
   }free(records);
  }
 }
 finish:
 if(temporary){esp_err_t restore=esp_wifi_set_mode(WIFI_MODE_AP);if(e==ESP_OK)e=restore;net_config_radio_apply(false);}
 result.error=e;result.state=e==ESP_OK?2:3;
 portENTER_CRITICAL(&scan_lock);scan_view=result;scan_active=false;portEXIT_CRITICAL(&scan_lock);
 ESP_LOGI(TAG,"Scan complete: %s / %d networks",esp_err_to_name(e),result.count);vTaskDelete(NULL);
}
esp_err_t net_config_scan_start(void){
 if(!network_ready||stream_clients||saving||(net_config_use_sta()&&!sta_has_ip))return ESP_ERR_INVALID_STATE;
 portENTER_CRITICAL(&scan_lock);
 if(scan_active){portEXIT_CRITICAL(&scan_lock);return ESP_ERR_INVALID_STATE;}
 scan_active=true;scan_view=(net_scan_view_t){.state=1};portEXIT_CRITICAL(&scan_lock);
 if(xTaskCreate(scan_worker,"wifi_scan",5120,NULL,3,NULL)!=pdPASS){
  portENTER_CRITICAL(&scan_lock);scan_active=false;scan_view.state=3;scan_view.error=ESP_ERR_NO_MEM;portEXIT_CRITICAL(&scan_lock);return ESP_ERR_NO_MEM;
 }return ESP_OK;
}
static bool valid_host(const char *s){size_t n=s?strlen(s):0;if(!n||n>32||s[0]=='-'||s[n-1]=='-')return false;for(size_t i=0;i<n;i++)if(!((s[i]>='a'&&s[i]<='z')||(s[i]>='0'&&s[i]<='9')||s[i]=='-'))return false;return true;}
esp_err_t net_config_load(char hostname[33],const char *fallback){
 strlcpy(hostname,fallback,33);nvs_handle_t h;esp_err_t e=nvs_open("psycho_net",NVS_READONLY,&h);if(e==ESP_ERR_NVS_NOT_FOUND)return ESP_OK;if(e!=ESP_OK)return e;
 size_t n=sizeof(saved_host);if(nvs_get_str(h,"host",saved_host,&n)==ESP_OK&&valid_host(saved_host))strlcpy(hostname,saved_host,33);
 n=sizeof(ssid);if(nvs_get_str(h,"ssid",ssid,&n)==ESP_OK&&ssid[0]){n=sizeof(password);configured=nvs_get_str(h,"pass",password,&n)==ESP_OK;}uint8_t v=0;if(nvs_get_u8(h,"ap_channel",&v)==ESP_OK&&valid_channel(v))ap_channel=v;if(nvs_get_u8(h,"ap_only",&v)==ESP_OK)force_ap=v!=0;if(nvs_get_u8(h,"tx_limit",&v)==ESP_OK&&valid_power(v))tx_limit=(int8_t)v;nvs_close(h);return ESP_OK;
}
static void schedule_retry(unsigned ms){if(retry_timer&&!esp_timer_is_active(retry_timer))esp_timer_start_once(retry_timer,(uint64_t)ms*1000);}
static void retry(void *arg){
 (void)arg;if(!net_config_use_sta()||sta_has_ip||saving)return;
 if(scan_busy()){schedule_retry(2000);return;}
 wifi_mode_t mode=WIFI_MODE_NULL;esp_wifi_get_mode(&mode);
 if(mode==WIFI_MODE_STA&&!lan_only){esp_err_t m=esp_wifi_set_mode(WIFI_MODE_APSTA);if(m!=ESP_OK){ESP_LOGW(TAG,"Recovery AP: %s",esp_err_to_name(m));schedule_retry(5000);return;}}
 if(sta_associated)return;
 sta_retries++;esp_err_t e=esp_wifi_connect();ESP_LOGI(TAG,"STA connect request: %s",esp_err_to_name(e));if(e!=ESP_OK)schedule_retry(15000);
}
static void lan_ready(void *arg){
 (void)arg;if(!sta_has_ip||!net_config_use_sta()||saving)return;
 if(scan_busy()){esp_timer_start_once(lan_timer,2000000);return;}
 // Do not keep an open AP running after a verified DHCP lease.
 wifi_mode_t mode=WIFI_MODE_NULL;esp_wifi_get_mode(&mode);
 if(mode==WIFI_MODE_APSTA){esp_err_t e=esp_wifi_set_mode(WIFI_MODE_STA);lan_only=e==ESP_OK;ESP_LOGI(TAG,"LAN only: %s",esp_err_to_name(e));}
}
static void reboot(void *arg){(void)arg;esp_restart();}
static void event(void *arg,esp_event_base_t base,int32_t id,void *data){(void)arg;
 if(base==WIFI_EVENT&&id==WIFI_EVENT_AP_START)ap_start_ms=(uint32_t)(esp_timer_get_time()/1000);
 if(base==WIFI_EVENT&&id==WIFI_EVENT_AP_STACONNECTED){last_association_ms=(uint32_t)(esp_timer_get_time()/1000);last_dhcp_ms=0;}
 if(base==IP_EVENT&&id==IP_EVENT_AP_STAIPASSIGNED)last_dhcp_ms=(uint32_t)(esp_timer_get_time()/1000);
 if(base==WIFI_EVENT&&id==WIFI_EVENT_AP_STADISCONNECTED)ap_disconnects++;
 if(base==WIFI_EVENT&&id==WIFI_EVENT_STA_CONNECTED){sta_associated=true;last_sta_reason=0;}
 if(base==WIFI_EVENT&&id==WIFI_EVENT_STA_DISCONNECTED){sta_has_ip=false;sta_associated=false;lan_only=false;sta_disconnects++;if(data)last_sta_reason=((wifi_event_sta_disconnected_t*)data)->reason;ESP_LOGW(TAG,"STA disconnected reason=%u",(unsigned)last_sta_reason);if(lan_timer&&esp_timer_is_active(lan_timer))esp_timer_stop(lan_timer);}
 if(base==WIFI_EVENT&&id==WIFI_EVENT_STA_START&&net_config_use_sta()&&retry_timer&&!esp_timer_is_active(retry_timer))esp_timer_start_once(retry_timer,1500000);
 if(base==WIFI_EVENT&&id==WIFI_EVENT_STA_DISCONNECTED&&net_config_use_sta()&&retry_timer){schedule_retry(retry_ms);retry_ms=retry_ms<15000?15000:30000;}
 if(base==IP_EVENT&&id==IP_EVENT_STA_LOST_IP){sta_has_ip=false;lan_only=false;if(lan_timer&&esp_timer_is_active(lan_timer))esp_timer_stop(lan_timer);schedule_retry(2000);}
 if(base==IP_EVENT&&id==IP_EVENT_STA_GOT_IP){sta_has_ip=true;sta_associated=true;if(esp_timer_is_active(retry_timer))esp_timer_stop(retry_timer);retry_ms=2000;char ip[16];net_config_sta_ip(ip);ESP_LOGI(TAG,"STA DHCP IP %s",ip);if(lan_timer&&!esp_timer_is_active(lan_timer))esp_timer_start_once(lan_timer,8000000);}
}
esp_err_t net_config_sta_prepare(esp_netif_t *sta){
 station=sta;esp_timer_create_args_t a={.callback=retry,.name="sta_retry"};esp_err_t e=esp_timer_create(&a,&retry_timer);if(e!=ESP_OK)return e;
 a.callback=lan_ready;a.name="lan_ready";if((e=esp_timer_create(&a,&lan_timer))!=ESP_OK)return e;
 a.callback=reboot;a.name="net_reboot";if((e=esp_timer_create(&a,&reboot_timer))!=ESP_OK)return e;
 if((e=esp_event_handler_register(WIFI_EVENT,ESP_EVENT_ANY_ID,event,NULL))!=ESP_OK)return e;
 if((e=esp_event_handler_register(IP_EVENT,ESP_EVENT_ANY_ID,event,NULL))!=ESP_OK)return e;
 if(net_config_use_sta()){wifi_config_t c={0};memcpy(c.sta.ssid,ssid,strlen(ssid));memcpy(c.sta.password,password,strlen(password));c.sta.pmf_cfg.capable=true;return esp_wifi_set_config(WIFI_IF_STA,&c);}return ESP_OK;
}
static esp_err_t get(httpd_req_t *r){char ip[16]="";net_config_sta_ip(ip);cJSON *j=cJSON_CreateObject();if(!j)return ESP_FAIL;cJSON_AddStringToObject(j,"sta_ip",ip);cJSON_AddStringToObject(j,"sta_ssid",ssid);cJSON_AddStringToObject(j,"hostname",app_hostname());cJSON_AddBoolToObject(j,"configured",configured);cJSON_AddBoolToObject(j,"sta_associated",sta_associated);cJSON_AddBoolToObject(j,"sta_connected",sta_has_ip);cJSON_AddNumberToObject(j,"sta_reason",last_sta_reason);cJSON_AddNumberToObject(j,"sta_retries",sta_retries);cJSON_AddBoolToObject(j,"saving",saving);cJSON_AddBoolToObject(j,"ap_only",force_ap);cJSON_AddNumberToObject(j,"ap_channel",ap_channel);cJSON_AddNumberToObject(j,"tx_limit",tx_limit);int8_t power=0;wifi_mode_t mode=WIFI_MODE_NULL;uint8_t channel=0;wifi_second_chan_t second;esp_wifi_get_mode(&mode);esp_wifi_get_channel(&channel,&second);esp_wifi_get_max_tx_power(&power);cJSON_AddNumberToObject(j,"tx_effective",power);cJSON_AddNumberToObject(j,"actual_channel",channel);cJSON_AddStringToObject(j,"mode",mode==WIFI_MODE_AP?"AP":mode==WIFI_MODE_APSTA?"AP+STA":mode==WIFI_MODE_STA?"STA":"OTHER");char *s=cJSON_PrintUnformatted(j);cJSON_Delete(j);if(!s)return ESP_FAIL;httpd_resp_set_type(r,"application/json");httpd_resp_set_hdr(r,"Cache-Control","no-store");esp_err_t e=httpd_resp_sendstr(r,s);free(s);return e;}
static esp_err_t save(httpd_req_t *r){
 if(saving||scan_busy()){httpd_resp_set_status(r,"409 Conflict");return httpd_resp_sendstr(r,"Wait until scan or restart completes");}
 // Explicit JSON only, no credentials echoed or logged. AP is intentionally open; trusted setup network only.
 char type[64];if(httpd_req_get_hdr_value_str(r,"Content-Type",type,sizeof(type))!=ESP_OK||strncmp(type,"application/json",16)!=0)return httpd_resp_send_err(r,HTTPD_400_BAD_REQUEST,"JSON required");
 if(r->content_len==0||r->content_len>512)return httpd_resp_send_err(r,HTTPD_400_BAD_REQUEST,"invalid length");
 char b[513];size_t n=0;while(n<r->content_len){int k=httpd_req_recv(r,b+n,r->content_len-n);if(k<=0)return ESP_FAIL;n+=k;}b[n]=0;
 cJSON *j=cJSON_ParseWithLength(b,n+1);if(!j)return httpd_resp_send_err(r,HTTPD_400_BAD_REQUEST,"invalid JSON");
 cJSON *h=cJSON_GetObjectItemCaseSensitive(j,"hostname"),*s=cJSON_GetObjectItemCaseSensitive(j,"ssid"),*p=cJSON_GetObjectItemCaseSensitive(j,"password"),*f=cJSON_GetObjectItemCaseSensitive(j,"forget");
 if(!cJSON_IsString(h)||!valid_host(h->valuestring)||!cJSON_IsString(s)||(!s->valuestring[0]&&!cJSON_IsTrue(f))||strlen(s->valuestring)>32||!cJSON_IsString(p)||strlen(p->valuestring)>63||(strlen(p->valuestring)>0&&strlen(p->valuestring)<8)){cJSON_Delete(j);return httpd_resp_send_err(r,HTTPD_400_BAD_REQUEST,"invalid settings");}
 saving=true;nvs_handle_t nv;esp_err_t e=nvs_open("psycho_net",NVS_READWRITE,&nv);if(e==ESP_OK){e=nvs_set_str(nv,"host",h->valuestring);if(e==ESP_OK)e=nvs_set_str(nv,"ssid",s->valuestring);if(e==ESP_OK)e=nvs_set_str(nv,"pass",p->valuestring);if(e==ESP_OK)e=nvs_set_u8(nv,"ap_only",0);if(e==ESP_OK)e=nvs_commit(nv);nvs_close(nv);}cJSON_Delete(j);if(e!=ESP_OK){saving=false;return httpd_resp_send_err(r,HTTPD_500_INTERNAL_SERVER_ERROR,"save failed");}
 ESP_LOGI(TAG,"Wi-Fi settings committed to NVS; restarting after HTTP acknowledgement");
 httpd_resp_set_type(r,"application/json");httpd_resp_set_hdr(r,"Cache-Control","no-store");esp_err_t response=httpd_resp_sendstr(r,"{\"saved\":true,\"reboot\":true}");
 if(esp_timer_start_once(reboot_timer,3000000)!=ESP_OK){saving=false;ESP_LOGE(TAG,"Settings saved; restart manually");}return response;
}
static esp_err_t radio_save(httpd_req_t *r){
 if(saving||scan_busy()){httpd_resp_set_status(r,"409 Conflict");return httpd_resp_sendstr(r,"Wait until scan or restart completes");}
 char type[64];if(httpd_req_get_hdr_value_str(r,"Content-Type",type,sizeof(type))!=ESP_OK||strncmp(type,"application/json",16)!=0)return httpd_resp_send_err(r,HTTPD_400_BAD_REQUEST,"JSON required");
 if(r->content_len==0||r->content_len>256)return httpd_resp_send_err(r,HTTPD_400_BAD_REQUEST,"invalid length");
 char b[257];size_t n=0;while(n<r->content_len){int k=httpd_req_recv(r,b+n,r->content_len-n);if(k<=0)return ESP_FAIL;n+=k;}b[n]=0;
 cJSON *j=cJSON_ParseWithLength(b,n+1);if(!j)return httpd_resp_send_err(r,HTTPD_400_BAD_REQUEST,"invalid JSON");
 cJSON *ch=cJSON_GetObjectItemCaseSensitive(j,"ap_channel"),*pw=cJSON_GetObjectItemCaseSensitive(j,"tx_limit"),*only=cJSON_GetObjectItemCaseSensitive(j,"ap_only");
 if(!cJSON_IsNumber(ch)||ch->valuedouble!=ch->valueint||!valid_channel(ch->valueint)||!cJSON_IsNumber(pw)||pw->valuedouble!=pw->valueint||!valid_power(pw->valueint)||!cJSON_IsBool(only)){cJSON_Delete(j);return httpd_resp_send_err(r,HTTPD_400_BAD_REQUEST,"invalid radio settings");}
 nvs_handle_t h;esp_err_t e=nvs_open("psycho_net",NVS_READWRITE,&h);if(e==ESP_OK){e=nvs_set_u8(h,"ap_channel",(uint8_t)ch->valueint);if(e==ESP_OK)e=nvs_set_u8(h,"tx_limit",(uint8_t)pw->valueint);if(e==ESP_OK)e=nvs_set_u8(h,"ap_only",cJSON_IsTrue(only)?1:0);if(e==ESP_OK)e=nvs_commit(h);nvs_close(h);}cJSON_Delete(j);
 if(e!=ESP_OK)return httpd_resp_send_err(r,HTTPD_500_INTERNAL_SERVER_ERROR,"radio save failed");
 if(esp_timer_start_once(reboot_timer,1500000)!=ESP_OK)return httpd_resp_send_err(r,HTTPD_500_INTERNAL_SERVER_ERROR,"saved; restart manually");
 httpd_resp_set_type(r,"application/json");return httpd_resp_sendstr(r,"{\"saved\":true,\"reboot\":true}");
}
static esp_err_t scan_begin(httpd_req_t *r){
 esp_err_t e=net_config_scan_start();
 if(e!=ESP_OK){httpd_resp_set_status(r,"409 Conflict");return httpd_resp_sendstr(r,"Stop video first or wait for the current scan.");}
 httpd_resp_set_type(r,"application/json");httpd_resp_set_hdr(r,"Cache-Control","no-store");return httpd_resp_sendstr(r,"{\"state\":1}");
}
static esp_err_t scan_results(httpd_req_t *r){
 net_scan_view_t view;net_config_scan_snapshot(&view);
 cJSON *j=cJSON_CreateObject();if(!j)return ESP_FAIL;
 cJSON_AddNumberToObject(j,"state",view.state);cJSON_AddStringToObject(j,"error",esp_err_to_name(view.error));
 cJSON *a=cJSON_AddArrayToObject(j,"networks");if(!a){cJSON_Delete(j);return ESP_FAIL;}
 for(int i=0;i<view.count;i++){cJSON *o=cJSON_CreateObject();if(!o){cJSON_Delete(j);return ESP_FAIL;}cJSON_AddItemToArray(a,o);cJSON_AddStringToObject(o,"ssid",view.items[i].ssid);cJSON_AddNumberToObject(o,"rssi",view.items[i].rssi);cJSON_AddBoolToObject(o,"open",view.items[i].open);}
 char *s=cJSON_PrintUnformatted(j);cJSON_Delete(j);if(!s)return ESP_FAIL;
 httpd_resp_set_type(r,"application/json");httpd_resp_set_hdr(r,"Cache-Control","no-store");esp_err_t e=httpd_resp_sendstr(r,s);free(s);return e;
}
esp_err_t net_config_register(httpd_handle_t server){httpd_uri_t g={.uri="/api/network",.method=HTTP_GET,.handler=get},p={.uri="/api/network",.method=HTTP_POST,.handler=save};esp_err_t e=httpd_register_uri_handler(server,&g);if(e==ESP_OK)e=httpd_register_uri_handler(server,&p);if(e==ESP_OK){p.uri="/api/network/radio";p.handler=radio_save;e=httpd_register_uri_handler(server,&p);}if(e==ESP_OK){p.uri="/api/network/scan";p.handler=scan_begin;e=httpd_register_uri_handler(server,&p);}if(e==ESP_OK){g.uri="/api/network/scan";g.handler=scan_results;e=httpd_register_uri_handler(server,&g);}return e;}
