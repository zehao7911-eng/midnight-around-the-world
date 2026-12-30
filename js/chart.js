// Song timing, city data and the rhythm chart for "Midnight Around the World".
// The planet turns one time-zone slot (30deg) every SEG_BEATS beats; each city
// owns one 2-bar segment and crosses the golden Midnight Beam in the middle of it.

export const BPM = 116;
export const BEAT = 60 / BPM;
export const INTRO_BEATS = 8;
export const SEG_BEATS = 8;
export const CROSS_OFFSET = 3.5; // beat inside a segment when the city crosses the beam
export const TRAVEL = 1.25; // seconds a rocket flies before it must be hit
export const SLOT_DEG = 30; // 12 slots around the planet, slots 10/11 are the open Pacific
export const FINALE_BEATS = 16;

export const WIN_PERFECT = 0.075;
export const WIN_GREAT = 0.135;
export const WIN_GOOD = 0.2;

// Chord progression (IV - V - iii - vi in C major), one chord per bar.
// Each chord: root midi + chord tones (semitones above the root).
export const PROG = [
  { root: 53, tones: [0, 4, 7] }, // F
  { root: 55, tones: [0, 4, 7] }, // G
  { root: 52, tones: [0, 3, 7] }, // Em
  { root: 57, tones: [0, 3, 7] }, // Am
];

export function chordAtBeat(beat) {
  const bar = Math.floor(beat / 4);
  return PROG[((bar % 4) + 4) % 4];
}

// type: T = tap, H = hold (len in beats), F = flick up
export const CITIES = [
  {
    id: 'auckland', name: 'AUCKLAND', greet: 'Happy New Year, Aotearoa!', lat: 40,
    colors: [0x63f5de, 0xffffff, 0x7ab8ff], ground: 0x6cc56f, burst: 'peony',
    pattern: [[0, 'T'], [2, 'T'], [4, 'T'], [6, 'T']],
  },
  {
    id: 'sydney', name: 'SYDNEY', greet: 'Happy New Year, mate!', lat: 37,
    colors: [0xff6fae, 0xffd166, 0xffffff], ground: 0x7cc96a, burst: 'chrys',
    pattern: [[0, 'T'], [2, 'T'], [3, 'T'], [4, 'T'], [6, 'T']],
  },
  {
    id: 'tokyo', name: 'TOKYO', greet: 'Akemashite Omedeto!', lat: 42,
    colors: [0xff4d5e, 0xffffff, 0xffb3c7], ground: 0x78c26c, burst: 'ring',
    pattern: [[0, 'T'], [1, 'T'], [2, 'T'], [4, 'H', 2], [7, 'T']],
  },
  {
    id: 'dubai', name: 'DUBAI', greet: 'Sana Saeeda!', lat: 36,
    colors: [0xffd45e, 0xff9a3c, 0xfff4d0], ground: 0xe9c98d, burst: 'palm',
    pattern: [[0, 'T'], [1.5, 'T'], [2, 'T'], [4, 'T'], [5.5, 'T'], [6, 'T']],
  },
  {
    id: 'paris', name: 'PARIS', greet: 'Bonne Année!', lat: 41,
    colors: [0x8fb8ff, 0xffffff, 0xff6b7d], ground: 0x84c873, burst: 'chrys',
    pattern: [[0, 'T'], [1, 'T'], [2, 'T'], [3, 'T'], [4, 'F'], [6, 'T'], [7, 'T']],
  },
  {
    id: 'london', name: 'LONDON', greet: 'Happy New Year, London!', lat: 43,
    colors: [0xff5470, 0x6ec8ff, 0xffffff], ground: 0x70be6a, burst: 'ring',
    pattern: [[0, 'H', 1.5], [2, 'T'], [3, 'T'], [4, 'T'], [4.5, 'T'], [6, 'F']],
  },
  {
    id: 'rio', name: 'RIO', greet: 'Feliz Ano Novo!', lat: 36,
    colors: [0x5cf28a, 0xffe14d, 0xffffff], ground: 0xf0d79c, burst: 'palm',
    pattern: [[0, 'T'], [0.5, 'T'], [1, 'T'], [2, 'T'], [3, 'T'], [3.5, 'T'], [4, 'T'], [6, 'F']],
  },
  {
    id: 'newyork', name: 'NEW YORK', greet: 'Happy New Year, NYC!', lat: 40,
    colors: [0xffd84d, 0x8a7dff, 0xffffff], ground: 0x9aa7b4, burst: 'willow',
    pattern: [[0, 'H', 3], [4, 'T'], [5, 'T'], [6, 'T'], [6.5, 'T'], [7, 'T']],
  },
  {
    id: 'sanfrancisco', name: 'SAN FRANCISCO', greet: 'Happy New Year, Bay Area!', lat: 39,
    colors: [0xff7a3d, 0xffd0a0, 0x7fe0ff], ground: 0x86c46e, burst: 'chrys',
    pattern: [[0, 'T'], [1, 'T'], [1.5, 'T'], [2, 'T'], [3, 'F'], [4, 'T'], [5, 'T'], [5.5, 'T'], [6, 'H', 1.5]],
  },
  {
    id: 'honolulu', name: 'HONOLULU', greet: "Hau'oli Makahiki Hou!", lat: 37,
    colors: [0xff8fd1, 0x6ff0ff, 0xffe066], ground: 0x6fcf74, burst: 'heart',
    pattern: [[0, 'T'], [1, 'T'], [2, 'T'], [3, 'T'], [4, 'T'], [4.5, 'T'], [5, 'T'], [5.5, 'T'], [6, 'F']],
  },
];

export function citySegmentStart(i) {
  return INTRO_BEATS + i * SEG_BEATS;
}

export function cityCrossBeat(i) {
  return citySegmentStart(i) + CROSS_OFFSET;
}

export const SONG_END_BEAT = INTRO_BEATS + CITIES.length * SEG_BEATS;
export const TOTAL_BEATS = SONG_END_BEAT + FINALE_BEATS;

// Planet spin: city i (slot i, longitude i*30deg) crosses the beam at cityCrossBeat(i).
export const SPIN_PER_BEAT = (SLOT_DEG / SEG_BEATS) * (Math.PI / 180);
export function planetAngleAtBeat(beat) {
  return (beat - cityCrossBeat(0)) * SPIN_PER_BEAT;
}

// Build the playable note list with melody pitches drawn from the chord tones,
// so the player literally performs the melody by hitting notes on time.
export function buildChart() {
  const notes = [];
  CITIES.forEach((city, ci) => {
    const seg = citySegmentStart(ci);
    let walk = ci % 3; // melodic walk index through chord tones
    city.pattern.forEach((p, k) => {
      const [off, type, len = 0] = p;
      const beat = seg + off;
      const chord = chordAtBeat(beat);
      const ladder = [];
      for (let oct = 0; oct < 3; oct++) {
        for (const t of chord.tones) ladder.push(chord.root + 12 + t + oct * 12 - 12);
      }
      // gentle rising contour per phrase, resolving to a high chord tone at the end
      const last = k === city.pattern.length - 1;
      const idx = last ? Math.min(ladder.length - 1, 6) : Math.min(ladder.length - 1, 2 + (walk % 5));
      walk += (k % 3 === 2) ? -1 : 1;
      notes.push({
        id: notes.length,
        city: ci,
        type,
        beat,
        time: beat * BEAT,
        endTime: type === 'H' ? (beat + len) * BEAT : beat * BEAT,
        len,
        pitch: ladder[idx] + 12,
        state: 'pending', // pending | holding | flicking | hit | missed
        judge: null,
        launched: false,
        rocket: null,
      });
    });
  });
  return notes;
}
