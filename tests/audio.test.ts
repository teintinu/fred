import { describe, expect, test } from "bun:test";
import { trimWavSilence } from "../src/audio";

function makeWav(segments: Array<{ seconds: number; amplitude: number }>, sampleRate = 16000): Buffer {
  const total = segments.reduce((sum, segment) => sum + Math.round(segment.seconds * sampleRate), 0);
  const data = Buffer.alloc(total * 2);
  let offset = 0;
  for (const segment of segments) {
    const frames = Math.round(segment.seconds * sampleRate);
    for (let index = 0; index < frames; index += 1) {
      const value = Math.round(Math.sin((index / sampleRate) * 440 * Math.PI * 2) * 32767 * segment.amplitude);
      data.writeInt16LE(value, offset);
      offset += 2;
    }
  }
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}

describe("remoção de silêncio", () => {
  test("remove silêncio de borda e encurta pausa longa", () => {
    const input = makeWav([
      { seconds: 1, amplitude: 0 },
      { seconds: 0.8, amplitude: 0.4 },
      { seconds: 1.5, amplitude: 0 },
      { seconds: 0.8, amplitude: 0.4 },
      { seconds: 1, amplitude: 0 },
    ]);
    const output = trimWavSilence(input, { keepSilenceMs: 150, minSilenceMs: 400 });
    expect(output.length).toBeLessThan(input.length);
    expect(output.toString("ascii", 0, 4)).toBe("RIFF");
  });

  test("arquivo que não é WAV é devolvido intacto", () => {
    const input = Buffer.from("nao e wav");
    expect(trimWavSilence(input)).toBe(input);
  });

  test("áudio só com silêncio é devolvido intacto", () => {
    const input = makeWav([{ seconds: 2, amplitude: 0 }]);
    expect(trimWavSilence(input)).toBe(input);
  });
});
