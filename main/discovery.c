#include "discovery.h"
#include "mdns.h"
#include "esp_log.h"
esp_err_t discovery_start(const char *hostname){
 esp_err_t e=mdns_init();if(e!=ESP_OK)return e;
 if((e=mdns_hostname_set(hostname))!=ESP_OK)return e;
 if((e=mdns_instance_name_set("PRISMA PSYCHO CAM"))!=ESP_OK)return e;
 e=mdns_service_add(NULL,"_http","_tcp",80,NULL,0);
 if(e==ESP_OK)ESP_LOGI("MDNS","http://%s.local/",hostname);
 return e;
}
