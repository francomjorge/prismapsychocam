#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <inttypes.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/semphr.h"
#include "esp_wifi.h"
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
#include "esp_camera.h"
#include "lwip/sockets.h"
#include "lwip/tcp.h"
#include <errno.h>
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
static bool mdns_ready;
static SemaphoreHandle_t stream_guard,camera_done;
static TaskHandle_t camera_owner;
static esp_err_t camera_command_result;
enum {CAMERA_CMD_START=1,CAMERA_CMD_STOP=2};
// All camera driver init/deinit runs on the original app_main task, same core and priority as 004B1C.
// Commands are serialized by stream_guard, never polled.
static esp_err_t camera_command(uint32_t cmd){
 if(!camera_owner||!camera_done)return ESP_ERR_INVALID_STATE;
 if(xTaskNotify(camera_owner,cmd,eSetValueWithoutOverwrite)!=pdPASS)return ESP_ERR_INVALID_STATE;
 xSemaphoreTake(camera_done,portMAX_DELAY);return camera_command_result;
}
uint32_t video_attempts=0,video_first_capture_ms=0;
int32_t video_init_result=0,video_last_result=0;
const char *video_phase="idle";
extern const char html_start[] asm("_binary_admin_html_start");
extern const char html_end[] asm("_binary_admin_html_end");
extern const char css_start[] asm("_binary_admin_css_start");
extern const char css_end[] asm("_binary_admin_css_end");
extern const char js_start[] asm("_binary_admin_js_start");
extern const char js_end[] asm("_binary_admin_js_end");
static esp_err_t cached_asset(httpd_req_t *r,const char *tag,const char *mime,const char *start,const char *end){char match[64];httpd_resp_set_hdr(r,"ETag",tag);httpd_resp_set_hdr(r,"Cache-Control","no-cache");if(httpd_req_get_hdr_value_str(r,"If-None-Match",match,sizeof(match))==ESP_OK&&strcmp(tag,match)==0){httpd_resp_set_status(r,"304 Not Modified");return httpd_resp_send(r,NULL,0);}httpd_resp_set_type(r,mime);return httpd_resp_send(r,start,end-start-1);}
static esp_err_t css_asset(httpd_req_t *r){return cached_asset(r,"\"" APP_BUILD "-css\"","text/css; charset=utf-8",css_start,css_end);}
static esp_err_t js_asset(httpd_req_t *r){return cached_asset(r,"\"" APP_BUILD "-js\"","application/javascript; charset=utf-8",js_start,js_end);}
static esp_err_t page(httpd_req_t *r){httpd_resp_set_type(r,"text/html; charset=utf-8");httpd_resp_set_hdr(r,"Cache-Control","no-store");return httpd_resp_send(r,html_start,html_end-html_start-1);}
static esp_err_t unavailable(httpd_req_t *r,const char *message){httpd_resp_set_status(r,"503 Service Unavailable");httpd_resp_set_type(r,"text/plain");return httpd_resp_sendstr(r,message);}
static esp_err_t status(httpd_req_t *r){
 const size_t capacity=5400; char *b=heap_caps_malloc(capacity,MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT); if(!b)return unavailable(r,"status buffer unavailable"); char ip[20]="";esp_chip_info_t chip;esp_chip_info(&chip);uint32_t flash=0;esp_err_t fe=esp_flash_get_size(NULL,&flash);esp_netif_ip_info_t info;if(ap&&esp_netif_get_ip_info(ap,&info)==ESP_OK)snprintf(ip,sizeof(ip),IPSTR,IP2STR(&info.ip));wifi_sta_list_t stations={0};esp_wifi_ap_get_sta_list(&stations);
 int n=snprintf(b,capacity,"{\"build\":\"%s\",\"model\":\"ESP32-S3\",\"cores\":%d,\"revision\":%d,\"flash_bytes\":%"PRIu32",\"flash_read_ok\":%s,\"psram_bytes\":%u,\"heap_free\":%u,\"heap_min\":%u,\"uptime_s\":%"PRId64",\"display\":%s,\"touch\":%s,\"touch_poll_ms\":%u,\"touch_confirm_samples\":%u,\"touch_swipe_threshold_px\":%u,\"touch_debounce_ms\":%u,\"touch_taps\":%u,\"touch_swipes\":%u,\"touch_rejected\":%u,\"ssid\":\"%s\",\"ip\":\"%s\",\"clients\":%d,\"stream_server\":%s,\"stream_port\":%u,\"stream_clients\":%u,\"stream_frames\":%u,\"stream_bytes\":%u,\"stream_frame_ms\":%u,\"stream_fps\":%u,\"stream_error\":\"%s\",\"camera\":\"%s\",\"camera_sensor\":\"%s\",\"camera_pid\":\"0x%04X\",\"camera_expected\":%s,\"camera_midh\":\"0x%02X\",\"camera_midl\":\"0x%02X\",\"camera_ver\":\"0x%02X\",\"camera_error\":\"%s\",\"camera_jpeg_quality\":%u,\"camera_fb_count\":%u,\"camera_grab_mode\":\"%s\",\"capture\":\"%s\",\"frame_width\":%u,\"frame_height\":%u,\"frame_bytes\":%u,\"frame_format\":\"%s\",\"capture_ms\":%u,\"capture_error\":\"%s\",\"preview\":\"%s\",\"preview_frames\":%u,\"preview_capture_ms\":%u,\"preview_decode_ms\":%u,\"preview_frame_ms\":%u,\"preview_pipeline_fps\":%u,\"preview_display_ms\":%u,\"preview_loop_ms\":%u,\"preview_fps\":%u,\"preview_error\":\"%s\",\"hostname\":\"%s\",\"mdns\":\"%s\",\"esp_now\":\"pending\"}",APP_BUILD,chip.cores,chip.revision,flash,fe==ESP_OK?"true":"false",(unsigned)heap_caps_get_total_size(MALLOC_CAP_SPIRAM),(unsigned)esp_get_free_heap_size(),(unsigned)esp_get_minimum_free_heap_size(),esp_timer_get_time()/1000000,display_ready()?"true":"false",touch_ready()?"true":"false",touch_poll_ms,touch_confirm_samples,touch_swipe_threshold_px,touch_debounce_ms,(unsigned)touch_taps,(unsigned)touch_swipes,(unsigned)touch_rejected,app_ssid,ip,stations.num,stream_server_ready?"true":"false",STREAM_PORT,stream_clients,(unsigned)stream_frames,(unsigned)stream_bytes,(unsigned)stream_frame_ms,stream_fps,stream_error,camera_state_text(),camera_sensor_name,camera_pid,camera_expected?"true":"false",camera_midh,camera_midl,camera_ver,camera_error,camera_jpeg_quality,camera_fb_count,camera_grab_mode,camera_capture_state_text(),camera_frame_width,camera_frame_height,(unsigned)camera_frame_bytes,camera_frame_format,(unsigned)camera_capture_ms,camera_capture_error,camera_preview_state_text(),(unsigned)camera_preview_frames,(unsigned)camera_preview_capture_ms,(unsigned)camera_preview_decode_ms,(unsigned)camera_preview_frame_ms,(unsigned)camera_preview_fps,(unsigned)ui_preview_display_ms,(unsigned)ui_preview_loop_ms,(unsigned)ui_preview_fps,camera_preview_error,hostname,mdns_ready?"ready":"unavailable");
 if(n<0||n>=(int)capacity){
  free(b); return httpd_resp_send_err(r,HTTPD_500_INTERNAL_SERVER_ERROR,"status overflow");
 }
 httpd_resp_set_type(r,"application/json");
 httpd_resp_set_hdr(r,"Cache-Control","no-store");
 esp_err_t result=httpd_resp_send(r,b,n); free(b); return result;
}
uint32_t stream_send_slow=0,stream_send_errors=0,stream_send_max_ms=0,stream_capture_sensor_ms=0,stream_sessions=0;
uint32_t stream_send_total_ms=0,stream_capture_total_ms=0;
uint32_t stream_capture_wait_ms=0,stream_send_ms=0,snapshot_frames=0,snapshot_bytes=0,snapshot_capture_ms=0,snapshot_send_ms=0;
static esp_err_t snapshot(httpd_req_t *r){
 if(!camera_ready)return unavailable(r,"camera not ready");
 if(!stream_guard||xSemaphoreTake(stream_guard,0)!=pdTRUE)return unavailable(r,"stream busy");
 uint8_t *jpeg=heap_caps_malloc(STREAM_BUFFER_BYTES,MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT);
 if(!jpeg){xSemaphoreGive(stream_guard);return unavailable(r,"snapshot allocation failed");}
 size_t len=0;int64_t t=esp_timer_get_time();esp_err_t e=camera_copy_jpeg(jpeg,STREAM_BUFFER_BYTES,&len,NULL,NULL,NULL);snapshot_capture_ms=(uint32_t)((esp_timer_get_time()-t+999)/1000);
 if(e!=ESP_OK){free(jpeg);xSemaphoreGive(stream_guard);return unavailable(r,esp_err_to_name(e));}
 httpd_resp_set_type(r,"image/jpeg");httpd_resp_set_hdr(r,"Cache-Control","no-store");
 t=esp_timer_get_time();e=httpd_resp_send(r,(const char*)jpeg,len);snapshot_send_ms=(uint32_t)((esp_timer_get_time()-t+999)/1000);if(e==ESP_OK){snapshot_frames++;snapshot_bytes+=(uint32_t)len;}free(jpeg);xSemaphoreGive(stream_guard);return e;
}
// JPEG-only adaptation of Espressif esp32-camera v2.0.15 README JPEG HTTP Stream.
// https://github.com/espressif/esp32-camera/blob/v2.0.15/README.md
// Keep this reference free of the custom send override and staging buffer.
// The driver owns the frame until esp_camera_fb_return, including on errors.
static esp_err_t reference_stream(httpd_req_t *r){
 if(!stream_guard||xSemaphoreTake(stream_guard,0)!=pdTRUE)return unavailable(r,"camera/network test busy");
 if(!camera_ready||!camera_capture_ready){xSemaphoreGive(stream_guard);return unavailable(r,"start camera and verify capture first");}
 stream_clients=1;stream_sessions++;video_phase="first_capture";strlcpy(stream_error,"none",sizeof(stream_error));
 httpd_resp_set_type(r,"multipart/x-mixed-replace;boundary=" PART_BOUNDARY);
 httpd_resp_set_hdr(r,"Cache-Control","no-store");
 httpd_resp_set_hdr(r,"Access-Control-Allow-Origin","*");
 char init_header[16];snprintf(init_header,sizeof(init_header),"%u",(unsigned)camera_init_ms);httpd_resp_set_hdr(r,"X-Camera-Init-Ms",init_header);httpd_resp_set_hdr(r,"Access-Control-Expose-Headers","X-Camera-Init-Ms");
 const char boundary[]="\r\n--" PART_BOUNDARY "\r\n";
 esp_err_t result=ESP_OK;bool first=true;
 while(1){
  int64_t start=esp_timer_get_time();
  camera_fb_t *fb=esp_camera_fb_get();
  uint32_t capture=(uint32_t)((esp_timer_get_time()-start+999)/1000);
  if(!fb){result=ESP_FAIL;strlcpy(stream_error,"capture failed",sizeof(stream_error));if(first){video_first_capture_ms=capture;video_phase="first_capture_error";httpd_resp_send_err(r,HTTPD_500_INTERNAL_SERVER_ERROR,"OV5640 first capture failed");}else video_phase="capture_error";break;}
  if(first){video_first_capture_ms=capture;video_phase="first_send";}
  size_t len=fb->len;char header[96];
  int hn=snprintf(header,sizeof(header),"Content-Type: image/jpeg\r\nContent-Length: %u\r\n\r\n",(unsigned)len);
  int64_t tx=esp_timer_get_time();
  if(fb->format!=PIXFORMAT_JPEG||hn<=0||hn>=(int)sizeof(header))result=ESP_FAIL;
  if(result==ESP_OK)result=httpd_resp_send_chunk(r,boundary,sizeof(boundary)-1);
  if(result==ESP_OK)result=httpd_resp_send_chunk(r,header,hn);
  if(result==ESP_OK)result=httpd_resp_send_chunk(r,(const char*)fb->buf,len);
  esp_camera_fb_return(fb);
  stream_capture_wait_ms=stream_capture_sensor_ms=capture;
  stream_send_ms=(uint32_t)((esp_timer_get_time()-tx+999)/1000);
  stream_frame_ms=(uint32_t)((esp_timer_get_time()-start+999)/1000);
  if(stream_send_ms>stream_send_max_ms){stream_send_max_ms=stream_send_ms;}
  if(stream_send_ms>100){stream_send_slow++;}
  if(result!=ESP_OK){stream_send_errors++;video_phase=first?"first_send_error":"stream_ended";strlcpy(stream_error,"MJPEG send ended",sizeof(stream_error));break;}
  if(first){first=false;video_phase="streaming";camera_capture_attempted=true;camera_capture_ready=true;camera_frame_bytes=(uint32_t)len;}
  stream_frames++;stream_bytes+=(uint32_t)len;stream_send_total_ms+=stream_send_ms;stream_capture_total_ms+=capture;
  stream_fps=stream_frame_ms?(uint16_t)(1000U/stream_frame_ms):0;
  if((stream_frames&3U)==0)vTaskDelay(1);
 }
 video_last_result=result;esp_err_t stop=camera_command(CAMERA_CMD_STOP);if(stop!=ESP_OK)ESP_LOGW("PRISMA","camera stop %s",esp_err_to_name(stop));stream_clients=0;stream_fps=0;xSemaphoreGive(stream_guard);return result;
}
// Explicit finite camera preparation, independent of the stream socket.
static esp_err_t video_prepare(httpd_req_t *r){
 if(!stream_guard||xSemaphoreTake(stream_guard,0)!=pdTRUE)return unavailable(r,"camera/network test busy");
 video_attempts++;video_first_capture_ms=0;video_init_result=0;video_last_result=0;camera_init_ms=0;video_phase="queued";
 esp_err_t result=camera_command(CAMERA_CMD_START);
 char json[384];snprintf(json,sizeof(json),"{\"ready\":%s,\"phase\":\"%s\",\"initMs\":%u,\"initResult\":%d,\"captureMs\":%u,\"captureResult\":%d,\"bytes\":%u,\"width\":%u,\"height\":%u,\"streamPort\":%u}",result==ESP_OK?"true":"false",video_phase,(unsigned)camera_init_ms,(int)video_init_result,(unsigned)video_first_capture_ms,(int)video_last_result,(unsigned)camera_frame_bytes,camera_frame_width,camera_frame_height,STREAM_PORT);
 xSemaphoreGive(stream_guard);httpd_resp_set_type(r,"application/json");httpd_resp_set_hdr(r,"Cache-Control","no-store");return httpd_resp_sendstr(r,json);
}
static esp_err_t video_stop(httpd_req_t *r){
 if(!stream_guard||xSemaphoreTake(stream_guard,0)!=pdTRUE)return unavailable(r,"close stream first");
 esp_err_t e=camera_command(CAMERA_CMD_STOP);xSemaphoreGive(stream_guard);
 if(e!=ESP_OK)return unavailable(r,esp_err_to_name(e));
 return httpd_resp_sendstr(r,"OK");
}
// Fixed-volume HTTP throughput test with no camera, JPEG decoder or GPU.
// Same-origin HTTP test stays on admin port 80. No simultaneous video session.
uint32_t bandwidth_bytes=0,bandwidth_ms=0,bandwidth_requested=0;int32_t bandwidth_result=0;
static esp_err_t bandwidth(httpd_req_t *r){
 if(!stream_guard||xSemaphoreTake(stream_guard,0)!=pdTRUE)return unavailable(r,"stop video first");
 if(camera_ready){xSemaphoreGive(stream_guard);return unavailable(r,"camera active");}
 bandwidth_session++;
 uint8_t *buf=heap_caps_malloc(8192,MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT);
 if(!buf){xSemaphoreGive(stream_guard);return unavailable(r,"no test buffer");}
 esp_fill_random(buf,8192);
 const bool small=strcmp(r->uri,"/api/network/bandwidth-small")==0;const int blocks=small?32:128;
 bandwidth_bytes=0;bandwidth_ms=0;bandwidth_requested=(uint32_t)blocks*8192;bandwidth_result=0;
 httpd_resp_set_type(r,"application/octet-stream");httpd_resp_set_hdr(r,"Cache-Control","no-store");httpd_resp_set_hdr(r,"Access-Control-Allow-Origin","*");
 esp_err_t result=ESP_OK;int64_t start=esp_timer_get_time();
 for(int i=0;i<blocks&&result==ESP_OK;i++){
  if(esp_timer_get_time()-start>30000000){result=ESP_FAIL;break;}
  result=httpd_resp_send_chunk(r,(const char*)buf,8192);if(result==ESP_OK)bandwidth_bytes+=8192;
 }
 if(result==ESP_OK)result=httpd_resp_send_chunk(r,NULL,0);
 bandwidth_ms=(uint32_t)((esp_timer_get_time()-start+999)/1000);bandwidth_result=result;
 free(buf);xSemaphoreGive(stream_guard);return result;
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
 ESP_ERROR_CHECK(esp_netif_init());ESP_ERROR_CHECK(esp_event_loop_create_default());ap=esp_netif_create_default_wifi_ap();if(!ap)return ESP_FAIL;bool use_sta=net_config_use_sta();esp_netif_t *sta=use_sta?esp_netif_create_default_wifi_sta():NULL;if(use_sta&&!sta)return ESP_FAIL;if(sta)esp_netif_set_hostname(sta,hostname);esp_netif_set_hostname(ap,hostname);wifi_init_config_t init=WIFI_INIT_CONFIG_DEFAULT();int64_t wifi_t=esp_timer_get_time();ESP_ERROR_CHECK(esp_wifi_init(&init));boot_wifi_init_ms=(uint32_t)((esp_timer_get_time()-wifi_t+999)/1000);ESP_ERROR_CHECK(esp_wifi_set_storage(WIFI_STORAGE_RAM));wifi_config_t cfg={0};strlcpy((char*)cfg.ap.ssid,app_ssid,sizeof(cfg.ap.ssid));strlcpy((char*)cfg.ap.password,app_password,sizeof(cfg.ap.password));cfg.ap.ssid_len=strlen(app_ssid);cfg.ap.channel=net_config_channel();cfg.ap.max_connection=4;cfg.ap.authmode=WIFI_AUTH_OPEN;ESP_ERROR_CHECK(esp_wifi_set_mode(use_sta?WIFI_MODE_APSTA:WIFI_MODE_AP));ESP_ERROR_CHECK(esp_wifi_set_config(WIFI_IF_AP,&cfg));e=net_config_sta_prepare(sta);if(e!=ESP_OK)ESP_LOGW("PRISMA","STA prepare: %s",esp_err_to_name(e));ESP_ERROR_CHECK(esp_wifi_start());boot_wifi_start_ms=(uint32_t)(esp_timer_get_time()/1000);net_config_radio_apply(use_sta);
 stream_guard=xSemaphoreCreateBinary();if(stream_guard)xSemaphoreGive(stream_guard);else ESP_LOGE("PRISMA","stream guard allocation failed");
 httpd_handle_t server=NULL;httpd_config_t hc=HTTPD_DEFAULT_CONFIG();hc.stack_size=12288;hc.max_uri_handlers=24;hc.lru_purge_enable=true;hc.send_wait_timeout=5;hc.uri_match_fn=httpd_uri_match_wildcard;e=httpd_start(&server,&hc);if(e!=ESP_OK)return e;httpd_uri_t root={.uri="/",.method=HTTP_GET,.handler=landing};ESP_ERROR_CHECK(httpd_register_uri_handler(server,&root));root.uri="/admin";root.handler=page;ESP_ERROR_CHECK(httpd_register_uri_handler(server,&root));httpd_uri_t test={.uri="/api/network/ping",.method=HTTP_GET,.handler=ping};ESP_ERROR_CHECK(httpd_register_uri_handler(server,&test));test.uri="/api/network/bandwidth";test.handler=bandwidth;ESP_ERROR_CHECK(httpd_register_uri_handler(server,&test));test.uri="/api/network/bandwidth-small";ESP_ERROR_CHECK(httpd_register_uri_handler(server,&test));httpd_uri_t st={.uri="/api/status",.method=HTTP_GET,.handler=status};ESP_ERROR_CHECK(httpd_register_uri_handler(server,&st));httpd_uri_t css_uri={.uri="/assets/admin.css",.method=HTTP_GET,.handler=css_asset};ESP_ERROR_CHECK(httpd_register_uri_handler(server,&css_uri));httpd_uri_t js_uri={.uri="/assets/admin.js",.method=HTTP_GET,.handler=js_asset};ESP_ERROR_CHECK(httpd_register_uri_handler(server,&js_uri));e=net_config_register(server);if(e!=ESP_OK)ESP_LOGW("PRISMA","Network API: %s",esp_err_to_name(e));e=camera_controls_register(server);if(e!=ESP_OK)ESP_LOGW("PRISMA","Camera API: %s",esp_err_to_name(e));e=diagnostics_register(server);if(e!=ESP_OK)ESP_LOGW("PRISMA","Diagnostics API: %s",esp_err_to_name(e));httpd_uri_t snap={.uri="/api/frame.jpg",.method=HTTP_GET,.handler=snapshot};ESP_ERROR_CHECK(httpd_register_uri_handler(server,&snap));e=lab_web_register(server);if(e!=ESP_OK)ESP_LOGW("PRISMA","Lab: %s",esp_err_to_name(e));network_ready=true;boot_web_ms=(uint32_t)(esp_timer_get_time()/1000);mdns_ready=discovery_start(hostname)==ESP_OK;
 httpd_uri_t prepare={.uri="/api/video/start",.method=HTTP_POST,.handler=video_prepare};ESP_ERROR_CHECK(httpd_register_uri_handler(server,&prepare));prepare.uri="/api/video/stop";prepare.handler=video_stop;ESP_ERROR_CHECK(httpd_register_uri_handler(server,&prepare));
 httpd_handle_t stream_server=NULL;httpd_config_t sc=HTTPD_DEFAULT_CONFIG();sc.server_port=STREAM_PORT;sc.ctrl_port=32769;sc.stack_size=8192;sc.max_open_sockets=2;sc.lru_purge_enable=true;sc.send_wait_timeout=5;sc.recv_wait_timeout=5;
 e=httpd_start(&stream_server,&sc);if(e==ESP_OK){httpd_uri_t su={.uri="/stream",.method=HTTP_GET,.handler=reference_stream};e=httpd_register_uri_handler(stream_server,&su);}
 stream_server_ready=e==ESP_OK&&stream_guard!=NULL;
 if(stream_server_ready){strlcpy(stream_error,"none",sizeof(stream_error));}else{snprintf(stream_error,sizeof(stream_error),"stream unavailable %s",esp_err_to_name(e));}return ESP_OK;
}
void app_main(void){
 diagnostics_start();camera_owner=xTaskGetCurrentTaskHandle();camera_done=xSemaphoreCreateBinary();
 int64_t t=esp_timer_get_time();esp_err_t e=nvs_flash_init();boot_nvs_ms=(uint32_t)((esp_timer_get_time()-t+999)/1000);if(e==ESP_OK)e=network_start();if(e!=ESP_OK)ESP_LOGE("PRISMA","Network/NVS: %s",esp_err_to_name(e));
 e=display_start();if(e!=ESP_OK)ESP_LOGE("PRISMA","Display: %s",esp_err_to_name(e));
 if(!camera_done)return;
 for(;;){
  uint32_t cmd=0;
  // An armed camera without a stream is stopped after 20s; no idle timer or polling.
  BaseType_t notified=xTaskNotifyWait(0,UINT32_MAX,&cmd,camera_ready&&!stream_clients?pdMS_TO_TICKS(20000):portMAX_DELAY);
  if(notified!=pdTRUE){if(stream_guard&&xSemaphoreTake(stream_guard,0)==pdTRUE){if(camera_ready&&!stream_clients){camera_stop();video_phase="idle_expired";}xSemaphoreGive(stream_guard);}continue;}
  if(cmd==CAMERA_CMD_START){
   video_phase="camera_init";int64_t start=esp_timer_get_time();e=camera_start();camera_init_ms=(uint32_t)((esp_timer_get_time()-start+999)/1000);video_init_result=e;
   if(e==ESP_OK){video_phase="capture_test";e=camera_capture_test();video_first_capture_ms=camera_capture_ms;video_last_result=e;video_phase=e==ESP_OK?"camera_prepared":"capture_test_error";if(e!=ESP_OK)camera_stop();}
   else{video_last_result=e;video_phase="camera_init_error";}
  }else if(cmd==CAMERA_CMD_STOP){e=camera_stop();if(e==ESP_OK&&strcmp(video_phase,"streaming")==0)video_phase="stopped";}
  else e=ESP_ERR_INVALID_ARG;
  camera_command_result=e;xSemaphoreGive(camera_done);
 }
}
