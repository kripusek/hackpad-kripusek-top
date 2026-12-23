#ifndef ANIMATIONS_H
#define ANIMATIONS_H

#include <stdint.h>

void animation_init(void);

void animation_set_keys(
    uint8_t keys
);

void animation_update(void);

#endif