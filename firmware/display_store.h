#ifndef DISPLAY_STORE_H
#define DISPLAY_STORE_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define DISPLAY_FRAME_BYTES 512
#define DISPLAY_MAX_FRAMES  250

void display_store_init(void);
void display_store_task(void);
uint8_t display_store_get_frame_count(void);
const uint8_t *display_store_get_frame(uint8_t index);
bool display_store_begin_upload(uint8_t frame_count);
bool display_store_write_chunk(uint8_t frame, uint16_t offset, const uint8_t *data, size_t length);
bool display_store_commit_upload(void);
void display_store_cancel_upload(void);
bool display_store_is_uploading(void);
bool display_store_is_saving(void);
uint32_t display_store_revision(void);

#endif
