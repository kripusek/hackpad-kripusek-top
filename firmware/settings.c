#include "settings.h"

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>

#include "tusb.h"
#include "hardware/flash.h"
#include "hardware/regs/addressmap.h"
#include "pico/error.h"
#include "pico/flash.h"
#include "pico/stdlib.h"

#define SETTINGS_MAGIC       0x4B525050u
#define SETTINGS_VERSION     4u
#define SETTINGS_FLASH_OFFSET (PICO_FLASH_SIZE_BYTES - FLASH_SECTOR_SIZE)

typedef struct {
    uint32_t magic;
    uint16_t version;
    uint16_t size;
    uint8_t keycodes[4];
    uint32_t checksum;
} settings_v1_t;

typedef struct __attribute__((packed)) {
    uint32_t magic;
    uint16_t version;
    uint16_t size;
    uint8_t keycodes[4];
    uint8_t display_mode;
    uint16_t frame_ms;
    uint8_t reserved;
    uint32_t checksum;
} settings_v2_t;

typedef struct __attribute__((packed)) {
    uint32_t magic;
    uint16_t version;
    uint16_t size;
    uint8_t keycodes[4];
    uint8_t display_mode;
    uint16_t frame_ms;
    uint16_t idle_ms;
    uint8_t reserved[3];
    uint32_t checksum;
} settings_v3_t;

typedef struct __attribute__((packed)) {
    uint32_t magic;
    uint16_t version;
    uint16_t size;
    uint8_t keycodes[4];
    uint8_t display_mode;
    uint16_t frame_ms;
    uint16_t idle_ms;
    uint8_t led_mode;
    uint8_t led_brightness;
    uint8_t led_colors[LED_COLOR_COUNT][3];
    uint8_t reserved[3];
    uint32_t checksum;
} settings_v4_t;

_Static_assert(sizeof(settings_v1_t) == 16, "settings v1 size wrong");
_Static_assert(sizeof(settings_v2_t) == 20, "settings v2 size wrong");
_Static_assert(sizeof(settings_v3_t) == 24, "settings v3 size wrong");
_Static_assert(sizeof(settings_v4_t) == 44, "settings v4 size wrong");

static uint8_t current_keymap[4] = {
    HID_KEY_W,
    HID_KEY_A,
    HID_KEY_S,
    HID_KEY_D
};

static uint8_t current_display_mode = DISPLAY_MODE_NONSTOP_ANIMATION;
static uint16_t current_frame_ms = 350;
static uint16_t current_idle_ms = 5000;
static uint8_t current_led_mode = LED_MODE_STATUS;
static uint8_t current_led_brightness = 20;
static uint8_t current_led_colors[LED_COLOR_COUNT][3];
static bool save_pending = false;
static uint32_t save_after_ms = 0;

static uint32_t hash_data(const uint8_t *data, size_t length) {
    uint32_t hash = 2166136261u;
    for (size_t i = 0; i < length; i++) {
        hash ^= data[i];
        hash *= 16777619u;
    }
    return hash;
}

static uint32_t checksum_v1(const settings_v1_t *blob) {
    return hash_data((const uint8_t *)blob, offsetof(settings_v1_t, checksum));
}

static uint32_t checksum_v2(const settings_v2_t *blob) {
    return hash_data((const uint8_t *)blob, offsetof(settings_v2_t, checksum));
}

static uint32_t checksum_v3(const settings_v3_t *blob) {
    return hash_data((const uint8_t *)blob, offsetof(settings_v3_t, checksum));
}

static uint32_t checksum_v4(const settings_v4_t *blob) {
    return hash_data((const uint8_t *)blob, offsetof(settings_v4_t, checksum));
}

static void load_led_defaults(void) {
    current_led_mode = LED_MODE_STATUS;
    current_led_brightness = 20;

    current_led_colors[LED_COLOR_STATIC][0] = 124;
    current_led_colors[LED_COLOR_STATIC][1] = 58;
    current_led_colors[LED_COLOR_STATIC][2] = 237;

    current_led_colors[LED_COLOR_NORMAL][0] = 109;
    current_led_colors[LED_COLOR_NORMAL][1] = 40;
    current_led_colors[LED_COLOR_NORMAL][2] = 217;

    current_led_colors[LED_COLOR_PRESS][0] = 255;
    current_led_colors[LED_COLOR_PRESS][1] = 255;
    current_led_colors[LED_COLOR_PRESS][2] = 255;

    current_led_colors[LED_COLOR_UPLOAD][0] = 59;
    current_led_colors[LED_COLOR_UPLOAD][1] = 130;
    current_led_colors[LED_COLOR_UPLOAD][2] = 246;

    current_led_colors[LED_COLOR_SAVE][0] = 245;
    current_led_colors[LED_COLOR_SAVE][1] = 158;
    current_led_colors[LED_COLOR_SAVE][2] = 11;

    current_led_colors[LED_COLOR_ERROR][0] = 239;
    current_led_colors[LED_COLOR_ERROR][1] = 68;
    current_led_colors[LED_COLOR_ERROR][2] = 68;
}

static void load_defaults(void) {
    current_keymap[0] = HID_KEY_W;
    current_keymap[1] = HID_KEY_A;
    current_keymap[2] = HID_KEY_S;
    current_keymap[3] = HID_KEY_D;
    current_display_mode = DISPLAY_MODE_NONSTOP_ANIMATION;
    current_frame_ms = 350;
    current_idle_ms = 5000;
    load_led_defaults();
}

static void sanitize_current(void) {
    if (current_display_mode > DISPLAY_MODE_PPS) {
        current_display_mode = DISPLAY_MODE_NONSTOP_ANIMATION;
    }
    if (current_frame_ms < 50 || current_frame_ms > 2000) current_frame_ms = 350;
    if (current_idle_ms < 500 || current_idle_ms > 60000) current_idle_ms = 5000;
    if (current_led_mode > LED_MODE_STATUS) current_led_mode = LED_MODE_STATUS;
    if (current_led_brightness > 100) current_led_brightness = 20;
}

static void schedule_save(void) {
    save_pending = true;
    save_after_ms = to_ms_since_boot(get_absolute_time()) + 500;
}

typedef struct {
    uint32_t offset;
    const uint8_t *page;
} flash_write_params_t;

static void flash_write_callback(void *param) {
    flash_write_params_t *p = (flash_write_params_t *)param;
    flash_range_erase(p->offset, FLASH_SECTOR_SIZE);
    flash_range_program(p->offset, p->page, FLASH_PAGE_SIZE);
}

static bool save_to_flash(void) {
    settings_v4_t blob;
    memset(&blob, 0, sizeof(blob));

    blob.magic = SETTINGS_MAGIC;
    blob.version = SETTINGS_VERSION;
    blob.size = sizeof(blob);
    memcpy(blob.keycodes, current_keymap, sizeof(current_keymap));
    blob.display_mode = current_display_mode;
    blob.frame_ms = current_frame_ms;
    blob.idle_ms = current_idle_ms;
    blob.led_mode = current_led_mode;
    blob.led_brightness = current_led_brightness;
    memcpy(blob.led_colors, current_led_colors, sizeof(current_led_colors));
    blob.checksum = checksum_v4(&blob);

    uint8_t page[FLASH_PAGE_SIZE] __attribute__((aligned(4)));
    memset(page, 0xFF, sizeof(page));
    memcpy(page, &blob, sizeof(blob));

    flash_write_params_t params = {
        .offset = SETTINGS_FLASH_OFFSET,
        .page = page
    };

    return flash_safe_execute(
        flash_write_callback,
        &params,
        UINT32_MAX
    ) == PICO_OK;
}

void settings_init(void) {
    const uint8_t *flash = (const uint8_t *)(XIP_BASE + SETTINGS_FLASH_OFFSET);

    settings_v4_t v4;
    memcpy(&v4, flash, sizeof(v4));
    if (
        v4.magic == SETTINGS_MAGIC &&
        v4.version == 4 &&
        v4.size == sizeof(v4) &&
        v4.checksum == checksum_v4(&v4)
    ) {
        memcpy(current_keymap, v4.keycodes, sizeof(current_keymap));
        current_display_mode = v4.display_mode;
        current_frame_ms = v4.frame_ms;
        current_idle_ms = v4.idle_ms;
        current_led_mode = v4.led_mode;
        current_led_brightness = v4.led_brightness;
        memcpy(current_led_colors, v4.led_colors, sizeof(current_led_colors));
        sanitize_current();
        return;
    }

    settings_v3_t v3;
    memcpy(&v3, flash, sizeof(v3));
    if (
        v3.magic == SETTINGS_MAGIC &&
        v3.version == 3 &&
        v3.size == sizeof(v3) &&
        v3.checksum == checksum_v3(&v3)
    ) {
        memcpy(current_keymap, v3.keycodes, sizeof(current_keymap));
        current_display_mode = v3.display_mode;
        current_frame_ms = v3.frame_ms;
        current_idle_ms = v3.idle_ms;
        load_led_defaults();
        sanitize_current();
        schedule_save();
        return;
    }

    settings_v2_t v2;
    memcpy(&v2, flash, sizeof(v2));
    if (
        v2.magic == SETTINGS_MAGIC &&
        v2.version == 2 &&
        v2.size == sizeof(v2) &&
        v2.checksum == checksum_v2(&v2)
    ) {
        memcpy(current_keymap, v2.keycodes, sizeof(current_keymap));
        if (v2.display_mode == 0) current_display_mode = DISPLAY_MODE_OFF;
        else if (v2.display_mode == 2) current_display_mode = DISPLAY_MODE_STATIC_IMAGE;
        else current_display_mode = DISPLAY_MODE_NONSTOP_ANIMATION;
        current_frame_ms = v2.frame_ms;
        current_idle_ms = 5000;
        load_led_defaults();
        sanitize_current();
        schedule_save();
        return;
    }

    settings_v1_t v1;
    memcpy(&v1, flash, sizeof(v1));
    if (
        v1.magic == SETTINGS_MAGIC &&
        v1.version == 1 &&
        v1.size == sizeof(v1) &&
        v1.checksum == checksum_v1(&v1)
    ) {
        memcpy(current_keymap, v1.keycodes, sizeof(current_keymap));
        current_display_mode = DISPLAY_MODE_NONSTOP_ANIMATION;
        current_frame_ms = 350;
        current_idle_ms = 5000;
        load_led_defaults();
        schedule_save();
        return;
    }

    load_defaults();
}

void settings_task(void) {
    if (!save_pending) return;
    uint32_t now = to_ms_since_boot(get_absolute_time());
    if ((int32_t)(now - save_after_ms) < 0) return;
    save_pending = false;
    if (!save_to_flash()) schedule_save();
}

bool settings_is_save_pending(void) {
    return save_pending;
}

uint8_t settings_get_keycode(uint8_t index) {
    return index < 4 ? current_keymap[index] : 0;
}

void settings_set_keycode(uint8_t index, uint8_t keycode) {
    if (index >= 4 || current_keymap[index] == keycode) return;
    current_keymap[index] = keycode;
    schedule_save();
}

uint8_t settings_get_display_mode(void) {
    return current_display_mode;
}

void settings_set_display_mode(uint8_t mode) {
    if (mode > DISPLAY_MODE_PPS || mode == current_display_mode) return;
    current_display_mode = mode;
    schedule_save();
}

uint16_t settings_get_frame_ms(void) {
    return current_frame_ms;
}

void settings_set_frame_ms(uint16_t frame_ms) {
    if (frame_ms < 50) frame_ms = 50;
    if (frame_ms > 2000) frame_ms = 2000;
    if (frame_ms == current_frame_ms) return;
    current_frame_ms = frame_ms;
    schedule_save();
}

uint16_t settings_get_idle_ms(void) {
    return current_idle_ms;
}

void settings_set_idle_ms(uint16_t idle_ms) {
    if (idle_ms < 500) idle_ms = 500;
    if (idle_ms > 60000) idle_ms = 60000;
    if (idle_ms == current_idle_ms) return;
    current_idle_ms = idle_ms;
    schedule_save();
}

uint8_t settings_get_led_mode(void) {
    return current_led_mode;
}

void settings_set_led_mode(uint8_t mode) {
    if (mode > LED_MODE_STATUS || mode == current_led_mode) return;
    current_led_mode = mode;
    schedule_save();
}

uint8_t settings_get_led_brightness(void) {
    return current_led_brightness;
}

void settings_set_led_brightness(uint8_t brightness) {
    if (brightness > 100) brightness = 100;
    if (brightness == current_led_brightness) return;
    current_led_brightness = brightness;
    schedule_save();
}

void settings_get_led_color(uint8_t slot, uint8_t *r, uint8_t *g, uint8_t *b) {
    if (slot >= LED_COLOR_COUNT) {
        if (r) *r = 0;
        if (g) *g = 0;
        if (b) *b = 0;
        return;
    }
    if (r) *r = current_led_colors[slot][0];
    if (g) *g = current_led_colors[slot][1];
    if (b) *b = current_led_colors[slot][2];
}

void settings_set_led_color(uint8_t slot, uint8_t r, uint8_t g, uint8_t b) {
    if (slot >= LED_COLOR_COUNT) return;
    if (
        current_led_colors[slot][0] == r &&
        current_led_colors[slot][1] == g &&
        current_led_colors[slot][2] == b
    ) return;

    current_led_colors[slot][0] = r;
    current_led_colors[slot][1] = g;
    current_led_colors[slot][2] = b;
    schedule_save();
}
