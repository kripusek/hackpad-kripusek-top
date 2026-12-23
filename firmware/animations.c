#include "animations.h"

#include <stdbool.h>
#include <stdint.h>
#include <string.h>

#include "display_store.h"
#include "oled.h"
#include "settings.h"

#include "pico/stdlib.h"


#define PRESS_HISTORY_SIZE 32


static uint8_t current_keys = 0;
static uint8_t previous_keys = 0;

static uint8_t active_mode = 255;

static uint8_t animation_frame = 0;
static uint8_t typing_frame = 0;

static bool typing_active = false;
static bool idle_displaying = false;

static uint32_t next_frame_ms = 0;
static uint32_t last_activity_ms = 0;

static uint32_t last_store_revision = 0;

static uint32_t last_pps_draw_ms = 0;

static uint32_t press_times[
    PRESS_HISTORY_SIZE
];

static uint8_t press_count = 0;


// ======================================================
// TIME
// ======================================================

static uint32_t now_ms(void) {
    return
        to_ms_since_boot(
            get_absolute_time()
        );
}


static bool time_reached_ms(
    uint32_t now,
    uint32_t target
) {
    return
        (int32_t)(
            now - target
        ) >= 0;
}


// ======================================================
// OLED HELPERS
// ======================================================

static void show_blank(void) {
    oled_clear();
    oled_send_buffer();
}


static void show_frame(
    uint8_t index
) {
    const uint8_t *frame =
        display_store_get_frame(
            index
        );


    if (frame == NULL) {
        show_blank();
        return;
    }


    memcpy(
        oled_buffer,
        frame,
        OLED_BUFFER_SIZE
    );


    oled_send_buffer();
}


// ======================================================
// PPS
// ======================================================

static const uint8_t digits[10][5] = {
    {7, 5, 5, 5, 7},
    {2, 6, 2, 2, 7},
    {7, 1, 7, 4, 7},
    {7, 1, 7, 1, 7},
    {5, 5, 7, 1, 1},
    {7, 4, 7, 1, 7},
    {7, 4, 7, 5, 7},
    {7, 1, 1, 1, 1},
    {7, 5, 7, 5, 7},
    {7, 5, 7, 1, 7}
};


static void draw_digit(
    int x,
    int y,
    int digit,
    int scale
) {
    if (
        digit < 0 ||
        digit > 9
    ) {
        return;
    }


    for (
        int row = 0;
        row < 5;
        row++
    ) {
        for (
            int col = 0;
            col < 3;
            col++
        ) {
            if (
                digits[digit][row] &
                (
                    1 <<
                    (2 - col)
                )
            ) {
                for (
                    int sy = 0;
                    sy < scale;
                    sy++
                ) {
                    for (
                        int sx = 0;
                        sx < scale;
                        sx++
                    ) {
                        oled_set_pixel(
                            x +
                                col * scale +
                                sx,

                            y +
                                row * scale +
                                sy,

                            true
                        );
                    }
                }
            }
        }
    }
}


static void prune_press_history(
    uint32_t now
) {
    while (
        press_count > 0 &&
        now - press_times[0] >=
            1000
    ) {
        memmove(
            &press_times[0],
            &press_times[1],
            (
                press_count - 1
            ) *
                sizeof(
                    press_times[0]
                )
        );

        press_count--;
    }
}


static void register_press(
    uint32_t now
) {
    if (
        press_count <
        PRESS_HISTORY_SIZE
    ) {
        press_times[
            press_count++
        ] = now;
    }

    else {
        memmove(
            &press_times[0],
            &press_times[1],
            (
                PRESS_HISTORY_SIZE -
                1
            ) *
                sizeof(
                    press_times[0]
                )
        );

        press_times[
            PRESS_HISTORY_SIZE - 1
        ] = now;
    }
}


static void draw_pps(
    uint32_t now
) {
    prune_press_history(now);


    int value =
        press_count;


    if (value > 99) {
        value = 99;
    }


    oled_clear();


    oled_draw_text(
        2,
        12,
        "PPS"
    );


    if (value >= 10) {
        draw_digit(
            32,
            8,
            value / 10,
            3
        );

        draw_digit(
            45,
            8,
            value % 10,
            3
        );
    }

    else {
        draw_digit(
            38,
            8,
            value,
            3
        );
    }


    oled_send_buffer();
}


// ======================================================
// INIT
// ======================================================

void animation_init(void) {
    uint32_t now =
        now_ms();


    current_keys = 0;
    previous_keys = 0;

    active_mode = 255;

    animation_frame = 0;
    typing_frame = 0;

    typing_active = false;
    idle_displaying = false;

    next_frame_ms = 0;

    last_activity_ms =
        now;

    last_store_revision =
        display_store_revision();

    last_pps_draw_ms = 0;

    press_count = 0;
}


// ======================================================
// KEYS
// ======================================================

void animation_set_keys(
    uint8_t keys
) {
    uint32_t now =
        now_ms();


    uint8_t newly_pressed =
        keys &
        ~previous_keys;


    if (
        keys != previous_keys
    ) {
        last_activity_ms =
            now;
    }


    for (
        int key = 0;
        key < 4;
        key++
    ) {
        if (
            newly_pressed &
            (1u << key)
        ) {
            register_press(now);
        }
    }


    if (
        newly_pressed != 0 &&
        settings_get_display_mode() ==
            DISPLAY_MODE_TYPING_ANIMATION
    ) {
        typing_active =
            true;

        typing_frame =
            0;

        next_frame_ms =
            0;
    }


    previous_keys =
        keys;

    current_keys =
        keys;
}


// ======================================================
// UPDATE
// ======================================================

void animation_update(void) {
    if (
        display_store_is_uploading()
    ) {
        return;
    }


    uint32_t now =
        now_ms();


    uint8_t mode =
        settings_get_display_mode();


    uint8_t frame_count =
        display_store_get_frame_count();


    if (frame_count == 0) {
        return;
    }


    uint16_t frame_ms =
        settings_get_frame_ms();


    uint16_t idle_ms =
        settings_get_idle_ms();


    uint32_t revision =
        display_store_revision();


    bool mode_changed =
        mode != active_mode;

    bool frames_changed =
        revision !=
        last_store_revision;


    if (frames_changed) {
        last_store_revision =
            revision;

        animation_frame =
            0;

        typing_frame =
            0;

        next_frame_ms =
            0;
    }


    // ==================================================
    // MODE CHANGE
    // ==================================================

    if (mode_changed) {
        active_mode =
            mode;

        animation_frame =
            0;

        typing_frame =
            0;

        typing_active =
            false;

        idle_displaying =
            false;

        next_frame_ms =
            0;


        if (
            mode ==
            DISPLAY_MODE_IDLE_ANIMATION ||
            mode ==
            DISPLAY_MODE_IDLE_IMAGE
        ) {
            last_activity_ms =
                now;
        }


        if (
            mode ==
            DISPLAY_MODE_OFF
        ) {
            show_blank();
            return;
        }


        if (
            mode ==
            DISPLAY_MODE_STATIC_IMAGE
        ) {
            show_frame(0);
            return;
        }


        if (
            mode ==
            DISPLAY_MODE_TYPING_ANIMATION
        ) {
            show_blank();
            return;
        }


        if (
            mode ==
            DISPLAY_MODE_IDLE_ANIMATION ||
            mode ==
            DISPLAY_MODE_IDLE_IMAGE
        ) {
            show_blank();
            return;
        }


        if (
            mode ==
            DISPLAY_MODE_PPS
        ) {
            draw_pps(now);

            last_pps_draw_ms =
                now;

            return;
        }
    }


    // ==================================================
    // FRAME DATA CHANGED
    // ==================================================

    if (
        frames_changed &&
        mode ==
            DISPLAY_MODE_STATIC_IMAGE
    ) {
        show_frame(0);
        return;
    }


    // ==================================================
    // OFF
    // ==================================================

    if (
        mode ==
        DISPLAY_MODE_OFF
    ) {
        return;
    }


    // ==================================================
    // STATIC IMAGE
    // ==================================================

    if (
        mode ==
        DISPLAY_MODE_STATIC_IMAGE
    ) {
        return;
    }


    // ==================================================
    // NONSTOP ANIMATION
    // ==================================================

    if (
        mode ==
        DISPLAY_MODE_NONSTOP_ANIMATION
    ) {
        if (
            next_frame_ms == 0 ||
            time_reached_ms(
                now,
                next_frame_ms
            )
        ) {
            show_frame(
                animation_frame
            );


            animation_frame++;

            if (
                animation_frame >=
                frame_count
            ) {
                animation_frame = 0;
            }


            next_frame_ms =
                now + frame_ms;
        }


        return;
    }


    // ==================================================
    // TYPING ANIMATION
    // ==================================================

    if (
        mode ==
        DISPLAY_MODE_TYPING_ANIMATION
    ) {
        if (!typing_active) {
            return;
        }


        if (
            next_frame_ms != 0 &&
            !time_reached_ms(
                now,
                next_frame_ms
            )
        ) {
            return;
        }


        if (
            typing_frame <
            frame_count
        ) {
            show_frame(
                typing_frame
            );

            typing_frame++;

            next_frame_ms =
                now + frame_ms;
        }

        else {
            show_blank();

            typing_active =
                false;

            next_frame_ms =
                0;
        }


        return;
    }


    // ==================================================
    // IDLE MODES
    // ==================================================

    if (
        mode ==
            DISPLAY_MODE_IDLE_ANIMATION ||
        mode ==
            DISPLAY_MODE_IDLE_IMAGE
    ) {
        bool idle =
            now - last_activity_ms >=
            idle_ms;


        if (!idle) {
            if (idle_displaying) {
                show_blank();

                idle_displaying =
                    false;

                animation_frame =
                    0;

                next_frame_ms =
                    0;
            }

            return;
        }


        // ----------------------------------------------
        // IDLE IMAGE
        // ----------------------------------------------

        if (
            mode ==
            DISPLAY_MODE_IDLE_IMAGE
        ) {
            if (
                !idle_displaying ||
                frames_changed
            ) {
                show_frame(0);

                idle_displaying =
                    true;
            }

            return;
        }


        // ----------------------------------------------
        // IDLE ANIMATION
        // ----------------------------------------------

        if (!idle_displaying) {
            idle_displaying =
                true;

            animation_frame =
                0;

            next_frame_ms =
                0;
        }


        if (
            next_frame_ms == 0 ||
            time_reached_ms(
                now,
                next_frame_ms
            )
        ) {
            show_frame(
                animation_frame
            );


            animation_frame++;

            if (
                animation_frame >=
                frame_count
            ) {
                animation_frame = 0;
            }


            next_frame_ms =
                now + frame_ms;
        }


        return;
    }


    // ==================================================
    // PRESSES PER SECOND
    // ==================================================

    if (
        mode ==
        DISPLAY_MODE_PPS
    ) {
        if (
            now - last_pps_draw_ms >=
            100
        ) {
            draw_pps(now);

            last_pps_draw_ms =
                now;
        }
    }
}