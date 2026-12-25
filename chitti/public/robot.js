import * as THREE from 'three';
import { JOINTS, duration, samplePose, stepTowards } from './motions.js';

// Lengths are in decimetres: the robot stands about 40 cm tall.
const HIP_X = 0.42, SHOULDER_X = 0.88, THIGH = 0.85, SHIN = 0.85, SOLE = 0.22;
const HIP_HEIGHT = THIGH + SHIN + SOLE;
const rad = THREE.MathUtils.degToRad;

const shell = new THREE.MeshStandardMaterial({ color: 0xf4f1ea, roughness: 0.4 });
const dark = new THREE.MeshStandardMaterial({ color: 0x26373d, roughness: 0.55 });
const accent = new THREE.MeshStandardMaterial({ color: 0xb3261e, roughness: 0.45 });

function roundedBox(w, h, d, r, material) {
  const shape = new THREE.Shape();
  const x = w / 2 - r, y = h / 2 - r;
  shape.absarc(x, y, r, 0, Math.PI / 2);
  shape.absarc(-x, y, r, Math.PI / 2, Math.PI);
  shape.absarc(-x, -y, r, Math.PI, Math.PI * 1.5);
  shape.absarc(x, -y, r, Math.PI * 1.5, Math.PI * 2);
  const bevel = Math.min(0.06, d / 4);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: d - bevel * 2, bevelSize: bevel, bevelOffset: -bevel, bevelThickness: bevel, bevelSegments: 4, curveSegments: 10,
  });
  geometry.center();
  return part(geometry, material);
}

function part(geometry, material) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

function at(object, x, y, z) {
  object.position.set(x, y, z);
  return object;
}

function servo(radius, length, axis) {
  const mesh = part(new THREE.CylinderGeometry(radius, radius, length, 28), dark);
  mesh.rotation[axis === 'x' ? 'z' : 'x'] = Math.PI / 2;
  return mesh;
}

/** The face: a canvas drawn onto the head's screen. */
function createFace() {
  const canvas = Object.assign(document.createElement('canvas'), { width: 512, height: 320 });
  const c = canvas.getContext('2d');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  // eye width/height, upper-lid tilt, mouth curve
  const looks = {
    neutral: [62, 84, 0, 10], happy: [70, 78, 0, 34], sad: [60, 66, -22, -24],
    surprised: [78, 108, 0, 0], curious: [66, 90, 0, 8], proud: [72, 58, 14, 26],
    loving: [74, 80, 0, 32], worried: [62, 88, -16, -12], playful: [70, 80, 0, 36],
  };
  const now = [...looks.neutral];

  return {
    texture,
    draw(emotion, blink, mouthOpen, dt) {
      const goal = looks[emotion] ?? looks.neutral;
      const k = 1 - Math.exp(-dt * 10);
      goal.forEach((value, i) => { now[i] += (value - now[i]) * k; });
      const [w, h, tilt, curve] = now;
      c.fillStyle = '#101c20';
      c.fillRect(0, 0, 512, 320);
      for (const side of [-1, 1]) {
        const x = 256 + side * 104;
        const tall = emotion === 'curious' && side > 0 ? 1.18 : 1;
        c.fillStyle = '#ffc46b';
        c.beginPath();
        c.ellipse(x, 126, w / 2, Math.max(4, (h / 2) * tall * (1 - blink) * (emotion === 'playful' && side > 0 ? 0.12 : 1)), 0, 0, Math.PI * 2);
        c.fill();
        if (Math.abs(tilt) > 1) { // eyelid: the inner end drops when proud, the outer when sad
          c.fillStyle = '#101c20';
          c.beginPath();
          c.moveTo(x - 60, 60);
          c.lineTo(x + 60, 60);
          c.lineTo(x + 60, 126 - h / 2 + 10 - side * tilt);
          c.lineTo(x - 60, 126 - h / 2 + 10 + side * tilt);
          c.fill();
        }
      }
      if (emotion === 'loving') { // warm cheeks
        c.fillStyle = '#d9604c';
        for (const side of [-1, 1]) {
          c.beginPath();
          c.ellipse(256 + side * 160, 206, 32, 17, 0, 0, Math.PI * 2);
          c.fill();
        }
      }
      c.strokeStyle = c.fillStyle = '#ffc46b';
      c.lineWidth = 11;
      c.lineCap = c.lineJoin = 'round';
      const open = Math.max(mouthOpen * 34, emotion === 'surprised' ? 22 : 0);
      c.beginPath();
      c.moveTo(206, 234);
      c.quadraticCurveTo(256, 234 + curve + open, 306, 234);
      if (open > 3) {
        c.quadraticCurveTo(256, 234 + curve * 0.4 - open, 206, 234);
        c.fill();
      }
      c.stroke();
      texture.needsUpdate = true;
    },
  };
}

function createBody(face) {
  const hinges = {};
  const feet = {};
  const root = new THREE.Group();
  const group = (parent, x, y, z) => {
    const g = at(new THREE.Group(), x, y, z);
    parent.add(g);
    return g;
  };

  root.add(at(roundedBox(1.05, 0.34, 0.6, 0.12, dark), 0, 0.12, 0));
  root.add(at(roundedBox(1.35, 1.3, 0.8, 0.26, shell), 0, 0.98, 0));
  root.add(at(roundedBox(0.62, 0.36, 0.1, 0.1, dark), 0, 1.18, 0.4));
  root.add(at(roundedBox(0.3, 0.1, 0.1, 0.045, accent), 0, 1.18, 0.44));

  hinges.head = group(root, 0, 1.64, 0);
  hinges.head.add(at(part(new THREE.CylinderGeometry(0.17, 0.2, 0.24, 28), dark), 0, 0.08, 0));
  hinges.head.add(at(roundedBox(1.3, 0.98, 0.86, 0.3, shell), 0, 0.68, 0));
  hinges.head.add(at(roundedBox(1.1, 0.74, 0.1, 0.2, dark), 0, 0.68, 0.41));
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.94, 0.59), new THREE.MeshBasicMaterial({ map: face.texture, toneMapped: false }));
  hinges.head.add(at(screen, 0, 0.68, 0.466));
  for (const s of [-1, 1]) hinges.head.add(at(servo(0.17, 0.12, 'x'), s * 0.69, 0.68, 0));

  for (const [side, s] of [['left', 1], ['right', -1]]) {
    const shoulder = hinges[`${side}Shoulder`] = group(root, s * SHOULDER_X, 1.38, 0);
    shoulder.add(at(servo(0.2, 0.34, 'x'), -s * 0.06, 0, 0));
    shoulder.add(at(roundedBox(0.28, 0.66, 0.3, 0.12, shell), 0, -0.38, 0));
    const elbow = hinges[`${side}Elbow`] = group(shoulder, 0, -0.76, 0);
    elbow.add(servo(0.15, 0.32, 'x'));
    elbow.add(at(roundedBox(0.25, 0.5, 0.26, 0.11, shell), 0, -0.34, 0));
    elbow.add(at(roundedBox(0.2, 0.24, 0.3, 0.08, accent), 0, -0.68, 0));

    const hip = hinges[`${side}Hip`] = group(root, s * HIP_X, 0, 0);
    hip.add(servo(0.19, 0.4, 'x'));
    hip.add(at(roundedBox(0.36, 0.66, 0.4, 0.14, shell), 0, -0.42, 0));
    const knee = hinges[`${side}Knee`] = group(hip, 0, -THIGH, 0);
    knee.add(servo(0.17, 0.42, 'x'));
    knee.add(at(roundedBox(0.34, 0.62, 0.38, 0.13, shell), 0, -0.42, 0));
    const ankle = hinges[`${side}Ankle`] = group(knee, 0, -SHIN, 0);
    ankle.add(servo(0.13, 0.36, 'x'));
    ankle.add(at(roundedBox(0.52, 0.18, 0.86, 0.08, accent), 0, -SOLE + 0.09, 0.1));
    feet[side] = group(ankle, 0, -SOLE, 0);
  }

  function setJoints(p) {
    hinges.head.rotation.y = rad(p.head);
    for (const [side, s] of [['left', 1], ['right', -1]]) {
      hinges[`${side}Shoulder`].rotation.set(rad(-p[`${side}ShoulderPitch`]), 0, rad(s * p[`${side}ShoulderRoll`]));
      hinges[`${side}Elbow`].rotation.x = rad(-p[`${side}Elbow`]);
      hinges[`${side}Hip`].rotation.set(rad(-p[`${side}HipPitch`]), 0, rad(s * p[`${side}HipRoll`]), 'ZYX');
      hinges[`${side}Knee`].rotation.x = rad(p[`${side}Knee`]);
      hinges[`${side}Ankle`].rotation.set(rad(-p[`${side}AnklePitch`]), 0, rad(s * p[`${side}AnkleRoll`]), 'XYZ');
    }
    standOnFeet();
  }

  // Nothing holds the robot in the air, so place the body from whichever foot
  // is on the ground: that foot stays flat and planted.
  const [qL, qR, pL, pR] = [new THREE.Quaternion(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Vector3()];
  function standOnFeet() {
    root.position.set(0, 0, 0);
    root.quaternion.identity();
    root.updateMatrixWorld(true);
    const drop = feet.left.getWorldPosition(pL).y - feet.right.getWorldPosition(pR).y;
    const onRight = THREE.MathUtils.smoothstep(drop, -0.12, 0.12);
    feet.left.getWorldQuaternion(qL).invert();
    feet.right.getWorldQuaternion(qR).invert();
    root.quaternion.slerpQuaternions(qL, qR, onRight);
    pL.applyQuaternion(root.quaternion);
    pR.applyQuaternion(root.quaternion);
    root.position.set(
      THREE.MathUtils.lerp(HIP_X - pL.x, -HIP_X - pR.x, onRight),
      -Math.min(pL.y, pR.y),
      -THREE.MathUtils.lerp(pL.z, pR.z, onRight),
    );
  }

  return { root, setJoints };
}

export function createRobot(canvas) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.shadowMap.enabled = true;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 100);
  scene.add(new THREE.HemisphereLight(0xffffff, 0x9fb3b3, 2.1));
  const sun = at(new THREE.DirectionalLight(0xfff3e0, 2.4), -5, 7, 5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -4, right: 4, top: 5, bottom: -3 });
  sun.shadow.radius = 5;
  scene.add(sun);
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(40, 40), new THREE.ShadowMaterial({ opacity: 0.2 }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  const face = createFace();
  const body = createBody(face);
  scene.add(body.root); // must sit directly in the scene: standOnFeet works in world space

  const pose = Object.fromEntries(Object.keys(JOINTS).map((joint) => [joint, 0]));
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const robot = { pose, emotion: 'neutral', speaking: false, play };
  let motion = null, motionTime = 0, blinkAt = 2, phase = 0, last = performance.now(), size = '';

  function play(name) {
    motion = name;
    motionTime = 0;
  }

  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h || size === `${w}x${h}`) return;
    size = `${w}x${h}`;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    // Fit 5.8 units of height and 5 of width, so raised arms stay in view.
    const fit = Math.max(5.8, 5 / camera.aspect);
    const distance = fit / 2 / Math.tan(rad(14));
    camera.position.set(-0.32 * distance, 3.4, 0.95 * distance);
    camera.lookAt(0, 2.4, 0);
    camera.updateProjectionMatrix();
  }

  renderer.setAnimationLoop((ms) => {
    const dt = Math.min(0.05, Math.max(0, (ms - last) / 1000));
    last = ms;
    const t = ms / 1000;
    resize();

    let target = {};
    if (motion) {
      motionTime += dt;
      target = samplePose(motion, motionTime);
      if (motionTime >= duration(motion)) motion = null;
    } else if (!calm.matches) { // small idle movements
      const pace = { sad: 1, worried: 2.2, happy: 2, playful: 2.4 }[robot.emotion] ?? 1.6;
      phase += dt * pace;
      const breath = 3 + 2 * Math.sin(phase);
      target = { head: 5 * Math.sin(t * 0.5), leftShoulderRoll: breath, rightShoulderRoll: breath, leftElbow: 12, rightElbow: 12 };
    }
    body.setJoints(stepTowards(pose, target, dt));

    if (t > blinkAt + 0.16) blinkAt = t + 2 + Math.random() * 3;
    const blink = t > blinkAt ? Math.sin(((t - blinkAt) / 0.16) * Math.PI) : 0;
    const mouth = robot.speaking ? 0.25 + 0.75 * Math.abs(Math.sin(t * 9) * Math.sin(t * 5.3)) : 0;
    face.draw(robot.emotion, Math.max(0, blink), mouth, dt);
    renderer.render(scene, camera);
  });
  return robot;
}
