#ifndef SERIAL_API_H
#define SERIAL_API_H

#include <stdint.h>

void serial_api_init(void);
void serial_api_set_keys(uint8_t keys);
uint8_t serial_api_get_keycode(uint8_t key_index);
void serial_api_task(void);

#endif
