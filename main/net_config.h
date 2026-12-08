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
