#include <stdbool.h>
#include <stdint.h>

#include "pico/stdlib.h"
#include "tusb.h"

#include "animations.h"
#include "display_store.h"
#include "matrix.h"
#include "oled.h"
#include "serial_api.h"
#include "settings.h"
#include "status_rgb.h"

static void send_keyboard_report(uint8_t keys) {
    uint8_t keycodes[6] = {0};
    uint8_t report_index = 0;

    for (uint8_t key = 0; key < 4; key++) {
        if (keys & (1u << key)) {
            uint8_t keycode = serial_api_get_keycode(key);
            if (keycode != 0 && report_index < 6) {
                keycodes[report_index++] = keycode;
            }
        }
    }

    tud_hid_keyboard_report(0, 0, keycodes);
}

int main(void) {
    matrix_init();
    settings_init();
    display_store_init();

    bool oled_ok = oled_init();
    if (oled_ok) animation_init();

    bool led_ok = status_rgb_init();
    if (led_ok) status_rgb_set_error(!oled_ok);

    tusb_init();
    serial_api_init();

    uint8_t previous_keys = 0;

    while (true) {
        tud_task();
        serial_api_task();

        uint8_t keys = matrix_scan();
        serial_api_set_keys(keys);

        if (led_ok) {
            status_rgb_set_keys(keys);
            status_rgb_task(
                display_store_is_uploading(),
                settings_is_save_pending() || display_store_is_saving()
            );
        }

        settings_task();
        display_store_task();

        if (oled_ok) {
            animation_set_keys(keys);
            animation_update();
        }

        if (keys != previous_keys && tud_hid_ready()) {
            send_keyboard_report(keys);
            previous_keys = keys;
        }
    }

    return 0;
}
