// Reads a few words aloud with the device's own voice: nothing is sent anywhere, and a device with no voice shows no button.
const voice = (): SpeechSynthesis | null => {
  try {
    return typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window ? window.speechSynthesis : null;
  } catch {
    return null;
  }
};

export const canSpeak = (): boolean => voice() !== null;

/** Says `words`, in place of anything still being said. A little slower than usual: it is for someone who can't read yet. */
export function speak(words: string): void {
  const v = voice();
  if (!v) return;
  v.cancel();
  const u = new SpeechSynthesisUtterance(words);
  u.lang = 'en-US';
  u.rate = 0.9;
  v.speak(u);
}

export const hush = (): void => voice()?.cancel();
