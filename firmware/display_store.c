#include "display_store.h"

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include <string.h>

#include "hardware/flash.h"
#include "hardware/regs/addressmap.h"
#include "pico/error.h"
#include "pico/flash.h"
#include "pico/stdlib.h"

#define DISPLAY_MAGIC        0x4B524446u
#define DISPLAY_VERSION      2u
// 32 sectors = 128 KB (last sector is reserved for settings.c)
#define DISPLAY_FLASH_SIZE   (32u * FLASH_SECTOR_SIZE)
#define DISPLAY_FLASH_OFFSET (PICO_FLASH_SIZE_BYTES - FLASH_SECTOR_SIZE - DISPLAY_FLASH_SIZE)

typedef struct __attribute__((packed)) {
    uint32_t magic;
    uint16_t version;
    uint32_t size;
    uint8_t frame_count;
    uint8_t reserved;
    uint8_t frames[DISPLAY_MAX_FRAMES][DISPLAY_FRAME_BYTES];
    uint32_t checksum;
} display_blob_t;

_Static_assert(sizeof(display_blob_t) <= DISPLAY_FLASH_SIZE, "display data does not fit flash area");

static uint8_t flash_image[DISPLAY_FLASH_SIZE] __attribute__((aligned(256)));
static uint8_t default_frames[4][DISPLAY_FRAME_BYTES];
static bool flash_valid = false;
static bool upload_in_progress = false;
static bool save_pending = false;
static uint32_t upload_started_ms = 0;
static uint32_t current_revision = 1;

static uint32_t hash_data(const uint8_t *data, size_t length) {
    uint32_t hash = 2166136261u;
    for (size_t i = 0; i < length; i++) {
        hash ^= data[i];
        hash *= 16777619u;
    }
    return hash;
}

static uint32_t calculate_checksum(const display_blob_t *blob) {
    return hash_data((const uint8_t *)blob, offsetof(display_blob_t, checksum));
}

static uint32_t default_random(uint32_t *state) {
    *state ^= *state << 13;
    *state ^= *state >> 17;
    *state ^= *state << 5;
    return *state;
}

static void default_set_pixel(uint8_t *frame, int x, int y) {
    if (x < 0 || x >= 128 || y < 0 || y >= 32) return;
    frame[(y / 8) * 128 + x] |= (uint8_t)(1u << (y & 7));
}

static void init_defaults(void) {
    memset(default_frames, 0, sizeof(default_frames));
    uint32_t rng = 0x4B524950u;
    for (int frame = 0; frame < 4; frame++) {
        for (int dot = 0; dot < 14; dot++) {
            int x = (int)(default_random(&rng) % 128u);
            int y = (int)(default_random(&rng) % 32u);
            default_set_pixel(default_frames[frame], x, y);
            if ((default_random(&rng) & 3u) == 0) {
                default_set_pixel(default_frames[frame], x + 1, y);
            }
        }
    }
}

static const display_blob_t *stored_blob(void) {
    return (const display_blob_t *)(XIP_BASE + DISPLAY_FLASH_OFFSET);
}

static bool validate_flash(void) {
    const display_blob_t *stored = stored_blob();
    if (
        stored->magic != DISPLAY_MAGIC ||
        stored->version != DISPLAY_VERSION ||
        stored->size != sizeof(display_blob_t) ||
        stored->frame_count == 0 ||
        stored->frame_count > DISPLAY_MAX_FRAMES ||
        stored->checksum != calculate_checksum(stored)
    ) {
        flash_valid = false;
        return false;
    }
    flash_valid = true;
    return true;
}

typedef struct {
    uint32_t offset;
    const uint8_t *data;
    size_t length;
} flash_write_params_t;

static void flash_write_callback(void *param) {
    flash_write_params_t *p = (flash_write_params_t *)param;
    flash_range_erase(p->offset, DISPLAY_FLASH_SIZE);
    flash_range_program(p->offset, p->data, p->length);
}

static bool save_pending_blob(void) {
    flash_write_params_t params = {
        .offset = DISPLAY_FLASH_OFFSET,
        .data = flash_image,
        .length = DISPLAY_FLASH_SIZE
    };
    bool ok = flash_safe_execute(flash_write_callback, &params, UINT32_MAX) == PICO_OK;
    if (ok) validate_flash();
    return ok;
}

void display_store_init(void) {
    upload_in_progress = false;
    save_pending = false;
    init_defaults();
    validate_flash();
    current_revision++;
}

void display_store_task(void) {
    uint32_t now = to_ms_since_boot(get_absolute_time());
    if (upload_in_progress && now - upload_started_ms > 60000) {
        display_store_cancel_upload();
    }
    if (!save_pending) return;
    if (save_pending_blob()) save_pending = false;
}

uint8_t display_store_get_frame_count(void) {
    if (flash_valid) return stored_blob()->frame_count;
    return 4;
}

const uint8_t *display_store_get_frame(uint8_t index) {
    if (flash_valid) {
        const display_blob_t *stored = stored_blob();
        if (index >= stored->frame_count) return NULL;
        return stored->frames[index];
    }
    if (index >= 4) return NULL;
    return default_frames[index];
}

bool display_store_begin_upload(uint8_t frame_count) {
    if (frame_count == 0 || frame_count > DISPLAY_MAX_FRAMES) return false;
    memset(flash_image, 0xFF, sizeof(flash_image));
    display_blob_t *work = (display_blob_t *)flash_image;
    memset(work, 0, sizeof(display_blob_t));
    work->frame_count = frame_count;
    upload_in_progress = true;
    upload_started_ms = to_ms_since_boot(get_absolute_time());
    return true;
}

bool display_store_write_chunk(uint8_t frame, uint16_t offset, const uint8_t *data, size_t length) {
    if (!upload_in_progress || data == NULL) return false;
    display_blob_t *work = (display_blob_t *)flash_image;
    if (frame >= work->frame_count) return false;
    if (offset >= DISPLAY_FRAME_BYTES) return false;
    if (offset + length > DISPLAY_FRAME_BYTES) return false;
    memcpy(&work->frames[frame][offset], data, length);
    upload_started_ms = to_ms_since_boot(get_absolute_time());
    return true;
}

bool display_store_commit_upload(void) {
    if (!upload_in_progress) return false;
    display_blob_t *work = (display_blob_t *)flash_image;
    work->magic = DISPLAY_MAGIC;
    work->version = DISPLAY_VERSION;
    work->size = sizeof(display_blob_t);
    work->checksum = calculate_checksum(work);
    upload_in_progress = false;
    save_pending = true;
    current_revision++;
    return true;
}

void display_store_cancel_upload(void) {
    upload_in_progress = false;
    current_revision++;
}

bool display_store_is_uploading(void) { return upload_in_progress; }
bool display_store_is_saving(void) { return save_pending; }
uint32_t display_store_revision(void) { return current_revision; }
