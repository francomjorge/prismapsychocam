#pragma once
#include "esp_http_server.h"
void diagnostics_start(void);
esp_err_t diagnostics_register(httpd_handle_t server);
