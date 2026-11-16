#pragma once

#include <cstdint>
#include <cstdlib>
#include <cmath>
#include <algorithm>
#include <new>
#include <vector>
#include <string>

namespace neuro {

// Strong ID types to prevent inadvertent index swapping
struct NeuronId {
    uint32_t value{0};
    constexpr NeuronId() = default;
    constexpr explicit NeuronId(uint32_t v) : value(v) {}
    constexpr bool operator==(const NeuronId& o) const = default;
    constexpr auto operator<=>(const NeuronId& o) const = default;
};

struct EdgeId {
    uint32_t value{0};
    constexpr EdgeId() = default;
    constexpr explicit EdgeId(uint32_t v) : value(v) {}
    constexpr bool operator==(const EdgeId& o) const = default;
    constexpr auto operator<=>(const EdgeId& o) const = default;
};

enum class NeuronType : uint8_t {
    Excitatory = 0, // Glutamatergic (e.g., Human NGN2)
    Inhibitory = 1, // GABAergic (e.g., Human ASCL1/DLX2)
    Pacemaker  = 2  // Tonic spontaneous oscillator
};

enum class StimulusWaveform : uint8_t {
    None          = 0,
    DCCurrent     = 1,
    PulseTrain    = 2,
    PoissonSpikes = 3,
    SineWave      = 4
};

enum class OutputDecodeMode : uint8_t {
    SpikeCount        = 0,
    FiringRateHz      = 1,
    FirstSpikeLatency = 2
};

struct Vec3f {
    float x{0.0f};
    float y{0.0f};
    float z{0.0f};

    constexpr Vec3f() = default;
    constexpr Vec3f(float x_, float y_, float z_) : x(x_), y(y_), z(z_) {}
};

// -----------------------------------------------------------------------------
// Biophysical Cable Physics & Blueprint Constants (ported from laminae-evolve)
// -----------------------------------------------------------------------------
namespace biophysics {
    // 1 grid coordinate unit in 3D canvas = 5.0 micrometers
    inline constexpr float UM_PER_GRID_UNIT = 5.0f;

    // Unmyelinated cable velocity scaling constant at 37C: v = 0.6 * sqrt(d) (m/s == mm/ms)
    inline constexpr float CABLE_VELOCITY_K = 0.6f;

    // Minimum physical axon diameter (um) to prevent infinite conduction latency
    inline constexpr float MIN_AXON_DIAMETER_UM = 0.1f;

    // Default axon diameter distribution parameters (um)
    inline constexpr float DEFAULT_DIAMETER_MEAN_UM = 0.60f;
    inline constexpr float DEFAULT_DIAMETER_STD_UM  = 0.25f;

    // Euclidean distance in micrometers between two 3D canvas positions
    inline float calculate_axon_distance_um(const Vec3f& a, const Vec3f& b) noexcept {
        float dx = b.x - a.x;
        float dy = b.y - a.y;
        float dz = b.z - a.z;
        float dist_units = std::sqrt(dx * dx + dy * dy + dz * dz);
        return std::max(10.0f, dist_units * UM_PER_GRID_UNIT);
    }

    // Continuous axon conduction delay (ms) from physical length (um) and diameter (um):
    //   distance_mm = distance_um / 1000.0
    //   velocity (mm/ms) = 0.6 * sqrt(diameter_um)
    //   delay_ms = distance_mm / velocity
    inline float calculate_axon_delay_ms(float distance_um, float diameter_um) noexcept {
        float d = std::max(MIN_AXON_DIAMETER_UM, diameter_um);
        float distance_mm = std::max(1.0f, distance_um) / 1000.0f;
        float velocity_mm_per_ms = CABLE_VELOCITY_K * std::sqrt(d);
        return distance_mm / velocity_mm_per_ms;
    }

    // Spatial electrotonic cable attenuation factor: exp(-L / lambda)
    // where space constant lambda = lambda_0 * sqrt(diameter_um / 0.6)
    inline float calculate_cable_attenuation(float distance_um, float diameter_um, float lambda_base_um = 800.0f) noexcept {
        if (lambda_base_um <= 0.0f) return 1.0f;
        float d = std::max(MIN_AXON_DIAMETER_UM, diameter_um);
        float lambda_eff = lambda_base_um * std::sqrt(d / DEFAULT_DIAMETER_MEAN_UM);
        return std::exp(-distance_um / lambda_eff);
    }
} // namespace biophysics

// 64-Byte Cache-Line Aligned Allocator for AVX2 / AVX-512 vectorization
template <typename T, size_t Alignment = 64>
struct AlignedAllocator {
    using value_type = T;
    using size_type = std::size_t;
    using difference_type = std::ptrdiff_t;

    template <typename U>
    struct rebind {
        using other = AlignedAllocator<U, Alignment>;
    };

    AlignedAllocator() noexcept = default;
    template <typename U>
    AlignedAllocator(const AlignedAllocator<U, Alignment>&) noexcept {}

    T* allocate(size_t n) {
        if (n == 0) return nullptr;
        void* ptr = nullptr;
#if defined(_MSC_VER)
        ptr = _aligned_malloc(n * sizeof(T), Alignment);
        if (!ptr) throw std::bad_alloc();
#else
        if (posix_memalign(&ptr, Alignment, n * sizeof(T)) != 0) {
            throw std::bad_alloc();
        }
#endif
        return static_cast<T*>(ptr);
    }

    void deallocate(T* p, size_t) noexcept {
#if defined(_MSC_VER)
        _aligned_free(p);
#else
        free(p);
#endif
    }

    template <typename U>
    bool operator==(const AlignedAllocator<U, Alignment>&) const noexcept { return true; }
    template <typename U>
    bool operator!=(const AlignedAllocator<U, Alignment>&) const noexcept { return false; }
};

template <typename T>
using AlignedVector = std::vector<T, AlignedAllocator<T, 64>>;

} // namespace neuro
