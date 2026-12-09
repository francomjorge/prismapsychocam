#include <stdio.h>
#include <string.h>
#include <stdlib.h>
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "freertos/semphr.h"
#include "driver/gpio.h"
#include "driver/spi_master.h"
#include "driver/i2c.h"
#include "esp_lcd_panel_io.h"
#include "esp_lcd_panel_vendor.h"
#include "esp_lcd_panel_ops.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "app.h"
#include "net_config.h"
#define W 240
#define H 320
#define PREVIEW_W 320
#define PREVIEW_H 240
#define DMA_ROWS 20
#define TOUCH_POLL_MS 10
#define TOUCH_CONFIRM_SAMPLES 3
#define TOUCH_RELEASE_SAMPLES 3
#define SWIPE_MIN_X 28
#define TAP_MAX_MOVE 18
#define TAP_MIN_MS 30
#define TAP_MAX_MS 500
#define SWIPE_DEBOUNCE_MS 220
#define TAP_DEBOUNCE_MS 120
static uint16_t *frame,*stripe[2];
static esp_lcd_panel_handle_t panel;
static SemaphoreHandle_t done;
static bool lcd_ok=false,tp_ok=false;

static bool filtered_touch=false;
static uint8_t raw_press_streak=0,raw_release_streak=0;
static int filtered_x=0,filtered_y=0;
uint32_t ui_preview_display_ms=0,ui_preview_loop_ms=0,touch_taps=0,touch_swipes=0,touch_rejected=0;
uint16_t ui_preview_fps=0,touch_poll_ms=TOUCH_POLL_MS,touch_swipe_threshold_px=SWIPE_MIN_X,touch_debounce_ms=SWIPE_DEBOUNCE_MS,touch_confirm_samples=TOUCH_CONFIRM_SAMPLES;
bool display_ready(void){return lcd_ok;}
bool touch_ready(void){return tp_ok;}
static inline int iabs_i(int v){return v<0?-v:v;}
static inline uint16_t rgb(uint8_t r,uint8_t g,uint8_t b){uint16_t c=((r&248)<<8)|((g&252)<<3)|(b>>3);return (c>>8)|(c<<8);}
static void rect(int x,int y,int w,int h,uint16_t c){for(int yy=y;yy<y+h&&yy<H;yy++)for(int xx=x;xx<x+w&&xx<W;xx++)if(xx>=0&&yy>=0)frame[yy*W+xx]=c;}
#include "font.inc"
static void tc(int y,const char*s,int z,uint16_t c){text((W-((int)strlen(s)*6*z-z))/2,y,s,z,c);}
static bool finished(esp_lcd_panel_io_handle_t io,esp_lcd_panel_io_event_data_t*ev,void*ctx){BaseType_t wake=pdFALSE;xSemaphoreGiveFromISR(done,&wake);return wake==pdTRUE;}
static bool wait_done(const char *what){if(xSemaphoreTake(done,pdMS_TO_TICKS(1000))==pdTRUE)return true;lcd_ok=false;ESP_LOGE("LCD","%s DMA timeout",what);return false;}
static void blit(int width,int height,const char *what){
 int pending=0,seq=0;
 for(int y=0;y<height;y+=DMA_ROWS){int rows=(y+DMA_ROWS<=height)?DMA_ROWS:(height-y);if(pending==2){if(!wait_done(what)){vTaskDelete(NULL);return;}pending--;}
  int slot=seq&1;memcpy(stripe[slot],frame+(size_t)y*width,(size_t)width*rows*2);
  if(esp_lcd_panel_draw_bitmap(panel,0,y,width,y+rows,stripe[slot])!=ESP_OK){lcd_ok=false;ESP_LOGE("LCD","%s draw failed",what);while(pending>0){wait_done(what);pending--;}return;}pending++;seq++;}
 while(pending>0){if(!wait_done(what)){vTaskDelete(NULL);return;}pending--;}
}
static void show(void){blit(W,H,"UI");}
static void show_preview(void){blit(PREVIEW_W,PREVIEW_H,"Preview");}
static esp_err_t preview_orientation(bool enabled){esp_err_t e;if(enabled){e=esp_lcd_panel_swap_xy(panel,true);if(e!=ESP_OK)return e;return esp_lcd_panel_mirror(panel,true,false);}e=esp_lcd_panel_mirror(panel,false,false);if(e!=ESP_OK)return e;return esp_lcd_panel_swap_xy(panel,false);}
static esp_err_t render_preview(void){int64_t start=esp_timer_get_time();esp_err_t e=camera_preview_frame((uint8_t*)frame,W*H*2);if(e!=ESP_OK)return e;int64_t output_start=esp_timer_get_time();for(size_t i=0;i<(size_t)W*H;i++){uint16_t p=frame[i];frame[i]=(p>>8)|(p<<8);}show_preview();int64_t end=esp_timer_get_time();ui_preview_display_ms=(uint32_t)((end-output_start+999)/1000);ui_preview_loop_ms=(uint32_t)((end-start+999)/1000);ui_preview_fps=ui_preview_loop_ms?(uint16_t)(1000U/ui_preview_loop_ms):0;return lcd_ok?ESP_OK:ESP_FAIL;}
// Wi-Fi setup is a separate local-only screen. The main swipe navigation is unchanged.
static int wifi_screen=0,scan_page=0,key_page=0;
static bool editing_ssid=false,selected_open=false;
static char chosen_ssid[33],wifi_key[64],wifi_msg[40];
static net_scan_view_t wifi_scan;
static const char *key_rows[3][4]={
 {"1234567890","qwertyuiop","asdfghjkl-","zxcvbnm._@"},
 {"1234567890","QWERTYUIOP","ASDFGHJKL-","ZXCVBNM._@"},
 {"!@#$%^&*()","_-+=[]{}\\|",":;\"'<>,.?/","~\x60        "}
};
static void ui_button(int x,int y,int w,int h,const char *s,uint16_t bg,uint16_t fg){
 rect(x,y,w,h,bg);int n=strlen(s);int z=(n*12<=w-8)?2:1;text(x+(w-n*6*z)/2,y+(h-7*z)/2,s,z,fg);
}
static void text_clip(int x,int y,const char *s,int max,uint16_t color){char buf[41];int n=strlen(s);if(n>max)n=max;if(n>40)n=40;memcpy(buf,s,n);buf[n]=0;text(x,y,buf,1,color);}
static void draw_wifi(void){
 uint16_t bg=rgb(15,20,25),wh=rgb(228,237,234),ac=rgb(116,205,190),bt=rgb(40,63,69),dim=rgb(135,150,150);
 rect(0,0,W,H,bg);
 if(wifi_screen==1){
  tc(10,"WI-FI NETWORKS",2,ac);net_config_scan_snapshot(&wifi_scan);
  if(wifi_scan.state==1)tc(42,"SCANNING...",1,wh);
  else if(wifi_scan.state==3){tc(42,"SCAN FAILED - RETRY",1,wh);}
  else if(wifi_scan.count==0)tc(42,"NO NETWORKS",1,wh);
  for(int j=0;j<5;j++){int i=scan_page*5+j;if(i>=wifi_scan.count)break;int y=55+j*39;
   rect(6,y,228,35,bt);text_clip(12,y+6,wifi_scan.items[i].ssid,32,wh);char line[32];snprintf(line,sizeof(line),"%s %d dBm",wifi_scan.items[i].open?"OPEN":"KEY",wifi_scan.items[i].rssi);text(12,y+20,line,1,dim);
  }
  ui_button(6,254,54,28,"PREV",bt,wh);ui_button(64,254,54,28,"NEXT",bt,wh);ui_button(122,254,112,28,"SCAN",bt,wh);
  ui_button(6,287,74,27,"BACK",bt,wh);ui_button(84,287,74,27,"MANUAL",bt,wh);ui_button(162,287,72,27,"FORGET",bt,wh);
 }else if(wifi_screen==2){
  tc(10,editing_ssid?"NETWORK NAME":"WI-FI PASSWORD",2,ac);
  if(!editing_ssid)text_clip(8,35,chosen_ssid,36,wh);
  char *v=editing_ssid?chosen_ssid:wifi_key;int n=strlen(v);char masked[33];int visible=n>32?32:n;
  if(editing_ssid)text_clip(8,57,v+(n-visible),32,wh);else{memset(masked,'*',visible);masked[visible]=0;text(8,57,masked,1,wh);}
  char count[20];snprintf(count,sizeof(count),"%d/%d",n,editing_ssid?32:63);text(8,76,count,1,dim);
  for(int r=0;r<4;r++)for(int k=0;k<10;k++){char a[2]={key_rows[key_page][r][k],0};if(a[0])ui_button(k*24+1,96+r*38,22,35,a,bt,wh);}
  ui_button(2,250,60,29,key_page==0?"abc":key_page==1?"ABC":"SYM",bt,wh);
  ui_button(65,250,100,29,"SPACE",bt,wh);ui_button(168,250,70,29,"DEL",bt,wh);
  ui_button(2,284,90,32,"BACK",bt,wh);ui_button(96,284,142,32,editing_ssid?"NEXT":"SAVE",rgb(40,100,86),wh);
 }else{
  tc(45,"WI-FI",3,ac);tc(110,wifi_msg,1,wh);
  if(wifi_screen==4){tc(145,"FORGET SAVED NETWORK?",1,wh);ui_button(8,240,108,45,"CANCEL",bt,wh);ui_button(124,240,108,45,"FORGET",rgb(100,48,42),wh);}
  else if(wifi_screen==5)ui_button(20,245,200,40,"BACK",bt,wh);
 }
 show();
}
static void wifi_scan_begin(void){scan_page=0;wifi_screen=1;esp_err_t e=net_config_scan_start();if(e!=ESP_OK){wifi_screen=5;strlcpy(wifi_msg,stream_clients?"STOP VIDEO THEN SCAN":"SCAN BUSY OR FAILED",sizeof(wifi_msg));}draw_wifi();}
static void wifi_save(void){
 esp_err_t e=net_config_local_save(chosen_ssid,wifi_key);memset(wifi_key,0,sizeof(wifi_key));wifi_screen=e==ESP_OK?3:5;
 strlcpy(wifi_msg,e==ESP_OK?"SAVED - RESTARTING":e==ESP_ERR_INVALID_ARG?"KEY MUST BE 8-63 CHARS":"SAVE FAILED",sizeof(wifi_msg));draw_wifi();
}
static void wifi_tap(int x,int y){
 if(wifi_screen==1){
  if(y>=55&&y<250){int i=scan_page*5+(y-55)/39;if(wifi_scan.state==2&&i<wifi_scan.count){strlcpy(chosen_ssid,wifi_scan.items[i].ssid,sizeof(chosen_ssid));selected_open=wifi_scan.items[i].open;memset(wifi_key,0,sizeof(wifi_key));editing_ssid=false;key_page=0;wifi_screen=2;}}
  else if(y>=254&&y<283){if(x<62){if(scan_page>0)scan_page--;}else if(x<120){if((scan_page+1)*5<wifi_scan.count)scan_page++;}else{wifi_scan_begin();return;}}
  else if(y>=287){if(x<82)wifi_screen=0;else if(x<160){chosen_ssid[0]=0;memset(wifi_key,0,sizeof(wifi_key));editing_ssid=true;key_page=0;wifi_screen=2;}else{wifi_screen=4;strlcpy(wifi_msg,"REMOVE SAVED SETTINGS",sizeof(wifi_msg));}}
 }else if(wifi_screen==2){
  char *v=editing_ssid?chosen_ssid:wifi_key;int max=editing_ssid?32:63,n=strlen(v);
  if(y>=96&&y<248){int r=(y-96)/38,k=x/24;if(k<10&&r<4&&n<max&&key_rows[key_page][r][k]){v[n]=key_rows[key_page][r][k];v[n+1]=0;}}
  else if(y>=250&&y<281){if(x<63)key_page=(key_page+1)%3;else if(x<167&&n<max){v[n]=' ';v[n+1]=0;}else if(x>=167&&n>0)v[n-1]=0;}
  else if(y>=284){if(x<94){memset(wifi_key,0,sizeof(wifi_key));wifi_screen=1;}else if(editing_ssid){if(n>0){editing_ssid=false;selected_open=false;key_page=0;}}else if(n>=8||n==0){wifi_save();return;}else{wifi_screen=5;strlcpy(wifi_msg,"KEY MUST BE 8-63 CHARS",sizeof(wifi_msg));}}
 }else if(wifi_screen==4&&y>=240){if(x<120)wifi_screen=1;else{chosen_ssid[0]=wifi_key[0]=0;wifi_save();return;}}
 else if(wifi_screen==5&&y>=240)wifi_screen=1;
 if(wifi_screen)draw_wifi();
}
static void draw(int page,int phase){
 (void)phase;
 if(wifi_screen){draw_wifi();return;}
 char sta_ip[16];bool lan=net_config_sta_ip(sta_ip);char host[40];snprintf(host,sizeof(host),"%s.local",app_hostname());
 uint16_t wh=rgb(240,240,240),accent=rgb(215,198,162),dim=rgb(100,100,100);
 rect(0,0,W,H,rgb(16,16,16));
 if(page==1){
 for(int y=-34;y<=34;y++)for(int x=-65;x<=65;x++){int ay=y<0?-y:y;int edge=34*(65*65-x*x)/(65*65);int d=x*x+y*y;if((ay>=edge-1&&ay<=edge+1)||(d>=100&&d<=144)||(d>=400&&d<=484)||(d>=900&&d<=1024)||d<=25)rect(120+x,83+y,1,1,accent);}
 tc(136,"PRISMA",4,wh);tc(177,"PSYCHO CAM",2,accent);tc(207,lan?"LAN CONNECTED":net_config_use_sta()?"CONNECTING WI-FI":"AP MODE",1,accent);tc(224,lan?sta_ip:network_ready?"192.168.4.1":"NETWORK ERROR",2,wh);text_clip(8,249,host,37,wh);tc(270,camera_ready?"CAMERA READY":"CAMERA NOT READY",1,dim);
 }else if(page==0){
 tc(20,"ADMIN",3,wh);tc(64,lan?"NETWORK / LAN":"NETWORK / AP",2,accent);tc(94,app_ssid,1,wh);tc(120,lan?sta_ip:"192.168.4.1",2,wh);text_clip(8,145,host,37,wh);ui_button(16,178,208,58,"WI-FI SETUP",rgb(40,63,69),wh);tc(250,APP_BUILD,1,dim);
 }else{
 tc(22,"CAMERA",3,wh);tc(112,camera_capture_ready?"CAMERA READY":"CAMERA NOT READY",1,accent);tc(158,"WEB ONLY",2,wh);tc(192,"PRISMA PSYCHO CAM",1,accent);tc(220,lan?sta_ip:"192.168.4.1",2,dim);
 }
 for(int i=0;i<3;i++)rect(96+i*20,297,8,8,i==page?accent:dim);
 show();
}
static esp_err_t read_touch_raw(bool *pressed,int*x,int*y){uint8_t reg=2,b[5];esp_err_t e=i2c_master_write_read_device(I2C_NUM_0,0x15,&reg,1,b,5,pdMS_TO_TICKS(30));if(e!=ESP_OK)return e;uint8_t fingers=b[0]&15;*pressed=(fingers==1);*x=((b[1]&15)<<8)|b[2];*y=((b[3]&15)<<8)|b[4];if(*x>=W||*y>=H)*pressed=false;return ESP_OK;}
static esp_err_t read_touch(bool *pressed,int*x,int*y){bool raw=false;int rx=0,ry=0;esp_err_t e=read_touch_raw(&raw,&rx,&ry);if(e!=ESP_OK)return e;if(raw){raw_release_streak=0;filtered_x=rx;filtered_y=ry;if(!filtered_touch){if(raw_press_streak<255)raw_press_streak++;if(raw_press_streak>=TOUCH_CONFIRM_SAMPLES){filtered_touch=true;raw_press_streak=0;}}}else{if(!filtered_touch&&raw_press_streak>0){touch_rejected++;raw_press_streak=0;}if(filtered_touch){if(raw_release_streak<255)raw_release_streak++;if(raw_release_streak>=TOUCH_RELEASE_SAMPLES){filtered_touch=false;raw_release_streak=0;}}else raw_release_streak=0;}*pressed=filtered_touch;*x=filtered_x;*y=filtered_y;return ESP_OK;}
static void ui_task(void*unused){
 int page=1,sx=0,sy=0;bool down=false,wait_release=false;
 bool last_cam=camera_ready,last_net=network_ready;draw(page,0);gpio_set_level(1,1);
 int64_t block_until=0,touch_at=0,last_update=0;char last_ip[16]="";int last_scan=-1;
 while(1){bool touched=false;int x=0,y=0;esp_err_t e=tp_ok?read_touch(&touched,&x,&y):ESP_FAIL;int64_t now=esp_timer_get_time();
  if(e==ESP_OK){if(wait_release){if(!touched){wait_release=false;down=false;}}else if(now>=block_until){if(touched){if(!down){down=true;sx=x;sy=y;touch_at=now;}else{int dx=x-sx,dy=y-sy;if(!wifi_screen&&iabs_i(dx)>=SWIPE_MIN_X&&iabs_i(dx)>=iabs_i(dy)+10&&((dx<0&&page<2)||(dx>0&&page>0))){page+=dx<0?1:-1;touch_swipes++;draw(page,0);down=false;wait_release=true;block_until=now+(int64_t)SWIPE_DEBOUNCE_MS*1000;}}}else if(down){down=false;if(now-touch_at>=30000&&now-touch_at<1500000){if(wifi_screen){wifi_tap(sx,sy);if(!wifi_screen)draw(page,0);}else if(page==0&&sx>=16&&sx<=224&&sy>=178&&sy<=236)wifi_scan_begin();touch_taps++;block_until=now+120000;}}}}
  if(now-last_update>=500000){last_update=now;char ip[16];net_config_sta_ip(ip);if(strcmp(last_ip,ip)){strlcpy(last_ip,ip,sizeof(last_ip));if(!wifi_screen)draw(page,0);}if(wifi_screen==1){net_scan_view_t view;net_config_scan_snapshot(&view);if(view.state!=last_scan){last_scan=view.state;draw_wifi();}}}
  if(last_cam!=camera_ready||last_net!=network_ready){last_cam=camera_ready;last_net=network_ready;draw(page,0);}
  vTaskDelay(pdMS_TO_TICKS(TOUCH_POLL_MS));
 }
}
#define TRY(expr) do{esp_err_t e=(expr);if(e!=ESP_OK)return e;}while(0)
esp_err_t display_start(void){
 frame=heap_caps_malloc(W*H*2,MALLOC_CAP_SPIRAM|MALLOC_CAP_8BIT);if(!frame)frame=heap_caps_malloc(W*H*2,MALLOC_CAP_8BIT);stripe[0]=heap_caps_malloc(PREVIEW_W*DMA_ROWS*2,MALLOC_CAP_DMA|MALLOC_CAP_INTERNAL);stripe[1]=heap_caps_malloc(PREVIEW_W*DMA_ROWS*2,MALLOC_CAP_DMA|MALLOC_CAP_INTERNAL);done=xSemaphoreCreateCounting(2,0);if(!frame||!stripe[0]||!stripe[1]||!done)return ESP_ERR_NO_MEM;
 TRY(gpio_set_direction(1,GPIO_MODE_OUTPUT));TRY(gpio_set_level(1,0));spi_bus_config_t bus={.sclk_io_num=39,.mosi_io_num=38,.miso_io_num=40,.quadwp_io_num=-1,.quadhd_io_num=-1,.max_transfer_sz=PREVIEW_W*DMA_ROWS*2};TRY(spi_bus_initialize(SPI2_HOST,&bus,SPI_DMA_CH_AUTO));
 esp_lcd_panel_io_handle_t io;esp_lcd_panel_io_spi_config_t cfg={.dc_gpio_num=42,.cs_gpio_num=45,.pclk_hz=40000000,.lcd_cmd_bits=8,.lcd_param_bits=8,.spi_mode=0,.trans_queue_depth=2,.on_color_trans_done=finished};TRY(esp_lcd_new_panel_io_spi((esp_lcd_spi_bus_handle_t)SPI2_HOST,&cfg,&io));esp_lcd_panel_dev_config_t pc={.reset_gpio_num=-1,.rgb_ele_order=LCD_RGB_ELEMENT_ORDER_RGB,.bits_per_pixel=16};TRY(esp_lcd_new_panel_st7789(io,&pc,&panel));TRY(esp_lcd_panel_reset(panel));TRY(esp_lcd_panel_init(panel));TRY(esp_lcd_panel_mirror(panel,false,false));TRY(esp_lcd_panel_swap_xy(panel,false));TRY(esp_lcd_panel_invert_color(panel,true));TRY(esp_lcd_panel_disp_on_off(panel,true));lcd_ok=true;
 i2c_config_t ic={.mode=I2C_MODE_MASTER,.sda_io_num=48,.scl_io_num=47,.sda_pullup_en=GPIO_PULLUP_ENABLE,.scl_pullup_en=GPIO_PULLUP_ENABLE,.master.clk_speed=400000};esp_err_t e=i2c_param_config(I2C_NUM_0,&ic);if(e==ESP_OK)e=i2c_driver_install(I2C_NUM_0,ic.mode,0,0,0);if(e==ESP_OK){uint8_t reg=0xa7,id=0;e=i2c_master_write_read_device(I2C_NUM_0,0x15,&reg,1,&id,1,pdMS_TO_TICKS(100));tp_ok=e==ESP_OK&&id==0xb6;ESP_LOGI("TOUCH","ID %02x %s; confirm=%u poll=%u swipe=%u debounce=%u",id,esp_err_to_name(e),touch_confirm_samples,touch_poll_ms,touch_swipe_threshold_px,touch_debounce_ms);}
 if(xTaskCreate(ui_task,"ui",7168,NULL,3,NULL)!=pdPASS){lcd_ok=false;return ESP_ERR_NO_MEM;}return ESP_OK;
}
