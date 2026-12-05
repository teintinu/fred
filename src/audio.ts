const HEADER = 44;

export interface TrimOptions {
  threshold?: number;
  minSilenceMs?: number;
  keepSilenceMs?: number;
  padMs?: number;
  maxSeconds?: number;
}

function readWav(buffer: Buffer): {
  sampleRate: number;
  channels: number;
  bits: number;
  samples: Float32Array;
} | null {
  if (buffer.length < 44) return null;
  if (buffer.toString("ascii", 0, 4) !== "RIFF" || buffer.toString("ascii", 8, 12) !== "WAVE") {
    return null;
  }
  let offset = 12;
  let channels = 0;
  let sampleRate = 0;
  let bits = 0;
  let dataOffset = -1;
  let dataSize = 0;
  while (offset + 8 <= buffer.length) {
    const id = buffer.toString("ascii", offset, offset + 4);
    const size = buffer.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (id === "fmt ") {
      const format = buffer.readUInt16LE(body);
      if (format !== 1) return null;
      channels = buffer.readUInt16LE(body + 2);
      sampleRate = buffer.readUInt32LE(body + 4);
      bits = buffer.readUInt16LE(body + 14);
    } else if (id === "data") {
      dataOffset = body;
      dataSize = Math.min(size, buffer.length - body);
      break;
    }
    offset = body + size + (size % 2);
  }
  if (!channels || !sampleRate || bits !== 16 || dataOffset < 0) return null;
  const frameCount = Math.floor(dataSize / 2 / channels);
  const samples = new Float32Array(frameCount);
  for (let frame = 0; frame < frameCount; frame += 1) {
    let sum = 0;
    for (let channel = 0; channel < channels; channel += 1) {
      sum += buffer.readInt16LE(dataOffset + (frame * channels + channel) * 2) / 32768;
    }
    samples[frame] = sum / channels;
  }
  return { sampleRate, channels, bits, samples };
}

function writeWav(samples: Int16Array, sampleRate: number): Buffer {
  const dataSize = samples.length * 2;
  const output = Buffer.alloc(HEADER + dataSize);
  output.write("RIFF", 0);
  output.writeUInt32LE(36 + dataSize, 4);
  output.write("WAVE", 8);
  output.write("fmt ", 12);
  output.writeUInt32LE(16, 16);
  output.writeUInt16LE(1, 20);
  output.writeUInt16LE(1, 22);
  output.writeUInt32LE(sampleRate, 24);
  output.writeUInt32LE(sampleRate * 2, 28);
  output.writeUInt16LE(2, 32);
  output.writeUInt16LE(16, 34);
  output.write("data", 36);
  output.writeUInt32LE(dataSize, 40);
  for (let index = 0; index < samples.length; index += 1) {
    output.writeInt16LE(samples[index]!, HEADER + index * 2);
  }
  return output;
}

export function trimWavSilence(buffer: Buffer, options: TrimOptions = {}): Buffer {
  const wav = readWav(buffer);
  if (!wav) return buffer;
  const { sampleRate, samples } = wav;
  const maxSeconds = options.maxSeconds ?? 300;
  if (samples.length > sampleRate * maxSeconds) return buffer;

  const frameSize = Math.max(1, Math.round(sampleRate * 0.02));
  const frameCount = Math.ceil(samples.length / frameSize);
  const energy = new Float32Array(frameCount);
  let peak = 0;
  for (let frame = 0; frame < frameCount; frame += 1) {
    const start = frame * frameSize;
    const end = Math.min(samples.length, start + frameSize);
    let sum = 0;
    for (let index = start; index < end; index += 1) sum += samples[index]! * samples[index]!;
    const rms = Math.sqrt(sum / Math.max(1, end - start));
    energy[frame] = rms;
    if (rms > peak) peak = rms;
  }
  if (peak < 0.003) return buffer;

  const threshold = options.threshold ?? Math.max(0.004, peak * 0.035);
  const padFrames = Math.round(((options.padMs ?? 120) / 1000) * (sampleRate / frameSize));
  const minSilenceFrames = Math.round(((options.minSilenceMs ?? 500) / 1000) * (sampleRate / frameSize));
  const keepSilenceFrames = Math.round(((options.keepSilenceMs ?? 180) / 1000) * (sampleRate / frameSize));

  let firstSpeech = -1;
  let lastSpeech = -1;
  for (let frame = 0; frame < frameCount; frame += 1) {
    if (energy[frame]! > threshold) {
      if (firstSpeech < 0) firstSpeech = frame;
      lastSpeech = frame;
    }
  }
  if (firstSpeech < 0) return buffer;

  const startFrame = Math.max(0, firstSpeech - padFrames);
  const endFrame = Math.min(frameCount, lastSpeech + padFrames + 1);
  const kept: number[] = [];
  let silentRun = 0;
  for (let frame = startFrame; frame < endFrame; frame += 1) {
    const voiced = energy[frame]! > threshold;
    if (voiced) {
      silentRun = 0;
    } else {
      silentRun += 1;
      if (silentRun > minSilenceFrames && silentRun > keepSilenceFrames) continue;
    }
    const from = frame * frameSize;
    const to = Math.min(samples.length, from + frameSize);
    for (let index = from; index < to; index += 1) kept.push(samples[index]!);
  }
  if (kept.length < sampleRate * 0.1) return buffer;
  const pcm = new Int16Array(kept.length);
  for (let index = 0; index < kept.length; index += 1) {
    const value = Math.max(-1, Math.min(1, kept[index]!));
    pcm[index] = value < 0 ? Math.round(value * 32768) : Math.round(value * 32767);
  }
  return writeWav(pcm, sampleRate);
}
