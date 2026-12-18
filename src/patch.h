#pragma once

#include "sound_engine.h"
#include "synth_constants.h"
#include "wavetable_creator.h"
#include "line_generator.h"
#include "sample_source.h"
#include "modulation_connection_processor.h"
#include "load_save.h"
#include <unordered_map>

namespace virtual_synth {
constexpr size_t maxPatchBytes = 4 * 1024 * 1024;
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
  vital::SoundEngine engine;
  std::vector<Parameter> parameters;
  std::unordered_map<uint32_t, size_t> ids;
  std::array<std::unique_ptr<WavetableCreator>, vital::kNumOscillators> waves;
  json document;
  bool bypass = false;

  explicit Patch(json data = nullptr);
  void prepare(int sampleRate);
  Parameter* find(uint32_t id);
  void set(Parameter& p, double value, bool modulation = false);
  std::string save();
  void connect(int index, const json& assignment);
};

json parse(const char* bytes, size_t size);
}
