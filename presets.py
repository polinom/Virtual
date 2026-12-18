"""Original Virtual instruments. Build every oscillator frame from partials."""
from base64 import b64encode
from functools import lru_cache
from math import sin, tau
from struct import pack

# harmonic number -> signed amplitude
SPECTRA = {
    "Round": {1: 1, 2: .045},
    "Felt": {1: 1, 2: .22, 3: .15, 6: .04},
    "Reed": {1: 1, 3: .44, 5: .09, 7: .2, 9: .065, 13: .035},
    "Air": {1: .65, 2: .38, 3: .3, 5: -.29, 8: .19, 12: -.14, 16: .07},
    "Chime": {1: .84, 2: .15, 4: -.26, 7: .41, 11: .2, 19: .09},
    "Brass": {i: (-1)**(i+1) / i**.86 for i in range(1, 30)},
    "Throat": {1: .9, 2: .34, 3: .17, 4: .53, 5: .62, 6: .14, 10: .19, 11: .17},
    "Wire": {1: .63, 2: .54, 3: -.51, 4: -.2, 8: .35, 9: .2, 15: .09, 21: .06},
    "Pipe": {1: 1, 2: .78, 3: .21, 4: .35, 6: .17, 8: .13},
    "Hollow": {i: 1 / i**.74 for i in range(1, 36, 2)},
}

@lru_cache(None)
def frame(name):
    samples = [sum(weight * sin(tau*i*h/2048) for h, weight in SPECTRA[name].items())
               for i in range(2048)]
    peak = max(map(abs, samples))
    return b64encode(pack("<2048f", *(v/peak for v in samples))).decode("ascii")


def table(first, last=None):
    frames = [dict(position=0, wave_data=frame(first))]
    if last:
        frames.append(dict(position=256, wave_data=frame(last)))
    component = dict(type="Wave Source", interpolation=1, interpolation_style=1, keyframes=frames)
    return dict(name=first if not last else first+" / "+last, author="Virtual", version="1.0.7",
                full_normalize=True, remove_all_dc=True, groups=[dict(components=[component])])


def line(name, points, smooth):
    return dict(name=name, num_points=len(points)//2, points=points,
                powers=[0] * (len(points)//2), smooth=smooth)


def patch(name, style, note, waves, levels, pitches, adsr, cutoff, contour, *,
          voices=1, spread=1.5, tune=.04, resonance=.18, room=.12, echo=0,
          slow=5, motion=.08, pulse=None, mono=False, trim=0, **controls):
    attack, decay, sustain, release = adsr
    a, b, c, d = waves.split()
    curve = line("Drift", [0, 1, .5, 0, 1, 1], True)
    if pulse == "filter":
        curve = line("Skip", [0, 0, .16, .14, .24, 1, .46, 1, .5, .34, .66, .45, .73, 1, 1, 1], False)
    if pulse == "gate":
        curve = line("Ripple", [0, 1, .08, 0, .18, .26, .3, 1, .49, 1, .56, .3, .68, .45, .8, 1, 1, 1], True)
    settings = dict(
        wavetables=[table(a, b), table(c), table(d)],
        sample=dict(name="Silence", length=1024, sample_rate=44100,
                    samples=b64encode(bytes(2048)).decode("ascii")),
        volume=(74+trim)**2, lfos=[curve] + [line("Triangle", [0, 1, .5, 0, 1, 1], False)]*7,
        lfo_1_tempo=slow, modulations=[], velocity_track=.54, polyphony=1 if mono else 12,
        env_1_attack=attack**.25, env_1_decay=decay**.25, env_1_sustain=sustain,
        env_1_release=release**.25, env_2_attack=.19, env_2_decay=contour[1]**.25,
        env_2_sustain=0, env_2_release=.7,
        filter_1_on=1, filter_1_cutoff=cutoff, filter_1_resonance=resonance, filter_1_keytrack=.4,
        reverb_on=1, reverb_dry_wet=room, reverb_decay_time=.85, reverb_size=.62,
        delay_on=int(echo>0), delay_tempo=9, delay_style=2, delay_feedback=.32, delay_dry_wet=echo,
        macro_control_1=.19, macro_control_2=.12, macro_control_3=0, macro_control_4=0,
    )
    for i, (level, pitch) in enumerate(zip(levels, (0, *pitches)), 1):
        osc = dict(on=1, level=level, transpose=pitch, random_phase=0,
                   tune=(0, tune, 0)[i-1], pan=(0, -.16, .16)[i-1] if not mono else 0,
                   unison_voices=voices if i==1 else 1, unison_detune=spread)
        settings.update({f"osc_{i}_{k}": v for k, v in osc.items()})
    settings.update(controls)

    def route(source, target, amount):
        settings["modulations"].append(dict(source=source, destination=target))
        settings[f"modulation_{len(settings['modulations'])}_amount"] = amount

    route("macro_control_1", "filter_1_cutoff", .26)
    route("macro_control_2", "osc_1_wave_frame", .64)
    route("macro_control_3", "reverb_dry_wet", .35)
    route("macro_control_4", "env_1_release", .24)
    route("env_2", "filter_1_cutoff", contour[0])
    if motion:
        route("lfo_1", "osc_1_wave_frame", motion)
    if pulse == "gate":
        route("lfo_1", "osc_1_level", .4)
        route("lfo_1", "osc_2_level", .21)
    if pulse == "filter":
        route("lfo_1", "filter_1_cutoff", .29)
    return dict(author="Virtual", preset_name=name, preset_style=style, comments=note,
                synth_version="1.0.7", macro1="Tone", macro2="Shape", macro3="Space",
                macro4="Tail", settings=settings)


def instruments():
    # Envelope times in seconds. Contour gives modulation depth and decay.
    return [
        patch("Velvet Tines", "Keys", "Soft electric keys with a bright overtone.",
              "Felt Chime Round Pipe", (.58,.24,.25), (19,-12), (.006,1.6,.18,.42), 78, (.24,.15),
              trim=-3, room=.19, voices=2, spread=1.24),
        patch("Copper Pipes", "Keys", "Drawbar chords with a high pipe and slow beating.",
              "Pipe Reed Round Felt", (.49,.32,.31), (19,-12), (.012,.21,.81,.12), 89, (.12,.06),
              slow=5, motion=.28, tune=-.09),
        patch("Rain Dial", "Pluck", "Short, hollow pluck with a bouncing stereo echo.",
              "Pipe Reed Felt Round", (.54,.32,.27), (12,-12), (.003,.44,.04,.29), 71, (.4,.23),
              trim=2, echo=.26, room=.18, resonance=.31, delay_tempo=8),
        patch("Kiln", "Pluck", "Muted wooden mallet with an off-octave strike.",
              "Round Pipe Chime Round", (.56,.27,.21), (17,24), (.002,.34,0,.16), 80, (.34,.052),
              trim=2, room=.23, tune=.22),
        patch("Low Orbit", "Bass", "Mono sub with a soft edge. Play around C2.",
              "Round Felt Pipe Round", (.61,.2,.28), (12,-12), (.005,.45,.71,.12), 57, (.11,.11),
              mono=True, room=0, tune=0, distortion_on=1, distortion_drive=5, distortion_mix=.26),
        patch("Rail Switch", "Bass", "A resonant mono bite with glide between notes.",
              "Hollow Brass Round Felt", (.51,.37,.27), (-12,0), (.003,.27,.43,.09), 55, (.37,.19),
              mono=True, room=.02, resonance=.52, filter_1_drive=4, portamento_time=-4, legato=1),
        patch("Pilot Light", "Lead", "Connected notes slide through a narrow reed tone.",
              "Reed Air Felt Round", (.54,.32,.2), (0,12), (.033,.3,.69,.26), 83, (.16,.15),
              mono=True, tune=-.09, portamento_time=-3.3, legato=1, echo=.21),
        patch("Daybreak", "Lead", "Wide brass stack with a small pitch offset.",
              "Brass Hollow Wire Felt", (.46,.26,.3), (12,-12), (.045,.42,.65,.35), 85, (.18,.35),
              trim=4, voices=4, spread=2.4, echo=.13, room=.19, filter_1_drive=2),
        patch("Vowel Bloom", "Pad", "Moving vowel harmonics from three oscillators.",
              "Felt Throat Air Round", (.54,.29,.26), (0,-12), (.51,1.4,.74,1.5), 83, (.11,1.2),
              voices=3, slow=4, motion=.64, room=.32),
        patch("Polar Veil", "Pad", "A slowly opening fifth over a warm lower octave.",
              "Air Brass Felt Pipe", (.51,.24,.32), (7,-12), (.82,1.7,.76,2.3), 71, (.12,1.9),
              voices=4, spread=1.8, slow=5, motion=.48, room=.39, reverb_decay_time=1.4),
        patch("Side Street", "Sequence", "Hold a chord for a syncopated filter pattern.",
              "Brass Hollow Felt Round", (.52,.28,.29), (12,-12), (.007,.3,.78,.29), 51, (.09,.12),
              trim=-2, pulse="filter", slow=7, motion=.51, resonance=.33, echo=.2, voices=2),
        patch("Star Relay", "Sequence", "Fast chimes over an octave pulse.",
              "Round Felt Chime Round", (.16,.09,.24), (12,0), (.02,.28,.71,.35), 80, (.12,.16),
              pulse="gate", slow=8, motion=0, echo=.24, room=.27, delay_tempo=7),
    ]


if __name__ == "__main__":
    import json
    from pathlib import Path

    output = Path("Presets")
    output.mkdir(exist_ok=True)
    for preset in instruments():
        path = output / (preset["preset_name"] + ".vital")
        path.write_text(json.dumps(preset, separators=(",", ":"), allow_nan=False), encoding="utf-8")
