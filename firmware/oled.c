#include "oled.h"

#include <stddef.h>
#include <stdint.h>
#include <stdbool.h>
#include <string.h>

#include "pico/stdlib.h"

#include "hardware/pio.h"
#include "hardware/clocks.h"

#include "oled_i2c.pio.h"


// ======================================================
// TWOJE PCB
// ======================================================
//
// GP6 -> fizyczne SCL OLED
// GP7 -> fizyczne SDA OLED
//
// To jest właśnie powód użycia PIO.
// ======================================================

#define OLED_SCL       6
#define OLED_SDA       7

#define OLED_ADDR      0x3C


// Używamy PIO1, żeby zostawić PIO0 możliwie wolne.
#define OLED_PIO       pio1

// około 1 MHz zegara instrukcji PIO.
// Faktyczne I2C jest znacznie wolniejsze,
// około kilkudziesięciu kHz.
#define OLED_PIO_CLOCK 5000000.0f


uint8_t oled_buffer[OLED_BUFFER_SIZE];


// Bufor:
// [0] = control byte 0x40
// [1..512] = obraz
static uint8_t framebuffer_tx[
    OLED_BUFFER_SIZE + 1
];


static PIO oled_pio = OLED_PIO;

static uint oled_sm;
static uint oled_program_offset;

static bool bus_initialized = false;


// ======================================================
// BYTE -> OPEN DRAIN BIT PATTERN
// ======================================================
//
// I2C wysyła MSB jako pierwszy.
//
// PIO bierze LSB jako pierwszy.
//
// Dodatkowo:
//
// data 0 -> SDA musi być OUTPUT LOW = 1 w PINDIRS
// data 1 -> SDA INPUT/released    = 0 w PINDIRS
//
// dlatego odwracamy jednocześnie kolejność i logikę.
// ======================================================

static uint8_t encode_i2c_byte(
    uint8_t value
) {
    uint8_t result = 0;

    for (int i = 0; i < 8; i++) {

        bool bit =
            (value &
             (1u << (7 - i))) != 0;

        if (!bit) {
            result |=
                (uint8_t)(1u << i);
        }
    }

    return result;
}


// ======================================================
// WAIT FOR PIO
// ======================================================

static bool wait_transfer_done(void) {

    absolute_time_t timeout =
        make_timeout_time_ms(500);


    while (
        !pio_interrupt_get(
            oled_pio,
            0
        )
    ) {

        if (
            absolute_time_diff_us(
                get_absolute_time(),
                timeout
            ) <= 0
        ) {
            return false;
        }

        tight_loop_contents();
    }


    pio_interrupt_clear(
        oled_pio,
        0
    );


    return true;
}


// ======================================================
// RAW I2C WRITE
// ======================================================

static bool oled_bus_write(
    const uint8_t *data,
    size_t length
) {
    if (
        !bus_initialized ||
        data == NULL ||
        length == 0
    ) {
        return false;
    }


    // +1 ponieważ pierwszym bajtem jest:
    //
    // address << 1 | WRITE

    uint32_t total_bytes =
        (uint32_t)length + 1u;


    pio_interrupt_clear(
        oled_pio,
        0
    );


    // Pierwsze słowo dla PIO:
    // liczba bajtów - 1

    pio_sm_put_blocking(
        oled_pio,
        oled_sm,
        total_bytes - 1u
    );


    // ADDRESS + WRITE

    pio_sm_put_blocking(
        oled_pio,
        oled_sm,
        encode_i2c_byte(
            (uint8_t)(
                OLED_ADDR << 1
            )
        )
    );


    // DATA

    for (
        size_t i = 0;
        i < length;
        i++
    ) {
        pio_sm_put_blocking(
            oled_pio,
            oled_sm,
            encode_i2c_byte(
                data[i]
            )
        );
    }


    return wait_transfer_done();
}


// ======================================================
// PIO BUS INIT
// ======================================================

static bool oled_bus_init(void) {

    if (bus_initialized) {
        return true;
    }


    oled_program_offset =
        pio_add_program(
            oled_pio,
            &oled_i2c_program
        );


    int claimed_sm =
        pio_claim_unused_sm(
            oled_pio,
            true
        );


    if (claimed_sm < 0) {
        return false;
    }


    oled_sm =
        (uint)claimed_sm;


    // GPIO -> PIO1

    pio_gpio_init(
        oled_pio,
        OLED_SDA
    );

    pio_gpio_init(
        oled_pio,
        OLED_SCL
    );


    // Pull-up jako dodatkowe zabezpieczenie.
    // Jeśli moduł ma własne pull-upy, działają równolegle.

    gpio_pull_up(OLED_SDA);
    gpio_pull_up(OLED_SCL);


    pio_sm_config config =
        oled_i2c_program_get_default_config(
            oled_program_offset
        );


    // SDA sterowane przez OUT PINDIRS

    sm_config_set_out_pins(
        &config,
        OLED_SDA,
        1
    );


    // SDA sterowane również przez SET PINDIRS

    sm_config_set_set_pins(
        &config,
        OLED_SDA,
        1
    );


    // SCL jako side-set

    sm_config_set_sideset_pins(
        &config,
        OLED_SCL
    );


    // LSB first z naszego zakodowanego bajtu.
    // Bez autopull.

    sm_config_set_out_shift(
        &config,
        true,
        false,
        32
    );


    float divider =
        (float)clock_get_hz(clk_sys) /
        OLED_PIO_CLOCK;


    sm_config_set_clkdiv(
        &config,
        divider
    );


    pio_sm_init(
        oled_pio,
        oled_sm,
        oled_program_offset,
        &config
    );


    // Output value obu GPIO = LOW.
    // PIO będzie zmieniał tylko OUTPUT ENABLE.

    uint32_t pin_mask =
        (1u << OLED_SDA) |
        (1u << OLED_SCL);


    pio_sm_set_pins_with_mask(
        oled_pio,
        oled_sm,
        0,
        pin_mask
    );


    // Obie linie na początek puszczone = HIGH.

    pio_sm_set_pindirs_with_mask(
        oled_pio,
        oled_sm,
        0,
        pin_mask
    );


    pio_interrupt_clear(
        oled_pio,
        0
    );


    pio_sm_set_enabled(
        oled_pio,
        oled_sm,
        true
    );


    bus_initialized = true;


    sleep_ms(10);


    return true;
}


// ======================================================
// COMMANDS
// ======================================================

static bool oled_send_commands(
    const uint8_t *commands,
    size_t count
) {
    if (
        commands == NULL ||
        count == 0 ||
        count > 63
    ) {
        return false;
    }


    uint8_t data[64];


    // 0x00 =
    // następne bajty są komendami SSD1306

    data[0] = 0x00;


    memcpy(
        &data[1],
        commands,
        count
    );


    return oled_bus_write(
        data,
        count + 1
    );
}


// ======================================================
// SSD1306 INIT
// ======================================================

bool oled_init(void) {

    if (!oled_bus_init()) {
        return false;
    }


    // Daj modułowi czas po zasileniu.

    sleep_ms(250);


    // Konfiguracja 128x32 SSD1306.
    //
    // Horizontal addressing mode,
    // 4 strony po 8 pikseli.

    static const uint8_t init_commands[] = {

        // display OFF
        0xAE,


        // page addressing
        0x20,
        0x02,


        // start line = 0
        0x40,


        // segment remap
        0xA1,


        // multiplex = 32
        0xA8,
        0x1F,


        // COM scan direction
        0xC8,


        // display offset
        0xD3,
        0x00,


        // COM pins 128x32
        0xDA,
        0x02,


        // clock
        0xD5,
        0x80,


        // pre-charge
        0xD9,
        0xF1,


        // VCOMH
        0xDB,
        0x30,


        // contrast
        0x81,
        0x8F,


        // display RAM
        0xA4,


        // normal display
        0xA6,


        // charge pump ON
        0x8D,
        0x14,


        // scroll OFF
        0x2E,


        // display ON
        0xAF
    };


    if (
        !oled_send_commands(
            init_commands,
            sizeof(init_commands)
        )
    ) {
        return false;
    }


    sleep_ms(50);

    oled_clear();

    return oled_send_buffer();
}


// ======================================================
// BUFFER
// ======================================================

void oled_clear(void) {

    memset(
        oled_buffer,
        0x00,
        sizeof(oled_buffer)
    );
}


void oled_fill(void) {

    memset(
        oled_buffer,
        0xFF,
        sizeof(oled_buffer)
    );
}


// ======================================================
// PIXEL
// ======================================================

void oled_set_pixel(
    int x,
    int y,
    bool on
) {
    if (
        x < 0 ||
        x >= OLED_WIDTH ||
        y < 0 ||
        y >= OLED_HEIGHT
    ) {
        return;
    }


    int page =
        y >> 3;

    int bit =
        y & 7;


    uint16_t index =
        (uint16_t)(
            page * OLED_WIDTH +
            x
        );


    if (on) {

        oled_buffer[index] |=
            (uint8_t)(1u << bit);

    } else {

        oled_buffer[index] &=
            (uint8_t)~(1u << bit);
    }
}


// ======================================================
// MINI 5x7 FONT
//
// Na razie tylko znaki potrzebne do testu.
// ======================================================

static const uint8_t *get_glyph(
    char c
) {

    static const uint8_t SPACE[5] = {
        0x00, 0x00, 0x00, 0x00, 0x00
    };

    static const uint8_t A[5] = {
        0x7E, 0x11, 0x11, 0x11, 0x7E
    };

    static const uint8_t D[5] = {
        0x7F, 0x41, 0x41, 0x22, 0x1C
    };

    static const uint8_t I[5] = {
        0x41, 0x41, 0x7F, 0x41, 0x41
    };

    static const uint8_t K[5] = {
        0x7F, 0x08, 0x14, 0x22, 0x41
    };

    static const uint8_t P[5] = {
        0x7F, 0x09, 0x09, 0x09, 0x06
    };

    static const uint8_t R[5] = {
        0x7F, 0x09, 0x19, 0x29, 0x46
    };

    static const uint8_t S[5] = {
        0x46, 0x49, 0x49, 0x49, 0x31
    };

    static const uint8_t W[5] = {
        0x7F, 0x20, 0x18, 0x20, 0x7F
    };

    static const uint8_t DASH[5] = {
        0x08, 0x08, 0x08, 0x08, 0x08
    };


    switch (c) {

        case 'A':
            return A;

        case 'D':
            return D;

        case 'I':
            return I;

        case 'K':
            return K;

        case 'P':
            return P;

        case 'R':
            return R;

        case 'S':
            return S;

        case 'W':
            return W;

        case '-':
            return DASH;

        case ' ':
        default:
            return SPACE;
    }
}


// ======================================================
// CHARACTER
// ======================================================

void oled_draw_char(
    int x,
    int y,
    char c
) {

    const uint8_t *glyph =
        get_glyph(c);


    for (
        int column = 0;
        column < 5;
        column++
    ) {

        uint8_t pixels =
            glyph[column];


        for (
            int row = 0;
            row < 7;
            row++
        ) {

            if (
                pixels &
                (1u << row)
            ) {
                oled_set_pixel(
                    x + column,
                    y + row,
                    true
                );
            }
        }
    }
}


// ======================================================
// TEXT
// ======================================================

void oled_draw_text(
    int x,
    int y,
    const char *text
) {

    if (text == NULL) {
        return;
    }


    while (*text) {

        oled_draw_char(
            x,
            y,
            *text
        );


        x += 6;

        text++;
    }
}


// ======================================================
// SEND FRAME
// ======================================================

bool oled_send_buffer(void) {

    // Wracamy z trybu "wszystko białe" do wyświetlania RAM.
    static const uint8_t ram_mode[] = {
        0xA4
    };

    if (!oled_send_commands(
        ram_mode,
        sizeof(ram_mode)
    )) {
        return false;
    }


    // 128x32 = 4 strony po 8 pikseli.
    for (int page = 0; page < 4; page++) {

        // Ustaw dokładnie stronę oraz kolumnę 0.
        uint8_t commands[] = {
            (uint8_t)(0xB0 + page),

            // lower column
            0x00,

            // higher column
            0x10
        };


        if (!oled_send_commands(
            commands,
            sizeof(commands)
        )) {
            return false;
        }


        // 0x40 = następne bajty to dane obrazu.
        uint8_t page_data[129];

        page_data[0] = 0x40;


        memcpy(
            &page_data[1],
            &oled_buffer[page * 128],
            128
        );


        if (!oled_bus_write(
            page_data,
            sizeof(page_data)
        )) {
            return false;
        }
    }


    return true;
}