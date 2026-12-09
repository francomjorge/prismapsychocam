#pragma once
#include "esp_err.h"
#include "esp_netif.h"
#include "esp_http_server.h"
#include <stdbool.h>
esp_err_t net_config_load(char hostname[33], const char *fallback);
esp_err_t net_config_sta_prepare(esp_netif_t *sta);
esp_err_t net_config_register(httpd_handle_t server);

#include <stdint.h>
bool net_config_use_sta(void);
uint8_t net_config_channel(void);
int8_t net_config_tx_power(void);
void net_config_radio_apply(bool use_sta);
uint32_t net_config_sta_disconnects(void);
uint32_t net_config_ap_disconnects(void);
uint16_t net_config_last_sta_reason(void);
uint32_t net_config_sta_retries(void);

uint32_t net_config_ap_start_ms(void);
uint32_t net_config_last_association_ms(void);
uint32_t net_config_last_dhcp_ms(void);
#define NET_SCAN_MAX 24
typedef struct {char ssid[33];int8_t rssi;bool open;} net_scan_item_t;
typedef struct {int state,count;esp_err_t error;net_scan_item_t items[NET_SCAN_MAX];} net_scan_view_t;
bool net_config_sta_ip(char ip[16]);
void net_config_scan_snapshot(net_scan_view_t *out);
esp_err_t net_config_scan_start(void);
esp_err_t net_config_local_save(const char *ssid,const char *password);
