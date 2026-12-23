import { Language } from './types';

/**
 * Spoken lines with the voices the device itself carries. Never uses a voice that needs the network, and never
 * carries anything the subtitles do not: without a voice the scene plays the same.
 */
export class Voice {
  private muted = false;
  private token = 0;
  public enabled = true;

  constructor() {
    try { this.enabled = window.localStorage.getItem('binomio_k9_voice') !== '0'; } catch { /* storage blocked */ }
    try { window.speechSynthesis?.getVoices(); } catch { /* not offered here */ }
  }

  private pick(lang: Language, who: 'cmd' | 'you'): SpeechSynthesisVoice | null {
    let all: SpeechSynthesisVoice[] = [];
    try { all = window.speechSynthesis?.getVoices() ?? []; } catch { return null; }
    const own = all.filter((v) => v.localService && v.lang.toLowerCase().replace('_', '-').startsWith(lang));
    if (!own.length) return null;
    const near = (v: SpeechSynthesisVoice) => (lang === 'es' ? ['es-gt', 'es-mx', 'es-us', 'es-419'] : ['en-us', 'en-gb']).indexOf(v.lang.toLowerCase().replace('_', '-'));
    own.sort((a, b) => (near(a) < 0 ? 9 : near(a)) - (near(b) < 0 ? 9 : near(b)));
    return who === 'you' && own.length > 1 ? own[1] : own[0];
  }

  public available(lang: Language): boolean { return this.pick(lang, 'cmd') !== null; }

  public setMuted(m: boolean): void { this.muted = m; if (m) this.stop(); }

  public setEnabled(on: boolean): void {
    this.enabled = on;
    try { window.localStorage.setItem('binomio_k9_voice', on ? '1' : '0'); } catch { /* storage blocked */ }
    if (!on) this.stop();
  }

  /** Returns false when nothing will be heard; done runs when the line ends. */
  public say(text: string, lang: Language, who: 'cmd' | 'you', done: () => void): boolean {
    this.stop();
    if (this.muted || !this.enabled) return false;
    const v = this.pick(lang, who);
    if (!v) return false;
    try {
      const id = ++this.token, u = new SpeechSynthesisUtterance(text.replace(/\bA-(\d)/g, 'A $1').replace(/ · /g, ', ').replace(/ m\/s/g, lang === 'es' ? ' metros por segundo' : ' metres per second'));
      u.voice = v;
      u.lang = v.lang;
      u.rate = 1.04;
      u.pitch = who === 'cmd' ? 0.92 : 1.06;
      u.onend = u.onerror = () => { if (id === this.token) done(); };
      window.speechSynthesis.speak(u);
      return true;
    } catch { return false; }
  }

  public stop(): void {
    this.token++;
    try { window.speechSynthesis?.cancel(); } catch { /* not offered here */ }
  }
}
