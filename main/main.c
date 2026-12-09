#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <inttypes.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/semphr.h"
#include "esp_wifi.h"
#include "lwip/sockets.h"
#include <errno.h>
#include "esp_event.h"
#include "esp_netif.h"
#include "esp_mac.h"
#include "esp_random.h"
#include "esp_chip_info.h"
#include "esp_flash.h"
#include "esp_heap_caps.h"
#include "esp_timer.h"
#include "esp_log.h"
#include "esp_system.h"
#include "nvs_flash.h"
#include "nvs.h"
#include "esp_http_server.h"
#include "app.h"
#include "discovery.h"
#include "net_config.h"
#include "camera_controls.h"
#include "diagnostics.h"
#include "lab_web.h"
#define STREAM_PORT 81
#define STREAM_BUFFER_BYTES (384U*1024U)
#define PART_BOUNDARY "prismapcamera"
char app_ssid[32],app_password[16];
bool network_ready=false,stream_server_ready=false;
uint16_t stream_clients=0,stream_fps=0;
uint32_t stream_frames=0,stream_bytes=0,stream_frame_ms=0;
char stream_error[64]="not started";
static esp_netif_t *ap;
static char hostname[33];
const char *app_hostname(void){return hostname;}
static bool mdns_ready;
static SemaphoreHandle_t stream_guard;
extern const char html_start[] asm("_binary_admin_html_start");
extern const char html_end[] asm("_binary_admin_html_end");
extern const char css_start[] asm("_binary_admin_css_start");
extern const char css_end[] asm("_binary_admin_css_end");
extern const char js_start[] asm("_binary_admin_js_start");
extern const char js_end[] asm("_binary_admin_js_end");
static esp_err_t css_asset(httpd_req_t *r){httpd_resp_set_type(r,"text/css; charset=utf-8");httpd_resp_set_hdr(r,"Cache-Control","no-store");return httpd_resp_send(r,css_start,css_end-css_start-1);}
static esp_err_t js_asset(httpd_req_t *r){httpd_resp_set_type(r,"application/javascript; charset=utf-8");httpd_resp_set_hdr(r,"Cache-Control","no-store");return httpd_resp_send(r,js_start,js_end-js_start-1);}
static esp_err_t page(httpd_req_t *r){httpd_resp_set_type(r,"text/html; charset=utf-8");httpd_resp_set_hdr(r,"Cache-Control","no-store");return httpd_resp_send(r,html_start,html_end-html_start-1);}
static esp_err_t unavailable(httpd_req_t *r,const char *message){httpd_resp_set_status(r,"503 Service Unavailable");httpd_resp_set_type(r,"text/plain");return httpd_resp_sendstr(r,message);}
static esp_err_t status(httpd_req_t *r){
 const size_t capacity=5400; char *b=heap_caps_malloc(capacity,MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT); if(!b)return unavailable(r,"status buffer unavailable"); char ip[20]="";esp_chip_info_t chip;esp_chip_info(&chip);uint32_t flash=0;esp_err_t fe=esp_flash_get_size(NULL,&flash);esp_netif_ip_info_t info;if(!net_config_sta_ip(ip)&&net_config_ap_active()&&ap&&esp_netif_get_ip_info(ap,&info)==ESP_OK)snprintf(ip,sizeof(ip),IPSTR,IP2STR(&info.ip));wifi_sta_list_t stations={0};esp_wifi_ap_get_sta_list(&stations);
 int n=snprintf(b,capacity,"{\"build\":\"%s\",\"model\":\"ESP32-S3\",\"cores\":%d,\"revision\":%d,\"flash_bytes\":%"PRIu32",\"flash_read_ok\":%s,\"psram_bytes\":%u,\"heap_free\":%u,\"heap_min\":%u,\"uptime_s\":%"PRId64",\"display\":%s,\"touch\":%s,\"touch_poll_ms\":%u,\"touch_confirm_samples\":%u,\"touch_swipe_threshold_px\":%u,\"touch_debounce_ms\":%u,\"touch_taps\":%u,\"touch_swipes\":%u,\"touch_rejected\":%u,\"ssid\":\"%s\",\"ip\":\"%s\",\"clients\":%d,\"stream_server\":%s,\"stream_port\":%u,\"stream_clients\":%u,\"stream_frames\":%u,\"stream_bytes\":%u,\"stream_frame_ms\":%u,\"stream_fps\":%u,\"stream_error\":\"%s\",\"camera\":\"%s\",\"camera_sensor\":\"%s\",\"camera_pid\":\"0x%04X\",\"camera_expected\":%s,\"camera_midh\":\"0x%02X\",\"camera_midl\":\"0x%02X\",\"camera_ver\":\"0x%02X\",\"camera_error\":\"%s\",\"camera_jpeg_quality\":%u,\"camera_fb_count\":%u,\"camera_grab_mode\":\"%s\",\"capture\":\"%s\",\"frame_width\":%u,\"frame_height\":%u,\"frame_bytes\":%u,\"frame_format\":\"%s\",\"capture_ms\":%u,\"capture_error\":\"%s\",\"preview\":\"%s\",\"preview_frames\":%u,\"preview_capture_ms\":%u,\"preview_decode_ms\":%u,\"preview_frame_ms\":%u,\"preview_pipeline_fps\":%u,\"preview_display_ms\":%u,\"preview_loop_ms\":%u,\"preview_fps\":%u,\"preview_error\":\"%s\",\"hostname\":\"%s\",\"mdns\":\"%s\",\"esp_now\":\"pending\"}",APP_BUILD,chip.cores,chip.revision,flash,fe==ESP_OK?"true":"false",(unsigned)heap_caps_get_total_size(MALLOC_CAP_SPIRAM),(unsigned)esp_get_free_heap_size(),(unsigned)esp_get_minimum_free_heap_size(),esp_timer_get_time()/1000000,display_ready()?"true":"false",touch_ready()?"true":"false",touch_poll_ms,touch_confirm_samples,touch_swipe_threshold_px,touch_debounce_ms,(unsigned)touch_taps,(unsigned)touch_swipes,(unsigned)touch_rejected,app_ssid,ip,stations.num,stream_server_ready?"true":"false",STREAM_PORT,stream_clients,(unsigned)stream_frames,(unsigned)stream_bytes,(unsigned)stream_frame_ms,stream_fps,stream_error,camera_state_text(),camera_sensor_name,camera_pid,camera_expected?"true":"false",camera_midh,camera_midl,camera_ver,camera_error,camera_jpeg_quality,camera_fb_count,camera_grab_mode,camera_capture_state_text(),camera_frame_width,camera_frame_height,(unsigned)camera_frame_bytes,camera_frame_format,(unsigned)camera_capture_ms,camera_capture_error,camera_preview_state_text(),(unsigned)camera_preview_frames,(unsigned)camera_preview_capture_ms,(unsigned)camera_preview_decode_ms,(unsigned)camera_preview_frame_ms,(unsigned)camera_preview_fps,(unsigned)ui_preview_display_ms,(unsigned)ui_preview_loop_ms,(unsigned)ui_preview_fps,camera_preview_error,hostname,mdns_ready?"ready":"unavailable");
 if(n<0||n>=(int)capacity){
  free(b); return httpd_resp_send_err(r,HTTPD_500_INTERNAL_SERVER_ERROR,"status overflow");
 }
 httpd_resp_set_type(r,"application/json");
 httpd_resp_set_hdr(r,"Cache-Control","no-store");
 esp_err_t result=httpd_resp_send(r,b,n); free(b); return result;
}
uint32_t stream_send_slow=0,stream_send_errors=0,stream_send_max_ms=0,stream_capture_sensor_ms=0,stream_sessions=0,stream_send_total_ms=0,stream_capture_total_ms=0;
uint32_t stream_capture_wait_ms=0,stream_send_ms=0,snapshot_frames=0,snapshot_bytes=0,snapshot_capture_ms=0,snapshot_send_ms=0;
static esp_err_t snapshot(httpd_req_t *r){
 if(!camera_ready)return unavailable(r,"camera not ready");
 uint8_t *jpeg=heap_caps_malloc(STREAM_BUFFER_BYTES,MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT);
 if(!jpeg)return unavailable(r,"snapshot allocation failed");
 size_t len=0;int64_t t=esp_timer_get_time();esp_err_t e=camera_copy_jpeg(jpeg,STREAM_BUFFER_BYTES,&len,NULL,NULL,NULL);snapshot_capture_ms=(uint32_t)((esp_timer_get_time()-t+999)/1000);
 if(e!=ESP_OK){free(jpeg);return unavailable(r,esp_err_to_name(e));}
 httpd_resp_set_type(r,"image/jpeg");httpd_resp_set_hdr(r,"Cache-Control","no-store");
 t=esp_timer_get_time();e=httpd_resp_send(r,(const char*)jpeg,len);snapshot_send_ms=(uint32_t)((esp_timer_get_time()-t+999)/1000);if(e==ESP_OK){snapshot_frames++;snapshot_bytes+=(uint32_t)len;}free(jpeg);return e;
}
static esp_err_t stream(httpd_req_t *r){
 if(!camera_ready)return unavailable(r,"camera not ready");
 if(!stream_guard||xSemaphoreTake(stream_guard,0)!=pdTRUE)return unavailable(r,"stream busy");
 uint8_t *jpeg=heap_caps_malloc(STREAM_BUFFER_BYTES,MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT);if(!jpeg)jpeg=heap_caps_malloc(STREAM_BUFFER_BYTES,MALLOC_CAP_8BIT);
 if(!jpeg){xSemaphoreGive(stream_guard);strlcpy(stream_error,"stream buffer allocation failed",sizeof(stream_error));return httpd_resp_send_err(r,HTTPD_500_INTERNAL_SERVER_ERROR,"no stream buffer");}
 stream_clients=1;stream_sessions++;strlcpy(stream_error,"none",sizeof(stream_error));httpd_resp_set_type(r,"multipart/x-mixed-replace;boundary=" PART_BOUNDARY);httpd_resp_set_hdr(r,"Cache-Control","no-store, no-cache, must-revalidate");httpd_resp_set_hdr(r,"Access-Control-Allow-Origin","*");
 static const char boundary[]="\r\n--" PART_BOUNDARY "\r\n";esp_err_t result=ESP_OK;
 while(1){int64_t start=esp_timer_get_time();size_t len=0;uint16_t w=0,h=0;uint32_t cap_ms=0;esp_err_t e=camera_copy_jpeg(jpeg,STREAM_BUFFER_BYTES,&len,&w,&h,&cap_ms);if(e!=ESP_OK){snprintf(stream_error,sizeof(stream_error),"camera %s",esp_err_to_name(e));result=e;break;}stream_capture_wait_ms=(uint32_t)((esp_timer_get_time()-start+999)/1000);stream_capture_sensor_ms=cap_ms;char hdr[144];int hn=snprintf(hdr,sizeof(hdr),"Content-Type: image/jpeg\r\nContent-Length: %u\r\nX-Resolution: %ux%u\r\nX-Capture-Ms: %u\r\n\r\n",(unsigned)len,w,h,(unsigned)cap_ms);if(hn<0||hn>=(int)sizeof(hdr)){result=ESP_FAIL;break;}int64_t tx=esp_timer_get_time();if(httpd_resp_send_chunk(r,boundary,strlen(boundary))!=ESP_OK||httpd_resp_send_chunk(r,hdr,hn)!=ESP_OK||httpd_resp_send_chunk(r,(const char*)jpeg,len)!=ESP_OK){stream_send_errors++;result=ESP_OK;break;}stream_send_ms=(uint32_t)((esp_timer_get_time()-tx+999)/1000);stream_send_total_ms+=stream_send_ms;stream_capture_total_ms+=stream_capture_wait_ms;if(stream_send_ms>100)stream_send_slow++;if(stream_send_ms>stream_send_max_ms)stream_send_max_ms=stream_send_ms;stream_frames++;stream_bytes+=(uint32_t)len;stream_frame_ms=(uint32_t)((esp_timer_get_time()-start+999)/1000);stream_fps=stream_frame_ms?(uint16_t)(1000U/stream_frame_ms):0;vTaskDelay(pdMS_TO_TICKS(1));}
 free(jpeg);stream_clients=0;stream_fps=0;if(result==ESP_OK)strlcpy(stream_error,"none",sizeof(stream_error));xSemaphoreGive(stream_guard);return result;
}
// Fixed-volume HTTP throughput test with no camera, JPEG decoder or GPU.
// Test from port 80; sensor stays initialized as in 004B. No simultaneous stream.
uint32_t bandwidth_bytes=0,bandwidth_ms=0,bandwidth_requested=0;int32_t bandwidth_result=0;
// Disable Nagle on HTTP sessions to reduce delays between small MJPEG headers and payloads.
static esp_err_t socket_open(httpd_handle_t server,int fd){
 (void)server;int enabled=1;
 if(setsockopt(fd,IPPROTO_TCP,TCP_NODELAY,&enabled,sizeof(enabled))!=0)
  ESP_LOGW("PRISMA","TCP_NODELAY failed fd=%d errno=%d",fd,errno);
 return ESP_OK;
}
static esp_err_t bandwidth(httpd_req_t *r){
 if(!stream_guard||xSemaphoreTake(stream_guard,0)!=pdTRUE)return unavailable(r,"stop video first");
 // Non-compressed deterministic bytes, no RNG or PSRAM dependency in this test.
 static uint8_t buf[2048];
 const bool small=strncmp(r->uri,"/api/network/bandwidth-small",28)==0;
 char query[24]={0};bool tiny=httpd_req_get_url_query_str(r,query,sizeof(query))==ESP_OK&&strcmp(query,"tiny=1")==0;
 const int blocks=tiny?1:small?128:512;
 bandwidth_session++;bandwidth_bytes=0;bandwidth_ms=0;bandwidth_requested=(uint32_t)blocks*sizeof(buf);bandwidth_result=0;
 ESP_LOGI("PRISMA","TCP test START session=%u bytes=%u",(unsigned)bandwidth_session,(unsigned)bandwidth_requested);
 for(size_t i=0;i<sizeof(buf);i++)buf[i]=(uint8_t)(i*73u+19u);
 httpd_resp_set_type(r,"application/octet-stream");httpd_resp_set_hdr(r,"Cache-Control","no-store");
 httpd_resp_set_hdr(r,"Access-Control-Allow-Origin","*");
 esp_err_t result=ESP_OK;int64_t start=esp_timer_get_time();
 for(int i=0;i<blocks&&result==ESP_OK;i++){
  if(esp_timer_get_time()-start>15000000){result=ESP_ERR_TIMEOUT;break;}
  result=httpd_resp_send_chunk(r,(const char*)buf,sizeof(buf));
  if(result==ESP_OK)bandwidth_bytes+=sizeof(buf);
  if(i==0)ESP_LOGI("PRISMA","TCP test first send: %s after %lld us",esp_err_to_name(result),(long long)(esp_timer_get_time()-start));
 }
 if(result==ESP_OK)result=httpd_resp_send_chunk(r,NULL,0);
 bandwidth_ms=(uint32_t)((esp_timer_get_time()-start+999)/1000);bandwidth_result=result;
 ESP_LOGI("PRISMA","TCP test END bytes=%u ms=%u result=%s",(unsigned)bandwidth_bytes,(unsigned)bandwidth_ms,esp_err_to_name(result));
 xSemaphoreGive(stream_guard);return result;
}
// The three public pages are /, /admin and /prisma-psycho-cam.
static esp_err_t landing(httpd_req_t *r){
 httpd_resp_set_type(r,"text/html; charset=utf-8");httpd_resp_set_hdr(r,"Cache-Control","no-store");
 return httpd_resp_sendstr(r,"<!doctype html><meta charset=utf-8><meta name=viewport content='width=device-width,initial-scale=1'><title>PRISMA</title><style>body{background:#101411;color:#d7c6a2;font:18px system-ui;text-align:center;margin:12vh auto;max-width:420px;padding:20px}a{display:block;border:1px solid #697e6e;color:#c8ddcf;padding:20px;margin:20px;text-decoration:none;border-radius:8px}</style><h1>P R I S M A</h1><p>PSYCHO CAM</p><a href='/prisma-psycho-cam'>PSYCHO CAM</a><a href='/admin'>ADMIN</a>");
}
static esp_err_t ping(httpd_req_t *r){httpd_resp_set_hdr(r,"Cache-Control","no-store");return httpd_resp_sendstr(r,"OK");}
uint32_t boot_nvs_ms=0,boot_wifi_init_ms=0,boot_wifi_start_ms=0,boot_web_ms=0,camera_init_ms=0,bandwidth_session=0;
static esp_err_t network_start(void){
 uint8_t mac[6];ESP_ERROR_CHECK(esp_read_mac(mac,ESP_MAC_WIFI_SOFTAP));snprintf(app_ssid,sizeof(app_ssid),"PSYCHO-%02X%02X%02X",mac[3],mac[4],mac[5]);app_password[0]=0;snprintf(hostname,sizeof(hostname),"psycho-%02x%02x%02x",mac[3],mac[4],mac[5]);esp_err_t e;char fallback[33];strlcpy(fallback,hostname,sizeof(fallback));e=net_config_load(hostname,fallback);if(e!=ESP_OK)ESP_LOGW("PRISMA","Network settings: %s",esp_err_to_name(e));
 ESP_ERROR_CHECK(esp_netif_init());ESP_ERROR_CHECK(esp_event_loop_create_default());ap=esp_netif_create_default_wifi_ap();if(!ap)return ESP_FAIL;bool use_sta=net_config_use_sta();esp_netif_t *sta=esp_netif_create_default_wifi_sta();if(!sta)return ESP_FAIL;esp_netif_set_hostname(sta,hostname);esp_netif_set_hostname(ap,hostname);wifi_init_config_t init=WIFI_INIT_CONFIG_DEFAULT();int64_t wifi_t=esp_timer_get_time();ESP_ERROR_CHECK(esp_wifi_init(&init));boot_wifi_init_ms=(uint32_t)((esp_timer_get_time()-wifi_t+999)/1000);ESP_ERROR_CHECK(esp_wifi_set_storage(WIFI_STORAGE_RAM));wifi_config_t cfg={0};strlcpy((char*)cfg.ap.ssid,app_ssid,sizeof(cfg.ap.ssid));strlcpy((char*)cfg.ap.password,app_password,sizeof(cfg.ap.password));cfg.ap.ssid_len=strlen(app_ssid);cfg.ap.channel=net_config_channel();cfg.ap.max_connection=4;cfg.ap.authmode=WIFI_AUTH_OPEN;ESP_ERROR_CHECK(esp_wifi_set_mode(WIFI_MODE_APSTA));ESP_ERROR_CHECK(esp_wifi_set_config(WIFI_IF_AP,&cfg));e=net_config_sta_prepare(sta);if(e!=ESP_OK)return e;if(use_sta)ESP_ERROR_CHECK(esp_wifi_set_mode(WIFI_MODE_STA));ESP_ERROR_CHECK(esp_wifi_start());boot_wifi_start_ms=(uint32_t)(esp_timer_get_time()/1000);net_config_radio_apply(true);ESP_LOGI("PRISMA","Wi-Fi boot: %s",use_sta?"STA":"setup APSTA");
 httpd_handle_t server=NULL;httpd_config_t hc=HTTPD_DEFAULT_CONFIG();hc.stack_size=12288;hc.max_uri_handlers=24;hc.lru_purge_enable=true;hc.send_wait_timeout=5;hc.open_fn=socket_open;hc.uri_match_fn=httpd_uri_match_wildcard;e=httpd_start(&server,&hc);if(e!=ESP_OK)return e;httpd_uri_t root={.uri="/",.method=HTTP_GET,.handler=landing};ESP_ERROR_CHECK(httpd_register_uri_handler(server,&root));root.uri="/admin";root.handler=page;ESP_ERROR_CHECK(httpd_register_uri_handler(server,&root));httpd_uri_t test={.uri="/api/network/ping",.method=HTTP_GET,.handler=ping};ESP_ERROR_CHECK(httpd_register_uri_handler(server,&test));test.uri="/api/network/bandwidth";test.handler=bandwidth;ESP_ERROR_CHECK(httpd_register_uri_handler(server,&test));test.uri="/api/network/bandwidth-small";ESP_ERROR_CHECK(httpd_register_uri_handler(server,&test));httpd_uri_t st={.uri="/api/status",.method=HTTP_GET,.handler=status};ESP_ERROR_CHECK(httpd_register_uri_handler(server,&st));httpd_uri_t css_uri={.uri="/assets/admin.css",.method=HTTP_GET,.handler=css_asset};ESP_ERROR_CHECK(httpd_register_uri_handler(server,&css_uri));httpd_uri_t js_uri={.uri="/assets/admin.js",.method=HTTP_GET,.handler=js_asset};ESP_ERROR_CHECK(httpd_register_uri_handler(server,&js_uri));e=net_config_register(server);if(e!=ESP_OK)ESP_LOGW("PRISMA","Network API: %s",esp_err_to_name(e));e=camera_controls_register(server);if(e!=ESP_OK)ESP_LOGW("PRISMA","Camera API: %s",esp_err_to_name(e));e=diagnostics_register(server);if(e!=ESP_OK)ESP_LOGW("PRISMA","Diagnostics API: %s",esp_err_to_name(e));httpd_uri_t snap={.uri="/api/frame.jpg",.method=HTTP_GET,.handler=snapshot};ESP_ERROR_CHECK(httpd_register_uri_handler(server,&snap));e=lab_web_register(server);if(e!=ESP_OK)ESP_LOGW("PRISMA","Lab: %s",esp_err_to_name(e));network_ready=true;boot_web_ms=(uint32_t)(esp_timer_get_time()/1000);mdns_ready=discovery_start(hostname)==ESP_OK;
 stream_guard=xSemaphoreCreateBinary();if(stream_guard)xSemaphoreGive(stream_guard);if(!stream_guard){strlcpy(stream_error,"stream guard allocation failed",sizeof(stream_error));return ESP_OK;}
 httpd_handle_t stream_server=NULL;httpd_config_t sc=HTTPD_DEFAULT_CONFIG();sc.server_port=STREAM_PORT;sc.ctrl_port=32769;sc.stack_size=8192;sc.max_open_sockets=2;sc.lru_purge_enable=true;sc.send_wait_timeout=5;sc.open_fn=socket_open;sc.recv_wait_timeout=5;e=httpd_start(&stream_server,&sc);if(e==ESP_OK){httpd_uri_t su={.uri="/stream",.method=HTTP_GET,.handler=stream};e=httpd_register_uri_handler(stream_server,&su);}if(e==ESP_OK){stream_server_ready=true;strlcpy(stream_error,"none",sizeof(stream_error));}else{snprintf(stream_error,sizeof(stream_error),"server %s",esp_err_to_name(e));ESP_LOGE("PRISMA","Stream server: %s",stream_error);}return ESP_OK;
}
void app_main(void){diagnostics_start();ESP_LOGI("PRISMA","Reset reason %d",(int)esp_reset_reason());int64_t t=esp_timer_get_time();esp_err_t e=nvs_flash_init();boot_nvs_ms=(uint32_t)((esp_timer_get_time()-t+999)/1000);if(e==ESP_OK)e=network_start();if(e!=ESP_OK)ESP_LOGE("PRISMA","Network/NVS: %s",esp_err_to_name(e));e=display_start();if(e!=ESP_OK)ESP_LOGE("PRISMA","Display: %s (web remains available)",esp_err_to_name(e));t=esp_timer_get_time();e=camera_start();camera_init_ms=(uint32_t)((esp_timer_get_time()-t+999)/1000);if(e!=ESP_OK)ESP_LOGE("PRISMA","Camera probe: %s (administration remains available)",esp_err_to_name(e));else{e=camera_capture_test();if(e!=ESP_OK)ESP_LOGE("PRISMA","Camera capture test: %s (administration remains available)",esp_err_to_name(e));}}
