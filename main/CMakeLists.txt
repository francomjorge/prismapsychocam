idf_component_register(SRCS "main.c" "display.c" "camera.c" "discovery.c" "net_config.c" "camera_controls.c" "diagnostics.c" INCLUDE_DIRS "."
 REQUIRES esp_wifi esp_event esp_netif nvs_flash esp_http_server driver esp_lcd esp_timer heap spi_flash esp_app_format mdns json
 EMBED_TXTFILES "web/admin.html" "web/admin.css" "web/admin.js")
