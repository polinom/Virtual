// Small compatibility surface for the single-threaded DSP build. No JUCE runtime.
#pragma once
#include <algorithm>
#include <array>
#include <atomic>
#include <cmath>
#include <complex>
#include <cstdint>
#include <cstring>
#include <map>
#include <memory>
#include <random>
#include <set>
#include <stdexcept>
#include <string>
#include <vector>

#define JUCE_LEAK_DETECTOR(T)
#define JUCE_DECLARE_NON_COPYABLE_WITH_LEAK_DETECTOR(T) T(const T&) = delete; T& operator=(const T&) = delete;
struct FloatVectorOperations {
  static void disableDenormalisedNumberSupport() {} // WASM has no MXCSR.
};
class File;
class StringArray;
struct String {
  std::string value;
  String(const char *s) : value(s) {}
  String(std::string s) : value(std::move(s)) {}
  const std::string& toStdString() const { return value; }
};
struct MemoryOutputStream {
  std::vector<uint8_t> bytes;
  explicit MemoryOutputStream(size_t reserve = 0) { bytes.reserve(reserve); }
  const void* getData() const { return bytes.data(); }
  size_t getDataSize() const { return bytes.size(); }
};
struct Base64 {
  static String toBase64(const void*, size_t);
  static void convertFromBase64(MemoryOutputStream&, const std::string&);
};
namespace ProjectInfo { constexpr auto versionString = "1.0.7"; }
