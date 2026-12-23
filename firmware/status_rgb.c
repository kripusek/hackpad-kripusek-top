#include "status_rgb.h"

#include <stdbool.h>
#include <stdint.h>

#include "hardware/gpio.h"
#include "hardware/pio.h"
#include "pico/stdlib.h"

#include "settings.h"
#include "ws2812.pio.h"

#define NEOPIXEL_POWER_PIN 11
#define NEOPIXEL_DATA_PIN  12
#define NEOPIXEL_FREQ      800000.0f
#define PRESS_HOLD_MS      100u
#define SAVE_HOLD_MS       300u

static PIO led_pio = pio1;
static uint led_sm = 0;
static uint led_offset = 0;
static bool led_ready = false;
static bool error_active = false;
static uint8_t current_keys = 0;
static uint8_t previous_keys = 0;
static uint32_t press_hold_until = 0;
static uint32_t save_hold_until = 0;
static uint8_t current_state = LED_RUNTIME_OFF;
static uint8_t current_r = 0;
static uint8_t current_g = 0;
static uint8_t current_b = 0;

static uint32_t now_ms(void) {
    return to_ms_since_boot(get_absolute_time());
}

static bool before_deadline(uint32_t now, uint32_t deadline) {
    return (int32_t)(deadline - now) > 0;
}

static uint8_t apply_brightness(uint8_t value, uint8_t brightness) {
    return (uint8_t)(((uint16_t)value * (uint16_t)brightness) / 100u);
}

static uint32_t pack_grb(uint8_t r, uint8_t g, uint8_t b) {
    return ((uint32_t)g << 16) | ((uint32_t)r << 8) | (uint32_t)b;
}

static void write_rgb(uint8_t r, uint8_t g, uint8_t b) {
    if (!led_ready) return;
    if (r == current_r && g == current_g && b == current_b) return;

    pio_sm_put_blocking(
        led_pio,
        led_sm,
        pack_grb(r, g, b) << 8u
    );

    current_r = r;
    current_g = g;
    current_b = b;
}

bool status_rgb_init(void) {
    gpio_init(NEOPIXEL_POWER_PIN);
    gpio_set_dir(NEOPIXEL_POWER_PIN, GPIO_OUT);
    gpio_put(NEOPIXEL_POWER_PIN, 1);
    sleep_us(500);

    int claimed = pio_claim_unused_sm(led_pio, false);
    if (claimed < 0) return false;
    led_sm = (uint)claimed;

    if (!pio_can_add_program(led_pio, &ws2812_program)) {
        pio_sm_unclaim(led_pio, led_sm);
        return false;
    }

    led_offset = pio_add_program(led_pio, &ws2812_program);

    ws2812_program_init(
        led_pio,
        led_sm,
        led_offset,
        NEOPIXEL_DATA_PIN,
        NEOPIXEL_FREQ,
        false
    );

    led_ready = true;
    current_r = 255;
    current_g = 255;
    current_b = 255;
    write_rgb(0, 0, 0);
    sleep_us(100);
    return true;
}

void status_rgb_set_keys(uint8_t keys) {
    uint8_t newly_pressed = keys & (uint8_t)(~previous_keys);
    if (newly_pressed != 0) {
        press_hold_until = now_ms() + PRESS_HOLD_MS;
    }
    previous_keys = keys;
    current_keys = keys;
}

void status_rgb_set_error(bool error) {
    error_active = error;
}

void status_rgb_task(bool uploading, bool saving) {
    if (!led_ready) return;

    uint32_t now = now_ms();
    if (saving) save_hold_until = now + SAVE_HOLD_MS;

    uint8_t led_mode = settings_get_led_mode();
    uint8_t state = LED_RUNTIME_OFF;
    uint8_t color_slot = LED_COLOR_STATIC;

    if (led_mode == LED_MODE_OFF) {
        state = LED_RUNTIME_OFF;
    } else if (led_mode == LED_MODE_STATIC) {
        state = LED_RUNTIME_STATIC;
        color_slot = LED_COLOR_STATIC;
    } else if (error_active) {
        state = LED_RUNTIME_ERROR;
        color_slot = LED_COLOR_ERROR;
    } else if (saving || before_deadline(now, save_hold_until)) {
        state = LED_RUNTIME_SAVE;
        color_slot = LED_COLOR_SAVE;
    } else if (uploading) {
        state = LED_RUNTIME_UPLOAD;
        color_slot = LED_COLOR_UPLOAD;
    } else if (current_keys != 0 || before_deadline(now, press_hold_until)) {
        state = LED_RUNTIME_PRESS;
        color_slot = LED_COLOR_PRESS;
    } else {
        state = LED_RUNTIME_NORMAL;
        color_slot = LED_COLOR_NORMAL;
    }

    uint8_t r = 0, g = 0, b = 0;
    if (state != LED_RUNTIME_OFF) {
        settings_get_led_color(color_slot, &r, &g, &b);
        uint8_t brightness = settings_get_led_brightness();
        r = apply_brightness(r, brightness);
        g = apply_brightness(g, brightness);
        b = apply_brightness(b, brightness);
    }

    current_state = state;
    write_rgb(r, g, b);
}

uint8_t status_rgb_get_state(void) {
    return current_state;
}

void status_rgb_get_current(uint8_t *r, uint8_t *g, uint8_t *b) {
    if (r) *r = current_r;
    if (g) *g = current_g;
    if (b) *b = current_b;
}
