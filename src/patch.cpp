// GPL-3.0. The parameter, preset and modulation mapping follows the upstream
// SynthBase and LoadSave algorithms (Matt Tytel, 2013-2019).
#include "patch.h"
#include "synth_oscillator.h"

namespace virtual_synth {
namespace {
void require(bool ok, const char* message) {
  if (!ok) throw std::invalid_argument(message);
}

// Stable across additions and reordering of upstream controls.
uint32_t parameterId(const std::string& name) {
  uint32_t hash = 2166136261u;
  for (unsigned char c : name) hash = (hash ^ c) * 16777619u;
  return hash;
}

int integer(const json& value, int low, int high) {
  double v = value.get<double>();
  require(v >= low && v <= high && v == std::floor(v), "invalid count or index");
  return int(v);
}

void checkLine(const json& line) {
  int n = integer(line.at("num_points"), 2, LineGenerator::kMaxPoints);
  const auto& points = line.at("points");
  const auto& powers = line.at("powers");
  require(points.is_array() && points.size() == 2*n && powers.is_array() && powers.size() == n, "invalid curve");
  float last = 0;
  for (int i = 0; i < n; ++i) {
    float x = points[2*i], y = points[2*i+1], power = powers[i];
    require(x >= last && x <= 1 && y >= 0 && y <= 1 && std::abs(power) <= 100, "invalid curve point");
    last = x;
  }
}

void checkBlob(const json& value, size_t bytes, bool floating = false) {
  MemoryOutputStream decoded;
  Base64::convertFromBase64(decoded, value.get<std::string>());
  require(decoded.getDataSize() == bytes, "wrong decoded length");
  if (floating) {
    for (size_t i = 0; i < bytes; i += sizeof(float)) {
      float f;
      std::memcpy(&f, decoded.bytes.data() + i, sizeof(f));
      require(std::abs(f) <= 128, "invalid wave data");
    }
  }
}

void bounded(const json& v, double min, double max) {
  const double n = v.get<double>();
  require(n >= min && n <= max, "wavetable value out of bounds");
}

void checkModifier(const std::string& type, const json& part, const json& frame) {
  if (type == "Phase Shift") {
    integer(part.at("style"), 0, 4);
    bounded(frame.at("phase"), -128, 128);
    bounded(frame.at("mix"), 0, 1);
  } else if (type == "Wave Window") {
    integer(part.at("window_shape"), 0, 4);
    bounded(frame.at("left_position"), 0, 1);
    bounded(frame.at("right_position"), 0, 1);
  } else if (type == "Frequency Filter") {
    integer(part.at("style"), 0, 3);
    require(part.at("normalize").is_boolean(), "invalid normalization");
    bounded(frame.at("cutoff"), -16, 16);
    bounded(frame.at("shape"), -1, 1);
  } else if (type == "Slew Limiter") {
    bounded(frame.at("up_run_rise"), 0, 128);
    bounded(frame.at("down_run_rise"), 0, 128);
  } else if (type == "Wave Folder") {
    bounded(frame.at("fold_boost"), -128, 128);
  } else if (type == "Wave Warp") {
    require(part.at("horizontal_asymmetric").is_boolean() && part.at("vertical_asymmetric").is_boolean(),
            "invalid warp mode");
    bounded(frame.at("horizontal_power"), -32, 32);
    bounded(frame.at("vertical_power"), -32, 32);
  } else throw std::invalid_argument("unsupported wavetable component");
}

// FileSource loads PCM dynamically. Imported tables can exceed the desktop
// editor's recording limit. Keep the offset small enough for renderWaveBlend
// to scale it by 2048 into a signed int even at the minimum window size.
constexpr int maxSourceFrames = 1200000;

bool checkFile(const json& part) {
  MemoryOutputStream decoded;
  Base64::convertFromBase64(decoded, part.at("audio_file").get<std::string>());
  const size_t n = decoded.getDataSize();
  require(n >= 8 && n % 2 == 0 && n <= 2 * maxSourceFrames, "invalid audio source");
  const bool longSource = n > 2 * 524288;
  bounded(part.at("window_size"), longSource ? 2 : 1, FileSource::kMaxFileSourceSamples);
  require(part.at("normalize_gain").is_boolean(), "invalid gain");
  if (part.count("audio_sample_rate")) integer(part.at("audio_sample_rate"), 1000, 384000);
  if (part.count("fade_style")) integer(part.at("fade_style"), 0, FileSource::kNumFadeStyles - 1);
  if (part.count("phase_style")) integer(part.at("phase_style"), 0, FileSource::kNumPhaseStyles - 1);
  return longSource;
}

// The desktop readers assume trusted counts and memcpy decoded samples.
// Check array bounds and component types before calling those readers.
void checkWave(json& wave) {
  require(LoadSave::compareVersionStrings(wave.at("version"), "0.7.7") >= 0, "legacy wavetable");
  require(!wave.count("points"), "expected a wavetable, got a line");
  auto& groups = wave.at("groups");
  require(groups.is_array() && !groups.empty() && groups.size() <= 16, "invalid wavetable groups");
  // Some 1.0 exports include an empty secondary source with no samples.
  for (auto it = groups.begin(); it != groups.end();) {
    const auto& parts = it->at("components");
    if (groups.size() > 1 && parts.is_array() && parts.size() == 1 &&
        parts[0].at("type") == "Wave Source" && parts[0].at("keyframes").is_null())
      it = groups.erase(it);
    else ++it;
  }
  for (auto& group : groups) {
    auto& parts = group.at("components");
    require(parts.is_array() && !parts.empty() && parts.size() <= 16, "invalid components");
    for (auto& part : parts) {
      std::string type = part.at("type");
      const bool longSource = type == "Audio File Source" && checkFile(part);
      auto& frames = part.at("keyframes");
      require(frames.is_array() && !frames.empty(), "missing keyframes");
      if (part.count("interpolation_style")) integer(part.at("interpolation_style"), 0, 2);
      // Repeated identical anchor points would cause a zero-width interpolation.
      if (frames.size() == 2 && frames[0] == frames[1]) frames.erase(frames.begin() + 1);
      if (type == "Line Source")
        part["num_points"] = frames[0].at("line").at("num_points");
      int last = -1;
      for (const auto& frame : frames) {
        last = integer(frame.at("position"), last + 1, vital::kNumOscillatorWaveFrames - 1);
        if (type == "Wave Source" || type == "Shepard Tone Source") {
          integer(part.at("interpolation"), 0, 1);
          checkBlob(frame.at("wave_data"), sizeof(float) * vital::WaveFrame::kWaveformSize, true);
        } else if (type == "Audio File Source") {
          bounded(frame.at("window_size"), longSource ? 2 : 1, FileSource::kMaxFileSourceSamples);
          bounded(frame.at("start_position"), 0, longSource ? maxSourceFrames - 1 : 524287);
          bounded(frame.at("window_fade"), 0, 1);
        } else if (type == "Line Source") {
          checkLine(frame.at("line"));
          require(part.at("num_points") == frame.at("line").at("num_points"), "inconsistent line");
          if (frame.count("pull_power")) bounded(frame.at("pull_power"), -32, 32);
        } else checkModifier(type, part, frame);
      }
    }
  }
}
}

json parse(const char* bytes, size_t size) {
  require(size && size <= maxPatchBytes, "file too large or empty");
  // Native CLAP state sometimes includes the string terminator.
  if (!bytes[size - 1]) --size;
  json data = json::parse(bytes, bytes + size, [](int depth, json::parse_event_t, json&) {
    require(depth < 40, "too deeply nested");
    return true;
  });
  require(data.is_object(), "expected an object");
  return data;
}

Patch::Patch(json data) : document(std::move(data)) {
  if (document.is_null()) {
    document = {{"synth_version", ProjectInfo::versionString}, {"preset_name", "Init"},
                {"author", ""}, {"comments", ""}, {"preset_style", ""}, {"settings", json::object()}};
    for (int i = 1; i <= vital::kNumMacros; ++i)
      document["macro" + std::to_string(i)] = "Macro " + std::to_string(i);
  }
  const std::string version = document.at("synth_version");
  require(version.rfind("1.", 0) == 0 || version == "0.8.6", "unsupported preset version");
  auto& s = document.at("settings");
  require(s.is_object(), "invalid settings");
  // The 1.1 stack list inserted Octave + 7 at index 4. Upgrade the
  // working copy once so edits, reloads and export use the same numbering.
  if (LoadSave::compareVersionStrings(version, "1.1.0") < 0) {
    for (int i = 1; i <= 3; ++i) {
      const auto key = "osc_" + std::to_string(i) + "_stack_style";
      const double style = s.value(key, 0.0);
      if (style >= 4 && style <= 10) s[key] = style + 1;
    }
  }
  if (s.count("sample") && s.at("sample").count("name"))
    require(s.at("sample").at("name").is_string(), "invalid sample name");
  if (document.count("preset_name")) require(document["preset_name"].is_string(), "invalid name");
  else document["preset_name"] = "Untitled";

  if (document.count("virtual_tuning")) {
    const auto& scale = document.at("virtual_tuning");
    require(scale.at("steps").is_array() && scale.at("steps").size() <= 257, "invalid tuning");
    tuning.loadScale(scale.at("steps").get<std::vector<float>>());
    tuning.setName(scale.at("name").get<std::string>());
    engine.setTuning(&tuning);
  }
  for (const auto& item : engine.getControls()) {
    const auto& key = item.first;
    const auto& info = vital::Parameters::getDetails(key);
    const uint32_t id = parameterId(key);
    require(id != UINT32_MAX && ids.emplace(id, parameters.size()).second, "parameter ID collision");
    parameters.push_back({info, item.second, id, info.default_value});
    const double value = s.count(key) ? s.at(key).get<double>() : info.default_value;
    require(std::isfinite(value), "invalid parameter");
    const bool newerMorph = key.find("_spectral_morph_type") != std::string::npos &&
                            value > info.max && value <= 255 && value == std::floor(value);
    set(parameters.back(), newerMorph ? 0.0 : value);
    if (newerMorph) inactiveMorphs.emplace(key, int(value));
  }
  auto array = [&](const char* key, size_t max) -> const json& {
    if (!s.count(key)) s[key] = json::array();
    require(s[key].is_array() && s[key].size() <= max, "invalid array");
    return s[key];
  };
  // FileSource and sampler setup can allocate random generators. Keep their
  // count out of the stream used when the engine later clones voice groups.
  const int voiceSeed = vital::utils::RandomGenerator::next_seed_;
  const auto& warps = array("custom_warps", waves.size());
  const auto& tables = array("wavetables", waves.size());
  for (size_t i = 0; i < waves.size(); ++i) {
    auto& curve = engine.getWavetable(i)->spectral_filter;
    if (i < warps.size()) {
      checkLine(warps[i]);
      curve.jsonToState(warps[i]);
    } else curve.initTriangle();
    // Spectral Flanger and Phaser compensate for the mean of the custom curve.
    // Compute it once on import, outside the oscillator's render loop.
    double sum = 0;
    for (int j = 0; j < curve.resolution(); ++j) sum += curve.getBuffer()[j];
    engine.getWavetable(i)->sweep_gain = 1.f / std::sqrt(std::max(0.01, sum / curve.resolution()));
    auto& w = waves[i];
    w = std::make_unique<WavetableCreator>(engine.getWavetable(i));
    if (i < tables.size()) {
      checkWave(s["wavetables"][i]);
      w->jsonToState(tables[i]);
      // WavetableCreator::jsonToState renders the complete table.
    } else w->init();
  }
  const auto& lfos = array("lfos", vital::kNumLfos);
  for (int i = 0; i < vital::kNumLfos; ++i) {
    if (i < lfos.size()) {
      checkLine(lfos[i]);
      engine.getLfoSource(i)->jsonToState(lfos[i]);
    } else engine.getLfoSource(i)->initTriangle();
  }
  auto* sample = engine.getSample();
  if (s.count("sample")) {
    const auto& a = s.at("sample");
    // A base64 PCM16 channel takes at least 8/3 bytes per frame. The
    // frame cap also bounds the extra loop and resampling buffers.
    constexpr int maxFrames = 2500000;
    const double frames = a.at("length");
    require(frames >= 16 && frames <= maxFrames && std::floor(frames) == frames,
            "invalid embedded sample length (16 to 2500000 frames)");
    const int n = int(frames);
    integer(a.at("sample_rate"), 1000, 384000);
    checkBlob(a.at("samples"), n * sizeof(int16_t));
    if (a.count("samples_stereo")) checkBlob(a.at("samples_stereo"), n * sizeof(int16_t));
    sample->jsonToState(a);
  } else {
    sample->init();
    s["sample"] = sample->stateToJson();
  }
  vital::utils::RandomGenerator::next_seed_ = voiceSeed;
  const auto& routes = array("modulations", vital::kMaxModulationConnections);
  for (int i = 0; i < routes.size(); ++i) connect(i, routes[i]);
  engine.updateAllModulationSwitches();
}

void Patch::connect(int index, const json& route) {
  const std::string source = route.at("source"), dest = route.at("destination");
  if (source.empty() && dest.empty()) return;
  auto* slot = engine.getModulationBank().atIndex(index);
  vital::modulation_change change{};
  change.source = engine.getModulationSource(source);
  change.mono_destination = engine.getMonoModulationDestination(dest);
  change.mono_modulation_switch = engine.getMonoModulationSwitch(dest);
  change.poly_destination = engine.getPolyModulationDestination(dest);
  change.poly_modulation_switch = engine.getPolyModulationSwitch(dest);
  change.modulation_processor = slot->modulation_processor.get();
  require(change.source && change.mono_destination && change.mono_modulation_switch &&
          vital::Parameters::isParameter(dest) &&
          (!change.poly_destination || change.poly_destination->router() != change.modulation_processor),
          "unsupported modulation route");
  change.destination_scale = vital::Parameters::getParameterRange(dest);
  slot->source_name = source;
  slot->destination_name = dest;
  if (route.count("line_mapping")) {
    checkLine(route.at("line_mapping"));
    change.modulation_processor->lineMapGenerator()->jsonToState(route.at("line_mapping"));
  }
  engine.connectModulation(change);
}

void Patch::editCurve(int index, bool remap, const json& curve) {
  checkLine(curve);
  require(curve.at("name").is_string() && curve.at("smooth").is_boolean(), "invalid curve metadata");
  auto& settings = document.at("settings");
  if (remap) {
    auto& route = settings.at("modulations").at(index);
    require(route.at("source") != "", "choose a route first");
    auto* slot = engine.getModulationBank().atIndex(index);
    slot->modulation_processor->lineMapGenerator()->jsonToState(curve);
    route["line_mapping"] = curve;
  } else {
    require(index >= 0 && index < vital::kNumLfos, "invalid LFO");
    engine.getLfoSource(index)->jsonToState(curve);
    auto& lines = settings.at("lfos");
    if (index < lines.size()) lines[index] = curve;
  }
}

void Patch::prepare(int rate) {
  engine.setSampleRate(rate);
  engine.checkOversampling();
}

Parameter* Patch::find(uint32_t id) {
  auto it = ids.find(id);
  return it == ids.end() ? nullptr : &parameters[it->second];
}

void Patch::set(Parameter& p, double value, bool modulation) {
  if (!std::isfinite(value)) return;
  if (modulation) p.modulation = std::clamp(value, -1e9, 1e9);
  else {
    p.base = p.limit(value);
    if (p.base != 0 && !inactiveMorphs.empty()) inactiveMorphs.erase(p.info.name);
  }
  const float v = p.limit(p.base + p.modulation);
  p.control->set(v);
  if (p.info.name == "mpe_enabled") mpe = v != 0;
  if (p.info.name == "pitch_bend_range") bend = v;
  if (p.info.name == "bypass") bypass = v != 0;
  if (p.info.name == "mod_wheel") engine.setModWheelAllChannels(v);
  if (p.info.name == "pitch_wheel") engine.setZonedPitchWheel(v, 0, 15);
}

void Patch::syncDocument() {
  auto& s = document.at("settings");
  for (auto& p : parameters) s[p.info.name] = p.base;
  if (LoadSave::compareVersionStrings(document.at("synth_version"), "1.1.0") < 0)
    for (int i = 1; i <= 3; ++i)
      if (s.at("osc_" + std::to_string(i) + "_stack_style") >= 4) document["synth_version"] = "1.1.0";
  auto& warps = s["custom_warps"];
  size_t required = warps.size();
  for (size_t i = 0; i < waves.size(); ++i)
    if (const int type = s.at("osc_" + std::to_string(i+1) + "_spectral_morph_type");
        type >= vital::SynthOscillator::kSpectralFilter && type <= vital::SynthOscillator::kSpectralPhaser)
      required = i + 1;
  while (warps.size() < required)
    warps.push_back(engine.getWavetable(warps.size())->spectral_filter.stateToJson());
  for (const auto& entry : inactiveMorphs) s[entry.first] = entry.second;
  // Keep the original PCM and wave bytes. Requantising on each save loses detail.
  auto& tables = s["wavetables"];
  while (tables.size() < waves.size()) tables.push_back(waves[tables.size()]->stateToJson());
  auto& lfos = s["lfos"];
  while (lfos.size() < vital::kNumLfos) lfos.push_back(engine.getLfoSource(lfos.size())->stateToJson());
  auto& routes = s["modulations"];
  while (routes.size() < vital::kMaxModulationConnections)
    routes.push_back({{"source",""}, {"destination",""}});
}

std::string Patch::save() {
  syncDocument();
  return document.dump();
}
}
