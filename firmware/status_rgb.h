#ifndef STATUS_RGB_H
#define STATUS_RGB_H

#include <stdbool.h>
#include <stdint.h>

#define LED_RUNTIME_NORMAL 0
#define LED_RUNTIME_PRESS  1
#define LED_RUNTIME_UPLOAD 2
#define LED_RUNTIME_SAVE   3
#define LED_RUNTIME_ERROR  4
#define LED_RUNTIME_STATIC 5
#define LED_RUNTIME_OFF    6

bool status_rgb_init(void);
void status_rgb_set_keys(uint8_t keys);
void status_rgb_set_error(bool error);
void status_rgb_task(bool uploading, bool saving);
uint8_t status_rgb_get_state(void);
void status_rgb_get_current(uint8_t *r, uint8_t *g, uint8_t *b);

#endif
