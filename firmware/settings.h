#ifndef SETTINGS_H
#define SETTINGS_H

#include <stdbool.h>
#include <stdint.h>

#define DISPLAY_MODE_OFF               0
#define DISPLAY_MODE_IDLE_ANIMATION    1
#define DISPLAY_MODE_NONSTOP_ANIMATION 2
#define DISPLAY_MODE_TYPING_ANIMATION  3
#define DISPLAY_MODE_IDLE_IMAGE        4
#define DISPLAY_MODE_STATIC_IMAGE      5
#define DISPLAY_MODE_PPS               6

#define LED_MODE_OFF    0
#define LED_MODE_STATIC 1
#define LED_MODE_STATUS 2

#define LED_COLOR_STATIC 0
#define LED_COLOR_NORMAL 1
#define LED_COLOR_PRESS  2
#define LED_COLOR_UPLOAD 3
#define LED_COLOR_SAVE   4
#define LED_COLOR_ERROR  5
#define LED_COLOR_COUNT  6

void settings_init(void);
void settings_task(void);
bool settings_is_save_pending(void);

uint8_t settings_get_keycode(uint8_t index);
void settings_set_keycode(uint8_t index, uint8_t keycode);

uint8_t settings_get_display_mode(void);
void settings_set_display_mode(uint8_t mode);

uint16_t settings_get_frame_ms(void);
void settings_set_frame_ms(uint16_t frame_ms);

uint16_t settings_get_idle_ms(void);
void settings_set_idle_ms(uint16_t idle_ms);

uint8_t settings_get_led_mode(void);
void settings_set_led_mode(uint8_t mode);

uint8_t settings_get_led_brightness(void);
void settings_set_led_brightness(uint8_t brightness);

void settings_get_led_color(
    uint8_t slot,
    uint8_t *r,
    uint8_t *g,
    uint8_t *b
);

void settings_set_led_color(
    uint8_t slot,
    uint8_t r,
    uint8_t g,
    uint8_t b
);

#endif
