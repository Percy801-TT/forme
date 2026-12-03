"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import type { MeditationDuration } from "@/lib/prompts";
import { WORK_CATEGORIES, type WorkCategory, type WorkScene } from "@/lib/work-scenes";
import styles from "@/app/input/flow.module.css";

const PLACEHOLDER = "Say it the way you'd say it to a friend.";

type Dictation = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: DictationEvent) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};

type DictationEvent = {
  results: ArrayLike<{ isFinal: boolean; 0?: { transcript: string } }>;
};

function createDictation(): Dictation | null {
  if (typeof window === "undefined") return null;
  const host = window as Window & {
    SpeechRecognition?: new () => Dictation;
    webkitSpeechRecognition?: new () => Dictation;
  };
  const Ctor = host.SpeechRecognition ?? host.webkitSpeechRecognition;
  if (!Ctor) return null;
  const recognition = new Ctor();
  recognition.lang = "en-US";
  recognition.continuous = false;
  recognition.interimResults = true;
  return recognition;
}

const LENGTHS: { value: MeditationDuration; label: string }[] = [
  { value: 5, label: "5 min" },
  { value: 10, label: "10 min" },
  { value: 15, label: "15 min" },
  { value: 20, label: "20 min" },
];

const VOICES = ["Ava", "Noah", "Your own voice"] as const;
const BACKGROUNDS = ["Rain", "Room", "Forest", "None"] as const;

type Voice = (typeof VOICES)[number];
type Background = (typeof BACKGROUNDS)[number];
type Sheet = "length" | "voice" | "background";

export type RecentSession = {
  id: string;
  title: string;
  duration: string;
};

type UndoSnapshot = {
  text: string;
  categoryId: string;
  sceneId: string | null;
};

export function SessionHome({
  input,
  duration,
  recent = [],
  onInput,
  onDuration,
  onGenerate,
}: {
  input: string;
  duration: MeditationDuration;
  recent?: RecentSession[];
  onInput: (value: string) => void;
  onDuration: (value: MeditationDuration) => void;
  onGenerate: (settings: {
    categoryId: string | null;
    sceneId: string | null;
    voice: string;
    music: string;
  }) => void;
}) {
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  const caretRef = useRef<number | null>(null);
  const flashTimer = useRef<number | null>(null);
  const [categoryId, setCategoryId] = useState(WORK_CATEGORIES[0].id);
  const [sceneId, setSceneId] = useState<string | null>(null);
  const [edited, setEdited] = useState(false);
  const [voice, setVoice] = useState<Voice>("Ava");
  const [background, setBackground] = useState<Background>("Room");
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [momentId, setMomentId] = useState<string | null>(null);
  const [writingId, setWritingId] = useState<string | null>(null);
  const [flash, setFlash] = useState(false);
  const [undo, setUndo] = useState<UndoSnapshot | null>(null);
  const [dictating, setDictating] = useState(false);
  const [dictateNote, setDictateNote] = useState<string | null>(null);
  const dictationRef = useRef<Dictation | null>(null);
  const dictateBaseRef = useRef("");

  useEffect(() => {
    if (caretRef.current == null) return;
    const el = fieldRef.current;
    const end = caretRef.current;
    caretRef.current = null;
    if (!el) return;
    el.focus();
    el.setSelectionRange(end, end);
  }, [input]);

  useEffect(() => {
    if (writingId) return;
    if (input.trim().length > 0) return;
    setSceneId(null);
    setEdited(false);
  }, [input, writingId]);

  useEffect(() => {
    if (!undo) return;
    const timer = window.setTimeout(() => setUndo(null), 3000);
    return () => window.clearTimeout(timer);
  }, [undo]);

  useEffect(() => {
    return () => {
      if (flashTimer.current) window.clearTimeout(flashTimer.current);
      dictationRef.current?.stop();
    };
  }, []);

  function placeCaret(text: string) {
    caretRef.current = text.length;
    window.requestAnimationFrame(() => {
      const el = fieldRef.current;
      if (!el) return;
      el.focus();
      const end = text.length;
      el.setSelectionRange(end, end);
    });
  }

  function stopDictation() {
    const recognition = dictationRef.current;
    dictationRef.current = null;
    if (!recognition) return;
    recognition.onresult = null;
    recognition.onerror = null;
    recognition.onend = null;
    try {
      recognition.stop();
    } catch {
      // already stopped
    }
    setDictating(false);
  }

  function toggleDictation() {
    if (dictating) {
      stopDictation();
      return;
    }
    const recognition = createDictation();
    if (!recognition) {
      setDictateNote("Voice input isn't available in this browser.");
      return;
    }
    dictateBaseRef.current = input.trim().length > 0 ? `${input.trim()} ` : "";
    recognition.onresult = (event) => {
      let said = "";
      for (let index = 0; index < event.results.length; index += 1) {
        said += event.results[index]?.[0]?.transcript ?? "";
      }
      const next = `${dictateBaseRef.current}${said}`.replace(/[ \t]{2,}/g, " ");
      changeInput(next);
      placeCaret(next);
    };
    recognition.onerror = (event) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        setDictateNote("Allow the microphone to dictate.");
      } else if (event.error !== "aborted" && event.error !== "no-speech") {
        setDictateNote("Couldn't hear that. Try again.");
      }
      setDictating(false);
    };
    recognition.onend = () => {
      dictationRef.current = null;
      setDictating(false);
    };
    dictationRef.current = recognition;
    setDictateNote(null);
    setDictating(true);
    try {
      recognition.start();
    } catch {
      stopDictation();
      setDictateNote("Couldn't start the microphone.");
    }
  }

  function highlightComposer() {
    setFlash(true);
    if (flashTimer.current) window.clearTimeout(flashTimer.current);
    flashTimer.current = window.setTimeout(() => setFlash(false), 700);
  }

  function rememberEdit() {
    if (edited && input.length > 0) {
      setUndo({ text: input, categoryId, sceneId });
    }
  }

  function openMoment(category: WorkCategory) {
    stopDictation();
    setMomentId(category.id);
  }

  function openWriting(category: WorkCategory, scene: WorkScene) {
    stopDictation();
    setCategoryId(category.id);
    setSceneId(scene.id);
    setWritingId(scene.id);
    setMomentId(null);
  }

  function describeMyself() {
    setMomentId(null);
    setWritingId(null);
    window.requestAnimationFrame(() => fieldRef.current?.focus());
  }

  function useStarter(text: string) {
    stopDictation();
    rememberEdit();
    setEdited(false);
    placeCaret(text);
    onInput(text);
    highlightComposer();
  }

  function changeInput(value: string) {
    onInput(value);
    if (value.trim().length === 0) {
      setSceneId(null);
      setEdited(false);
      return;
    }
    setEdited(true);
  }

  function restoreUndo() {
    if (!undo) return;
    const snapshot = undo;
    setUndo(null);
    setCategoryId(snapshot.categoryId);
    setSceneId(snapshot.text.trim().length === 0 ? null : snapshot.sceneId);
    setEdited(snapshot.text.trim().length > 0);
    placeCaret(snapshot.text);
    onInput(snapshot.text);
  }

  const lengthLabel = LENGTHS.find((item) => item.value === duration)?.label ?? "10 min";
  const category = WORK_CATEGORIES.find((item) => item.id === categoryId) ?? WORK_CATEGORIES[0];
  const writingScene = category.scenes.find((scene) => scene.id === writingId) ?? null;
  const moment = WORK_CATEGORIES.find((item) => item.id === momentId) ?? null;

  const composer = (
    <div className={`${styles.homeComposer} ${flash ? styles.homeComposerFlash : ""}`}>
      <textarea
        ref={fieldRef}
        className={styles.homeField}
        value={input}
        placeholder={PLACEHOLDER}
        aria-label="Say something about your situation"
        onChange={(event) => changeInput(event.target.value)}
      />
      {dictateNote ? <p className={styles.homeDictateNote}>{dictateNote}</p> : null}
      <div className={styles.homeComposerBar}>
        <div className={styles.homeSettings}>
          <button
            type="button"
            className={styles.homeChip}
            aria-label="Duration"
            aria-expanded={sheet === "length"}
            onClick={() => setSheet("length")}
          >
            <span>{lengthLabel}</span>
          </button>
          <button
            type="button"
            className={styles.homeChip}
            aria-label="Voice"
            aria-expanded={sheet === "voice"}
            onClick={() => setSheet("voice")}
          >
            <span>{voice}</span>
          </button>
          <button
            type="button"
            className={styles.homeChip}
            aria-label="Background music"
            aria-expanded={sheet === "background"}
            onClick={() => setSheet("background")}
          >
            <span>{background}</span>
          </button>
        </div>
        <div className={styles.homeActions}>
          <button
            type="button"
            className={styles.homeDictate}
            aria-pressed={dictating}
            aria-label={dictating ? "Stop dictation" : "Dictate"}
            onClick={toggleDictation}
          >
            <MicIcon />
          </button>
          <button
            type="button"
            className={styles.homeSend}
            aria-label="Create my meditation"
            disabled={input.trim().length <= 2}
            onClick={() => {
              stopDictation();
              onGenerate({ categoryId, sceneId, voice, music: background });
            }}
          >
            <SendIcon />
          </button>
        </div>
      </div>
    </div>
  );

  const settings = sheet ? (
    <SettingSheet
      sheet={sheet}
      duration={duration}
      voice={voice}
      background={background}
      onDuration={(value) => {
        onDuration(value);
        setSheet(null);
      }}
      onVoice={(value) => {
        setVoice(value);
        setSheet(null);
      }}
      onBackground={(value) => {
        setBackground(value);
        setSheet(null);
      }}
      onClose={() => setSheet(null)}
    />
  ) : null;

  if (writingScene) {
    return (
      <div className={styles.home}>
        <div className={styles.writeScroll}>
          <div className={styles.writeTop}>
            <button type="button" className={styles.writeBack} aria-label="Back" onClick={() => setWritingId(null)}>
              ←
            </button>
            <p className={styles.writeCrumbs}>
              {category.en} › {writingScene.en}
            </p>
          </div>
          <h1 className={styles.writeQuestion}>{writingScene.question}</h1>
          {composer}
          <div className={styles.writeStarters}>
            {writingScene.starters.map((text) => (
              <button key={text} type="button" className={styles.writeStarter} onClick={() => useStarter(text)}>
                {text}
              </button>
            ))}
          </div>
        </div>
        {settings}
      </div>
    );
  }

  return (
    <div className={styles.home}>
      <div className={styles.homeHero} aria-hidden="true">
        <img className={styles.homeHeroImg} src="/home/w6.jpg" alt="" />
      </div>
      <div className={styles.homeTopShade} aria-hidden="true" />
      <header className={styles.homeBrandBar}>
        <p className={styles.homeBrand}>For Me</p>
        <Link className={styles.homeSignIn} href="/login">
          Sign in
        </Link>
      </header>
      {undo ? (
        <button type="button" className={styles.homeUndo} onClick={restoreUndo}>
          Undo
        </button>
      ) : null}
      <div className={styles.homeScroll}>
        <div className={styles.homeAbove}>
          <div className={styles.homePush} />
          <h1 className={styles.homeTitle}>Start where you are.</h1>
          <p className={styles.homeSubtitle}>One sentence in, a few quiet minutes out.</p>
          {composer}
          {recent.length > 0 ? (
            <section className={styles.homeRecent} aria-label="Recent">
              <div className={styles.homeRecentHead}>
                <h2 className={styles.homeKicker}>RECENT</h2>
                <a className={styles.homeSeeAll} href="/library">
                  See all
                </a>
              </div>
              <ul className={styles.homeRecentList}>
                {recent.map((session) => (
                  <li key={session.id} className={styles.homeRecentRow}>
                    <span className={styles.homeRecentTitle}>{session.title}</span>
                    <span className={styles.homeRecentTime}>{session.duration}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
        </div>
        <section className={styles.homeMoments} aria-label="Select from moments">
          <h2 className={styles.homeKicker}>SELECT FROM MOMENTS</h2>
          <div className={styles.homeScenes} aria-label="Moments">
            {WORK_CATEGORIES.map((item) => (
              <button
                key={item.id}
                type="button"
                className={styles.homeScene}
                aria-expanded={moment?.id === item.id}
                onClick={() => openMoment(item)}
              >
                <img className={styles.homeScenePhoto} src={item.scenes[0]?.image ?? ""} alt="" />
                <span className={styles.homeSceneName}>{item.en}</span>
                <span className={styles.homeSceneDesc}>{item.description}</span>
              </button>
            ))}
          </div>
        </section>
      </div>
      {settings}
      {moment ? (
        <div className={styles.momentRoot}>
          <button type="button" className={styles.momentBackdrop} aria-label="Close" onClick={() => setMomentId(null)} />
          <div className={styles.momentSheet} role="dialog" aria-label={moment.en}>
            <div className={styles.momentList}>
              {moment.scenes.map((scene) => (
                <button
                  key={scene.id}
                  type="button"
                  className={styles.momentRow}
                  onClick={() => openWriting(moment, scene)}
                >
                  <span className={styles.momentCopy}>
                    <span className={styles.momentName}>{scene.en}</span>
                    <span className={styles.momentDesc}>{scene.description}</span>
                  </span>
                  <ChevronIcon />
                </button>
              ))}
            </div>
            <button type="button" className={`${styles.momentRow} ${styles.momentOwn}`} onClick={describeMyself}>
              <span className={styles.momentName}>None of these — describe it myself</span>
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function SettingSheet({
  sheet,
  duration,
  voice,
  background,
  onDuration,
  onVoice,
  onBackground,
  onClose,
}: {
  sheet: Sheet;
  duration: MeditationDuration;
  voice: Voice;
  background: Background;
  onDuration: (value: MeditationDuration) => void;
  onVoice: (value: Voice) => void;
  onBackground: (value: Background) => void;
  onClose: () => void;
}) {
  const title = sheet === "length" ? "Duration" : sheet === "voice" ? "Voice" : "Background";

  return (
    <div className={styles.homeSheetRoot}>
      <button type="button" className={styles.homeSheetBackdrop} aria-label="Close" onClick={onClose} />
      <div className={styles.homeSheet} role="dialog" aria-label={title}>
        {sheet === "length"
          ? LENGTHS.map((item) => (
              <button
                key={item.value}
                type="button"
                className={styles.homeOption}
                aria-pressed={duration === item.value}
                onClick={() => onDuration(item.value)}
              >
                <span>{item.label}</span>
                {duration === item.value ? <CheckIcon /> : null}
              </button>
            ))
          : null}
        {sheet === "voice"
          ? VOICES.map((item) => (
              <button
                key={item}
                type="button"
                className={styles.homeOption}
                aria-pressed={voice === item}
                onClick={() => onVoice(item)}
              >
                <span>{item}</span>
                {voice === item ? <CheckIcon /> : null}
              </button>
            ))
          : null}
        {sheet === "background"
          ? BACKGROUNDS.map((item) => (
              <button
                key={item}
                type="button"
                className={styles.homeOption}
                aria-pressed={background === item}
                onClick={() => onBackground(item)}
              >
                <span>{item}</span>
                {background === item ? <CheckIcon /> : null}
              </button>
            ))
          : null}
      </div>
    </div>
  );
}

function MicIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M6 11a6 6 0 0 0 12 0M12 17v3" />
    </svg>
  );
}

function ChevronIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
      <path d="M9 6l6 6-6 6" />
    </svg>
  );
}

function SendIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 12 L20 5 L13 20 L11.2 13.2 Z" fill="currentColor" />
    </svg>
  );
}

function CheckIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
      <path d="M5 12.5 10 17.5 19 7.5" />
    </svg>
  );
}
