#include "serial_api.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#include "tusb.h"

#include "display_store.h"
#include "settings.h"
#include "status_rgb.h"

#define LINE_BUF_SIZE 1280

static volatile uint8_t current_keys = 0;
static char line_buf[LINE_BUF_SIZE];
static size_t line_len = 0;
static bool line_overflow = false;

void serial_api_init(void) {
    line_len = 0;
    line_overflow = false;
}

void serial_api_set_keys(uint8_t keys) {
    current_keys = keys;
}

uint8_t serial_api_get_keycode(uint8_t key_index) {
    return settings_get_keycode(key_index);
}

static void cdc_write_all(const char *data, size_t len) {
    size_t offset = 0;
    while (offset < len) {
        if (!tud_cdc_connected()) return;
        uint32_t avail = tud_cdc_write_available();
        if (avail == 0) {
            tud_cdc_write_flush();
            tud_task();
            continue;
        }
        uint32_t chunk = (uint32_t)(len - offset);
        if (chunk > avail) chunk = avail;
        uint32_t written = tud_cdc_write(data + offset, chunk);
        offset += written;
    }
    tud_cdc_write_flush();
}

static void cdc_reply(const char *text) {
    cdc_write_all(text, strlen(text));
}

static int hex_val(char c) {
    if (c >= '0' && c <= '9') return c - '0';
    if (c >= 'a' && c <= 'f') return c - 'a' + 10;
    if (c >= 'A' && c <= 'F') return c - 'A' + 10;
    return -1;
}

static void handle_status(void) {
    uint8_t lr = 0, lg = 0, lb = 0;
    status_rgb_get_current(&lr, &lg, &lb);

    char out[512];
    int pos = snprintf(
        out, sizeof(out),
        "{\"mask\":%u,\"keys\":[%u,%u,%u,%u],\"mode\":%u,\"speed\":%u,\"idle\":%u,\"frames\":%u,"
        "\"led\":{\"mode\":%u,\"brightness\":%u,\"state\":%u,\"rgb\":[%u,%u,%u],\"colors\":[",
        (unsigned)current_keys,
        (unsigned)settings_get_keycode(0),
        (unsigned)settings_get_keycode(1),
        (unsigned)settings_get_keycode(2),
        (unsigned)settings_get_keycode(3),
        (unsigned)settings_get_display_mode(),
        (unsigned)settings_get_frame_ms(),
        (unsigned)settings_get_idle_ms(),
        (unsigned)display_store_get_frame_count(),
        (unsigned)settings_get_led_mode(),
        (unsigned)settings_get_led_brightness(),
        (unsigned)status_rgb_get_state(),
        (unsigned)lr, (unsigned)lg, (unsigned)lb
    );

    for (uint8_t slot = 0; slot < LED_COLOR_COUNT; slot++) {
        uint8_t r = 0, g = 0, b = 0;
        settings_get_led_color(slot, &r, &g, &b);
        pos += snprintf(
            out + pos, sizeof(out) - (size_t)pos,
            "%s[%u,%u,%u]",
            slot == 0 ? "" : ",",
            (unsigned)r, (unsigned)g, (unsigned)b
        );
    }

    pos += snprintf(out + pos, sizeof(out) - (size_t)pos, "]}}\n");
    if (pos > 0 && (size_t)pos < sizeof(out)) {
        cdc_write_all(out, (size_t)pos);
    }
}

static void handle_get_frame(const char *arg) {
    int idx = atoi(arg);
    if (idx < 0 || idx >= DISPLAY_MAX_FRAMES) {
        cdc_reply("ERR\n");
        return;
    }
    const uint8_t *frame = display_store_get_frame((uint8_t)idx);
    if (!frame) {
        cdc_reply("ERR\n");
        return;
    }

    static char frame_out[32 + DISPLAY_FRAME_BYTES * 2 + 4];
    int pos = snprintf(frame_out, sizeof(frame_out), "FRAME %d ", idx);
    static const char hex[] = "0123456789abcdef";
    for (size_t i = 0; i < DISPLAY_FRAME_BYTES; i++) {
        frame_out[pos++] = hex[(frame[i] >> 4) & 0x0f];
        frame_out[pos++] = hex[frame[i] & 0x0f];
    }
    frame_out[pos++] = '\n';
    cdc_write_all(frame_out, (size_t)pos);
}

static void handle_upload_frame(const char *args) {
    char *endptr = NULL;
    long idx = strtol(args, &endptr, 10);
    if (!endptr || endptr == args || idx < 0 || idx >= DISPLAY_MAX_FRAMES) {
        cdc_reply("ERR\n");
        return;
    }
    while (*endptr == ' ') endptr++;
    if (strlen(endptr) != DISPLAY_FRAME_BYTES * 2) {
        cdc_reply("ERR\n");
        return;
    }

    uint8_t decoded[DISPLAY_FRAME_BYTES];
    for (size_t i = 0; i < DISPLAY_FRAME_BYTES; i++) {
        int hi = hex_val(endptr[i * 2]);
        int lo = hex_val(endptr[i * 2 + 1]);
        if (hi < 0 || lo < 0) {
            cdc_reply("ERR\n");
            return;
        }
        decoded[i] = (uint8_t)((hi << 4) | lo);
    }

    for (uint16_t offset = 0; offset < DISPLAY_FRAME_BYTES; offset += 64) {
        if (!display_store_write_chunk((uint8_t)idx, offset, &decoded[offset], 64)) {
            cdc_reply("ERR\n");
            return;
        }
    }
    cdc_reply("OK\n");
}

static void process_line(char *line) {
    if (strcmp(line, "STATUS") == 0) {
        handle_status();
    } else if (strncmp(line, "SET_KEY ", 8) == 0) {
        int key = -1, code = -1;
        if (sscanf(line + 8, "%d %d", &key, &code) == 2 && key >= 0 && key < 4 && code >= 0 && code <= 255) {
            settings_set_keycode((uint8_t)key, (uint8_t)code);
            cdc_reply("OK\n");
        } else {
            cdc_reply("ERR\n");
        }
    } else if (strncmp(line, "SET_DISPLAY ", 12) == 0) {
        int mode = -1, speed = -1, idle = -1;
        if (sscanf(line + 12, "%d %d %d", &mode, &speed, &idle) == 3 &&
            mode >= 0 && mode <= DISPLAY_MODE_PPS &&
            speed >= 50 && speed <= 2000 &&
            idle >= 500 && idle <= 60000) {
            settings_set_display_mode((uint8_t)mode);
            settings_set_frame_ms((uint16_t)speed);
            settings_set_idle_ms((uint16_t)idle);
            cdc_reply("OK\n");
        } else {
            cdc_reply("ERR\n");
        }
    } else if (strncmp(line, "SET_LED_MODE ", 13) == 0) {
        int mode = atoi(line + 13);
        if (mode >= 0 && mode <= LED_MODE_STATUS) {
            settings_set_led_mode((uint8_t)mode);
            cdc_reply("OK\n");
        } else {
            cdc_reply("ERR\n");
        }
    } else if (strncmp(line, "SET_LED_BRIGHTNESS ", 19) == 0) {
        int brightness = atoi(line + 19);
        if (brightness >= 0 && brightness <= 100) {
            settings_set_led_brightness((uint8_t)brightness);
            cdc_reply("OK\n");
        } else {
            cdc_reply("ERR\n");
        }
    } else if (strncmp(line, "SET_LED_COLOR ", 14) == 0) {
        int slot = -1, r = -1, g = -1, b = -1;
        if (sscanf(line + 14, "%d %d %d %d", &slot, &r, &g, &b) == 4 &&
            slot >= 0 && slot < LED_COLOR_COUNT &&
            r >= 0 && r <= 255 && g >= 0 && g <= 255 && b >= 0 && b <= 255) {
            settings_set_led_color((uint8_t)slot, (uint8_t)r, (uint8_t)g, (uint8_t)b);
            cdc_reply("OK\n");
        } else {
            cdc_reply("ERR\n");
        }
    } else if (strncmp(line, "GET_FRAME ", 10) == 0) {
        handle_get_frame(line + 10);
    } else if (strncmp(line, "UPLOAD_BEGIN ", 13) == 0) {
        int count = atoi(line + 13);
        if (count >= 1 && count <= DISPLAY_MAX_FRAMES && display_store_begin_upload((uint8_t)count)) {
            cdc_reply("OK\n");
        } else {
            cdc_reply("ERR\n");
        }
    } else if (strncmp(line, "UPLOAD_FRAME ", 13) == 0) {
        handle_upload_frame(line + 13);
    } else if (strcmp(line, "UPLOAD_COMMIT") == 0) {
        cdc_reply(display_store_commit_upload() ? "OK\n" : "ERR\n");
    } else if (strcmp(line, "UPLOAD_CANCEL") == 0) {
        display_store_cancel_upload();
        cdc_reply("OK\n");
    } else if (line[0] != '\0') {
        cdc_reply("ERR\n");
    }
}

void serial_api_task(void) {
    while (tud_cdc_available()) {
        int ch = tud_cdc_read_char();
        if (ch < 0) break;
        if (ch == '\r') continue;
        if (ch == '\n') {
            if (!line_overflow) {
                line_buf[line_len] = '\0';
                process_line(line_buf);
            } else {
                cdc_reply("ERR\n");
            }
            line_len = 0;
            line_overflow = false;
        } else if (!line_overflow) {
            if (line_len + 1 < LINE_BUF_SIZE) {
                line_buf[line_len++] = (char)ch;
            } else {
                line_overflow = true;
            }
        }
    }
}
