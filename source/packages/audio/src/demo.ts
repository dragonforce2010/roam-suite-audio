/** Original deterministic PCM test recording; no network, recording permission or paid service. */
export function demoWav(seconds = 8): Uint8Array {
  const rate = 16000, samples = Math.floor(seconds * rate);
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 60) throw new Error('Demo duration must be 0–60 seconds');
  const bytes = new Uint8Array(44 + samples * 2), view = new DataView(bytes.buffer);
  const text = (offset: number, value: string) => [...value].forEach((char, i) => view.setUint8(offset + i, char.charCodeAt(0)));
  text(0, 'RIFF'); view.setUint32(4, 36 + samples * 2, true); text(8, 'WAVE'); text(12, 'fmt '); view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true); view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true); view.setUint16(32, 2, true); view.setUint16(34, 16, true); text(36, 'data'); view.setUint32(40, samples * 2, true);
  for (let sample = 0; sample < samples; sample++) { const time = sample / rate, frequency = Math.floor(time) % 2 ? 660 : 440, edge = Math.min(1, (time % 1) * 40, (1 - time % 1) * 40); view.setInt16(44 + sample * 2, Math.round(Math.sin(time * frequency * Math.PI * 2) * 0.12 * edge * 32767), true); }
  return bytes;
}
