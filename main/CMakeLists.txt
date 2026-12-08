idf_component_register(SRCS "main.c" "display.c" "camera.c" "discovery.c" "net_config.c" "camera_controls.c" "diagnostics.c" "lab_web.c" INCLUDE_DIRS "." PRIV_INCLUDE_DIRS "${CMAKE_CURRENT_BINARY_DIR}"
 REQUIRES esp_wifi esp_event esp_netif nvs_flash esp_http_server driver esp_lcd esp_timer heap spi_flash esp_app_format mdns json
 EMBED_TXTFILES "web/video_test.html" "web/admin.html" "web/admin.css" "web/admin.js"
 EMBED_FILES "web/dreamnet.mjs" "web/dreamnet.mjs.gz" "web/four.dnw" "web/eyeballs.dnw" "web/pandas.dnw")
set(LAB_ROOT "${CMAKE_CURRENT_LIST_DIR}/../browser")
file(GLOB_RECURSE LAB_INPUTS CONFIGURE_DEPENDS "${LAB_ROOT}/*.mjs" "${LAB_ROOT}/lab/*.html" "${LAB_ROOT}/lab/*.css")
set_property(DIRECTORY APPEND PROPERTY CMAKE_CONFIGURE_DEPENDS ${LAB_INPUTS} "${CMAKE_CURRENT_LIST_DIR}/../tools/pack_lab.py")
execute_process(COMMAND python3 "${CMAKE_CURRENT_LIST_DIR}/../tools/pack_lab.py" "${LAB_ROOT}" "${CMAKE_CURRENT_BINARY_DIR}/lab_assets.inc" RESULT_VARIABLE LAB_RESULT)
if(NOT LAB_RESULT EQUAL 0)
 message(FATAL_ERROR "Lab asset pack failed")
endif()
