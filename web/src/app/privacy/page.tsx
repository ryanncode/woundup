export default function Privacy() {
  return (
    <div className="max-w-3xl mx-auto px-4 sm:px-6 lg:px-8 py-24 mt-16 font-mono">
      <div className="mb-12 border-b-2 border-slate-800 pb-8">
        <h1 className="text-3xl font-black text-slate-100 tracking-tight uppercase">
          Privacy Policy
        </h1>
        <p className="text-slate-500 mt-2 text-sm uppercase tracking-widest font-bold">Last Updated: Dec 2026</p>
      </div>

      <div className="space-y-8 text-slate-400 text-sm leading-relaxed">
        <section>
          <h2 className="text-white font-bold uppercase tracking-wider mb-3">1. Data Collection</h2>
          <p>
            Wound Up collects minimal telemetry data required for the operation of the Vici Engine and streaming services. This includes performance metrics of the WebAudio API, latency measurements, and session duration.
          </p>
        </section>

        <section>
          <h2 className="text-white font-bold uppercase tracking-wider mb-3">2. Audio Processing</h2>
          <p>
            When utilizing the standalone Vici DJ tool, all digital signal processing and track decoding occurs entirely on the client side (within your browser). Audio files are not uploaded to our servers unless specifically utilizing the upcoming cloud broadcasting features.
          </p>
        </section>

        <section>
          <h2 className="text-white font-bold uppercase tracking-wider mb-3">3. Telemetry Opt-Out</h2>
          <p>
            Users may opt out of performance telemetry by adjusting the settings panel within the Vici application. Operational logs necessary for crash reporting cannot be disabled for beta testers.
          </p>
        </section>

        <section>
          <h2 className="text-white font-bold uppercase tracking-wider mb-3">4. Album Rotation &amp; Local Storage (/album)</h2>
          <p>
            In the Album Rotation app, your playlists, tags, notes, playback history, and preferences are stored locally in your browser&apos;s IndexedDB (or in a local YAML/JSON file you choose to export or link on supported browsers). Wound Up does not upload, store, or transmit your library data to our servers.
          </p>
        </section>

        <section>
          <h2 className="text-white font-bold uppercase tracking-wider mb-3">5. Third-Party Media &amp; YouTube API Services</h2>
          <p>
            The Album Rotation app uses YouTube API Services (the YouTube IFrame Player API and public oEmbed metadata lookups) and the SoundCloud Widget API to stream embedded audio and look up release titles. When you load or play an embedded release, those third-party services may collect information, set cookies, or apply anti-bot checks directly under their own policies. Wound Up does not receive your YouTube or SoundCloud account credentials and does not cache or re-host third-party audio or video streams.
          </p>
          <ul className="list-disc list-inside mt-3 space-y-1.5 text-slate-300">
            <li>
              <a
                href="https://policies.google.com/privacy"
                target="_blank"
                rel="noopener noreferrer"
                className="text-teal-400 hover:text-teal-300 underline"
              >
                Google Privacy Policy
              </a>
            </li>
            <li>
              <a
                href="https://www.youtube.com/t/terms"
                target="_blank"
                rel="noopener noreferrer"
                className="text-teal-400 hover:text-teal-300 underline"
              >
                YouTube Terms of Service
              </a>
            </li>
            <li>
              <a
                href="https://soundcloud.com/pages/privacy"
                target="_blank"
                rel="noopener noreferrer"
                className="text-teal-400 hover:text-teal-300 underline"
              >
                SoundCloud Privacy Policy
              </a>
            </li>
          </ul>
        </section>
      </div>
    </div>
  );
}
