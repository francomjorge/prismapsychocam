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
static esp_timer_handle_t reboot_timer;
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
static portMUX_TYPE scan_lock=portMUX_INITIALIZER_UNLOCKED;
static net_scan_view_t scan_view={0};
static bool scan_active=false;
static volatile bool sta_associated=false,sta_started=false,ap_active=false,connecting=false;
static bool radio_busy=false;
static volatile bool sta_has_ip=false;
bool net_config_ap_active(void){return ap_active;}
static volatile bool saving=false;
static volatile int test_state=0; // 0 idle, 1 associating, 2 DHCP, 3 saved, 4 failed
static volatile int test_error=0;
static char test_ip[16];
typedef struct {char ssid[33],pass[64],host[33];} pending_wifi_t;
static bool scan_busy(void){portENTER_CRITICAL(&scan_lock);bool b=scan_active;portEXIT_CRITICAL(&scan_lock);return b;}
static bool radio_claim(void){portENTER_CRITICAL(&scan_lock);bool ok=!scan_active&&!radio_busy;if(ok)radio_busy=true;portEXIT_CRITICAL(&scan_lock);return ok;}
static void radio_release(void){portENTER_CRITICAL(&scan_lock);radio_busy=false;portEXIT_CRITICAL(&scan_lock);}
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
 esp_err_t e=ESP_OK;
 // STA is enabled in both operating modes. The scan never changes Wi-Fi mode.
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
 result.error=e;result.state=e==ESP_OK?2:3;
 portENTER_CRITICAL(&scan_lock);scan_view=result;scan_active=false;portEXIT_CRITICAL(&scan_lock);
 ESP_LOGI(TAG,"Scan complete: %s / %d networks",esp_err_to_name(e),result.count);vTaskDelete(NULL);
}
esp_err_t net_config_scan_start(void){
 if(!network_ready||stream_clients||saving)return ESP_ERR_INVALID_STATE;
 portENTER_CRITICAL(&scan_lock);
 if(scan_active||radio_busy||connecting){portEXIT_CRITICAL(&scan_lock);return ESP_ERR_INVALID_STATE;}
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
// Only this task changes the live radio mode or initiates STA connection.
// Event callbacks publish state; scan and transition operations are mutually exclusive.
static void wifi_control(void *unused){
 (void)unused;int64_t next_try=0,attempt_at=0,offline_at=0,last_mode_try=0;
 while(1){
  vTaskDelay(pdMS_TO_TICKS(250));
  if(!network_ready||!sta_started||saving||!net_config_use_sta())continue;
  int64_t now=esp_timer_get_time();char ip[16];
  bool online=net_config_sta_ip(ip);
  if(online){offline_at=0;next_try=0;connecting=false;}
  else if(!offline_at)offline_at=now;
  if(!radio_claim())continue;
  wifi_mode_t mode=WIFI_MODE_NULL;
  if(esp_wifi_get_mode(&mode)!=ESP_OK){radio_release();continue;}
  // DHCP lease is the only normal trigger to close the provisioning AP.
  if(online&&mode==WIFI_MODE_APSTA&&now-last_mode_try>=1000000){
   last_mode_try=now;
   if(net_config_sta_ip(ip)){esp_err_t e=esp_wifi_set_mode(WIFI_MODE_STA);ESP_LOGI(TAG,"LAN IP %s; stop provisioning AP: %s",ip,esp_err_to_name(e));}
  }else if(!online&&mode==WIFI_MODE_STA&&now-offline_at>=15000000&&now-last_mode_try>=2000000){
   last_mode_try=now;
   if(!net_config_sta_ip(ip)){esp_err_t e=esp_wifi_set_mode(WIFI_MODE_APSTA);ESP_LOGW(TAG,"LAN unavailable; recovery AP: %s",esp_err_to_name(e));}
  }
  // Bound the association/DHCP attempt so a bad password or unavailable router never locks setup.
  if(!online&&connecting&&now-attempt_at>=25000000){
   ESP_LOGW(TAG,"STA association/DHCP timeout");esp_wifi_disconnect();connecting=false;next_try=now+15000000;
  }
  if(!online&&!connecting&&!sta_associated&&now>=next_try){
   connecting=true;attempt_at=now;next_try=now+15000000;sta_retries++;
   esp_err_t e=esp_wifi_connect();ESP_LOGI(TAG,"STA connect request: %s",esp_err_to_name(e));if(e!=ESP_OK)connecting=false;
  }
  radio_release();
 }
}
static void reboot(void *arg){(void)arg;esp_restart();}
static void event(void *arg,esp_event_base_t base,int32_t id,void *data){(void)arg;
 if(base==WIFI_EVENT&&id==WIFI_EVENT_AP_START){ap_active=true;ap_start_ms=(uint32_t)(esp_timer_get_time()/1000);ESP_LOGI(TAG,"AP started at %u ms",(unsigned)ap_start_ms);}
 if(base==WIFI_EVENT&&id==WIFI_EVENT_AP_STOP){ap_active=false;ESP_LOGI(TAG,"Provisioning AP stopped");}
 if(base==WIFI_EVENT&&id==WIFI_EVENT_AP_STACONNECTED){last_association_ms=(uint32_t)(esp_timer_get_time()/1000);last_dhcp_ms=0;ESP_LOGI(TAG,"AP client associated at %u ms",(unsigned)last_association_ms);}
 if(base==IP_EVENT&&id==IP_EVENT_AP_STAIPASSIGNED){last_dhcp_ms=(uint32_t)(esp_timer_get_time()/1000);ESP_LOGI(TAG,"AP DHCP lease at %u ms",(unsigned)last_dhcp_ms);}
 if(base==WIFI_EVENT&&id==WIFI_EVENT_AP_STADISCONNECTED){ap_disconnects++;ESP_LOGW(TAG,"AP client disconnected; total=%u",(unsigned)ap_disconnects);}
 if(base==WIFI_EVENT&&id==WIFI_EVENT_STA_CONNECTED){sta_associated=true;last_sta_reason=0;}
 if(base==WIFI_EVENT&&id==WIFI_EVENT_STA_DISCONNECTED){sta_has_ip=false;sta_associated=false;connecting=false;sta_disconnects++;if(data)last_sta_reason=((wifi_event_sta_disconnected_t*)data)->reason;ESP_LOGW(TAG,"STA disconnected reason=%u",(unsigned)last_sta_reason);}
 if(base==WIFI_EVENT&&id==WIFI_EVENT_STA_START)sta_started=true;
 if(base==WIFI_EVENT&&id==WIFI_EVENT_STA_STOP){sta_started=false;sta_has_ip=false;sta_associated=false;connecting=false;}
 if(base==IP_EVENT&&id==IP_EVENT_STA_LOST_IP){sta_has_ip=false;connecting=true;}
 if(base==IP_EVENT&&id==IP_EVENT_STA_GOT_IP){sta_has_ip=true;sta_associated=true;connecting=false;char ip[16];net_config_sta_ip(ip);esp_err_t ps_status=esp_wifi_set_ps(WIFI_PS_NONE);wifi_ps_type_t ps=WIFI_PS_MIN_MODEM;esp_wifi_get_ps(&ps);wifi_ap_record_t peer={0};esp_err_t peer_status=esp_wifi_sta_get_ap_info(&peer);ESP_LOGI(TAG,"STA DHCP IP %s; PS=%d (%s); RSSI=%d channel=%u (peer=%s)",ip,(int)ps,esp_err_to_name(ps_status),peer.rssi,peer.primary,esp_err_to_name(peer_status));}

}
esp_err_t net_config_sta_prepare(esp_netif_t *sta){
 station=sta;esp_timer_create_args_t a={.callback=reboot,.name="net_reboot"};esp_err_t e=esp_timer_create(&a,&reboot_timer);if(e!=ESP_OK)return e;
 if((e=esp_event_handler_register(WIFI_EVENT,ESP_EVENT_ANY_ID,event,NULL))!=ESP_OK)return e;
 if((e=esp_event_handler_register(IP_EVENT,ESP_EVENT_ANY_ID,event,NULL))!=ESP_OK)return e;
 if(net_config_use_sta()){wifi_config_t c={0};memcpy(c.sta.ssid,ssid,strlen(ssid));memcpy(c.sta.password,password,strlen(password));c.sta.pmf_cfg.capable=true;e=esp_wifi_set_config(WIFI_IF_STA,&c);if(e!=ESP_OK)return e;}
 if(xTaskCreate(wifi_control,"wifi_control",4096,NULL,3,NULL)!=pdPASS)return ESP_ERR_NO_MEM;
 return ESP_OK;
}
static void test_worker(void *arg){
 pending_wifi_t *p=arg;
 esp_err_t e=ESP_OK;wifi_mode_t old_mode=WIFI_MODE_NULL;wifi_config_t old_config={0},candidate={0};
 bool had_config=esp_wifi_get_config(WIFI_IF_STA,&old_config)==ESP_OK;
 esp_wifi_get_mode(&old_mode);
 // The normal controller is paused by saving; retain AP during the trial.
 if(old_mode!=WIFI_MODE_APSTA)e=esp_wifi_set_mode(WIFI_MODE_APSTA);
 if(e==ESP_OK){
  esp_wifi_disconnect();vTaskDelay(pdMS_TO_TICKS(500));
  sta_has_ip=false;sta_associated=false;last_sta_reason=0;
  memcpy(candidate.sta.ssid,p->ssid,strlen(p->ssid));memcpy(candidate.sta.password,p->pass,strlen(p->pass));
  candidate.sta.pmf_cfg.capable=true;candidate.sta.scan_method=WIFI_ALL_CHANNEL_SCAN;
  e=esp_wifi_set_config(WIFI_IF_STA,&candidate);
  if(e==ESP_OK)e=esp_wifi_connect();
 }
 if(e==ESP_OK){
  int64_t start=esp_timer_get_time();char ip[16];
  e=ESP_ERR_TIMEOUT;
  while(esp_timer_get_time()-start<30000000){
   if(sta_associated)test_state=2;
   wifi_ap_record_t ap_info={0};
   if(net_config_sta_ip(ip)&&esp_wifi_sta_get_ap_info(&ap_info)==ESP_OK&&!strncmp((char*)ap_info.ssid,p->ssid,32)){
    strlcpy(test_ip,ip,sizeof(test_ip));e=ESP_OK;break;
   }
   if(last_sta_reason&&!sta_associated)break;
   vTaskDelay(pdMS_TO_TICKS(200));
  }
 }
 if(e==ESP_OK){
  nvs_handle_t nv;e=nvs_open("psycho_net",NVS_READWRITE,&nv);
  if(e==ESP_OK){e=nvs_set_str(nv,"host",p->host);if(e==ESP_OK)e=nvs_set_str(nv,"ssid",p->ssid);if(e==ESP_OK)e=nvs_set_str(nv,"pass",p->pass);if(e==ESP_OK)e=nvs_set_u8(nv,"ap_only",0);if(e==ESP_OK)e=nvs_commit(nv);nvs_close(nv);}
 }
 if(e==ESP_OK){
  strlcpy(ssid,p->ssid,sizeof(ssid));strlcpy(password,p->pass,sizeof(password));configured=true;force_ap=false;
  test_state=3;ESP_LOGI(TAG,"Wi-Fi trial passed, DHCP IP %s, saved",test_ip);
  // Allow the browser to receive the success acknowledgement, then always
  // restart directly in STA mode. Do not run video in the provisioning session.
  vTaskDelay(pdMS_TO_TICKS(2500));
  memset(p,0,sizeof(*p));free(p);
  ESP_LOGI(TAG,"Provisioning complete: clean restart into STA");
  esp_restart();
  vTaskDelete(NULL);return;
 }else{
  test_error=last_sta_reason?last_sta_reason:(int)e;ESP_LOGW(TAG,"Wi-Fi trial failed: %s, reason=%u",esp_err_to_name(e),(unsigned)last_sta_reason);
  esp_wifi_disconnect();vTaskDelay(pdMS_TO_TICKS(300));
  if(had_config)esp_wifi_set_config(WIFI_IF_STA,&old_config);
  sta_has_ip=false;sta_associated=false;connecting=false;test_state=4;
 }
 memset(p,0,sizeof(*p));free(p);radio_release();saving=false;vTaskDelete(NULL);
}
static esp_err_t get(httpd_req_t *r){char ip[16]="";net_config_sta_ip(ip);cJSON *j=cJSON_CreateObject();if(!j)return ESP_FAIL;cJSON_AddStringToObject(j,"sta_ip",ip);cJSON_AddStringToObject(j,"sta_ssid",ssid);cJSON_AddStringToObject(j,"hostname",app_hostname());cJSON_AddBoolToObject(j,"configured",configured);cJSON_AddBoolToObject(j,"sta_associated",sta_associated);cJSON_AddBoolToObject(j,"sta_connected",ip[0]!=0);cJSON_AddBoolToObject(j,"ap_active",ap_active);cJSON_AddNumberToObject(j,"sta_reason",last_sta_reason);cJSON_AddNumberToObject(j,"sta_retries",sta_retries);cJSON_AddBoolToObject(j,"saving",saving);cJSON_AddNumberToObject(j,"test_state",test_state);cJSON_AddNumberToObject(j,"test_error",test_error);cJSON_AddStringToObject(j,"test_ip",test_state==3?test_ip:"");cJSON_AddNumberToObject(j,"ap_start_ms",ap_start_ms);cJSON_AddNumberToObject(j,"ap_association_ms",last_association_ms);cJSON_AddNumberToObject(j,"ap_dhcp_ms",last_dhcp_ms);cJSON_AddNumberToObject(j,"ap_disconnects",ap_disconnects);cJSON_AddNumberToObject(j,"sta_disconnects",sta_disconnects);cJSON_AddBoolToObject(j,"ap_only",force_ap);cJSON_AddNumberToObject(j,"ap_channel",ap_channel);cJSON_AddNumberToObject(j,"tx_limit",tx_limit);int8_t power=0;wifi_mode_t mode=WIFI_MODE_NULL;uint8_t channel=0;wifi_second_chan_t second;esp_wifi_get_mode(&mode);esp_wifi_get_channel(&channel,&second);esp_wifi_get_max_tx_power(&power);cJSON_AddNumberToObject(j,"tx_effective",power);cJSON_AddNumberToObject(j,"actual_channel",channel);cJSON_AddStringToObject(j,"mode",mode==WIFI_MODE_AP?"AP":mode==WIFI_MODE_APSTA?"AP+STA":mode==WIFI_MODE_STA?"STA":"OTHER");char *s=cJSON_PrintUnformatted(j);cJSON_Delete(j);if(!s)return ESP_FAIL;httpd_resp_set_type(r,"application/json");httpd_resp_set_hdr(r,"Cache-Control","no-store");esp_err_t e=httpd_resp_sendstr(r,s);free(s);return e;}
static esp_err_t forget_wifi(httpd_req_t *r){
 // Forget is independent of hostname, selection and password form fields.
 // Keep the hostname and other settings; erase only router credentials and forced mode.
 saving=true;
 nvs_handle_t nv;esp_err_t e=nvs_open("psycho_net",NVS_READWRITE,&nv);
 if(e==ESP_OK){
  e=nvs_erase_key(nv,"ssid");if(e==ESP_ERR_NVS_NOT_FOUND)e=ESP_OK;
  if(e==ESP_OK){e=nvs_erase_key(nv,"pass");if(e==ESP_ERR_NVS_NOT_FOUND)e=ESP_OK;}
  if(e==ESP_OK){e=nvs_erase_key(nv,"ap_only");if(e==ESP_ERR_NVS_NOT_FOUND)e=ESP_OK;}
  if(e==ESP_OK)e=nvs_commit(nv);
  nvs_close(nv);
 }
 if(e==ESP_OK){
  e=nvs_open("psycho_net",NVS_READONLY,&nv);
  if(e==ESP_ERR_NVS_NOT_FOUND)e=ESP_OK;
  else if(e==ESP_OK){
   size_t n=0;
   esp_err_t a=nvs_get_str(nv,"ssid",NULL,&n),b=nvs_get_str(nv,"pass",NULL,&n);
   e=(a==ESP_ERR_NVS_NOT_FOUND&&b==ESP_ERR_NVS_NOT_FOUND)?ESP_OK:ESP_FAIL;
   nvs_close(nv);
  }
 }
 if(e!=ESP_OK){saving=false;ESP_LOGE(TAG,"Forget Wi-Fi failed: %s",esp_err_to_name(e));return httpd_resp_send_err(r,HTTPD_500_INTERNAL_SERVER_ERROR,"Wi-Fi erase not verified");}
 configured=false;force_ap=false;memset(ssid,0,sizeof(ssid));memset(password,0,sizeof(password));
 test_state=0;test_error=0;test_ip[0]=0;
 // Arm restart before replying so an interrupted HTTP response cannot cancel it.
 if(esp_timer_is_active(reboot_timer))esp_timer_stop(reboot_timer);
 e=esp_timer_start_once(reboot_timer,3000000);
 if(e!=ESP_OK){saving=false;ESP_LOGE(TAG,"Wi-Fi erased; restart scheduling failed: %s",esp_err_to_name(e));return httpd_resp_send_err(r,HTTPD_500_INTERNAL_SERVER_ERROR,"Wi-Fi erased; restart appliance manually");}
 ESP_LOGI(TAG,"Wi-Fi credentials erased and verified; restarting in setup AP");
 httpd_resp_set_type(r,"application/json");httpd_resp_set_hdr(r,"Cache-Control","no-store");
 return httpd_resp_sendstr(r,"{\"saved\":true,\"forgotten\":true,\"reboot\":true}");
}
static esp_err_t save(httpd_req_t *r){
 if(saving||scan_busy()){httpd_resp_set_status(r,"409 Conflict");return httpd_resp_sendstr(r,"Wait until scan or restart completes");}
 // Explicit JSON only, no credentials echoed or logged. AP is intentionally open; trusted setup network only.
 char type[64];if(httpd_req_get_hdr_value_str(r,"Content-Type",type,sizeof(type))!=ESP_OK||strncmp(type,"application/json",16)!=0)return httpd_resp_send_err(r,HTTPD_400_BAD_REQUEST,"JSON required");
 if(r->content_len==0||r->content_len>512)return httpd_resp_send_err(r,HTTPD_400_BAD_REQUEST,"invalid length");
 char b[513];size_t n=0;while(n<r->content_len){int k=httpd_req_recv(r,b+n,r->content_len-n);if(k<=0)return ESP_FAIL;n+=k;}b[n]=0;
 cJSON *j=cJSON_ParseWithLength(b,n+1);if(!j)return httpd_resp_send_err(r,HTTPD_400_BAD_REQUEST,"invalid JSON");
 cJSON *h=cJSON_GetObjectItemCaseSensitive(j,"hostname"),*s=cJSON_GetObjectItemCaseSensitive(j,"ssid"),*p=cJSON_GetObjectItemCaseSensitive(j,"password"),*f=cJSON_GetObjectItemCaseSensitive(j,"forget");
 if(cJSON_IsTrue(f)){cJSON_Delete(j);return forget_wifi(r);}
 if(!cJSON_IsString(h)||!valid_host(h->valuestring)||!cJSON_IsString(s)||(!s->valuestring[0]&&!cJSON_IsTrue(f))||strlen(s->valuestring)>32||!cJSON_IsString(p)||strlen(p->valuestring)>63||(strlen(p->valuestring)>0&&strlen(p->valuestring)<8)){cJSON_Delete(j);return httpd_resp_send_err(r,HTTPD_400_BAD_REQUEST,"invalid settings");}
 if(!cJSON_IsTrue(f)){
  if(stream_clients||!radio_claim()){cJSON_Delete(j);httpd_resp_set_status(r,"409 Conflict");return httpd_resp_sendstr(r,"Stop video or wait for radio");}
  pending_wifi_t *pending=calloc(1,sizeof(*pending));
  if(!pending){radio_release();cJSON_Delete(j);return httpd_resp_send_err(r,HTTPD_500_INTERNAL_SERVER_ERROR,"no memory");}
  strlcpy(pending->ssid,s->valuestring,sizeof(pending->ssid));strlcpy(pending->pass,p->valuestring,sizeof(pending->pass));strlcpy(pending->host,h->valuestring,sizeof(pending->host));
  cJSON_Delete(j);saving=true;test_error=0;test_ip[0]=0;test_state=1;
  httpd_resp_set_type(r,"application/json");httpd_resp_set_hdr(r,"Cache-Control","no-store");
  esp_err_t response=httpd_resp_sendstr(r,"{\"testing\":true,\"saved\":false}");
  if(xTaskCreate(test_worker,"wifi_test",6144,pending,3,NULL)!=pdPASS){memset(pending,0,sizeof(*pending));free(pending);test_error=ESP_ERR_NO_MEM;test_state=4;saving=false;radio_release();}
  return response;
 }
 return ESP_FAIL;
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
