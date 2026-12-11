const POSES = 4;
const PHOTO_W = 480;   // each person's half is 2:3, so a full frame is 4:3
const PHOTO_H = 720;
const MAX_SONG_BYTES = 2 * 1024 * 1024;
const DEFAULT_CAPTIONS = ['say hi', 'your silliest face', 'miss me?', 'half a heart'];

const $ = (id) => document.getElementById(id);

let stream = null;
let audio = null;      // the chosen song, as an <audio> element
let synth = null;      // the built-in tune, as an AudioContext

/* ---------- screen helpers ---------- */

function show({ headline, blurb = '', actions = [], link = '', setup = false, cue = false }) {
  $('headline').textContent = headline;
  $('blurb').textContent = blurb;
  $('link').textContent = link;
  $('error').textContent = '';
  $('setup').hidden = !setup;
  $('cue').hidden = !cue;
  $('actions').replaceChildren(...actions.map(([label, onClick, style = '']) => {
    const button = document.createElement('button');
    button.textContent = label;
    button.className = style;
    button.onclick = () => onClick(button);
    return button;
  }));
}

function fail(message) {
  $('error').textContent = message;
}

// mine goes on the left, theirs on the right
function drawStrip(left = [], right = []) {
  const slots = Array.from({ length: POSES }, (_, i) => {
    const slot = document.createElement('div');
    slot.className = 'slot';
    for (const src of [left[i], right[i]]) {
      const half = document.createElement('div');
      half.className = 'half';
      if (src) {
        const img = new Image();
        img.src = src;
        img.alt = `Pose ${i + 1}`;
        half.append(img);
      }
      slot.append(half);
    }
    return slot;
  });
  $('strip').replaceChildren(...slots);
}

async function api(path, body) {
  const response = await fetch(path, body && {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Something went wrong.');
  return data;
}

/* ---------- song ---------- */

// An original little loop, used when no audio file is chosen.
function playTune() {
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  synth = new AudioContext();
  const notes = [523, 659, 784, 659, 587, 698, 880, 698, 494, 587, 784, 587, 523, 659, 784, 1047];
  for (let i = 0; i < 64; i++) {
    const at = synth.currentTime + i * 0.32;
    const osc = synth.createOscillator();
    const gain = synth.createGain();
    osc.type = 'triangle';
    osc.frequency.value = notes[i % notes.length];
    gain.gain.setValueAtTime(0.12, at);
    gain.gain.exponentialRampToValueAtTime(0.001, at + 0.3);
    osc.connect(gain).connect(synth.destination);
    osc.start(at);
    osc.stop(at + 0.31);
  }
}

function startMusic(song) {
  stopMusic();
  if (song) {
    audio = new Audio(song);
    audio.play().catch(playTune);
  } else {
    playTune();
  }
}

function stopMusic() {
  audio?.pause();
  audio = null;
  synth?.close();
  synth = null;
}

function readFile(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Could not read that file.'));
    reader.readAsDataURL(file);
  });
}

/* ---------- camera ---------- */

async function openCamera() {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error('The camera only works on https:// or on localhost.');
  }
  try {
    stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    });
  } catch {
    throw new Error('Could not open your camera. Allow camera access, then try again.');
  }
}

function closeCamera() {
  stream?.getTracks().forEach((track) => track.stop());
  stream = null;
}

// Centre-crop to 2:3, mirror, and turn black and white.
function snap(video) {
  const canvas = document.createElement('canvas');
  canvas.width = PHOTO_W;
  canvas.height = PHOTO_H;
  const ctx = canvas.getContext('2d');
  const scale = Math.max(PHOTO_W / video.videoWidth, PHOTO_H / video.videoHeight);
  const w = video.videoWidth * scale;
  const h = video.videoHeight * scale;
  ctx.translate(PHOTO_W, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(video, (PHOTO_W - w) / 2, (PHOTO_H - h) / 2, w, h);

  // Done by hand because canvas filters are missing in some browsers.
  const image = ctx.getImageData(0, 0, PHOTO_W, PHOTO_H);
  const px = image.data;
  for (let i = 0; i < px.length; i += 4) {
    const grey = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
    px[i] = px[i + 1] = px[i + 2] = (grey - 128) * 1.15 + 128;
  }
  ctx.putImageData(image, 0, 0);
  return canvas.toDataURL('image/jpeg', 0.85);
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// side: 0 = left half (you start the strip), 1 = right half (you finish it)
async function shoot(side, { captions, song, theirs = [] }) {
  await openCamera();
  $('app').classList.add('shooting');
  startMusic(song);
  show({ headline: side ? 'your half\nis waiting' : '4 poses\n1 song\n2 cities', cue: true });
  drawStrip(theirs);

  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.srcObject = stream;
  const count = document.createElement('div');
  count.className = 'count';
  const taken = [];

  try {
    for (let i = 0; i < POSES; i++) {
      const slot = $('strip').children[i];
      slot.children[side].append(video);
      slot.append(count);
      await video.play();
      $('caption').textContent = captions[i];
      [...$('bars').children].forEach((bar, n) => bar.classList.toggle('on', n <= i));
      for (let n = 3; n > 0; n--) {
        count.textContent = n;
        await wait(1000);
      }
      count.remove();
      const photo = snap(video);
      taken.push(photo);
      const img = new Image();
      img.src = photo;
      img.alt = `Pose ${i + 1}`;
      slot.children[side].replaceChildren(img);
      slot.classList.add('flash');
      await wait(700);
    }
  } finally {
    closeCamera();
    stopMusic();
    $('app').classList.remove('shooting');
  }
  return taken;
}

/* ---------- saving the finished strip ---------- */

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = src;
  });
}

async function download(left, right) {
  const pad = 48;
  const gap = 32;
  const footer = 110;
  const canvas = document.createElement('canvas');
  canvas.width = PHOTO_W * 2 + pad * 2;
  canvas.height = pad + POSES * PHOTO_H + (POSES - 1) * gap + footer;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (let i = 0; i < POSES; i++) {
    const y = pad + i * (PHOTO_H + gap);
    const [a, b] = await Promise.all([loadImage(left[i]), loadImage(right[i])]);
    ctx.drawImage(a, pad, y, PHOTO_W, PHOTO_H);
    ctx.drawImage(b, pad + PHOTO_W, y, PHOTO_W, PHOTO_H);
  }
  ctx.fillStyle = '#111';
  ctx.font = '800 40px Archivo, sans-serif';
  ctx.textAlign = 'center';
  const date = new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
  ctx.fillText(`★ other half · ${date}`, canvas.width / 2, canvas.height - 42);

  canvas.toBlob((blob) => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'other-half.png';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }, 'image/png');
}

/* ---------- screens ---------- */

function home() {
  history.replaceState(null, '', location.pathname);
  drawStrip();
  show({
    headline: '4 poses\n1 song\n2 cities',
    blurb: 'Take your half of four photos, send the link, and your person fills in the other half.',
    setup: true,
    actions: [['Start the booth', start]],
  });
}

async function start(button) {
  button.disabled = true;
  const captions = DEFAULT_CAPTIONS.map((fallback, i) => $(`c${i}`).value.trim() || fallback);
  const file = $('song').files[0];
  try {
    if (file && file.size > MAX_SONG_BYTES) throw new Error('That song is over 2 MB. Pick a shorter one.');
    const song = file ? await readFile(file) : null;
    const photos = await shoot(0, { captions, song });
    await upload({ photos, captions, song });
  } catch (error) {
    button.disabled = false;
    fail(error.message);
  }
}

async function upload(strip) {
  drawStrip(strip.photos);
  try {
    const { id } = await api('/api/strips', strip);
    localStorage.setItem(`mine:${id}`, '1');
    history.replaceState(null, '', `?b=${id}`);
    ready(id);
  } catch (error) {
    // Keep the photos so a dropped connection does not mean posing again.
    show({
      headline: 'not sent\nyet',
      actions: [['Try again', () => upload(strip)], ['Retake', home, 'plain']],
    });
    fail(error.message);
  }
}

function ready(id) {
  const url = `${location.origin}${location.pathname}?b=${id}`;
  show({
    headline: 'your half\nis ready',
    blurb: "Send this link to your person. They'll see the pose you left them and finish each photo from their room.",
    link: url,
    actions: [
      ['Send the link', (button) => send(url, button)],
      ['See if they finished', () => open(id), 'ghost'],
      ['Retake', home, 'plain'],
    ],
  });
}

async function send(url, button) {
  try {
    if (navigator.share) {
      await navigator.share({ title: 'other half', text: 'Finish our photo strip', url });
    } else {
      await navigator.clipboard.writeText(url);
      button.textContent = 'Link copied';
    }
  } catch (error) {
    if (error.name !== 'AbortError') fail('Could not share. Copy the link below instead.');
  }
}

async function open(id) {
  let strip;
  try {
    strip = await api(`/api/strips/${encodeURIComponent(id)}`);
  } catch (error) {
    drawStrip();
    show({ headline: 'nothing\nhere', actions: [['Start a new strip', home]] });
    return fail(error.message);
  }
  if (strip.friend) return finished(strip.photos, strip.friend);
  drawStrip(strip.photos);
  if (localStorage.getItem(`mine:${id}`)) {
    ready(id);
    $('blurb').textContent = "They haven't finished it yet. Send the link, then check back.";
  } else {
    waiting(id, strip);
  }
}

function waiting(id, strip) {
  show({
    headline: 'your half\nis waiting',
    blurb: 'Someone left you four poses. Fill in the other half of each photo.',
    actions: [['Start my half', async (button) => {
      button.disabled = true;
      try {
        const photos = await shoot(1, { captions: strip.captions, song: strip.song, theirs: strip.photos });
        await finish(id, strip, photos);
      } catch (error) {
        button.disabled = false;
        fail(error.message);
      }
    }]],
  });
}

async function finish(id, strip, photos) {
  try {
    await api(`/api/strips/${id}/friend`, { photos });
    finished(strip.photos, photos);
  } catch (error) {
    drawStrip(strip.photos, photos);
    show({
      headline: 'not sent\nyet',
      actions: [
        ['Try again', () => finish(id, strip, photos)],
        ['Save this strip', () => download(strip.photos, photos), 'ghost'],
      ],
    });
    fail(error.message);
  }
}

function finished(left, right) {
  drawStrip(left, right);
  show({
    headline: 'two halves,\none strip',
    actions: [
      ['Save this strip', () => download(left, right)],
      ['New strip', home, 'ghost'],
    ],
  });
}

const id = new URLSearchParams(location.search).get('b');
if (id) open(id); else home();
