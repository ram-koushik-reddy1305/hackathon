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

/** How fast replies are read: a touch quicker than the browser's normal rate. */
const SPEAK_RATE = 1.1;

/**
 * The voice for replies: a clear English voice, preferring the natural-sounding ones some browsers
 * have (Edge's "Online (Natural)", Chrome's "Google" voices), then US English, then any English.
 * Indian English voices are skipped on request. Recognition (listening) still uses Indian English,
 * which understands Indian names and Hinglish best.
 */
function pickVoice(voices: readonly SpeechSynthesisVoice[]): SpeechSynthesisVoice | undefined {
  const english = voices.filter((v) => /^en[-_]/i.test(v.lang) && !/^en[-_]in/i.test(v.lang));
  const score = (v: SpeechSynthesisVoice) =>
    (/natural|online/i.test(v.name) ? 4 : 0) + (/google/i.test(v.name) ? 2 : 0) + (/^en[-_]us/i.test(v.lang) ? 1 : 0);
  return [...english].sort((a, b) => score(b) - score(a))[0];
}

/** True while a short announcement ("Confirmed") is being spoken, so a reply waits for it instead of cutting it off. */
let announcing = false;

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

/** A sentence that says when the food comes: worth hearing even from the middle of a reply. */
const ARRIVAL = /\b(arriv(e|es|ed|ing|al)|delivered (by|at|in))\b/i;

/** "Sure!" or "Your order has been placed!": an opener this short says little on its own. */
const SHORT_OPENER_WORDS = 5;

/**
 * What to say for a reply: the gist, because the details are on screen and people read faster than a
 * voice talks. The first sentence (what happened) and the last (usually the question), the names
 * from any list, and none of the bracketed details such as sizes and prices. When the first sentence
 * is a short opener, the next one is kept too, and a sentence saying when the order arrives is always
 * kept. It's cut from the reply itself, with no AI in between, so it can't say anything the reply didn't.
 */
export function gist(text: string): string {
  // The reply in order: its sentences, and where a list was, the list's dish names.
  const parts: Array<{ sentence: string } | { list: string[] }> = [];
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const item = /^(?:[-*•]|\d+[.)])\s+(.*)$/.exec(line);
    if (item) {
      const name = item[1].replace(/\*\*|__/g, "").split(/\s[-–—]\s|[,:(]|₹/)[0].trim();
      const last = parts[parts.length - 1];
      if (last && "list" in last) last.list.push(name);
      else parts.push({ list: [name] });
      continue;
    }
    const plain = line.replace(/\s*\([^()]*\)/g, "").replace(/\s+/g, " ").trim();
    for (const sentence of plain.split(/(?<=[.!?])\s+/)) if (sentence) parts.push({ sentence });
  }
  const sentences = parts.filter((p): p is { sentence: string } => "sentence" in p);
  const keep = new Set(sentences.length <= 2 ? sentences : [sentences[0], sentences[sentences.length - 1]]);
  if (sentences.length > 2) {
    if (sentences[0].sentence.split(/\s+/).length <= SHORT_OPENER_WORDS) keep.add(sentences[1]);
    const when = sentences.find((p) => ARRIVAL.test(p.sentence));
    if (when) keep.add(when);
  }
  return parts
    .map((p) => ("list" in p ? `${spokenList(p.list.filter(Boolean))}.` : keep.has(p) ? p.sentence : ""))
    .filter((t) => t && t !== ".")
    .join(" ");
}

/** "A, B or C", for saying a few choices. */
export function spokenList(items: readonly string[]): string {
  return items.length <= 1 ? (items[0] ?? "") : `${items.slice(0, -1).join(", ")} or ${items[items.length - 1]}`;
}

/**
 * Tappable options as they're worth saying: "Idli Sambar (Large), ₹272" becomes "Idli Sambar".
 * The size stays when two options would otherwise sound the same.
 */
export function spokenOptions(options: readonly string[]): string {
  const withSize = options.map((o) => o.split(/,?\s*₹/)[0].trim());
  const plain = withSize.map((o) => o.replace(/\s*\([^()]*\)/g, "").trim());
  const clash = new Set(plain).size < plain.length;
  return spokenList(clash ? withSize : plain);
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

/** "Read replies aloud": a switch remembered in this browser, and ways to say a reply or a short announcement. */
export function useSpokenReplies() {
  const on = useSyncExternalStore(subscribeSpeak, readSpeakSetting, () => false);

  const toggle = useCallback(() => {
    const next = !readSpeakSetting();
    writeSpeakSetting(next);
    if (!next) stopSpeaking();
  }, []);

  const speak = useCallback((text: string, opts: { announcement?: boolean } = {}) => {
    if (typeof window === "undefined" || !("speechSynthesis" in window)) return;
    const words = speakable(text);
    if (!words) return;
    const synth = window.speechSynthesis;
    // A new reply replaces whatever was being read, except an announcement still playing: it goes after.
    if (opts.announcement || !announcing) synth.cancel();
    const u = new SpeechSynthesisUtterance(words);
    const voice = pickVoice(synth.getVoices());
    if (voice) u.voice = voice;
    u.lang = voice?.lang ?? "en-US";
    u.rate = SPEAK_RATE;
    if (opts.announcement) {
      announcing = true;
      u.onend = u.onerror = () => {
        announcing = false;
      };
    }
    synth.speak(u);
  }, []);

  /** Read one reply aloud. */
  const say = useCallback((text: string) => speak(text), [speak]);
  /** A short word for a moment on screen, like "Confirmed" when the stamp lands. */
  const announce = useCallback((text: string) => speak(text, { announcement: true }), [speak]);

  return { on, toggle, say, announce };
}
