#include "JuceHeader.h"
#include "load_save.h"
#include "tuning.h"

Tuning::Tuning() : scale_start_midi_note_(60), reference_midi_note_(0), default_(true) {}

void Tuning::loadScale(std::vector<float> scale) {
  int steps = int(scale.size()) - 1;
  if (steps < 1 || steps > 256 || scale[0] != 0 || scale.back() <= 0)
    throw std::invalid_argument("invalid scale");
  for (float v : scale)
    if (!std::isfinite(v) || std::abs(v) > 128) throw std::invalid_argument("invalid scale interval");
  for (int i = 0; i < kTuningSize; ++i) {
    int delta = i - kTuningCenter;
    int degree = (delta % steps + steps) % steps;
    float pitch = ((delta - degree) / steps) * scale.back() + scale[degree];
    tuning_[i] = std::clamp(pitch, -60.f, 67.f);
  }
  default_ = false;
}

// The engine uses the incoming MIDI note directly when there's no tuning loaded.
float Tuning::convertMidiNote(int note) const {
  const int offset = note - scale_start_midi_note_;
  return tuning_[kTuningCenter + offset] + scale_start_midi_note_ + reference_midi_note_;
}

int LoadSave::compareVersionStrings(const std::string& a, const std::string& b) {
  auto parts = [](const std::string& s) {
    std::array<int,3> v{};
    if (std::sscanf(s.c_str(), "%4d.%4d.%4d", &v[0], &v[1], &v[2]) != 3)
      throw std::invalid_argument("invalid version");
    return v;
  };
  return parts(a) < parts(b) ? -1 : parts(a) > parts(b);
}

static constexpr char alphabet[] = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

String Base64::toBase64(const void* data, size_t size) {
  const auto* p = static_cast<const uint8_t*>(data);
  std::string out;
  out.reserve(4 * ((size + 2) / 3));
  for (size_t i = 0; i < size; i += 3) {
    uint32_t n = p[i] << 16;
    if (i + 1 < size) n |= p[i+1] << 8;
    if (i + 2 < size) n |= p[i+2];
    out += alphabet[n >> 18];
    out += alphabet[(n >> 12) & 63];
    out += i + 1 < size ? alphabet[(n >> 6) & 63] : '=';
    out += i + 2 < size ? alphabet[n & 63] : '=';
  }
  return out;
}

void Base64::convertFromBase64(MemoryOutputStream& out, const std::string& data) {
  static const auto lookup = [] {
    std::array<int,256> table;
    table.fill(-1);
    for (int i = 0; i < 64; ++i) table[alphabet[i]] = i;
    return table;
  }();
  if (data.size() % 4) throw std::invalid_argument("bad base64 size");
  unsigned bits = 0;
  int count = 0, padding = 0;
  for (unsigned char c : data) {
    if (c == '=') { ++padding; continue; }
    if (lookup[c] < 0 || padding) throw std::invalid_argument("bad base64 data");
    bits = (bits << 6) | lookup[c];
    if ((count += 6) >= 8) out.bytes.push_back(bits >> (count -= 8));
  }
  if (padding > 2 || count != 2 * padding) throw std::invalid_argument("bad base64 padding");
}

// Standalone modules have no Emscripten JS heap views. openDAW refreshes
// its own typed arrays after a call that grows the exported memory.
extern "C" void emscripten_notify_memory_growth(size_t) {}
