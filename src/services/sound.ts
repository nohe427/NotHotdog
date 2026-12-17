type AudioContextCtor = new () => AudioContext;

let cachedEntry: { ctor: AudioContextCtor; ctx: AudioContext } | null = null;

function resolveAudioContextConstructor(): AudioContextCtor | null {
  if (typeof window === 'undefined') {
    return null;
  }
  const win = window as unknown as {
    AudioContext?: AudioContextCtor;
    webkitAudioContext?: AudioContextCtor;
  };
  return win.AudioContext || win.webkitAudioContext || null;
}

function getAudioContext(): AudioContext | null {
  const Ctor = resolveAudioContextConstructor();
  if (!Ctor) {
    return null;
  }

  if (cachedEntry && cachedEntry.ctor === Ctor && cachedEntry.ctx.state !== 'closed') {
    return cachedEntry.ctx;
  }

  const ctx = new Ctor();
  cachedEntry = { ctor: Ctor, ctx };
  return ctx;
}

function scheduleTone(
  ctx: AudioContext,
  startTime: number,
  duration: number,
  frequencyStart: number,
  frequencyEnd: number,
  type: OscillatorType,
  peakGain: number,
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = type;
  osc.frequency.setValueAtTime(frequencyStart, startTime);
  if (frequencyEnd !== frequencyStart) {
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, frequencyEnd), startTime + duration);
  }

  gain.gain.setValueAtTime(0.0001, startTime);
  gain.gain.linearRampToValueAtTime(peakGain, startTime + 0.015);
  gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);

  osc.connect(gain);
  gain.connect(ctx.destination);

  osc.start(startTime);
  osc.stop(startTime + duration + 0.02);
}

export function playVerdictSound(isHotdog: boolean): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) {
      return;
    }

    if (ctx.state === 'suspended' && typeof ctx.resume === 'function') {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;

    if (isHotdog) {
      // Ascending cheerful C-major arpeggio chime
      const notes = [523.25, 659.25, 783.99, 1046.5];
      notes.forEach((freq, idx) => {
        const offset = idx * 0.065;
        const duration = idx === notes.length - 1 ? 0.28 : 0.14;
        scheduleTone(ctx, now + offset, duration, freq, freq, 'triangle', 0.12);
      });
    } else {
      // Playful descending two-tone buzzer
      scheduleTone(ctx, now, 0.16, 240, 210, 'sawtooth', 0.075);
      scheduleTone(ctx, now + 0.16, 0.28, 185, 130, 'sawtooth', 0.085);
    }
  } catch {
    // Gracefully ignore Web Audio errors (e.g. autoplay policy or missing AudioContext).
  }
}
