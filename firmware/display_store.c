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

#define DISPLAY_MAGIC       0x4B524446u
#define DISPLAY_VERSION     1u
#define DISPLAY_FLASH_SIZE   (9u * FLASH_SECTOR_SIZE)
#define DISPLAY_FLASH_OFFSET (PICO_FLASH_SIZE_BYTES - FLASH_SECTOR_SIZE - DISPLAY_FLASH_SIZE)

typedef struct __attribute__((packed)) {
    uint32_t magic;
    uint16_t version;
    uint16_t size;
    uint8_t frame_count;
    uint8_t reserved[3];
    uint8_t frames[DISPLAY_MAX_FRAMES][DISPLAY_FRAME_BYTES];
    uint32_t checksum;
} display_blob_t;

_Static_assert(sizeof(display_blob_t) <= DISPLAY_FLASH_SIZE, "display data does not fit flash area");

static display_blob_t current_blob;
static display_blob_t pending_blob;
static bool upload_in_progress = false;
static bool save_pending = false;
static uint32_t upload_started_ms = 0;
static uint32_t current_revision = 1;
static uint8_t flash_image[DISPLAY_FLASH_SIZE] __attribute__((aligned(256)));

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

static void load_defaults(void) {
    memset(&current_blob, 0, sizeof(current_blob));
    current_blob.magic = DISPLAY_MAGIC;
    current_blob.version = DISPLAY_VERSION;
    current_blob.size = sizeof(current_blob);
    current_blob.frame_count = 4;

    uint32_t rng = 0x4B524950u;
    for (int frame = 0; frame < 4; frame++) {
        for (int dot = 0; dot < 14; dot++) {
            int x = default_random(&rng) % 128;
            int y = default_random(&rng) % 32;
            default_set_pixel(current_blob.frames[frame], x, y);
            if ((default_random(&rng) & 3u) == 0) {
                default_set_pixel(current_blob.frames[frame], x + 1, y);
            }
        }
    }

    current_blob.checksum = calculate_checksum(&current_blob);
}

static bool load_from_flash(void) {
    const display_blob_t *stored = (const display_blob_t *)(XIP_BASE + DISPLAY_FLASH_OFFSET);
    display_blob_t temp;
    memcpy(&temp, stored, sizeof(temp));

    if (
        temp.magic != DISPLAY_MAGIC ||
        temp.version != DISPLAY_VERSION ||
        temp.size != sizeof(temp) ||
        temp.frame_count == 0 ||
        temp.frame_count > DISPLAY_MAX_FRAMES ||
        temp.checksum != calculate_checksum(&temp)
    ) return false;

    current_blob = temp;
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
    memset(flash_image, 0xFF, sizeof(flash_image));
    memcpy(flash_image, &pending_blob, sizeof(pending_blob));

    flash_write_params_t params = {
        .offset = DISPLAY_FLASH_OFFSET,
        .data = flash_image,
        .length = DISPLAY_FLASH_SIZE
    };

    return flash_safe_execute(flash_write_callback, &params, UINT32_MAX) == PICO_OK;
}

void display_store_init(void) {
    upload_in_progress = false;
    save_pending = false;
    if (!load_from_flash()) load_defaults();
    current_revision++;
}

void display_store_task(void) {
    uint32_t now = to_ms_since_boot(get_absolute_time());
    if (upload_in_progress && now - upload_started_ms > 30000) {
        display_store_cancel_upload();
    }
    if (!save_pending) return;
    if (save_pending_blob()) save_pending = false;
}

uint8_t display_store_get_frame_count(void) {
    return current_blob.frame_count;
}

const uint8_t *display_store_get_frame(uint8_t index) {
    if (index >= current_blob.frame_count) return NULL;
    return current_blob.frames[index];
}

bool display_store_begin_upload(uint8_t frame_count) {
    if (frame_count == 0 || frame_count > DISPLAY_MAX_FRAMES) return false;
    memset(current_blob.frames, 0, sizeof(current_blob.frames));
    current_blob.frame_count = frame_count;
    upload_in_progress = true;
    upload_started_ms = to_ms_since_boot(get_absolute_time());
    return true;
}

bool display_store_write_chunk(uint8_t frame, uint16_t offset, const uint8_t *data, size_t length) {
    if (!upload_in_progress || data == NULL) return false;
    if (frame >= current_blob.frame_count) return false;
    if (offset >= DISPLAY_FRAME_BYTES) return false;
    if (offset + length > DISPLAY_FRAME_BYTES) return false;
    memcpy(&current_blob.frames[frame][offset], data, length);
    upload_started_ms = to_ms_since_boot(get_absolute_time());
    return true;
}

bool display_store_commit_upload(void) {
    if (!upload_in_progress) return false;
    current_blob.magic = DISPLAY_MAGIC;
    current_blob.version = DISPLAY_VERSION;
    current_blob.size = sizeof(current_blob);
    current_blob.checksum = calculate_checksum(&current_blob);
    pending_blob = current_blob;
    upload_in_progress = false;
    save_pending = true;
    current_revision++;
    return true;
}

void display_store_cancel_upload(void) {
    upload_in_progress = false;
    if (save_pending) current_blob = pending_blob;
    else if (!load_from_flash()) load_defaults();
    current_revision++;
}

bool display_store_is_uploading(void) { return upload_in_progress; }
bool display_store_is_saving(void) { return save_pending; }
uint32_t display_store_revision(void) { return current_revision; }
