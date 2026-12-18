#pragma once
#include "json/json.h"
struct LoadSave {
  static int compareVersionStrings(const std::string&, const std::string&);
  static void convertBufferToPcm(nlohmann::json&, const char*) { throw std::invalid_argument("legacy audio"); }
  static void convertPcmToFloatBuffer(nlohmann::json&, const char*) { throw std::invalid_argument("legacy wave"); }
};
