// Turns the drawn frames into a video file, with the encoder that is already in the browser.
import {Muxer, ArrayBufferTarget} from 'mp4-muxer';

export async function record(canvas, draw, frames, fps, signal, progress) {
  const {width, height} = canvas;
  const base = {width, height, bitrate: 10e6, framerate: fps};
  let config = null;
  if (typeof VideoEncoder !== 'undefined') for (const codec of ['avc1.640028', 'avc1.4d0028', 'avc1.42e028', 'avc1.42002a']) {
    const c = {...base, codec, avc: {format: 'avc'}};
    if ((await VideoEncoder.isConfigSupported(c).catch(() => null))?.supported) { config = c; break; }
  }
  return config ? encode(canvas, draw, frames, fps, signal, progress, config) : film(canvas, draw, frames, fps, signal, progress);
}

async function encode(canvas, draw, frames, fps, signal, progress, config) {
  const target = new ArrayBufferTarget();
  const muxer = new Muxer({target, video: {codec: 'avc', width: canvas.width, height: canvas.height, frameRate: fps}, fastStart: 'in-memory'});
  let failed = null;
  const encoder = new VideoEncoder({output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: e => { failed = e; }});
  encoder.configure(config);
  for (let i = 0; i < frames; i++) {
    if (signal.aborted) { encoder.close(); return null; }
    if (failed) throw failed;
    draw(i);
    const frame = new VideoFrame(canvas, {timestamp: Math.round(i * 1e6 / fps), duration: Math.round(1e6 / fps)});
    encoder.encode(frame, {keyFrame: i % (fps * 2) === 0});
    frame.close();
    if (i % 5 === 0) { progress(i / frames); await new Promise(r => setTimeout(r)); }
    while (encoder.encodeQueueSize > 6 && !failed) await new Promise(r => setTimeout(r, 4));
  }
  await encoder.flush();
  if (failed) throw failed;
  encoder.close(); muxer.finalize(); progress(1);
  return new Blob([target.buffer], {type: 'video/mp4'});
}

// Browsers without that encoder record the canvas while it plays, which takes as long as the film.
async function film(canvas, draw, frames, fps, signal, progress) {
  const type = ['video/mp4;codecs=avc1.640028', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find(t => MediaRecorder.isTypeSupported(t));
  draw(0);
  const rec = new MediaRecorder(canvas.captureStream(fps), {mimeType: type, videoBitsPerSecond: 10e6}), parts = [];
  rec.ondataavailable = e => parts.push(e.data);
  const done = new Promise((ok, no) => { rec.onstop = ok; rec.onerror = e => no(e.error); });
  rec.start(1000);
  const t0 = performance.now();
  for (let i = 0; i < frames && !signal.aborted;) {
    draw(i); progress(i / frames);
    await new Promise(r => requestAnimationFrame(r));
    i = Math.max(i + 1, Math.floor((performance.now() - t0) / 1000 * fps));
  }
  rec.stop(); await done;
  return signal.aborted ? null : new Blob(parts, {type: type.split(';')[0]});
}
