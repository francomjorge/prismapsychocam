#pragma once
#include "esp_err.h"
#include "esp_http_server.h"
typedef struct {int quality,brightness,contrast,saturation,exposure,auto_exposure,hmirror,vflip;} camera_controls_t;
esp_err_t camera_controls_get(camera_controls_t *out);
esp_err_t camera_control_set(const char *key,int value);
esp_err_t camera_controls_register(httpd_handle_t server);
