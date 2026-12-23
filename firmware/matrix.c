#include "matrix.h"
#include "pico/stdlib.h"

#define COL0 26
#define COL1 27

#define ROW0 28
#define ROW1 29

static const uint COL_PINS[2] = {
    COL0,
    COL1
};

static const uint ROW_PINS[2] = {
    ROW0,
    ROW1
};


void matrix_init(void) {
    // Kolumny: INPUT + pull-up
    for (int col = 0; col < 2; col++) {
        gpio_init(COL_PINS[col]);
        gpio_set_dir(COL_PINS[col], GPIO_IN);
        gpio_pull_up(COL_PINS[col]);
    }

    // Oba wiersze początkowo odłączone
    for (int row = 0; row < 2; row++) {
        gpio_init(ROW_PINS[row]);
        gpio_set_dir(ROW_PINS[row], GPIO_IN);
        gpio_disable_pulls(ROW_PINS[row]);
    }
}


uint8_t matrix_scan(void) {
    uint8_t result = 0;

    for (int row = 0; row < 2; row++) {

        // OBA wiersze najpierw odłączone
        for (int r = 0; r < 2; r++) {
            gpio_set_dir(ROW_PINS[r], GPIO_IN);
            gpio_disable_pulls(ROW_PINS[r]);
        }

        // Aktywujemy tylko aktualny wiersz jako LOW
        gpio_put(ROW_PINS[row], 0);
        gpio_set_dir(ROW_PINS[row], GPIO_OUT);

        sleep_us(50);

        // Czytaj kolumny
        for (int col = 0; col < 2; col++) {
            if (!gpio_get(COL_PINS[col])) {
                uint8_t bit =
                    (uint8_t)(row * 2 + col);

                result |= (1u << bit);
            }
        }

        // Odłącz aktualny wiersz
        gpio_set_dir(ROW_PINS[row], GPIO_IN);
        gpio_disable_pulls(ROW_PINS[row]);
    }

    return result;
}