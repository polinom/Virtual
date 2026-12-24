#pragma once

#include "sound_engine.h"
#include "tuning.h"
#include "synth_constants.h"
#include "wavetable_creator.h"
#include "line_generator.h"
#include "sample_source.h"
#include "modulation_connection_processor.h"
#include "load_save.h"
#include <unordered_map>

namespace virtual_synth {
constexpr size_t maxPatchBytes = 16 * 1024 * 1024;
struct Parameter {
  const vital::ValueDetails& info;
  vital::Value* control;
  uint32_t id;
  float base, modulation = 0;
  bool stepped() const { return info.value_scale == vital::ValueDetails::kIndexed; }
  float limit(double x) const {
    x = std::clamp(x, double(info.min), double(info.max));
    return stepped() ? std::round(x) : x;
  }
};

struct Patch {
  Tuning tuning;
  bool mpe = false;
  float bend = 2;
  vital::SoundEngine engine;
  std::vector<Parameter> parameters;
  std::unordered_map<uint32_t, size_t> ids;
  std::array<std::unique_ptr<WavetableCreator>, vital::kNumOscillators> waves;
  json document;
  bool bypass = false;
  // Preserve unsupported spectral selectors until the user explicitly replaces them.
  std::unordered_map<std::string, int> inactiveMorphs;
  std::vector<int> inactiveRoutes;

  explicit Patch(json data = nullptr);
  void prepare(int sampleRate);
  Parameter* find(uint32_t id);
  void set(Parameter& p, double value, bool modulation = false);
  void editCurve(int index, bool remap, const json& curve);
  void syncDocument();
  std::string save();
  void connect(int index, const json& assignment);
};

json parse(const char* bytes, size_t size);
}
