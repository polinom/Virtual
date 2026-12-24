.DEFAULT_GOAL := all
CXX := em++
V := vendor/engine
S := $(V)/src
INCLUDES := src vendor/clap/include $(V)/third_party $(S)/common $(S)/common/wavetable $(S)/interface/look_and_feel $(wildcard $(S)/synthesis/*)
CXXFLAGS := -std=c++17 -O3 -msimd128 -msse2 -fwasm-exceptions -DHEADLESS=1 -DNDEBUG -fno-strict-aliasing $(addprefix -I,$(INCLUDES))
OBJECTS := build/synthesis.o build/common.o build/patch.o build/plugin.o build/compat.o
MODULE := build/Virtual.wclap/module.wasm
$(MODULE): $(OBJECTS)
	mkdir -p $(@D)
	$(CXX) -O3 -msimd128 -fwasm-exceptions --no-entry -sSTANDALONE_WASM -sEXPORTED_FUNCTIONS=_malloc,_free,_clap_entry -sALLOW_TABLE_GROWTH -sINITIAL_MEMORY=134217728 -sALLOW_MEMORY_GROWTH -sMAXIMUM_MEMORY=805306368 -sSTACK_SIZE=4194304 -Wl,--export-table $^ -o $@
build/synthesis.o: $(S)/unity_build/synthesis.cpp
build/%.o: src/%.cpp
	mkdir -p $(@D)
	$(CXX) $(CXXFLAGS) -MMD -MP -c $< -o $@
build/synthesis.o:
	mkdir -p $(@D)
	$(CXX) $(CXXFLAGS) -MMD -MP -c $< -o $@
-include $(OBJECTS:.o=.d)

.PHONY: all test package
all: package
package: $(MODULE)
	cp gui/index.html gui/editor.js gui/theme.js gui/theme.css gui/library.js gui/catalog.js gui/style.css gui/library.css gui/synth.css gui/tones.js gui/tables.js gui/rack.js gui/assignments.js gui/banks.js gui/zip.js gui/wavetable.js gui/wavetable.css build/Virtual.wclap/
	python3 package.py

OPENDAW ?= ..
test: package
	"$(OPENDAW)/node_modules/.bin/esbuild" "$(OPENDAW)/packages/studio/core-wasm/src/wclap/wclap-bridge.ts" --bundle --format=esm --platform=browser --outfile=build/bridge.mjs
	node tests/bridge.mjs
	node tests/example.mjs
	node tests/presets.mjs
	node tests/tones.mjs

.PHONY: compare
REFERENCE ?= /Library/Audio/Plug-Ins/CLAP/Vital.clap
compare: test
	clang++ -std=c++17 -Ivendor/clap/include tests/native.cpp -o build/reference
	node tests/compare.mjs "$(REFERENCE)"
