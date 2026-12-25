// Chitti's body language. This file is shared by the server (which tells the AI
// which motions exist), the on-screen robot, and later the servo controller.
//
// Every joint is one servo on the future robot. Angles are in degrees, and all
// zeros means standing straight with the arms down.
//   pitch  +forward / +up       roll  +away from the body
//   elbow, knee  +bend          head  +turns to Chitti's left

export const JOINTS = {
  head:           [-70, 70],
  leftShoulderPitch:  [-60, 170], rightShoulderPitch: [-60, 170],
  leftShoulderRoll:   [-10, 160], rightShoulderRoll:  [-10, 160],
  leftElbow:          [0, 120],   rightElbow:         [0, 120],
  leftHipRoll:        [-25, 25],  rightHipRoll:       [-25, 25],
  leftHipPitch:       [-30, 70],  rightHipPitch:      [-30, 70],
  leftKnee:           [0, 100],   rightKnee:          [0, 100],
  leftAnklePitch:     [-35, 45],  rightAnklePitch:    [-35, 45],
  leftAnkleRoll:      [-25, 25],  rightAnkleRoll:     [-25, 25],
};

// Slower than an MG996R servo's no-load speed, to leave room for real loads.
export const MAX_SPEED = 240; // degrees per second

const both = (joint, angle) => ({ [`left${joint}`]: angle, [`right${joint}`]: angle });
const squat = (deg) => ({ ...both('HipPitch', deg), ...both('Knee', deg * 2), ...both('AnklePitch', deg) });
// Shift the weight over one foot: positive leans to Chitti's left.
const sway = (deg) => ({
  leftHipRoll: -deg, rightHipRoll: deg, leftAnkleRoll: deg, rightAnkleRoll: -deg,
});
const lift = (side) => ({
  [`${side}HipPitch`]: 35, [`${side}Knee`]: 60, [`${side}AnklePitch`]: 25,
});

const waveUp = { rightShoulderRoll: 135, rightElbow: 15, head: -8 };
const danceA = { ...squat(15), ...sway(8), leftShoulderRoll: 95, leftElbow: 80, rightShoulderPitch: 50, rightElbow: 80, head: 20 };
const danceB = { ...squat(15), ...sway(-8), rightShoulderRoll: 95, rightElbow: 80, leftShoulderPitch: 50, leftElbow: 80, head: -20 };

// Keyframes are [seconds, pose]. A joint missing from a pose returns to 0.
export const MOTIONS = {
  none: { about: 'stand still and just talk', frames: [[0, {}]] },
  wave: {
    about: 'wave hello or goodbye',
    frames: [[0, {}], [0.9, waveUp], [1.2, { ...waveUp, rightShoulderRoll: 105 }], [1.5, waveUp],
      [1.8, { ...waveUp, rightShoulderRoll: 105 }], [2.1, waveUp], [3, {}]],
  },
  bow: {
    about: 'bow politely, for respect or thanks',
    frames: [[0, {}], [0.9, both('HipPitch', 35)], [1.6, both('HipPitch', 35)], [2.5, {}]],
  },
  shake_head: {
    about: 'turn the head side to side for no',
    frames: [[0, {}], [0.3, { head: 28 }], [0.75, { head: -28 }], [1.2, { head: 28 }], [1.6, {}]],
  },
  look_around: {
    about: 'look around curiously',
    frames: [[0, {}], [0.8, { head: 55 }], [1.3, { head: 55 }], [2.3, { head: -55 }], [2.8, { head: -55 }], [3.6, {}]],
  },
  think: {
    about: 'raise a hand to the chin while pondering',
    frames: [[0, {}], [0.9, { rightShoulderPitch: 45, rightElbow: 115, head: 18 }],
      [2.4, { rightShoulderPitch: 45, rightElbow: 115, head: 24 }], [3.3, {}]],
  },
  shrug: {
    about: 'open both arms to show not knowing',
    frames: [[0, {}], [0.6, { ...both('ShoulderRoll', 35), ...both('Elbow', 85) }],
      [1.3, { ...both('ShoulderRoll', 35), ...both('Elbow', 85) }], [2, {}]],
  },
  explain: {
    about: 'gesture with both hands while explaining something',
    frames: [[0, {}], [0.6, { ...both('ShoulderPitch', 30), ...both('Elbow', 60), head: 10 }],
      [1.2, { ...both('ShoulderPitch', 45), ...both('Elbow', 40), head: -10 }],
      [1.8, { ...both('ShoulderPitch', 30), ...both('Elbow', 65) }], [2.5, {}]],
  },
  celebrate: {
    about: 'throw both arms up in joy',
    frames: [[0, {}], [0.4, squat(18)], [1.5, both('ShoulderRoll', 145)],
      [1.8, { ...both('ShoulderRoll', 120), ...squat(12) }], [2.1, both('ShoulderRoll', 145)], [3.2, {}]],
  },
  dance: {
    about: 'dance',
    frames: [[0, {}], [0.7, danceA], [1.4, danceB], [2.1, danceA], [2.8, danceB],
      [3.8, { ...both('ShoulderRoll', 130), ...squat(8) }], [4.8, {}]],
  },
  march: {
    about: 'march on the spot, when asked to walk',
    frames: [[0, {}], [0.4, sway(9)],
      [0.9, { ...sway(9), ...lift('right'), leftShoulderPitch: 0, rightShoulderPitch: -25, leftElbow: 30 }],
      [1.4, sway(9)], [1.9, sway(-9)],
      [2.4, { ...sway(-9), ...lift('left'), leftShoulderPitch: -25, rightElbow: 30 }],
      [2.9, sway(-9)], [3.4, sway(9)],
      [3.9, { ...sway(9), ...lift('right'), rightShoulderPitch: -25, leftElbow: 30 }],
      [4.4, sway(9)], [4.8, {}]],
  },
};

export const EMOTIONS = ['neutral', 'happy', 'sad', 'surprised', 'curious', 'proud', 'loving', 'worried', 'playful'];

export const duration = (name) => MOTIONS[name].frames.at(-1)[0];

/** Every joint's angle, `t` seconds into a motion. */
export function samplePose(name, t) {
  const { frames } = MOTIONS[name];
  let i = 0;
  while (i < frames.length - 1 && frames[i + 1][0] <= t) i++;
  const [t0, from] = frames[i];
  const [t1, to] = frames[i + 1] ?? frames[i];
  const x = t1 > t0 ? Math.max(0, (t - t0) / (t1 - t0)) : 0;
  const eased = (1 - Math.cos(Math.PI * x)) / 2;
  const pose = {};
  for (const joint of Object.keys(JOINTS)) {
    const a = from[joint] ?? 0;
    pose[joint] = a + ((to[joint] ?? 0) - a) * eased;
  }
  return pose;
}

/** Move `current` towards `target` in place, no faster than a servo could. */
export function stepTowards(current, target, dt) {
  const max = MAX_SPEED * dt;
  for (const [joint, [low, high]] of Object.entries(JOINTS)) {
    const goal = Math.min(high, Math.max(low, target[joint] ?? 0));
    const delta = goal - current[joint];
    current[joint] += Math.max(-max, Math.min(max, delta));
  }
  return current;
}
