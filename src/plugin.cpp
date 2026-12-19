// Virtual WebCLAP instrument. GPL-3.0.
#include <clap/clap.h>
#include <clap/ext/draft/webview.h>
#include "patch.h"
#include <cstdio>

namespace virtual_synth {
namespace {
using Plugin = const clap_plugin_t*;
const char* const features[] = {CLAP_PLUGIN_FEATURE_INSTRUMENT, CLAP_PLUGIN_FEATURE_SYNTHESIZER,
                               CLAP_PLUGIN_FEATURE_STEREO, nullptr};
const clap_plugin_descriptor_t descriptor{
  CLAP_VERSION, "com.polinom.virtual", "Virtual", "polinom", "https://github.com/polinom/Virtual",
  "", "", "0.2.0", "Spectral wavetable instrument", features
};

struct Instrument {
  clap_plugin_t plugin{};
  const clap_host_t* host;
  std::unique_ptr<Patch> patch;
  int rate = 0;
  double seconds = 0;
  uint32_t width = 1090, height = 696;
  int preview = -1;
  // Capture output only while the browser requests it. The short timeout
  // stops the copy even if the host removes the iframe without notification.
  std::array<float,128> trace{};
  int scopeFrames = 0;
  std::vector<clap_event_param_value_t> edits;

  template<class T> const T* extension(const char* name) const {
    return static_cast<const T*>(host->get_extension(host, name));
  }

  void report(const Parameter& p) {
    clap_event_param_value_t e{};
    e.header = {sizeof(e), 0, CLAP_CORE_EVENT_SPACE_ID, CLAP_EVENT_PARAM_VALUE, CLAP_EVENT_IS_LIVE};
    e.param_id = p.id;
    e.note_id = e.port_index = e.channel = e.key = -1;
    e.value = p.base;
    for (auto& queued : edits) {
      if (queued.param_id == p.id) { queued = e; return; }
    }
    edits.push_back(e);
  }

  void requestFlush() {
    if (auto* params = extension<clap_host_params_t>(CLAP_EXT_PARAMS)) params->request_flush(host);
  }

  void replace(json data, bool fromEditor = true) {
    // openDAW delivers state and webview messages between quanta. Keep the
    // previous graph intact until all validation and preparation have passed.
    auto next = std::make_unique<Patch>(std::move(data));
    if (rate) next->prepare(rate);
    if (next->save().size() > maxPatchBytes) throw std::invalid_argument("preset too large");
    // Studio retains its existing automation boxes across a parameter rescan.
    // Send genuine editor edits for the differences so they survive reopen.
    if (fromEditor) {
      for (const auto& p : next->parameters)
        if (patch->find(p.id)->base != p.base) report(p);
    } else edits.clear();
    patch.swap(next);
    preview = -1;
    if (fromEditor) requestFlush();
  }

  void event(const clap_event_header_t* h) {
    if (h->space_id != CLAP_CORE_EVENT_SPACE_ID) return;
    auto& engine = patch->engine;
    if (h->type == CLAP_EVENT_PARAM_VALUE && h->size >= sizeof(clap_event_param_value_t)) {
      const auto& e = *reinterpret_cast<const clap_event_param_value_t*>(h);
      if (auto* p = patch->find(e.param_id)) patch->set(*p, e.value);
    } else if (h->type == CLAP_EVENT_PARAM_MOD && h->size >= sizeof(clap_event_param_mod_t)) {
      const auto& e = *reinterpret_cast<const clap_event_param_mod_t*>(h);
      if (auto* p = patch->find(e.param_id)) patch->set(*p, e.amount, true);
    } else if (h->type <= CLAP_EVENT_NOTE_CHOKE && h->size >= sizeof(clap_event_note_t)) {
      const auto& e = *reinterpret_cast<const clap_event_note_t*>(h);
      if (e.key > 127 || e.channel > 15 || !std::isfinite(e.velocity)) return;
      const float v = std::clamp(e.velocity, 0., 1.);
      if (e.key >= 0 && e.channel >= 0 && h->type == CLAP_EVENT_NOTE_ON)
        engine.noteOn(e.key, v, 0, e.channel);
      else if (h->type == CLAP_EVENT_NOTE_CHOKE && e.key < 0 && e.channel < 0)
        engine.allSoundsOff();
      else if (h->type != CLAP_EVENT_NOTE_ON) {
        int first = e.channel < 0 ? 0 : e.channel, last = e.channel < 0 ? 15 : e.channel;
        if (e.key < 0) engine.allNotesOffRange(0, first, last);
        else for (int i = first; i <= last; ++i) engine.noteOff(e.key, v, 0, i);
      }
    }
  }

  void emit(const clap_output_events_t* out) {
    for (const auto& e : edits) {
      if (out) out->try_push(out, &e.header);
    }
    edits.clear();
  }

  void render(float** out, uint32_t start, uint32_t end) {
    auto& engine = patch->engine;
    engine.checkOversampling();
    while (start < end) {
      uint32_t frames = std::min<uint32_t>(vital::kMaxBufferSize, end - start);
      engine.correctToTime(seconds);
      engine.process(frames);
      const auto* buffer = engine.output()->buffer;
      for (uint32_t i = 0; i < frames; ++i) {
        for (int ch = 0; ch < 2; ++ch) {
          float value = buffer[i][ch];
          out[ch][start + i] = !patch->bypass && std::isfinite(value) ? value : 0.f;
        }
      }
      seconds += double(frames) / rate;
      start += frames;
    }
  }

  clap_process_status process(const clap_process_t* block) {
    if (!block->audio_outputs_count || block->audio_outputs[0].channel_count < 2 ||
        !block->audio_outputs[0].data32 || !rate) return CLAP_PROCESS_ERROR;
    auto** out = block->audio_outputs[0].data32;
    const auto* t = block->transport;
    if (t && (t->flags & CLAP_TRANSPORT_HAS_TEMPO) && t->tempo > 0 && std::isfinite(t->tempo)) {
      patch->engine.setBpm(t->tempo);
      if ((t->flags & CLAP_TRANSPORT_IS_PLAYING) && (t->flags & CLAP_TRANSPORT_HAS_BEATS_TIMELINE))
        seconds = double(t->song_pos_beats) / CLAP_BEATTIME_FACTOR * 60 / t->tempo;
    }
    emit(block->out_events);
    uint32_t frame = 0;
    const auto* input = block->in_events;
    const uint32_t count = input ? input->size(input) : 0;
    for (uint32_t i = 0; i < count; ++i) {
      const auto* h = input->get(input, i);
      if (!h || h->time > block->frames_count) continue;
      if (h->time > frame) {
        render(out, frame, h->time);
        frame = h->time;
      }
      event(h);
    }
    if (frame < block->frames_count) render(out, frame, block->frames_count);
    if (scopeFrames > 0) {
      const auto n = std::min<size_t>(trace.size(), block->frames_count);
      std::copy_n(out[0] + block->frames_count - n, n, trace.begin());
      std::fill(trace.begin() + n, trace.end(), 0.f);
      scopeFrames -= int(block->frames_count);
    }
    return CLAP_PROCESS_CONTINUE;
  }

  void send(const json& message) {
    if (auto* view = extension<clap_host_webview_t>(CLAP_EXT_WEBVIEW)) {
      auto text = message.dump();
      view->send(host, text.data(), text.size());
    }
  }

  void snapshot() {
    auto list = json::array();
    for (auto& p : patch->parameters)
      list.push_back({p.info.name, p.id, p.base, p.info.min, p.info.max, p.info.default_value,
                      p.stepped(), p.info.display_name});
    auto tables = json::array();
    for (auto& w : patch->waves) {
      auto* table = w->getWavetable();
      std::vector<float> points;
      for (int i = 0; i < 256; ++i)
        points.push_back(table->getBuffer(0)[i * vital::WaveFrame::kWaveformSize / 256]);
      auto frames = json::array();
      // Sample the rendered engine table, including intermediate keyframes.
      int count = table->numFrames();
      for (int f = 0; f < count; f += 8) {
        std::vector<int> row;
        for (int i = 0; i < 128; ++i)
          row.push_back(int(std::clamp(table->getBuffer(f)[i * vital::WaveFrame::kWaveformSize / 128], -1.f, 1.f) * 32767));
        frames.push_back(std::move(row));
      }
      tables.push_back({{"name",table->getName()}, {"samples", points}, {"frames",std::move(frames)}});

    }
    auto lines = json::array();
    for (int i = 0; i < vital::kNumLfos; ++i)
      lines.push_back(patch->engine.getLfoSource(i)->stateToJson());
    std::vector<std::string> sources, targets;
    for (const auto& entry : patch->engine.getModulationSources())
      if (entry.second) sources.push_back(entry.first);
    for (const auto& entry : patch->engine.getMonoModulationDestinations())
      if (entry.second && vital::Parameters::isParameter(entry.first)) targets.push_back(entry.first);
    auto macros = json::array();
    for (int i = 1; i <= vital::kNumMacros; ++i) {
      const auto key = "macro" + std::to_string(i);
      auto it = patch->document.find(key);
      macros.push_back(it != patch->document.end() && it->is_string() ? *it : json(""));
    }
    const auto& settings = patch->document.at("settings");
    auto field = [&](const char* key) {
      auto it = patch->document.find(key);
      return it != patch->document.end() && it->is_string() ? *it : json("");
    };
    auto* pcm = patch->engine.getSample();
    std::vector<float> peaks;
    int length = pcm->originalLength();
    for (int i = 0; i < 256; ++i) {
      float peak = 0.f;
      for (int j = i * length / 256; j < (i + 1) * length / 256; ++j)
        peak = std::max(peak, std::abs(pcm->buffer()[j]));
      peaks.push_back(peak);
    }
    auto compatibility = json::object();
    for (const auto& entry : patch->inactiveMorphs) compatibility[entry.first] = entry.second;
    send({{"inactiveMorphs",compatibility}, {"inactiveRoutes",patch->inactiveRoutes},
          {"peaks",std::move(peaks)}, {"author",field("author")}, {"comments",field("comments")}, {"style",field("preset_style")},
          {"name",patch->document.at("preset_name")}, {"params",std::move(list)},
          {"tables",std::move(tables)}, {"lines",std::move(lines)}, {"macros",std::move(macros)},
          {"sources",sources}, {"targets",targets}, {"routes",settings.at("modulations")},
          {"sample",settings.at("sample").value("name",std::string("Sample"))}});
  }

  void editStructure(const json& msg) {
    auto& settings = patch->document.at("settings");
    if (msg.count("asset") && (msg.at("asset") == "lfo" || msg.at("asset") == "remap")) {
      // Keep held notes sounding during point and curvature drags.
      patch->editCurve(msg.at("index"), msg.at("asset") == "remap", msg.at("data"));
      if (msg.value("dragging", false)) return;
    } else if (msg.count("asset")) {
      patch->save();
      auto doc = patch->document;
      auto& s = doc.at("settings");
      const std::string type = msg.at("asset");
      const int index = msg.at("index");
      const auto& data = msg.at("data");
      if (type == "sample") s["sample"] = data;
      else if (type == "table") s.at("wavetables").at(index) = data;
      else throw std::invalid_argument("unknown asset");
      replace(std::move(doc));
    } else if (msg.count("route")) {
      int i = msg.at("route");
      patch->save();
      auto doc = patch->document;
      auto& slot = doc.at("settings").at("modulations").at(i);
      if (msg.at("source") == "") slot = json::object();
      slot["source"] = msg.at("source");
      slot["destination"] = msg.at("destination");
      if (msg.count("amount"))
        doc.at("settings").at("modulation_" + std::to_string(i + 1) + "_amount") = msg.at("amount");
      replace(std::move(doc));
    } else if (msg.count("wave")) {
      int i = msg.at("wave"), shape = msg.at("shape");
      if (shape < 0 || shape > 3) throw std::invalid_argument("unknown waveform");
      const char* names[] = {"Saw", "Sine", "Triangle", "Square"};
      float samples[vital::WaveFrame::kWaveformSize];
      for (int j = 0; j < vital::WaveFrame::kWaveformSize; ++j) {
        float t = float(j) / vital::WaveFrame::kWaveformSize;
        samples[j] = shape == 0 ? 2*t-1 : shape == 1 ? std::sin(2*vital::kPi*t)
                   : shape == 2 ? 1-4*std::abs(t-0.5f) : (t < 0.5f ? 1 : -1);
      }
      auto& creator = patch->waves.at(i);
      auto& tables = settings.at("wavetables");
      while (tables.size() < patch->waves.size()) tables.push_back(patch->waves[tables.size()]->stateToJson());
      auto& wave = tables.at(i);
      json frame = {{"position",0}, {"wave_data", Base64::toBase64(samples,sizeof(samples)).toStdString()}};
      json part = {{"type","Wave Source"}, {"interpolation",1}, {"interpolation_style",1},
                   {"keyframes",json::array({frame})}};
      wave["groups"] = json::array({json{{"components",json::array({part})}}});
      wave["author"] = "";
      wave["name"] = names[shape];
      creator->jsonToState(wave);
      creator->render();
    } else {
      int i = msg.at("line");
      if (i < 0 || i >= vital::kNumLfos) throw std::invalid_argument("unknown LFO");
      auto& lfo = *patch->engine.getLfoSource(i);
      switch (msg.at("shape").get<int>()) {
        case 0: lfo.initTriangle(); break;
        case 1: lfo.initSin(); break;
        case 2: lfo.initSawUp(); break;
        case 3: lfo.initSawDown(); break;
        case 4: lfo.initSquare(); break;
        default: throw std::invalid_argument("unknown curve");
      }
      auto& lines = settings.at("lfos");
      if (i < lines.size()) lines[i] = lfo.stateToJson();
    }
    snapshot();
  }

  void audition(int key) {
    if (preview >= 0) patch->engine.noteOff(preview, 0, 0, 15);
    preview = key;
    if (key >= 0) patch->engine.noteOn(key, 0.8f, 0, 15);
  }

  bool receive(const void* buffer, uint32_t size) {
    try {
      auto msg = parse(static_cast<const char*>(buffer), size);
      if (msg.count("settings")) {
        replace(std::move(msg));
        snapshot();
      } else if (msg.count("asset") || msg.count("wave") || msg.count("line") || msg.count("route")) {
        editStructure(msg);
      } else if (msg.count("init")) {
        replace(nullptr);
        snapshot();
      } else if (msg.count("macroLabel")) {
        int i = msg.at("macroLabel");
        const std::string label = msg.at("label");
        if (i < 1 || i > vital::kNumMacros || label.size() > 128) return false;
        patch->document["macro" + std::to_string(i)] = label;
        snapshot();
      } else if (msg.count("scope")) {
        if (scopeFrames <= 0) trace.fill(0.f);
        scopeFrames = rate / 4;
        send({{"trace", trace}});
      } else if (msg.count("capture")) {
        patch->save();
        send({{"captured", patch->document}});
      } else if (msg.count("export")) {
        auto text = patch->save();
        if (auto* view = extension<clap_host_webview_t>(CLAP_EXT_WEBVIEW))
          return view->send(host, text.data(), text.size());
      } else if (msg.count("note")) {
        int key = msg.at("note");
        if (key < -1 || key > 127) return false;
        audition(key);
      } else if (msg.count("id")) {
        auto* p = patch->find(msg.at("id"));
        if (!p) return false;
        patch->set(*p, msg.at("value"));
        patch->inactiveMorphs.erase(p->info.name);
        report(*p);
        requestFlush();
      } else if (msg.count("read")) snapshot();
      else return false;
      return true;
    } catch (const std::exception& ex) {
      send({{"error",ex.what()}});
      return false;
    }
  }
};
Instrument& instrument(Plugin p) { return *static_cast<Instrument*>(p->plugin_data); }

const clap_plugin_audio_ports_t audioPorts{
  [](Plugin, bool input) -> uint32_t { return input ? 0 : 1; },
  [](Plugin, uint32_t index, bool input, clap_audio_port_info_t* info) {
    if (input || index) return false;
    *info = {0, "Stereo", CLAP_AUDIO_PORT_IS_MAIN, 2, CLAP_PORT_STEREO, CLAP_INVALID_ID};
    return true;
  }
};
const clap_plugin_note_ports_t notePorts{
  [](Plugin, bool input) -> uint32_t { return input ? 1 : 0; },
  [](Plugin, uint32_t index, bool input, clap_note_port_info_t* info) {
    if (!input || index) return false;
    *info = {0, CLAP_NOTE_DIALECT_CLAP, CLAP_NOTE_DIALECT_CLAP, "Notes"};
    return true;
  }
};

const clap_plugin_params_t params{
  [](Plugin p) -> uint32_t { return instrument(p).patch->parameters.size(); },
  [](Plugin p, uint32_t index, clap_param_info_t* out) {
    const auto& list = instrument(p).patch->parameters;
    if (index >= list.size()) return false;
    const auto& item = list[index];
    *out = {};
    out->id = item.id;
    out->flags = CLAP_PARAM_IS_AUTOMATABLE | (item.stepped() ? CLAP_PARAM_IS_STEPPED : CLAP_PARAM_IS_MODULATABLE);
    if (item.info.name == "bypass") out->flags |= CLAP_PARAM_IS_BYPASS;
    if (item.info.name == "oversampling") out->flags = CLAP_PARAM_IS_STEPPED | CLAP_PARAM_REQUIRES_PROCESS;
    std::snprintf(out->name, sizeof(out->name), "%s", item.info.display_name.c_str());
    out->min_value = item.info.min;
    out->max_value = item.info.max;
    out->default_value = item.info.default_value;
    return true;
  },
  [](Plugin p, clap_id id, double* dest) {
    auto* item = instrument(p).patch->find(id);
    if (item) *dest = item->base;
    return item != nullptr;
  },
  [](Plugin p, clap_id id, double value, char* text, uint32_t size) {
    if (!instrument(p).patch->find(id) || !size) return false;
    int n = std::snprintf(text, size, "%.8g", value);
    return n >= 0 && unsigned(n) < size;
  },
  [](Plugin p, clap_id id, const char* text, double* value) {
    auto* item = instrument(p).patch->find(id);
    char* end = nullptr;
    double v = std::strtod(text, &end);
    if (!item || end == text || *end || !std::isfinite(v)) return false;
    *value = item->limit(v);
    return true;
  },
  [](Plugin p, const clap_input_events_t* input, const clap_output_events_t* output) {
    auto& s = instrument(p);
    s.emit(output);
    if (input) for (uint32_t i = 0; i < input->size(input); ++i) s.event(input->get(input,i));
  }
};

const clap_plugin_state_t state{
  [](Plugin p, const clap_ostream_t* stream) {
    try {
      auto data = instrument(p).patch->save();
      for (size_t i = 0; i < data.size();) {
        int64_t written = stream->write(stream, data.data()+i, data.size()-i);
        if (written <= 0 || written > data.size()-i) return false;
        i += written;
      }
      return true;
    } catch (...) { return false; }
  },
  [](Plugin p, const clap_istream_t* stream) {
    try {
      std::string data;
      char buf[8192];
      for (;;) {
        int64_t n = stream->read(stream, buf, sizeof(buf));
        if (!n) break;
        if (n < 0 || n > sizeof(buf) || data.size()+n > maxPatchBytes) return false;
        data.append(buf, n);
      }
      instrument(p).replace(parse(data.data(), data.size()), false);
      return true;
    } catch (...) { return false; }
  }
};

bool supported(Plugin, const char* api, bool floating) {
  return !floating && api && !std::strcmp(api, CLAP_WINDOW_API_WEBVIEW);
}
const clap_plugin_gui_t gui{
  supported,
  [](Plugin, const char** api, bool* floating) { *api = CLAP_WINDOW_API_WEBVIEW; *floating = false; return true; },
  supported,
  [](Plugin p) { instrument(p).audition(-1); },
  [](Plugin, double) { return false; },
  [](Plugin p, uint32_t* w, uint32_t* h) { *w=instrument(p).width; *h=instrument(p).height; return true; },
  [](Plugin) { return true; },
  [](Plugin, clap_gui_resize_hints_t* hints) { *hints = {true,true,false,0,0}; return true; },
  [](Plugin, uint32_t* w, uint32_t* h) { *w=std::max(620u,*w); *h=std::max(460u,*h); return true; },
  [](Plugin p, uint32_t w, uint32_t h) { instrument(p).width=w; instrument(p).height=h; return true; },
  [](Plugin, const clap_window_t*) { return true; },
  [](Plugin, const clap_window_t*) { return false; },
  [](Plugin, const char*) {},
  [](Plugin) { return true; },
  [](Plugin p) { instrument(p).audition(-1); return true; }
};

const clap_plugin_webview_t webview{
  [](Plugin, char* out, uint32_t size) -> int32_t {
    constexpr char uri[] = "/index.html";
    if (size) std::snprintf(out, size, "%s", uri);
    return sizeof(uri);
  },
  // openDAW resolves the URI directly against the files in the bundle.
  [](Plugin, const char*, char*, uint32_t, const clap_ostream_t*) { return false; },
  [](Plugin p, const void* b, uint32_t size) { return instrument(p).receive(b, size); }
};

const void* getExtension(Plugin, const char* name) {
  if (!std::strcmp(name, CLAP_EXT_AUDIO_PORTS)) return &audioPorts;
  if (!std::strcmp(name, CLAP_EXT_NOTE_PORTS)) return &notePorts;
  if (!std::strcmp(name, CLAP_EXT_PARAMS)) return &params;
  if (!std::strcmp(name, CLAP_EXT_STATE)) return &state;
  if (!std::strcmp(name, CLAP_EXT_WEBVIEW)) return &webview;
  if (!std::strcmp(name, CLAP_EXT_GUI)) return &gui;
  return nullptr;
}

Plugin create(const clap_plugin_factory_t*, const clap_host_t* host, const char* id) {
  if (!host || !clap_version_is_compatible(host->clap_version) || std::strcmp(id, descriptor.id)) return nullptr;
  auto* s = new Instrument{};
  s->host = host;
  s->plugin = {
    &descriptor, s,
    [](Plugin p) {
      try { instrument(p).patch = std::make_unique<Patch>(); return true; }
      catch (...) { return false; }
    },
    [](Plugin p) { delete &instrument(p); },
    [](Plugin p, double rate, uint32_t, uint32_t) {
      if (!(rate >= 22050 && rate <= vital::kMaxSampleRate)) return false;
      try {
        auto& s = instrument(p);
        s.rate = int(rate);
        s.patch->prepare(s.rate);
        return true;
      } catch (...) { return false; }
    },
    [](Plugin p) { instrument(p).rate = 0; },
    [](Plugin) { return true; }, [](Plugin) {},
    [](Plugin p) {
      auto& s = instrument(p);
      s.preview = -1;
      s.seconds = 0;
      s.patch->engine.allSoundsOff();
      for (auto& param : s.patch->parameters) if (param.modulation) s.patch->set(param, 0, true);
    },
    [](Plugin p, const clap_process_t* block) { return instrument(p).process(block); },
    getExtension, [](Plugin) {}
  };
  return &s->plugin;
}
const clap_plugin_factory_t factory{
  [](const clap_plugin_factory_t*) { return 1u; },
  [](const clap_plugin_factory_t*, uint32_t n) { return n == 0 ? &descriptor : nullptr; },
  create
};
}
}

extern "C" CLAP_EXPORT const clap_plugin_entry_t clap_entry{
  CLAP_VERSION, [](const char*) { return true; }, [] {},
  [](const char* id) -> const void* {
    return !std::strcmp(id, CLAP_PLUGIN_FACTORY_ID) ? &virtual_synth::factory : nullptr;
  }
};
