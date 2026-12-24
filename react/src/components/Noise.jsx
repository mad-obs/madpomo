import { useEffect } from "react";
import { useMadpomo } from "../store.jsx";
import { NOISE_TYPES, clampVolume, isNoiseType, noiseEngine } from "../lib/noise.js";

/* ==========================================================================
   //noise — four generated noises and one volume bar

   Worth comparing with the plain build's noise.js. There, every button
   handler reached into the audio graph itself: click brown, and that handler
   started a voice, faded the old one out and then wrote the choice to
   localStorage.

   Here nothing touches the audio directly. A click changes one field in
   settings, and a single effect below makes the sound match whatever settings
   now say. The volume is saved with the other settings; which noise is on is
   not, so every launch starts silent (saveSettings in lib/storage.js). This is the shape React pushes you into —
   describe what should be true, not what to do — and audio is a good place to
   feel the difference, because the AudioContext is the one part that cannot
   live in state.
   ========================================================================== */

export default function Noise() {
  const { settings, setSettings } = useMadpomo();

  // a stored value that is not one of the four (an old save, a hand-edited
  // key) must not leave a button stuck on
  const current = isNoiseType(settings.noiseType) ? settings.noiseType : null;
  const volume = clampVolume(settings.noiseVolume);

  /* The one place the audio is told anything. `play` ignores a repeat of the
     noise already playing, which matters here: an effect can run again for
     the same state — twice on mount in StrictMode — and a restart would be an
     audible double fade. */
  useEffect(() => {
    const engine = noiseEngine();

    if (current) {
      engine.play(current);
    } else {
      engine.stop();
    }
  }, [current]);

  /* Its own effect, because the level has to follow the bar even while
     nothing is playing. */
  useEffect(() => {
    noiseEngine().setVolume(volume);
  }, [volume]);

  /* Clicking the noise that is on turns it off; clicking another crosses over
     to it. Neither touches the volume, which is the whole reason the two are
     separate fields. */
  function select(type) {
    setSettings((previous) => ({
      ...previous,
      noiseType: previous.noiseType === type ? null : type
    }));
  }

  return (
    <div className="sidebar__section noise">
      <h2 className="sidebar__title">//noise</h2>

      <ul className="noise__types">
        {NOISE_TYPES.map((type) => (
          <li key={type}>
            <button
              type="button"
              className="btn noise__type"
              aria-pressed={current === type}
              onClick={() => select(type)}
            >
              {type}
            </button>
          </li>
        ))}
      </ul>

      <div className="noise__volume">
        <label className="noise__volume-label" htmlFor="noise-volume">volume</label>
        <input
          type="range"
          className="noise__slider"
          id="noise-volume"
          min="0"
          max="10"
          step="1"
          value={volume}
          /* the filled part of the track is drawn by CSS from this */
          style={{ "--noise-fill": volume * 10 + "%" }}
          onChange={(event) =>
            setSettings((previous) => ({
              ...previous,
              noiseVolume: clampVolume(event.target.value)
            }))
          }
        />
        {/* the slider already announces its own value, so the number beside
            it is for the eyes only */}
        <output className="noise__volume-value" htmlFor="noise-volume" aria-hidden="true">
          {volume}
        </output>
      </div>
    </div>
  );
}
