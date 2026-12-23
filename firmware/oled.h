#ifndef OLED_H
#define OLED_H

#include <stdbool.h>
#include <stdint.h>

#define OLED_WIDTH 128
#define OLED_HEIGHT 32

#define OLED_BUFFER_SIZE \
    (OLED_WIDTH * OLED_HEIGHT / 8)


extern uint8_t oled_buffer[OLED_BUFFER_SIZE];


bool oled_init(void);

void oled_clear(void);
void oled_fill(void);

void oled_set_pixel(
    int x,
    int y,
    bool on
);

void oled_draw_char(
    int x,
    int y,
    char c
);

void oled_draw_text(
    int x,
    int y,
    const char *text
);

bool oled_send_buffer(void);


#endif