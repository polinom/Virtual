// Optional macOS reference probe. No GUI, preset library or installed assets
// are copied. Only generated comparison patches are supplied.
#include <clap/clap.h>
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <dlfcn.h>
#include <fstream>
#include <vector>

static void check(bool ok, const char* label) {
    if (!ok) {std::fprintf(stderr,"Failed at %s\n",label); std::exit(1);}
}

int main(int argc, char** argv) {
    check(argc == 3, "expected bundle path and binary path");
    auto* library = dlopen(argv[2], RTLD_LOCAL | RTLD_NOW);
    if (!library) { std::fprintf(stderr, "%s\n", dlerror()); return 1; }
    const auto* entry = static_cast<const clap_plugin_entry_t*>(dlsym(library, "clap_entry"));
    check(entry && entry->init(argv[1]), "entry");
    const auto* factory = static_cast<const clap_plugin_factory_t*>(entry->get_factory(CLAP_PLUGIN_FACTORY_ID));
    check(factory && factory->get_plugin_count(factory), "factory");
    auto* desc = factory->get_plugin_descriptor(factory,0);
    std::printf("Reference %s %s\n",desc->name,desc->version);
    clap_host_t host{CLAP_VERSION,nullptr,"Offline probe","Virtual","","1",
        [](const clap_host_t*,const char*) -> const void* {return nullptr;},
        [](const clap_host_t*){}, [](const clap_host_t*){}, [](const clap_host_t*){}};
    const auto* p = factory->create_plugin(factory, &host, desc->id);
    check(p && p->init(p),"plugin");
    const auto* ports = static_cast<const clap_plugin_note_ports_t*>(p->get_extension(p,CLAP_EXT_NOTE_PORTS));
    clap_note_port_info_t info{};
    check(ports && ports->get(p,0,true,&info),"note port");
    const auto* state = static_cast<const clap_plugin_state_t*>(p->get_extension(p,CLAP_EXT_STATE));
    std::ifstream file("build/compare.vital",std::ios::binary);
    clap_istream_t stream{&file,[](const clap_istream_t* s,void* b,uint64_t n) -> int64_t {
        auto& in = *static_cast<std::ifstream*>(s->ctx);
        in.read(static_cast<char*>(b),n);
        return in.gcount();
    }};
    check(file && state && state->load(p,&stream),"load generated compare.vital");
    check(p->activate(p,48000,1,128) && p->start_processing(p),"activate");
    clap_event_note_t on{{sizeof(on),0,0,CLAP_EVENT_NOTE_ON,0},-1,0,0,69,108.0/127.0};
    clap_event_midi_t midi{{sizeof(midi),0,0,CLAP_EVENT_MIDI,0},0,{0x90,69,108}};
    clap_input_events_t events{(info.supported_dialects & CLAP_NOTE_DIALECT_CLAP) ? &on.header : &midi.header,
        [](const clap_input_events_t* e) -> uint32_t {return e->ctx ? 1 : 0;},
        [](const clap_input_events_t* e,uint32_t) {return static_cast<const clap_event_header_t*>(e->ctx);}};
    clap_output_events_t output{nullptr,[](const clap_output_events_t*,const clap_event_header_t*){return true;}};
    float left[128]{}, right[128]{};
    float* stereo[2]{left,right};
    clap_audio_buffer_t buffer{stereo,nullptr,2,0,0};
    clap_event_transport_t t{};
    t.header={sizeof(t),0,CLAP_CORE_EVENT_SPACE_ID,CLAP_EVENT_TRANSPORT,0};
    t.flags=CLAP_TRANSPORT_HAS_TEMPO | CLAP_TRANSPORT_HAS_BEATS_TIMELINE |
            CLAP_TRANSPORT_HAS_TIME_SIGNATURE | CLAP_TRANSPORT_IS_PLAYING;
    t.tempo=120;
    t.tsig_num=t.tsig_denom=4;
    clap_process_t block{0,128,&t,nullptr,&buffer,0,1,&events,&output};
    // Each side renders 1 second at 48 kHz, with release at frame 30720.
    constexpr int frames = 48000;
    std::vector<float> reference(frames*2), port(frames*2);
    std::ifstream rendered("build/compare.f32",std::ios::binary);
    check(bool(rendered.read(reinterpret_cast<char*>(port.data()),port.size()*sizeof(float))),"read Virtual render");
    for(int i=0;i<frames/128;++i) {
        if (i==240) {
            on.header.type=CLAP_EVENT_NOTE_OFF;
            on.velocity=0;
            midi.data[0]=0x80;
            midi.data[2]=0;
            events.ctx=(info.supported_dialects & CLAP_NOTE_DIALECT_CLAP) ? &on.header : &midi.header;
        }
        t.song_pos_beats=std::llround(double(block.steady_time)*CLAP_BEATTIME_FACTOR/24000);
        check(p->process(p,&block)!=CLAP_PROCESS_ERROR,"process");
        events.ctx=nullptr;
        block.steady_time+=128;
        for (int ch=0;ch<2;++ch)
            std::copy_n(stereo[ch],128,reference.data()+frames*ch+128*i);
    }
    bool passed=true;
    for (int ch=0;ch<2;++ch) {
        double a=0,b=0,ab=0,error=0;
        for(int i=ch*frames;i<(ch+1)*frames;++i) {
            const double x=reference[i],y=port[i];
            a+=x*x; b+=y*y; ab+=x*y; error+=(x-y)*(x-y);
        }
        const double correlation=ab/std::sqrt(a*b), residual=std::sqrt(error/frames);
        std::printf("%c RMS %.8f vs %.8f, correlation %.8f, residual RMS %.8f\n",
                    "LR"[ch],std::sqrt(a/frames),std::sqrt(b/frames),correlation,residual);
        passed &= a>0 && b>0 && correlation>0.999 && residual<0.001;
    }
    p->stop_processing(p);
    p->deactivate(p);
    p->destroy(p);
    entry->deinit();
    check(passed,"stereo reference agreement");
}
