import * as THREE from 'three'
import type { Scene } from '../assistant/speech'
import type { Sky } from '../online/weather'
import { assistantColor } from './colors'
import { createBurst, heartGeometry } from './burst'

export type RoomTarget = 'assistant' | 'diary' | 'event' | 'note' | 'todo' | 'weather'

export interface Diorama {
  setScene(scene: Scene): void
  setSky(sky: Sky): void
  /** 물건마다 방에 보일지. */
  setGifts(shown: boolean[]): void
  /** 비서 몸 색. ASSISTANT_COLORS의 id. */
  setColor(id: string | undefined): void
  hop(): void
  celebrate(): void
  /** 고른 기록에 맞는 소품을 가리킨다. animate면 소품이 한 번 반응한다. */
  focus(target: RoomTarget, animate: boolean): void
  dispose(): void
}

type Point = [number, number, number]

const LIGHT: Record<Scene, { color: string; sun: number; sky: number; exposure: number }> = {
  morning: { color: '#fff1df', sun: 1.75, sky: 0.5, exposure: 0.96 },
  rain: { color: '#d5e2ee', sun: 1.1, sky: 0.6, exposure: 0.96 },
  busy: { color: '#ffd09a', sun: 2, sky: 0.45, exposure: 0.96 },
  night: { color: '#98a6ff', sun: 0.95, sky: 0.5, exposure: 0.8 },
}

const RAIN_COUNT = 130
const SNOW_COUNT = 90
/** 이만큼 넘게 끌면 손을 뗄 때 누른 것으로 보지 않는다, px. */
const DRAG_SLOP = 8
const SECONDS = {
  assistant: 0.6,
  books: 0.9,
  calendar: 1.1,
  plant: 0.8,
  checklist: 1.4,
  sky: 0.8,
  mug: 1.2,
  balloon: 1.6,
  bird: 1.2,
  crown: 1.2,
}
/** 방의 물건 순서. 친밀도의 물건 순서와 같다. */
const GIFT_EFFECTS = ['mug', 'balloon', 'bird', 'crown'] as const
const CONFETTI = ['#e98a6c', '#f2b36f', '#8fb3bd', '#bfdc8c', '#f0a39a']

type Effect = keyof typeof SECONDS

const EFFECT_OF: Record<RoomTarget, Effect> = {
  assistant: 'assistant',
  diary: 'books',
  event: 'calendar',
  note: 'plant',
  todo: 'checklist',
  weather: 'sky',
}

/** 빠르게 시작해 부드럽게 멈춘다. */
function ease(value: number) {
  return 1 - (1 - value) ** 3
}

function material(color: string, roughness = 0.6, options: THREE.MeshPhysicalMaterialParameters = {}) {
  return new THREE.MeshPhysicalMaterial({ color, roughness, envMapIntensity: 0.42, ...options })
}

function mesh(
  geometry: THREE.BufferGeometry,
  surface: THREE.Material,
  [x, y, z]: Point,
  parent: THREE.Object3D,
) {
  const object = new THREE.Mesh(geometry, surface)
  object.position.set(x, y, z)
  object.castShadow = true
  object.receiveShadow = true
  parent.add(object)
  return object
}

function lathe(points: [number, number][]) {
  const curve = new THREE.SplineCurve(points.map(([x, y]) => new THREE.Vector2(x, y)))
  return new THREE.LatheGeometry(curve.getPoints(48), 72)
}

function sphere(radius: number) {
  return new THREE.SphereGeometry(radius, 40, 30)
}

function roundedBox(width: number, height: number, depth: number, radius: number) {
  const shape = new THREE.Shape()
  const x = width / 2 - radius
  const y = height / 2 - radius
  shape.absarc(x, y, radius, 0, Math.PI / 2)
  shape.absarc(-x, y, radius, Math.PI / 2, Math.PI)
  shape.absarc(-x, -y, radius, Math.PI, Math.PI * 1.5)
  shape.absarc(x, -y, radius, Math.PI * 1.5, Math.PI * 2)
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: depth - 0.06,
    bevelEnabled: true,
    bevelSize: 0.03,
    bevelThickness: 0.03,
    bevelSegments: 5,
    curveSegments: 10,
  })
  return geometry.translate(0, 0, -depth / 2 + 0.03)
}

function group(position: Point, parent: THREE.Object3D) {
  const object = new THREE.Group()
  object.position.set(...position)
  parent.add(object)
  return object
}

function studioEnvironment(renderer: THREE.WebGLRenderer) {
  const studio = new THREE.Scene()
  const geometry = new THREE.SphereGeometry(10, 32, 16)
  const shader = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    vertexShader:
      'varying vec3 p;void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 p;void main(){
      float h=normalize(p).y*.5+.5;
      vec3 c=mix(vec3(.5,.45,.4),vec3(.95,1.,1.05),h);
      c+=2.*smoothstep(.93,.98,dot(normalize(p),normalize(vec3(-.5,.8,.6))));
      gl_FragColor=vec4(c,1.);}`,
  })
  studio.add(new THREE.Mesh(geometry, shader))
  const generator = new THREE.PMREMGenerator(renderer)
  const target = generator.fromScene(studio)
  generator.dispose()
  geometry.dispose()
  shader.dispose()
  return target
}

function buildIsland(parent: THREE.Object3D) {
  mesh(lathe([[0, -0.9], [0.9, -0.82], [1.75, -0.5], [2.2, -0.12], [2.22, 0], [2.1, 0.05]]), material('#b9a3a0', 0.9), [0, 0, 0], parent)
  mesh(lathe([[2.14, -0.1], [2.28, -0.02], [2.22, 0.1], [1.9, 0.14], [0, 0.14]]), material('#eadfd6', 0.95), [0, 0, 0], parent)
  mesh(lathe([[1.22, 0.12], [1.24, 0.17], [1.16, 0.2], [0, 0.2]]), material('#fbf6f2', 0.95), [0, 0, 0], parent)
  for (const [color, radius] of [['#e9a08c', 1], ['#8fb3bd', 0.72]] as const) {
    mesh(new THREE.TorusGeometry(radius, 0.025, 12, 90), material(color, 0.9), [0, 0.2, 0], parent).rotation.x = Math.PI / 2
  }
  const flowers = [[-1.9, 0.1], [1.95, 0.1], [0.4, -1.75], [-0.45, 1.7], [-1.2, -1.45]]
  flowers.forEach(([x, z], index) => {
    mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.16, 8), material('#b5a89c'), [x, 0.2, z], parent)
    mesh(sphere(0.05), material(index % 2 ? '#fff3df' : '#f1b3a4', 0.8), [x, 0.3, z], parent)
  })
}

function buildAssistant(parent: THREE.Object3D) {
  const root = group([0, 0.2, 0.1], parent)
  const body = group([0, 0, 0], root)
  const { skin: skinColor, sheen, belly: bellyColor, feet: feetColor } = assistantColor(undefined)
  const skin = material(skinColor, 0.42, {
    clearcoat: 0.35,
    clearcoatRoughness: 0.5,
    sheen: 1,
    sheenColor: new THREE.Color(sheen),
  })
  mesh(lathe([[0, 0], [0.5, 0.02], [0.78, 0.18], [0.86, 0.5], [0.76, 0.9], [0.55, 1.22], [0.3, 1.42], [0, 1.5]]), skin, [0, 0, 0], body)
  const belly = material(bellyColor)
  const feet = material(feetColor, 0.55)
  mesh(sphere(0.5), belly, [0, 0.46, 0.44], body).scale.set(1, 0.82, 0.84)

  const dark = material('#1c2a2e', 0.12, { clearcoat: 1 })
  const shine = new THREE.MeshBasicMaterial({ color: '#fff' })
  const eyes = group([0, 0, 0], body)
  const closedEyes = group([0, 0, 0], body)
  const arms = [-1, 1].map((side) => {
    const arm = mesh(sphere(0.17), skin, [side * 0.8, 0.56, 0.22], body)
    arm.scale.set(0.8, 1.35, 0.85)

    mesh(sphere(0.2), feet, [side * 0.34, 0.07, 0.5], body).scale.set(1.1, 0.55, 1.25)

    const eye = group([side * 0.29, 0.97, 0.66], eyes)
    eye.rotation.y = side * 0.34
    mesh(sphere(0.098), dark, [0, 0, 0], eye).scale.set(1, 1.22, 0.6)
    mesh(sphere(0.03), shine, [-0.03, 0.05, 0.055], eye)
    mesh(sphere(0.015), shine, [0.035, -0.04, 0.058], eye)

    const lid = mesh(new THREE.TorusGeometry(0.1, 0.02, 10, 24, Math.PI), dark, [side * 0.29, 1, 0.69], closedEyes)
    lid.rotation.set(0, side * 0.34, Math.PI)

    const cheek = mesh(sphere(0.11), material('#f0a39a', 0.9), [side * 0.5, 0.79, 0.62], body)
    cheek.scale.set(1, 0.62, 0.3)
    cheek.rotation.y = side * 0.65
    cheek.castShadow = false
    return arm
  })
  mesh(new THREE.TorusGeometry(0.065, 0.017, 10, 24, Math.PI), dark, [0, 0.86, 0.785], body).rotation.z = Math.PI

  const sprout = group([0, 1.46, 0], body)
  const stem = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(),
    new THREE.Vector3(-0.03, 0.16, 0),
    new THREE.Vector3(0.02, 0.34, 0),
  )
  mesh(new THREE.TubeGeometry(stem, 20, 0.035, 12), material('#6b9a52'), [0, 0, 0], sprout)
  for (const side of [-1, 1]) {
    const geometry = sphere(1)
    const position = geometry.attributes.position
    for (let index = 0; index < position.count; index += 1) {
      const x = position.getX(index)
      position.setXYZ(
        index,
        (x + 1) * 0.31,
        position.getY(index) * 0.04 + 0.12 * Math.sin((x + 1) * 1.5),
        position.getZ(index) * 0.19 * (1 - 0.35 * x),
      )
    }
    geometry.computeVertexNormals()
    const leaf = mesh(geometry, material(side < 0 ? '#6fae58' : '#86c268', 0.5, { clearcoat: 0.3 }), [0.02, 0.31, 0], sprout)
    leaf.rotation.y = side < 0 ? Math.PI - 0.25 : -0.25
    leaf.rotation.z = 0.2
  }

  // 오른손에 쥐고 든다. 머리에 바로 얹으면 우산이 아니라 껍질처럼 보인다.
  // 막대는 손에 쥐고 머리 쪽으로 아주 살짝만 기울인다. 오른쪽의 풍선(친밀도 선물)과 겹치지 않게 덮개는 조금 작게 한다.
  const umbrella = group([0.84, 0.5, 0.24], body)
  umbrella.rotation.z = 0.14
  const trim = material('#f6e9dc')
  const panels = [material('#ff8f73', 0.55, { side: THREE.DoubleSide }), material('#ffd6c2', 0.55, { side: THREE.DoubleSide })]
  canopyPanels(UMBRELLA_PANELS).forEach((panel, index) => {
    mesh(panel, panels[index % 2], [0, 1.35, 0], umbrella).scale.set(UMBRELLA_SPAN, 1, UMBRELLA_SPAN)
  })
  for (let index = 0; index < UMBRELLA_PANELS; index += 1) {
    const angle = (index / UMBRELLA_PANELS) * Math.PI * 2
    mesh(sphere(0.035), trim, [Math.sin(angle) * 1.04 * UMBRELLA_SPAN, 1.35, Math.cos(angle) * 1.04 * UMBRELLA_SPAN], umbrella)
  }
  mesh(new THREE.CylinderGeometry(0.025, 0.025, 2, 12), trim, [0, 0.95, 0], umbrella)
  mesh(sphere(0.05), trim, [0, 1.98, 0], umbrella)
  mesh(new THREE.TorusGeometry(0.09, 0.028, 10, 24, Math.PI), trim, [0.09, -0.05, 0], umbrella).rotation.z = Math.PI

  // 눈 오는 날의 목도리. 머리에는 친해지면 받는 화관이 얹히므로 목에 두른다.
  const scarf = group([0, 0.7, 0], body)
  const wool = material('#f2756a', 0.85, { sheen: 1, sheenColor: new THREE.Color('#ffc4b8') })
  const fringe = material('#fff6ea', 0.9)
  const { geometry: cloth, ends } = scarfRibbon(0.87)
  mesh(cloth, wool, [0, 0, 0], scarf)
  const up = new THREE.Vector3(0, 1, 0)
  for (const { point, out, across } of ends) {
    for (let thread = 0; thread < 4; thread += 1) {
      const spot = point.clone().addScaledVector(across, -0.06 + thread * 0.04).addScaledVector(out, 0.035)
      const strand = mesh(new THREE.CapsuleGeometry(0.012, 0.05, 4, 8), fringe, [spot.x, spot.y, spot.z], scarf)
      strand.quaternion.setFromUnitVectors(up, out)
    }
  }

  // 흐린 날에는 바람개비를 든다. 앞의 할 일 판에 가리지 않게 손에서 위로 세운다.
  const pinwheel = group([0.84, 0.5, 0.32], body)
  pinwheel.rotation.z = -0.25
  mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.9, 10), material('#c9a27e', 0.8), [0, 0.45, 0], pinwheel)
  const wheel = group([0, 0.92, 0.04], pinwheel)
  const vanes = ['#ff8f73', '#72c4dc', '#ffd166', '#93d977']
  // 앞은 색종이, 뒤는 흰 종이처럼 보이게 면마다 따로 칠한다.
  const paper = material('#fffaf2', 0.8, { side: THREE.BackSide })
  vanes.forEach((color, index) => {
    const blade = pinwheelBlade((index / vanes.length) * Math.PI * 2)
    mesh(blade, material(color, 0.7, { side: THREE.FrontSide }), [0, 0, 0], wheel)
    mesh(blade, paper, [0, 0, 0], wheel)
  })
  mesh(sphere(0.03), trim, [0, 0, 0.1], wheel)
  mesh(new THREE.CylinderGeometry(0.01, 0.01, 0.12, 8), trim, [0, 0, 0.04], wheel).rotation.x = Math.PI / 2

  return { root, body, arms, eyes, closedEyes, sprout, umbrella, scarf, pinwheel, wheel, surfaces: { skin, belly, feet } }
}

const UMBRELLA_PANELS = 8
/** 우산 덮개의 폭. 1이면 반지름 1.04. */
const UMBRELLA_SPAN = 0.8

/**
 * 목도리 한 장. 앞 왼쪽에서 한 끝자락이 올라와 몸을 한 바퀴 감고, 시작한 곳 위로 겹쳐 지나 다른 끝자락으로 내려온다.
 * 띠와 매듭과 끝자락을 따로 만들면 이어져 보이지 않아 한 길을 따라 같은 단면으로 만든다.
 * ends는 두 끝의 자리, 밖으로 향하는 방향, 폭 방향이다.
 */
function scarfRibbon(radius: number) {
  const knot = -0.35
  const turn = Math.PI * 2
  const at = (angle: number, reach: number, y: number) =>
    new THREE.Vector3(Math.sin(angle) * reach, y, Math.cos(angle) * reach)
  const path = [at(knot - 0.12, radius + 0.1, -0.44), at(knot - 0.07, radius + 0.06, -0.22), at(knot, radius + 0.01, -0.03)]
  for (let step = 1; step <= 20; step += 1) {
    const share = step / 20
    // 한 바퀴 끝에서 시작한 곳 위로 겹쳐 지나간다.
    path.push(at(knot + share * turn, radius + 0.065 * share ** 6, 0.01))
  }
  path.push(at(knot + turn + 0.12, radius + 0.085, -0.08), at(knot + turn + 0.17, radius + 0.1, -0.24), at(knot + turn + 0.2, radius + 0.12, -0.4))
  const curve = new THREE.CatmullRomCurve3(path, false, 'centripetal')

  const samples = 400
  const corners = 20
  const length = curve.getLength()
  const vertices: number[] = []
  const indices: number[] = []
  const frames = Array.from({ length: samples + 1 }, (_, index) => {
    const point = curve.getPointAt(index / samples)
    const along = curve.getTangentAt(index / samples)
    const outward = new THREE.Vector3(point.x, 0, point.z).normalize()
    const across = new THREE.Vector3().crossVectors(along, outward).normalize()
    const normal = new THREE.Vector3().crossVectors(across, along).normalize()
    return { point, along, across, normal }
  })
  frames.forEach(({ point, across, normal }, index) => {
    // 뜨개 골. 길이를 따라 고르게 도톰해진다.
    const rib = 0.006 * Math.abs(Math.sin((index / samples) * length * 75))
    for (let corner = 0; corner <= corners; corner += 1) {
      const angle = (corner / corners) * Math.PI * 2
      const thick = Math.sign(Math.cos(angle)) * Math.abs(Math.cos(angle)) ** 0.4 * (0.03 + rib)
      const wide = Math.sign(Math.sin(angle)) * Math.abs(Math.sin(angle)) ** 0.4 * 0.095
      const vertex = point.clone().addScaledVector(normal, thick).addScaledVector(across, wide)
      vertices.push(vertex.x, vertex.y, vertex.z)
    }
  })
  for (let index = 0; index < samples; index += 1) {
    for (let corner = 0; corner < corners; corner += 1) {
      const a = index * (corners + 1) + corner
      const b = a + corners + 1
      indices.push(a, a + 1, b, a + 1, b + 1, b)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  const first = frames[0]
  const last = frames[samples]
  return {
    geometry,
    ends: [
      { point: first.point, out: first.along.clone().negate(), across: first.across },
      { point: last.point, out: last.along.clone(), across: last.across },
    ],
  }
}

/**
 * 바람개비 날개 한 장. 곧은 변은 반지름을 따라 눕고, 반대쪽 모서리는 가운데 핀 쪽으로 말려 들어오며 앞으로 솟는다.
 * 종이 바람개비처럼 오목한 소용돌이가 된다.
 */
function pinwheelBlade(start: number) {
  const along = 14
  const across = 10
  const vertices: number[] = []
  const indices: number[] = []
  for (let u = 0; u <= along; u += 1) {
    for (let v = 0; v <= across; v += 1) {
      const out = u / along
      const side = v / across
      const curl = side * side * out
      const radius = (0.02 + 0.31 * out) * (1 - 0.5 * curl)
      const angle = start + side * 1.45 * out
      vertices.push(Math.cos(angle) * radius, Math.sin(angle) * radius, 0.17 * curl)
    }
  }
  for (let u = 0; u < along; u += 1) {
    for (let v = 0; v < across; v += 1) {
      const a = u * (across + 1) + v
      const b = a + across + 1
      indices.push(a, b, a + 1, a + 1, b, b + 1)
    }
  }
  const geometry = new THREE.BufferGeometry()
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
  geometry.setIndex(indices)
  geometry.computeVertexNormals()
  return geometry
}

/** 두 줄기를 꼬아 엮은 화관의 고리. */
function twistedVine(radius: number, phase: number) {
  const points = Array.from({ length: 129 }, (_, index) => {
    const angle = (index / 128) * Math.PI * 2
    const twist = angle * 10 + phase
    const reach = radius + Math.cos(twist) * 0.022
    return new THREE.Vector3(Math.cos(angle) * reach, Math.sin(twist) * 0.022, Math.sin(angle) * reach)
  })
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, true), 256, 0.016, 8, true)
}

/** 꽃잎 다섯 장과 노란 꽃술. +z를 향해 핀다. */
function blossom(petal: THREE.Material, center: THREE.Material, parent: THREE.Object3D) {
  const flower = group([0, 0, 0], parent)
  for (let index = 0; index < 5; index += 1) {
    const angle = (index / 5) * Math.PI * 2
    const leaf = mesh(sphere(0.05), petal, [Math.cos(angle) * 0.055, Math.sin(angle) * 0.055, 0], flower)
    leaf.scale.set(1, 0.68, 0.35)
    leaf.rotation.z = angle
    leaf.castShadow = false
  }
  mesh(sphere(0.03), center, [0, 0, 0.015], flower).scale.z = 0.6
  return flower
}

/** 살 사이마다 한 장씩인 우산 천. 천은 살 사이에서 안으로 당겨지고 끝이 살짝 들려 물결진다. */
function canopyPanels(count: number) {
  const curve = new THREE.SplineCurve(
    [[0, 0.6], [0.3, 0.57], [0.58, 0.48], [0.82, 0.32], [0.98, 0.12], [1.04, 0]].map(([x, y]) => new THREE.Vector2(x, y)),
  )
  const points = curve.getPoints(16)
  const segments = 8
  return Array.from({ length: count }, (_, index) => {
    const step = (Math.PI * 2) / count
    const geometry = new THREE.LatheGeometry(points, segments, index * step, step)
    const position = geometry.attributes.position
    for (let around = 0; around <= segments; around += 1) {
      const middle = Math.sin((Math.PI * around) / segments)
      for (let along = 0; along < points.length; along += 1) {
        const vertex = around * points.length + along
        const edge = (points[along].x / 1.04) ** 3
        const pull = 1 - 0.06 * middle
        position.setXYZ(
          vertex,
          position.getX(vertex) * pull,
          position.getY(vertex) + middle * edge * 0.05,
          position.getZ(vertex) * pull,
        )
      }
    }
    geometry.computeVertexNormals()
    return geometry
  })
}

function buildProps(parent: THREE.Object3D) {
  const books = group([-1.35, 0.14, 0.75], parent)
  const covers = [['#6f86b8', 0.82, 0.1], ['#e2ab6b', 0.74, -0.16], ['#c9756a', 0.66, 0.12]] as const
  const bookStack = covers.map(([color, width, turn], index) => {
    const book = group([0, 0.09 + index * 0.17, 0], books)
    book.rotation.y = turn
    mesh(roundedBox(width, 0.55, 0.15, 0.04), material(color, 0.7), [0, 0, 0], book).rotation.x = Math.PI / 2
    mesh(roundedBox(width - 0.05, 0.1, 0.5, 0.02), material('#fbf3e4', 0.9), [0.06, 0, 0.01], book)
    return book
  })

  const calendar = group([1.35, 0.62, -0.55], parent)
  calendar.rotation.y = -0.45
  mesh(roundedBox(0.95, 0.85, 0.1, 0.1), material('#fbf6ee', 0.8), [0, 0, 0], calendar)
  mesh(roundedBox(0.95, 0.22, 0.13, 0.07), material('#e08a72', 0.7), [0, 0.33, 0.01], calendar)
  const dots = Array.from({ length: 12 }, (_, index) => {
    const dot: Point = [-0.3 + (index % 4) * 0.2, 0.1 - Math.floor(index / 4) * 0.19, 0.06]
    return mesh(sphere(0.045), material(index === 6 ? '#e08a72' : '#b9cdd0', 0.7), dot, calendar)
  })
  for (const x of [-0.28, 0.28]) {
    mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.6, 12), material('#a97958'), [x, -0.3, -0.12], calendar).rotation.x = 0.3
  }

  const lamp = group([-1.3, 0.14, -0.7], parent)
  const shade = material('#f2b36f', 0.5, { emissive: new THREE.Color('#ff9d3c'), emissiveIntensity: 0 })
  mesh(lathe([[0, 0], [0.2, 0.02], [0.17, 0.3], [0.13, 0.75], [0, 0.8]]), material('#f7ead9', 0.8), [0, 0, 0], lamp)
  mesh(lathe([[0, 0.66], [0.4, 0.64], [0.58, 0.74], [0.5, 1.02], [0.27, 1.2], [0, 1.26]]), shade, [0, 0, 0], lamp)
  for (const spot of [[0.2, 1.02, 0.38], [-0.22, 1.08, 0.28], [0, 0.86, 0.53]] as Point[]) {
    mesh(sphere(0.07), material('#fff4e2', 0.7), spot, lamp).scale.set(1, 1, 0.5)
  }
  const glow = new THREE.PointLight('#ffb265', 0, 6, 1.5)
  glow.position.set(-1.2, 1.1, 0.2)
  parent.add(glow)

  const plant = group([1.4, 0.14, 0.75], parent)
  mesh(lathe([[0, 0], [0.2, 0.01], [0.27, 0.32], [0.3, 0.36], [0.24, 0.38], [0, 0.36]]), material('#d98f72', 0.85), [0, 0, 0], plant)
  for (const [x, y, z, radius] of [[0, 0.52, 0, 0.2], [0.15, 0.46, 0.05, 0.14], [-0.14, 0.47, 0.04, 0.15]]) {
    mesh(new THREE.IcosahedronGeometry(radius, 3), material('#9db0a6', 0.9), [x, y, z], plant)
  }

  const flower = group([0.02, 0.74, 0.1], plant)
  flower.rotation.x = -0.3
  for (let index = 0; index < 5; index += 1) {
    const angle = (index / 5) * Math.PI * 2
    const petal = mesh(sphere(0.085), material('#f3a7a0', 0.7), [Math.cos(angle) * 0.1, Math.sin(angle) * 0.1, 0], flower)
    petal.scale.z = 0.45
  }
  mesh(sphere(0.065), material('#f6cf74', 0.7), [0, 0, 0.03], flower)

  const checklist = group([0.74, 0.5, 1.42], parent)
  checklist.rotation.set(-0.28, 0.12, 0)
  mesh(roundedBox(0.56, 0.7, 0.08, 0.06), material('#c98f6b', 0.75), [0, 0, 0], checklist)
  mesh(roundedBox(0.44, 0.54, 0.07, 0.03), material('#fffaf2', 0.9), [0, -0.03, 0.02], checklist)
  mesh(roundedBox(0.2, 0.1, 0.1, 0.03), material('#8fb3bd', 0.5), [0, 0.33, 0.03], checklist)
  const checks = [0.13, -0.03, -0.19].map((y) => {
    mesh(sphere(0.05), material('#e3ddd6', 0.9), [-0.14, y, 0.06], checklist).scale.z = 0.3
    mesh(roundedBox(0.22, 0.04, 0.065, 0.015), material('#d8d1ca', 0.9), [0.06, y, 0.04], checklist)
    return mesh(sphere(0.058), material('#7fb069', 0.6), [-0.14, y, 0.07], checklist)
  })

  const sky = group([-1.5, 2.35, -1], parent)
  const skies = {
    cloud: group([0, 0, 0], sky),
    sun: group([0, 0, 0], sky),
    moon: group([0, 0, 0], sky),
    snow: group([0, 0, 0], sky),
    rain: group([0, 0, 0], sky),
  }

  const cloudSurface = material('#ffffff', 1)
  for (const [x, y, radius] of [[0, 0, 0.3], [0.33, -0.05, 0.23], [-0.32, -0.06, 0.22], [0.1, 0.17, 0.22]]) {
    mesh(sphere(radius), cloudSurface, [x, y, 0], skies.cloud)
  }

  const sunSurface = material('#f7bd4f', 0.55)
  mesh(sphere(0.3), sunSurface, [0, 0, 0], skies.sun)
  for (let index = 0; index < 8; index += 1) {
    const angle = (index / 8) * Math.PI * 2
    const ray = mesh(new THREE.CapsuleGeometry(0.05, 0.12, 6, 14), sunSurface, [Math.cos(angle) * 0.46, Math.sin(angle) * 0.46, 0], skies.sun)
    ray.rotation.z = angle - Math.PI / 2
  }

  const moonShape = new THREE.Shape()
  moonShape.absarc(0, 0, 0.34, Math.PI * 0.35, Math.PI * 1.65, false)
  moonShape.absarc(0.2, 0, 0.306, Math.PI * 1.45, Math.PI * 0.55, true)
  const moon = new THREE.ExtrudeGeometry(moonShape, { depth: 0.08, bevelEnabled: true, bevelSize: 0.04, bevelThickness: 0.05, bevelSegments: 6, curveSegments: 32 })
  mesh(moon, material('#f6e3a1', 0.6, { emissive: new THREE.Color('#e8c766'), emissiveIntensity: 0.45 }), [0, 0, 0], skies.moon).rotation.z = 0.4

  const snowSurface = material('#a8d8ff', 0.35, { emissive: new THREE.Color('#7cc4ff'), emissiveIntensity: 0.3 })
  for (let index = 0; index < 6; index += 1) {
    const arm = group([0, 0, 0], skies.snow)
    arm.rotation.z = (index / 6) * Math.PI * 2
    mesh(new THREE.CapsuleGeometry(0.045, 0.36, 6, 14), snowSurface, [0, 0.22, 0], arm)
    for (const side of [-1, 1]) {
      const twig = mesh(new THREE.CapsuleGeometry(0.038, 0.1, 6, 12), snowSurface, [side * 0.075, 0.32, 0], arm)
      twig.rotation.z = -side * 0.85
    }
  }

  const umbrella = new THREE.SphereGeometry(0.46, 40, 20, 0, Math.PI * 2, 0, Math.PI * 0.42)
  mesh(umbrella, material('#7fa6c9', 0.6, { side: THREE.DoubleSide }), [0, 0, 0], skies.rain)
  mesh(sphere(0.045), material('#f6e9dc'), [0, 0.48, 0], skies.rain)
  mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.72, 12), material('#f6e9dc'), [0, 0.08, 0], skies.rain)
  mesh(new THREE.TorusGeometry(0.08, 0.025, 10, 24, Math.PI), material('#f6e9dc'), [0.08, -0.28, 0], skies.rain).rotation.z = Math.PI

  return { books, bookStack, calendar, dots, lamp, shade, glow, plant, flower, checklist, checks, sky, skies }
}

/** 친해질 때마다 하나씩 생기는 물건. 순서가 단계와 같다. */
function buildGifts(island: THREE.Object3D, body: THREE.Object3D) {
  const mug = group([-0.72, 0.14, 1.45], island)
  mesh(lathe([[0, 0], [0.13, 0.01], [0.16, 0.12], [0.16, 0.27], [0.13, 0.27], [0.12, 0.2], [0, 0.18]]), material('#e9a08c', 0.5), [0, 0, 0], mug)
  mesh(new THREE.TorusGeometry(0.075, 0.025, 10, 24), material('#e9a08c', 0.5), [0.18, 0.14, 0], mug)

  const balloon = group([1.85, 0.14, -0.15], island)
  mesh(sphere(0.27), material('#f0a39a', 0.25, { clearcoat: 0.6 }), [0, 1.72, 0], balloon).scale.y = 1.18
  mesh(new THREE.ConeGeometry(0.06, 0.08, 16), material('#f0a39a', 0.4), [0, 1.39, 0], balloon)
  mesh(new THREE.CylinderGeometry(0.008, 0.008, 1.36, 6), material('#b5a89c'), [0, 0.68, 0], balloon)

  const bird = group([-1.3, 1.46, -0.7], island)
  bird.rotation.y = 0.5
  mesh(sphere(0.15), material('#f6cf74', 0.7), [0, 0, 0], bird).scale.set(1, 0.92, 1.05)
  mesh(sphere(0.1), material('#f6cf74', 0.7), [0, 0.15, 0.04], bird)
  mesh(new THREE.ConeGeometry(0.03, 0.07, 12), material('#e08a4f'), [0, 0.14, 0.16], bird).rotation.x = Math.PI / 2
  for (const side of [-1, 1]) {
    mesh(sphere(0.017), material('#1c2a2e', 0.2), [side * 0.045, 0.18, 0.125], bird)
    mesh(sphere(0.085), material('#eebb55', 0.7), [side * 0.13, 0, -0.02], bird).scale.set(0.4, 0.7, 1)
  }

  const crown = group([0, 1.36, 0], body)
  const petals = ['#ff9fa3', '#fff8ea', '#ffc0dc'].map((color) => material(color, 0.6))
  const pollen = material('#ffd45c', 0.6)
  const green = material('#86c966', 0.55)
  const facing = new THREE.Vector3(0, 0, 1)
  mesh(twistedVine(0.4, 0), green, [0, -0.02, 0], crown)
  mesh(twistedVine(0.4, Math.PI), material('#73b955', 0.55), [0, -0.02, 0], crown)
  for (let index = 0; index < 8; index += 1) {
    const angle = (index / 8) * Math.PI * 2
    const flower = blossom(petals[index % 3], pollen, crown)
    flower.position.set(Math.cos(angle) * 0.4, 0, Math.sin(angle) * 0.4)
    // 바깥으로 기울어 위를 보게 핀다.
    const out = new THREE.Vector3(Math.cos(angle), 1.1, Math.sin(angle)).normalize()
    flower.quaternion.setFromUnitVectors(facing, out)
    const between = angle + Math.PI / 8
    // 고리에서 바깥 위로 뻗은 잎.
    const leaf = mesh(sphere(0.05), green, [Math.cos(between) * 0.44, 0.01, Math.sin(between) * 0.44], crown)
    leaf.scale.set(0.8, 0.35, 1)
    leaf.rotation.set(0, Math.PI / 2 - between, 0)
    leaf.rotateX(-0.3)
  }
  return [mug, balloon, bird, crown]
}

/** onGift는 방의 물건을 눌렀을 때, 그 물건의 순서. */
export function createDiorama(
  container: HTMLElement,
  onTap: (target: RoomTarget) => void,
  onGift: (index: number) => void,
): Diorama {
  const canvas = document.createElement('canvas')
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true })
  container.append(canvas)
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2))
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.toneMapping = THREE.ACESFilmicToneMapping

  const world = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(27, 1, 0.1, 100)
  const environment = studioEnvironment(renderer)
  world.environment = environment.texture

  const island = group([0, 0, 0], world)
  buildIsland(island)
  const assistant = buildAssistant(island)
  const props = buildProps(island)
  const gifts = buildGifts(island, assistant.body)
  const giftScales = gifts.map(() => 0)
  let shown: boolean[] = []

  const drops = Array.from({ length: RAIN_COUNT }, () => [
    Math.random() * 5 - 2.5,
    Math.random() * 5,
    Math.random() * 4 - 2,
  ])
  const rainPositions = new THREE.BufferAttribute(new Float32Array(RAIN_COUNT * 6), 3)
  const rain = new THREE.LineSegments(
    new THREE.BufferGeometry().setAttribute('position', rainPositions),
    new THREE.LineBasicMaterial({ color: '#eef6fb', transparent: true, opacity: 0.65 }),
  )
  rain.frustumCulled = false
  island.add(rain)

  const flakes = Array.from({ length: SNOW_COUNT }, () => [
    Math.random() * 5 - 2.5,
    Math.random() * 5,
    Math.random() * 4 - 2,
  ])
  // 점은 밝은 하늘에 묻혀 보이지 않아 작은 공으로 그린다.
  const snow = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.04, 10, 8),
    material('#ffffff', 0.9, { emissive: new THREE.Color('#ffffff'), emissiveIntensity: 0.45 }),
    SNOW_COUNT,
  )
  snow.frustumCulled = false
  island.add(snow)
  const flake = new THREE.Object3D()
  // 움직임을 줄인 화면에서도 한곳에 뭉치지 않게 처음 자리에 둔다.
  flakes.forEach(([x, y, z], index) => {
    flake.position.set(x, y, z)
    flake.updateMatrix()
    snow.setMatrixAt(index, flake.matrix)
  })

  const starPositions = Array.from({ length: 90 }, () => [
    Math.random() * 14 - 7,
    Math.random() * 7 - 1.5,
    -4 - Math.random() * 2,
  ]).flat()
  const stars = new THREE.Points(
    new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(starPositions, 3)),
    new THREE.PointsMaterial({ color: '#fff6d8', size: 0.045 }),
  )
  world.add(stars)

  const skyLight = new THREE.HemisphereLight('#fff', '#b9a894', 1)
  const sun = new THREE.DirectionalLight('#fff', 2)
  sun.position.set(-3, 6, 4)
  sun.castShadow = true
  sun.shadow.mapSize.set(1024, 1024)
  sun.shadow.radius = 5
  sun.shadow.normalBias = 0.03
  Object.assign(sun.shadow.camera, { left: -3.5, right: 3.5, top: 4, bottom: -3 })
  const rim = new THREE.DirectionalLight('#ffe0c8', 1.1)
  rim.position.set(3, 3, -4)
  world.add(skyLight, sun, rim)

  const still = matchMedia('(prefers-reduced-motion: reduce)').matches
  const pointer = { x: 0, y: 0 }
  /** 끌어서 돌린 각도. 놓으면 남은 힘만큼 더 돌다 멈춘다. */
  let spin = 0
  let spinSpeed = 0
  let drag: { x: number; moved: number } | null = null
  let dragged = false
  let scene: Scene = 'morning'
  let sky: Sky = 'cloud'
  let lampOn = false
  let blooming = false
  let flowerScale = 0
  let focused: RoomTarget = 'assistant'
  let gaze = 0
  let gazing = false
  const lifts = new Map<THREE.Object3D, number>()
  let renderedAt = performance.now()
  const startedAt: Partial<Record<Effect, number>> = {}

  const hearts = createBurst(heartGeometry(0.07), 24, island)
  const confetti = createBurst(new THREE.PlaneGeometry(0.1, 0.07), 80, island)
  const papers = createBurst(new THREE.PlaneGeometry(0.2, 0.26), 12, island)
  const puffs = createBurst(new THREE.SphereGeometry(0.05, 8, 6), 12, island)
  const giftHome = gifts.map((gift) => ({ y: gift.position.y, turn: gift.rotation.y }))

  /** 진행 중이면 0~1, 아니면 null. */
  function progress(effect: Effect) {
    const started = startedAt[effect]
    if (started === undefined) return null
    const value = (performance.now() - started) / 1000 / SECONDS[effect]
    return value < 1 ? value : null
  }

  function play(effect: Effect) {
    if (still) return
    startedAt[effect] = performance.now()
    if (effect === 'assistant') {
      hearts.emit({ origin: new THREE.Vector3(0, 1.5, 0.5), colors: ['#ee8f88', '#f6b4a8'], count: 5, rise: 1.1, spread: 0.5, gravity: 0.5, seconds: 1.4 })
    } else if (effect === 'books') {
      papers.emit({ origin: new THREE.Vector3(-1.35, 0.8, 0.8), colors: ['#fffaf0', '#fbf0dd'], count: 4, rise: 1.5, spread: 0.5, gravity: 1.2, seconds: 1.8 })
    } else if (effect === 'plant') {
      confetti.emit({ origin: new THREE.Vector3(1.42, 1, 0.9), colors: ['#f3a7a0', '#f6cf74'], count: 10, rise: 1, spread: 0.5, gravity: 1.6, seconds: 1.1 })
    } else if (effect === 'mug') {
      puffs.emit({ origin: new THREE.Vector3(-0.72, 0.5, 1.45), colors: ['#ffffff', '#f4efe8'], count: 6, rise: 0.5, spread: 0.08, gravity: -0.1, seconds: 1.6 })
    } else if (effect === 'balloon') {
      hearts.emit({ origin: new THREE.Vector3(1.85, 2.1, -0.15), colors: ['#f0a39a', '#f6b4a8'], count: 4, rise: 0.8, spread: 0.4, gravity: 0.3, seconds: 1.4 })
    } else if (effect === 'bird') {
      confetti.emit({ origin: new THREE.Vector3(-1.3, 1.6, -0.7), colors: ['#f6cf74', '#eebb55'], count: 8, rise: 1, spread: 0.6, gravity: 1.4, seconds: 1.2 })
    } else if (effect === 'crown') {
      confetti.emit({ origin: new THREE.Vector3(0, 1.9, 0.2), colors: ['#f3a7a0', '#fff3df', '#f6cf74'], count: 14, rise: 1.4, spread: 0.7, gravity: 1.2, seconds: 1.4 })
    }
  }

  function focus(next: RoomTarget, animate: boolean) {
    focused = next
    // 처음 열 때는 정면을 보고, 직접 고른 뒤부터 그 소품을 본다.
    if (animate) gazing = true
    // 기억을 보는 동안 꽃이 핀다.
    blooming = next === 'note'
    if (still) flowerScale = blooming ? 1 : 0
    if (animate) play(EFFECT_OF[next])
    render()
  }

  function celebrate() {
    if (still) return
    for (const x of [-0.9, 0.9]) {
      confetti.emit({ origin: new THREE.Vector3(x, 0.8, 0.9), colors: CONFETTI, count: 32, rise: 3.2, spread: 1.1, gravity: 3, seconds: 2 })
    }
  }

  function animateEffects(elapsed: number) {
    const books = progress('books')
    props.bookStack.forEach((book, index) => {
      const lift = books === null ? 0 : Math.max(0, Math.sin(books * Math.PI * 1.4 - (2 - index) * 0.5))
      book.position.y = 0.09 + index * 0.17 + lift * 0.1 * (index + 1)
    })
    const calendar = progress('calendar')
    props.calendar.rotation.z = calendar === null ? 0 : Math.sin(calendar * Math.PI * 5) * 0.09 * (1 - calendar)
    props.dots.forEach((dot, index) => {
      const wave = calendar === null ? 0 : Math.max(0, Math.sin(calendar * Math.PI * 3 - index * 0.35))
      dot.scale.set(1 + wave * 0.6, 1 + wave * 0.6, 0.4 + wave)
    })
    const checklist = progress('checklist')
    props.checklist.rotation.z = checklist === null ? 0 : Math.sin(checklist * Math.PI * 4) * 0.06 * (1 - checklist)
    props.checks.forEach((check, index) => {
      // 쉴 때는 첫 줄만 찍혀 있다.
      const resting = index === 0 ? 1 : 0.001
      const pop = checklist === null ? 0 : Math.min(1, Math.max(0, checklist * 5 - index))
      const scale = checklist === null ? resting : Math.max(pop + Math.sin(pop * Math.PI) * 0.5, 0.001)
      check.scale.set(scale, scale, scale * 0.45)
    })
    const plant = progress('plant')
    props.plant.rotation.z = plant === null ? 0 : Math.sin(plant * Math.PI * 5) * 0.12 * (1 - plant)
    flowerScale += ((blooming ? 1 : 0) - flowerScale) * Math.min(1, elapsed * 9)
    props.flower.scale.setScalar(Math.max(flowerScale, 0.001))

    // 고른 소품은 조금 커져서 숨 쉬듯 움직인다.
    const time = performance.now() / 1000
    for (const [target, object] of focusable) {
      const goal = target === focused ? 1 : 0
      const last = lifts.get(object) ?? 0
      const lift = still ? goal : last + (goal - last) * Math.min(1, elapsed * 8)
      lifts.set(object, lift)
      object.scale.setScalar(1 + lift * (0.06 + (still ? 0 : Math.sin(time * 3) * 0.025)))
    }

    gifts.forEach((gift, index) => {
      const target = shown[index] ? 1 : 0
      giftScales[index] = still ? target : giftScales[index] + (target - giftScales[index]) * Math.min(1, elapsed * 5)
      gift.visible = giftScales[index] > 0.01
      gift.scale.setScalar(Math.max(giftScales[index], 0.001))
    })
    // 누르면 물건마다 다르게 반응한다.
    const [mug, balloon, bird, crown] = GIFT_EFFECTS.map(progress)
    gifts[0].rotation.z = mug === null ? 0 : Math.sin(mug * Math.PI * 6) * 0.18 * (1 - mug)
    gifts[1].position.y = giftHome[1].y + (balloon === null ? 0 : Math.sin(balloon * Math.PI) * 0.45)
    gifts[1].rotation.z =
      Math.sin(performance.now() / 1400) * (still ? 0 : 0.05) +
      (balloon === null ? 0 : Math.sin(balloon * Math.PI * 4) * 0.12 * (1 - balloon))
    gifts[2].position.y = giftHome[2].y + (bird === null ? 0 : Math.abs(Math.sin(bird * Math.PI * 3)) * 0.18 * (1 - bird))
    gifts[2].rotation.y = giftHome[2].turn + (bird === null ? 0 : ease(bird) * Math.PI * 2)
    gifts[3].rotation.y = giftHome[3].turn + (crown === null ? 0 : ease(crown) * Math.PI * 2)
    const pop = progress('sky')
    props.sky.scale.setScalar(pop === null ? 1 : 1 + Math.sin(pop * Math.PI * 3) * 0.22 * (1 - pop))
    for (const burst of [hearts, confetti, papers, puffs]) burst.update(elapsed)
  }

  function render() {
    const time = still ? 1 : performance.now() / 1000
    const breath = Math.sin(time * 2) * 0.015
    const hop = progress('assistant') ?? 0
    const hopping = hop > 0
    const elapsed = Math.min((performance.now() - renderedAt) / 1000, 0.05)
    renderedAt = performance.now()
    animateEffects(elapsed)

    island.position.y = Math.sin(time * 0.8) * 0.04 - 0.12
    if (!drag) {
      spin += spinSpeed
      spinSpeed *= 0.92
      // 다 돌고 나면 가장 가까운 정면으로 돌아온다. 여러 바퀴 돌렸어도 거꾸로 풀지 않는다.
      if (Math.abs(spinSpeed) < 0.004) {
        const front = Math.round(spin / (Math.PI * 2)) * Math.PI * 2
        spin += (front - spin) * Math.min(1, still ? 1 : elapsed * 3)
      }
    }
    const turn = pointer.x * 0.22 + spin
    // 끄는 동안에는 손가락을 바로 따라가고, 움직임을 줄인 화면에서는 단번에 맞춘다.
    island.rotation.y += (turn - island.rotation.y) * (still ? 1 : drag ? 0.35 : 0.08)

    const { root, body, arms, eyes, sprout } = assistant
    root.position.y = 0.2 + (hopping ? Math.sin(hop * Math.PI) * 0.45 : 0)
    body.scale.set(1 - breath, 1 + breath, 1 - breath)
    if (hopping) body.scale.y *= 1 + 0.1 * Math.sin(hop * Math.PI * 2)
    body.rotation.z = scene === 'night' ? 0.05 : Math.sin(time) * 0.012
    // 고른 소품 쪽으로 고개를 돌린다.
    const chosen = gazing ? focusable.find(([target]) => target === focused)?.[1] : undefined
    const toward = chosen ? Math.atan2(chosen.position.x, chosen.position.z) * 0.45 : 0
    gaze = still ? toward : gaze + (toward - gaze) * Math.min(1, elapsed * 4)
    body.rotation.y = pointer.x * 0.15 + gaze
    arms.forEach((arm, index) => {
      arm.rotation.z = (index ? 1 : -1) * (0.5 + (hopping ? 1 : 0) + Math.sin(time * 2) * 0.05)
    })
    eyes.position.set(pointer.x * 0.025, -pointer.y * 0.02, 0)
    for (const eye of eyes.children) eye.scale.y = !still && time % 4 < 0.12 ? 0.12 : 1
    const droop = { morning: 0, rain: 0, busy: -0.35, night: 0.3 }[scene]
    sprout.rotation.z = Math.sin(time * 1.6) * 0.06 + droop
    // 비 오는 날에는 정령이 든 우산과 겹치지 않게 왼쪽에서 조금만 흔들린다.
    props.sky.position.x = scene === 'rain' ? -1.95 + Math.sin(time * 0.25) * 0.15 : -1.5 + Math.sin(time * 0.25) * 0.35
    props.skies.sun.rotation.z = time * 0.2
    props.skies.snow.rotation.z = Math.sin(time * 0.6) * 0.4
    assistant.wheel.rotation.z = -time * 1.5
    props.skies.rain.rotation.z = -0.25 + Math.sin(time * 0.9) * 0.08

    if (rain.visible) {
      drops.forEach(([x, offset, z], index) => {
        const y = 5 - ((offset + time * 4) % 5)
        rainPositions.setXYZ(index * 2, x, y, z)
        rainPositions.setXYZ(index * 2 + 1, x + 0.02, y + 0.16, z)
      })
      rainPositions.needsUpdate = true
    }
    if (snow.visible) {
      flakes.forEach(([x, offset, z], index) => {
        const y = 5 - ((offset + time * 0.6) % 5)
        flake.position.set(x + Math.sin(time * 0.8 + offset * 3) * 0.12, y, z)
        flake.updateMatrix()
        snow.setMatrixAt(index, flake.matrix)
      })
      snow.instanceMatrix.needsUpdate = true
    }
    renderer.render(world, camera)
  }

  function switchLamp(on: boolean) {
    lampOn = on
    props.shade.emissiveIntensity = on ? 0.9 : 0
    props.glow.intensity = on ? 9 : 0
  }

  function showSky() {
    for (const [name, object] of Object.entries(props.skies)) object.visible = name === sky
    // 비 오는 장면에서는 펼친 우산을 들므로 날씨 소품을 겹쳐 들지 않는다.
    snow.visible = assistant.scarf.visible = sky === 'snow' && scene !== 'rain'
    assistant.pinwheel.visible = sky === 'cloud' && scene !== 'rain'
  }

  function setSky(next: Sky) {
    if (next !== sky && !still) startedAt.sky = performance.now()
    sky = next
    showSky()
    render()
  }

  function setScene(next: Scene) {
    scene = next
    const light = LIGHT[next]
    sun.color.set(light.color)
    sun.intensity = light.sun
    skyLight.intensity = light.sky
    renderer.toneMappingExposure = light.exposure
    world.traverse((object) => {
      if (object instanceof THREE.Mesh && object.material instanceof THREE.MeshPhysicalMaterial) {
        object.material.envMapIntensity = next === 'night' ? 0.16 : 0.42
      }
    })
    switchLamp(next === 'night')
    rain.visible = assistant.umbrella.visible = next === 'rain'
    assistant.sprout.visible = next !== 'rain'
    stars.visible = assistant.closedEyes.visible = next === 'night'
    assistant.eyes.visible = next !== 'night'
    showSky()
    render()
  }

  function resize() {
    const { clientWidth: width, clientHeight: height } = container
    // 화면이 낮아 방을 숨긴 동안에는 보이지 않는 장면을 매 프레임 그리지 않는다.
    if (!width || !height) {
      renderer.setAnimationLoop(null)
      return
    }
    if (!still) renderer.setAnimationLoop(render)
    renderer.setSize(width, height, false)
    const narrow = width < 600
    camera.aspect = width / height
    const distance = narrow
      ? Math.max(10.2, 9.6 / camera.aspect)
      : Math.max(10.8, 11.2 / Math.min(camera.aspect, 1))
    camera.position.set(0, distance * 0.3, distance)
    camera.lookAt(0, narrow ? 0.95 : 1.1, 0)
    camera.updateProjectionMatrix()
    render()
  }

  function followPointer(event: PointerEvent) {
    // 손가락은 끌어서 돌리므로 위치로 기울이지 않는다. 기울이면 놓는 자리에 따라 방이 튄다.
    if (event.pointerType === 'touch') return
    pointer.x = (event.clientX / innerWidth) * 2 - 1
    pointer.y = (event.clientY / innerHeight) * 2 - 1
  }

  function startDrag(event: PointerEvent) {
    drag = { x: event.clientX, moved: 0 }
    spinSpeed = 0
    canvas.setPointerCapture(event.pointerId)
  }

  function moveDrag(event: PointerEvent) {
    if (!drag) return
    const distance = event.clientX - drag.x
    drag.x = event.clientX
    drag.moved += Math.abs(distance)
    const turn = (distance / Math.max(canvas.clientWidth, 1)) * Math.PI * 1.5
    spin += turn
    spinSpeed = turn
    if (still) render()
  }

  function endDrag() {
    if (!drag) return
    // 조금이라도 끌었으면 손을 뗄 때 물건을 누른 것으로 보지 않는다.
    dragged = drag.moved > DRAG_SLOP
    drag = null
    if (still) {
      spinSpeed = 0
      render()
    }
  }

  const targets: { object: THREE.Object3D; effect: Effect | 'lamp'; target?: RoomTarget; gift?: number }[] = [
    { object: assistant.root, effect: 'assistant', target: 'assistant' },
    { object: props.books, effect: 'books', target: 'diary' },
    { object: props.calendar, effect: 'calendar', target: 'event' },
    { object: props.plant, effect: 'plant', target: 'note' },
    { object: props.checklist, effect: 'checklist', target: 'todo' },
    { object: props.sky, effect: 'sky', target: 'weather' },
    { object: props.lamp, effect: 'lamp' },
    ...gifts.map((object, gift) => ({ object, effect: GIFT_EFFECTS[gift], gift })),
  ]
  const focusable: [RoomTarget, THREE.Object3D][] = [
    ['diary', props.books],
    ['event', props.calendar],
    ['note', props.plant],
    ['todo', props.checklist],
  ]
  const raycaster = new THREE.Raycaster()

  function tap(event: MouseEvent) {
    if (dragged) {
      dragged = false
      return
    }
    const bounds = canvas.getBoundingClientRect()
    const point = new THREE.Vector2(
      ((event.clientX - bounds.left) / bounds.width) * 2 - 1,
      1 - ((event.clientY - bounds.top) / bounds.height) * 2,
    )
    raycaster.setFromCamera(point, camera)
    const hits = targets.flatMap((item) => {
      const [hit] = item.object.visible ? raycaster.intersectObject(item.object, true) : []
      return hit ? [{ distance: hit.distance, item }] : []
    })
    const nearest = hits.sort((left, right) => left.distance - right.distance)[0]?.item
    if (!nearest) return
    if (nearest.target) onTap(nearest.target)
    if (nearest.gift !== undefined) {
      play(nearest.effect as Effect)
      onGift(nearest.gift)
    }
    if (nearest.effect === 'lamp') {
      switchLamp(!lampOn)
      render()
    } else if (nearest.effect === 'sky') {
      // 비서와 기록 소품의 반응은 화면이 hop()과 focus()로 부른다.
      play(nearest.effect)
    }
  }

  canvas.addEventListener('click', tap)
  canvas.addEventListener('pointerdown', startDrag)
  canvas.addEventListener('pointermove', moveDrag)
  canvas.addEventListener('pointerup', endDrag)
  canvas.addEventListener('pointercancel', endDrag)
  addEventListener('pointermove', followPointer)
  const observer = new ResizeObserver(resize)
  observer.observe(container)
  resize()

  return {
    setScene,
    setSky,
    setGifts(next) {
      shown = next
      render()
    },
    setColor(id) {
      const color = assistantColor(id)
      const { skin, belly, feet } = assistant.surfaces
      skin.color.set(color.skin)
      skin.sheenColor.set(color.sheen)
      belly.color.set(color.belly)
      feet.color.set(color.feet)
      render()
    },
    hop: () => play('assistant'),
    celebrate,
    focus,
    dispose() {
      renderer.setAnimationLoop(null)
      observer.disconnect()
      removeEventListener('pointermove', followPointer)
      world.traverse((object) => {
        if (!(object instanceof THREE.Mesh || object instanceof THREE.Points || object instanceof THREE.LineSegments)) return
        object.geometry.dispose()
        for (const surface of [object.material].flat()) surface.dispose()
      })
      environment.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
      canvas.remove()
    },
  }
}
