#pragma once
#include "esp_err.h"
#include "esp_netif.h"
#include "esp_http_server.h"
#include <stdbool.h>
esp_err_t net_config_load(char hostname[33], const char *fallback);
esp_err_t net_config_sta_prepare(esp_netif_t *sta);
esp_err_t net_config_register(httpd_handle_t server);
