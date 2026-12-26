"use client";
import { clipExists, speakText } from "../lib/speech";

import { useCallback, useEffect, useRef, useState } from "react";
import { ROSTER } from "../lib/roster";
import { pickVoiceLine, voiceCaptionText } from "../lib/voiceBank";


export type RadioCaption = { slug: string; name: string; text: string };

export function useRadio(enabled: boolean) {
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const unlocked = useRef(false);
  const queue = useRef<{ slug: string; line: string }[]>([]);
  const playing = useRef(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  const stall = useRef(0);
  const [caption, setCaption] = useState<RadioCaption | null>(null);

  const stop = useCallback(() => {
    queue.current = [];
    playing.current = false;
    if (stall.current) window.clearTimeout(stall.current);
    stall.current = 0;
    if (audio.current) {
      audio.current.pause();
      audio.current.removeAttribute("src");
    }
    setCaption(null);
  }, []);

  useEffect(() => {
    if (!enabled) stop();
  }, [enabled, stop]);

  useEffect(() => {
    const mark = () => {
      unlocked.current = true;
    };
    window.addEventListener("pointerdown", mark);
    window.addEventListener("keydown", mark);
    return () => {
      window.removeEventListener("pointerdown", mark);
      window.removeEventListener("keydown", mark);
      audio.current?.pause();
    };
  }, []);

  const pump = useCallback(() => {
    if (!enabledRef.current || !unlocked.current || playing.current) return;
    const next = queue.current.shift();
    if (!next) {
      setCaption(null);
      return;
    }
    if (!audio.current) {
      const el = new Audio();
      el.preload = "none";
      el.addEventListener("ended", () => {
        if (!playing.current) return;
        playing.current = false;
        if (stall.current) window.clearTimeout(stall.current);
        stall.current = 0;
        pump();
      });
      audio.current = el;
    }
    const line = pickVoiceLine(next.slug, next.line);
    const spot = ROSTER.find((item) => item.slug === next.slug);
    setCaption({
      slug: next.slug,
      name: spot?.name || next.slug,
      text: voiceCaptionText(next.slug, line),
    });
    const el = audio.current;
    const clipUrl = `/voices/${next.slug}/${line}.mp3`;
    void clipExists(clipUrl).then((hasClip) => {
      if (!playing.current) return;
      if (hasClip) {
        el.src = clipUrl;
        void el.play().catch(() => {
          if (!playing.current) return;
          playing.current = false;
          if (stall.current) window.clearTimeout(stall.current);
          stall.current = 0;
          pump();
        });
        return;
      }
      // No pre-rendered clip: speak the caption with the browser's Web Speech voice.
      const spoken = speakText(voiceCaptionText(next.slug, line), next.slug, () => {
        if (!playing.current) return;
        playing.current = false;
        if (stall.current) window.clearTimeout(stall.current);
        stall.current = 0;
        pump();
      });
      if (!spoken) {
        window.setTimeout(() => {
          if (!playing.current) return;
          playing.current = false;
          pump();
        }, 2500);
      }
    });
    return;
    el.volume = 0.82;
    playing.current = true;
    if (stall.current) window.clearTimeout(stall.current);
    stall.current = window.setTimeout(() => {
      if (!playing.current) return;
      playing.current = false;
      pump();
    }, 7500);
    void el.play().catch(() => {
      if (!playing.current) return;
      playing.current = false;
      if (stall.current) window.clearTimeout(stall.current);
      stall.current = 0;
      pump();
    });
  }, []);

  const play = useCallback((slug: string, line: string) => {
    if (!enabledRef.current || !unlocked.current || !slug || !line) return;
    queue.current.push({ slug, line });
    if (queue.current.length > 8) queue.current.splice(0, queue.current.length - 8);
    pump();
  }, [pump]);

  return { play, caption, stop };
}
