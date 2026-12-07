#include "diagnostics.h"
#include "app.h"
#include "esp_system.h"
#include "esp_heap_caps.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include <stdio.h>
#include <inttypes.h>
static esp_reset_reason_t boot_reason;
void diagnostics_start(void){boot_reason=esp_reset_reason();}
static esp_err_t read_diag(httpd_req_t *r){
 char b[1600];int n=snprintf(b,sizeof(b),"{\"build\":\"%s\",\"reset_reason\":%d,\"uptime_s\":%"PRId64",\"internal_free\":%u,\"internal_min\":%u,\"internal_largest\":%u,\"psram_free\":%u,\"psram_largest\":%u,\"http_stack_high_water\":%u,\"stream_frames\":%u,\"stream_bytes\":%u,\"stream_fps\":%u,\"stream_clients\":%u,\"stream_frame_ms\":%u,\"capture_wait_ms\":%u,\"stream_send_ms\":%u,\"snapshot_frames\":%u,\"snapshot_bytes\":%u,\"snapshot_capture_ms\":%u,\"snapshot_send_ms\":%u,\"jpeg_quality\":%u,\"preview_fps\":%u,\"camera_ready\":%s,\"network_ready\":%s,\"stream_server_ready\":%s}",APP_BUILD,(int)boot_reason,esp_timer_get_time()/1000000,(unsigned)heap_caps_get_free_size(MALLOC_CAP_INTERNAL|MALLOC_CAP_8BIT),(unsigned)heap_caps_get_minimum_free_size(MALLOC_CAP_INTERNAL|MALLOC_CAP_8BIT),(unsigned)heap_caps_get_largest_free_block(MALLOC_CAP_INTERNAL|MALLOC_CAP_8BIT),(unsigned)heap_caps_get_free_size(MALLOC_CAP_SPIRAM),(unsigned)heap_caps_get_largest_free_block(MALLOC_CAP_SPIRAM),(unsigned)uxTaskGetStackHighWaterMark(NULL),(unsigned)stream_frames,(unsigned)stream_bytes,(unsigned)stream_fps,(unsigned)stream_clients,(unsigned)stream_frame_ms,(unsigned)stream_capture_wait_ms,(unsigned)stream_send_ms,(unsigned)snapshot_frames,(unsigned)snapshot_bytes,(unsigned)snapshot_capture_ms,(unsigned)snapshot_send_ms,(unsigned)camera_jpeg_quality,(unsigned)ui_preview_fps,camera_ready?"true":"false",network_ready?"true":"false",stream_server_ready?"true":"false");
 if(n<0||n>=sizeof(b))return httpd_resp_send_err(r,HTTPD_500_INTERNAL_SERVER_ERROR,"diagnostics overflow");
 httpd_resp_set_type(r,"application/json");httpd_resp_set_hdr(r,"Cache-Control","no-store");return httpd_resp_send(r,b,n);
}
esp_err_t diagnostics_register(httpd_handle_t server){httpd_uri_t u={.uri="/api/diagnostics",.method=HTTP_GET,.handler=read_diag};return httpd_register_uri_handler(server,&u);}
