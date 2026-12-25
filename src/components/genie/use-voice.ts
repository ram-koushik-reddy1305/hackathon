"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

/**
 * Voice in and out with what the browser already has: the Web Speech API's
 * recognition for talking to Genie, and speech synthesis for hearing it back.
 * Nothing leaves the browser except what the browser's own recognizer sends,
 * there's no key to manage, and where a browser lacks it (Firefox has no
 * recognition) the buttons simply don't appear.
 *
 * Indian English ("en-IN") is the recognition language: it copes with Indian
 * dish names and with Hinglish, and writes it in Latin letters, which is what
 * the search understands.
 */

/* Minimal typings: the Web Speech recognition API isn't in TypeScript's DOM lib. */
interface RecognitionResult {
  isFinal: boolean;
  0: { transcript: string };
}
interface RecognitionEvent {
  resultIndex: number;
  results: ArrayLike<RecognitionResult>;
}
interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: RecognitionEvent) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionCtor = new () => Recognition;

function recognitionCtor(): RecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const noSubscribe = () => () => {};

/** True only in a browser that can listen; false while rendering on the server. */
export function useCanListen(): boolean {
  return useSyncExternalStore(noSubscribe, () => recognitionCtor() !== null, () => false);
}

export function useCanSpeak(): boolean {
  return useSyncExternalStore(noSubscribe, () => typeof window !== "undefined" && "speechSynthesis" in window, () => false);
}

const VOICE_ERRORS: Record<string, string> = {
  "not-allowed": "Allow the microphone for this site to talk to Genie.",
  "service-not-allowed": "Allow the microphone for this site to talk to Genie.",
  "no-speech": "Didn't catch that. Tap the mic and try again.",
  "audio-capture": "No microphone found.",
  network: "Voice needs a connection to your browser's speech service.",
};

/**
 * Listen once: interim words go to `onWords` as they're heard, and the final
 * sentence goes to `onDone` when the speaker stops.
 */
export function useVoiceInput(opts: { onWords: (text: string) => void; onDone: (text: string) => void; onProblem: (message: string) => void }) {
  const [listening, setListening] = useState(false);
  const recognition = useRef<Recognition | null>(null);
  const handlers = useRef(opts);
  useEffect(() => {
    handlers.current = opts;
  });

  const stop = useCallback(() => recognition.current?.stop(), []);

  const start = useCallback(() => {
    const Ctor = recognitionCtor();
    if (!Ctor || recognition.current) return;
    if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel(); // don't talk over the user
    const r = new Ctor();
    r.lang = "en-IN";
    r.interimResults = true;
    r.continuous = false;
    r.maxAlternatives = 1;
    let heard = "";
    r.onresult = (e) => {
      let final = "";
      let interim = "";
      for (let i = 0; i < e.results.length; i++) {
        const res = e.results[i];
        if (res.isFinal) final += res[0].transcript;
        else interim += res[0].transcript;
      }
      heard = (final + interim).trim();
      handlers.current.onWords(heard);
    };
    r.onerror = (e) => {
      if (e.error !== "aborted") handlers.current.onProblem(VOICE_ERRORS[e.error] ?? "Voice input stopped. Try again or type instead.");
      heard = "";
    };
    r.onend = () => {
      recognition.current = null;
      setListening(false);
      if (heard) handlers.current.onDone(heard);
    };
    recognition.current = r;
    setListening(true);
    try {
      r.start();
    } catch {
      recognition.current = null;
      setListening(false);
      handlers.current.onProblem("Voice input couldn't start. Try again or type instead.");
    }
  }, []);

  useEffect(() => () => recognition.current?.abort(), []);
  return { listening, start, stop };
}

const SPEAK_KEY = "twiggy:genie:speak";
let speakFallback = false; // when the browser won't store it (private mode), it lasts for this visit
const speakListeners = new Set<() => void>();

function readSpeakSetting(): boolean {
  try {
    const v = localStorage.getItem(SPEAK_KEY);
    return v === null ? speakFallback : v === "1";
  } catch {
    return speakFallback;
  }
}

function writeSpeakSetting(on: boolean) {
  speakFallback = on;
  try {
    localStorage.setItem(SPEAK_KEY, on ? "1" : "0");
  } catch {
    /* kept in memory instead */
  }
  speakListeners.forEach((l) => l());
}

/** Reading speeds to cycle through. Browsers' normal rate (1) sounds slow for short replies. */
export const SPEAK_RATES = [1, 1.25, 1.5, 1.75] as const;
const RATE_KEY = "twiggy:genie:speak-rate";
const DEFAULT_RATE = 1.25;
let rateFallback: number = DEFAULT_RATE;

function readRate(): number {
  try {
    const v = Number(localStorage.getItem(RATE_KEY));
    return (SPEAK_RATES as readonly number[]).includes(v) ? v : rateFallback;
  } catch {
    return rateFallback;
  }
}

function writeRate(rate: number) {
  rateFallback = rate;
  try {
    localStorage.setItem(RATE_KEY, String(rate));
  } catch {
    /* kept in memory instead */
  }
  speakListeners.forEach((l) => l());
}

/** Stop reading now: the user has moved on (sent a message, tapped an option, answered a card). */
export function stopSpeaking() {
  if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
}

function subscribeSpeak(onChange: () => void) {
  speakListeners.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    speakListeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** Markdown and ids are for reading, not for hearing. */
export function speakable(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`([^`]*)`/g, "$1")
    .replace(/\*\*|__|[*_#>]/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/\b(?:cnf|ord|rcf|prf)_[A-Za-z0-9_-]+/g, "")
    .replace(/₹\s?([\d,]+)/g, "$1 rupees")
    .replace(/\s+/g, " ")
    .trim();
}

/** "Read replies aloud": a switch remembered in this browser, and a way to say one reply. */
export function useSpokenReplies() {
  const on = useSyncExternalStore(subscribeSpeak, readSpeakSetting, () => false);
  const rate = useSyncExternalStore(subscribeSpeak, readRate, () => DEFAULT_RATE);

  /** The next speed in the list; takes effect from the next sentence read. */
  const faster = useCallback(() => {
    const i = SPEAK_RATES.indexOf(readRate() as (typeof SPEAK_RATES)[number]);
    writeRate(SPEAK_RATES[(i + 1) % SPEAK_RATES.length]);
  }, []);

  const toggle = useCallback(() => {
    const next = !readSpeakSetting();
    writeSpeakSetting(next);
    if (!next && "speechSynthesis" in window) window.speechSynthesis.cancel();
  }, []);

  const say = useCallback((text: string) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const words = speakable(text);
    if (!words) return;
    const synth = window.speechSynthesis;
    synth.cancel();
    const u = new SpeechSynthesisUtterance(words);
    const voices = synth.getVoices();
    const voice = voices.find((v) => v.lang === "en-IN") ?? voices.find((v) => v.lang.startsWith("en-IN") || v.lang.startsWith("hi-IN"));
    if (voice) u.voice = voice;
    u.lang = voice?.lang ?? "en-IN";
    u.rate = readRate();
    synth.speak(u);
  }, []);

  return { on, toggle, say, rate, faster, stop: stopSpeaking };
}
