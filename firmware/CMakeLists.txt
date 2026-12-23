cmake_minimum_required(VERSION 3.13)

set(CMAKE_C_STANDARD 11)
set(CMAKE_CXX_STANDARD 17)
set(CMAKE_EXPORT_COMPILE_COMMANDS ON)

if(WIN32)
    set(USERHOME $ENV{USERPROFILE})
else()
    set(USERHOME $ENV{HOME})
endif()

set(sdkVersion 2.3.1)
set(toolchainVersion 15_2_Rel1)
set(picotoolVersion 2.3.1)
set(picoVscode ${USERHOME}/.pico-sdk/cmake/pico-vscode.cmake)
if(EXISTS ${picoVscode})
    include(${picoVscode})
endif()

set(PICO_BOARD pico CACHE STRING "Board type")
include(pico_sdk_import.cmake)
project(krip_pad C CXX ASM)
pico_sdk_init()

add_executable(krip_pad
    krip_pad.c
    matrix.c
    oled.c
    animations.c
    display_store.c
    status_rgb.c
    serial_api.c
    settings.c
    usb_descriptors.c
)

pico_generate_pio_header(krip_pad ${CMAKE_CURRENT_LIST_DIR}/ws2812.pio)
pico_generate_pio_header(krip_pad ${CMAKE_CURRENT_LIST_DIR}/oled_i2c.pio)

pico_enable_stdio_uart(krip_pad 0)
pico_enable_stdio_usb(krip_pad 0)

target_include_directories(krip_pad PRIVATE
    ${CMAKE_CURRENT_LIST_DIR}
)

target_link_libraries(krip_pad
    pico_stdlib
    tinyusb_device
    pico_unique_id
    hardware_i2c
    hardware_pio
    hardware_flash
    pico_flash
)

pico_add_extra_outputs(krip_pad)
