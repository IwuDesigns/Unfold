"use client";

import Image from "next/image";
import { Dropzone } from "./Dropzone";
import { InAppNotice } from "./OpenInBrowser";
import { ArrowIcon, ExtendIcon, Logo, ScaleIcon, SparkIcon } from "./icons";

type Props = {
  onFile: (file: File) => void;
  busy: boolean;
  error: string | null;
};

export function Nav({ onHome, right }: { onHome?: () => void; right?: React.ReactNode }) {
  return (
    <header className="sticky top-0 z-40 border-b border-white/[0.06] bg-ink-950/70 backdrop-blur-xl">
      <nav className="mx-auto flex h-16 max-w-[1320px] items-center justify-between px-5 sm:px-8">
        <button type="button" onClick={onHome} className="rounded-md outline-none focus-visible:ring-2 focus-visible:ring-glow/60" aria-label="Unfold home">
          <Logo />
        </button>
        {right ?? (
          <div className="flex items-center gap-1 text-sm">
            <a href="#how" className="hidden rounded-full px-4 py-2 text-mist-500 transition-colors hover:text-mist-100 sm:inline-block">
              How it works
            </a>
            <a href="#examples" className="hidden rounded-full px-4 py-2 text-mist-500 transition-colors hover:text-mist-100 sm:inline-block">
              Examples
            </a>
            <a
              href="#upload"
              className="ml-2 rounded-full border border-white/12 px-4 py-2 text-mist-100 transition-all hover:border-white/25 hover:bg-white/[0.04] active:scale-[0.97]"
            >
              Convert a wallpaper
            </a>
          </div>
        )}
      </nav>
    </header>
  );
}

function Hero({ onFile, busy, error }: Props) {
  return (
    <section className="relative overflow-hidden">
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 top-0 h-[720px]"
        style={{
          background:
            "radial-gradient(50% 60% at 50% 0%, rgb(230 211 179 / 0.09), transparent 70%), radial-gradient(30% 40% at 85% 10%, rgb(120 140 190 / 0.06), transparent 70%)",
        }}
      />
      <div className="relative mx-auto max-w-[1320px] px-5 pb-28 pt-20 sm:px-8 sm:pt-28">
        <div className="mx-auto max-w-[880px] text-center">
          <p className="inline-flex animate-rise items-center gap-2 rounded-full border border-white/10 bg-white/[0.03] px-3.5 py-1.5 font-mono text-[11px] uppercase tracking-[0.18em] text-mist-500">
            <span className="h-1.5 w-1.5 rounded-full bg-glow" /> Phone → Desktop wallpaper
          </p>
          <h1 className="mt-8 animate-rise font-display text-[clamp(44px,7.4vw,96px)] leading-[0.98] tracking-[-0.02em] text-mist-100 [animation-delay:60ms]">
            Your favourite wallpaper,
            <br />
            <em className="bg-gradient-to-r from-[#f4e6cc] via-glow to-[#b59a72] bg-clip-text italic text-transparent">unfolded</em> for every screen.
          </h1>
          <p className="mx-auto mt-7 max-w-[560px] animate-rise text-[17px] leading-relaxed text-mist-500 [animation-delay:120ms]">
            Upload a portrait phone wallpaper and get the whole thing back as a desktop wallpaper at your exact screen
            size — filling the screen edge to edge. Nothing cropped, nothing squashed.
          </p>
        </div>

        <div id="upload" className="mx-auto mt-12 max-w-[760px] scroll-mt-28 animate-rise [animation-delay:180ms]">
          <InAppNotice />
          <Dropzone onFile={onFile} busy={busy} error={error} inputId="hero-upload" />
          <p className="mt-4 text-center text-xs text-mist-600">
            Everything is free, with nothing to install or download. Your images are never shared, and nothing is kept on the server.
          </p>
        </div>
      </div>
    </section>
  );
}

const STEPS = [
  {
    n: "01",
    title: "Upload",
    body: "Drop in any portrait wallpaper. We read its true dimensions and orientation, and strip location metadata.",
  },
  {
    n: "02",
    title: "Choose your screen",
    body: "We detect your screen automatically. Or pick your laptop or monitor by name — no numbers needed.",
  },
  {
    n: "03",
    title: "Convert",
    body: "We pick the best method for your image and show a live preview of the exact result before you convert.",
  },
  {
    n: "04",
    title: "Download",
    body: "Get a lossless PNG or high-quality JPEG at exactly the pixel size you chose.",
  },
];

function HowItWorks() {
  return (
    <section id="how" className="scroll-mt-16 border-t border-white/[0.06]">
      <div className="mx-auto max-w-[1320px] px-5 py-28 sm:px-8">
        <div className="grid gap-16 lg:grid-cols-[1fr_1.4fr]">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-mist-600">How it works</p>
            <h2 className="mt-5 font-display text-[clamp(36px,4.6vw,60px)] leading-[1.02] tracking-[-0.015em]">
              Your whole image,
              <br />
              <em className="italic text-glow">filling the screen.</em>
            </h2>
            <div className="mt-10 space-y-6">
              <div className="flex gap-4">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[0.03] text-glow">
                  <ScaleIcon />
                </span>
                <div>
                  <h3 className="font-medium">Smart Scale</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-mist-500">
                    For photos close to your screen&apos;s shape: content-aware scaling widens only plain areas like sky and
                    sea, so the image fills the screen while people and objects keep their true proportions.
                  </p>
                </div>
              </div>
              <div className="flex gap-4">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[0.03] text-glow">
                  <SparkIcon />
                </span>
                <div>
                  <h3 className="font-medium">AI Fill — free</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-mist-500">
                    Free, open-source AI finds the main subject, then carries only the background on to both sides.
                    The subject is never copied, and your original stays in the middle at full quality.
                  </p>
                </div>
              </div>
              <div className="flex gap-4">
                <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[0.03] text-glow">
                  <ExtendIcon />
                </span>
                <div>
                  <h3 className="font-medium">Ambient Extend</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-mist-500">
                    Carries your wallpaper&apos;s colours, light and horizon smoothly out to the screen edges. Instant and
                    fully local — ideal for skies, gradients and minimal art.
                  </p>
                </div>
              </div>
            </div>
          </div>
          <ol className="grid gap-px overflow-hidden rounded-3xl border border-white/[0.07] bg-white/[0.07] sm:grid-cols-2">
            {STEPS.map((s) => (
              <li key={s.n} className="group bg-ink-950 p-8 transition-colors duration-500 hover:bg-ink-900">
                <span className="font-mono text-xs text-mist-600 transition-colors group-hover:text-glow">{s.n}</span>
                <h3 className="mt-10 text-xl font-medium tracking-tight">{s.title}</h3>
                <p className="mt-3 text-sm leading-relaxed text-mist-500">{s.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}

const EXAMPLES = [
  { id: "smoke", name: "Ichigo", alt: "Ichigo in a black robe with red smoke rising from the head, on a plain beige background", phone: [640, 1280] },
  { id: "spider", name: "Spider-Man", alt: "a red and white paper-cut Spider-Man on a pale dotted background", phone: [640, 1388] },
  { id: "starlight", name: "Gojo Satoru", alt: "Gojo Satoru glowing, seen from behind in a black starry sky", phone: [640, 1137] },
];

function Examples() {
  return (
    <section id="examples" className="scroll-mt-16 border-t border-white/[0.06]">
      <div className="mx-auto max-w-[1320px] px-5 py-28 sm:px-8">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-mist-600">Before and after</p>
            <h2 className="mt-5 font-display text-[clamp(36px,4.6vw,60px)] leading-[1.02] tracking-[-0.015em]">
              Same wallpaper. <em className="italic text-glow">More world.</em>
            </h2>
          </div>
          <p className="max-w-[360px] text-sm leading-relaxed text-mist-500">
            Real results made with Unfold. The phone wallpaper stays whole in the middle, and its own background carries
            on to fill the desktop.
          </p>
        </div>

        <div className="mt-14 space-y-20 sm:space-y-28">
          {EXAMPLES.map((ex) => (
            <figure key={ex.id}>
              {/* Column widths follow the two shapes, so phone and desktop stand equally tall. */}
              <div className="grid items-center gap-8 md:grid-cols-[minmax(0,1fr)_minmax(0,3.2fr)] md:gap-10 lg:gap-14">
                <div className="mx-auto w-[46%] max-w-[220px] md:w-full md:max-w-none">
                  <div className="overflow-hidden rounded-[clamp(18px,2.2vw,30px)] border border-white/15 bg-black p-[5px] shadow-2xl">
                    <Image
                      src={`/examples/${ex.id}-phone.webp`}
                      alt={`Phone wallpaper: ${ex.alt}`}
                      width={ex.phone[0]}
                      height={ex.phone[1]}
                      sizes="(min-width: 768px) 280px, 46vw"
                      className="h-auto w-full rounded-[clamp(13px,1.9vw,25px)]"
                    />
                  </div>
                </div>
                <div>
                  <div className="overflow-hidden rounded-xl border border-white/15 bg-black p-[5px] shadow-2xl sm:rounded-2xl sm:p-2">
                    <Image
                      src={`/examples/${ex.id}-desktop.webp`}
                      alt={`The same wallpaper on a desktop: ${ex.alt}`}
                      width={2000}
                      height={1293}
                      sizes="(min-width: 1320px) 920px, (min-width: 768px) 72vw, 92vw"
                      className="h-auto w-full rounded-lg"
                    />
                  </div>
                </div>
              </div>
              <figcaption className="mt-6 flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
                <span className="text-lg font-medium tracking-tight">{ex.name}</span>
                <span className="text-sm text-mist-500">Phone wallpaper to 3456 × 2234 desktop</span>
              </figcaption>
            </figure>
          ))}
        </div>
      </div>
    </section>
  );
}


function BuiltBy() {
  return (
    <a
      href="https://x.com/iwudesigns"
      target="_blank"
      rel="noopener noreferrer"
      className="inline-flex min-h-10 items-center gap-2 rounded-full border border-white/12 bg-white/[0.03] px-4 text-[13px] text-mist-300 transition-colors hover:border-white/25 hover:bg-white/[0.06] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-glow/60"
    >
      Built by <span className="font-medium text-mist-100">Iwu Designs</span> on
      <svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" role="img" aria-label="X" className="text-mist-100">
        <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
      </svg>
    </a>
  );
}

function CallToAction() {
  return (
    <section className="border-t border-white/[0.06]">
      <div className="mx-auto max-w-[1320px] px-5 py-28 text-center sm:px-8">
        <h2 className="mx-auto max-w-[760px] font-display text-[clamp(40px,5.6vw,76px)] leading-[1] tracking-[-0.02em]">
          Give your desktop the wallpaper <em className="italic text-glow">you already love.</em>
        </h2>
        <a
          href="#upload"
          className="group mt-10 inline-flex items-center gap-2 rounded-full bg-mist-100 px-7 py-3.5 text-[15px] font-medium text-ink-950 transition-all hover:bg-white active:scale-[0.97]"
        >
          Upload a wallpaper
          <ArrowIcon className="transition-transform duration-300 group-hover:translate-x-0.5" />
        </a>
      </div>
      <footer className="border-t border-white/[0.06]">
        <div className="mx-auto flex max-w-[1320px] flex-wrap items-center justify-between gap-4 px-5 py-8 text-xs text-mist-600 sm:px-8">
          <Logo className="text-mist-500" />
          <span className="order-last w-full sm:order-none sm:w-auto">Free forever · Sharp · LaMa &amp; Real-ESRGAN open-source AI</span>
          <BuiltBy />
        </div>
      </footer>
    </section>
  );
}

export function Landing(props: Props) {
  return (
    <div className="grain relative">
      <Nav />
      <main>
        <Hero {...props} />
        <HowItWorks />
        <Examples />
        <CallToAction />
      </main>
    </div>
  );
}
