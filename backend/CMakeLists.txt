cmake_minimum_required(VERSION 3.24)
project(NeuroCircuitStudio LANGUAGES CXX C)

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

# Optimization and warning flags
if (CMAKE_CXX_COMPILER_ID MATCHES "GNU|Clang")
    add_compile_options(
        -O3
        -march=native
        -Wall
        -Wextra
        -Wpedantic
        -fopenmp
    )
    add_link_options(-fopenmp)
elseif (MSVC)
    add_compile_options(/O2 /arch:AVX2 /W4 /openmp)
endif()

# Fetch dependencies
include(FetchContent)

# 1. nlohmann/json
FetchContent_Declare(
    nlohmann_json
    GIT_REPOSITORY https://github.com/nlohmann/json.git
    GIT_TAG v3.11.3
)
FetchContent_MakeAvailable(nlohmann_json)

# 2. IXWebSocket
set(USE_TLS OFF CACHE BOOL "Disable TLS for local high-throughput WS server" FORCE)
set(USE_WS OFF CACHE BOOL "" FORCE)
FetchContent_Declare(
    ixwebsocket
    GIT_REPOSITORY https://github.com/machinezone/IXWebSocket.git
    GIT_TAG v11.4.4
)
FetchContent_MakeAvailable(ixwebsocket)

# -------------------------------------------------------------
# Core Simulation Engine Library
# -------------------------------------------------------------
add_library(neuro_core STATIC
    src/neurons.cpp
    src/synapses.cpp
    src/stimulus.cpp
    src/evaluator.cpp
    src/engine.cpp
    src/session.cpp
    src/schema.cpp
    src/hopfield_hfy.cpp
)

target_include_directories(neuro_core PUBLIC
    include
)

target_link_libraries(neuro_core PUBLIC
    nlohmann_json::nlohmann_json
)

# -------------------------------------------------------------
# WebSocket Daemon Executable
# -------------------------------------------------------------
add_executable(neuro_daemon
    src/ws_server.cpp
    src/main.cpp
)

target_link_libraries(neuro_daemon PRIVATE
    neuro_core
    ixwebsocket
)

# -------------------------------------------------------------
# Core Test Suite
# -------------------------------------------------------------
add_executable(test_core
    tests/test_core.cpp
)

target_link_libraries(test_core PRIVATE
    neuro_core
)

# -------------------------------------------------------------
# Paper & Presentation Data Exporter
# -------------------------------------------------------------
add_executable(export_paper_data
    tools/export_paper_data.cpp
)

target_link_libraries(export_paper_data PRIVATE
    neuro_core
)

enable_testing()
add_test(NAME CoreSimulationTests COMMAND test_core)
