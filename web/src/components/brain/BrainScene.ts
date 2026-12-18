import * as THREE from "three";
import type { MeshData } from "../../lib/meshes";

/*
 * Cena do cérebro do topo do site. Usa as malhas reais do notebook (marching cubes do caso BraTS):
 * - córtex: casca translúcida com brilho de borda (fresnel), fatias axiais e um feixe de varredura
 *   que sobe e desce, como um corte de ressonância percorrendo o volume;
 * - nuvem de pontos sobre a superfície, cintilando;
 * - sub-regiões do tumor por dentro, com pulso suave e destaque individual.
 */

const brainVertex = /* glsl */ `
  uniform float uTime;
  varying vec3 vNormal;
  varying vec3 vView;
  varying vec3 vLocal;
  void main() {
    vLocal = position;
    // "respiração": deslocamento mínimo ao longo da normal, em onda que desce o eixo axial
    vec3 p = position + normal * 0.0035 * sin(uTime * 1.4 + position.z * 26.0);
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vView = -mv.xyz;
    gl_Position = projectionMatrix * mv;
  }
`;

const brainFragment = /* glsl */ `
  uniform float uTime;
  uniform float uScan;
  uniform float uFocus;
  uniform vec3 uColor;
  uniform vec3 uHot;
  varying vec3 vNormal;
  varying vec3 vView;
  varying vec3 vLocal;
  void main() {
    float facing = abs(dot(normalize(vNormal), normalize(vView)));
    float rim = pow(1.0 - facing, 2.6);
    // fatias axiais finas (como cortes de RM empilhados)
    float slice = abs(fract(vLocal.z * 34.0) - 0.5);
    float lines = 1.0 - smoothstep(0.0, 0.07, slice);
    // feixe de varredura
    float band = exp(-pow((vLocal.z - uScan) * 18.0, 2.0));
    vec3 color = uColor * (0.18 + rim * 1.25) + uColor * lines * 0.22 + mix(uColor, uHot, 0.35) * band * 0.9;
    float alpha = (0.05 + rim * 0.8 + lines * 0.12 + band * 0.55) * uFocus;
    gl_FragColor = vec4(color, clamp(alpha, 0.0, 1.0));
  }
`;

const pointsVertex = /* glsl */ `
  uniform float uTime;
  uniform float uPixel;
  attribute float aSeed;
  varying float vTwinkle;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vTwinkle = 0.35 + 0.65 * pow(0.5 + 0.5 * sin(uTime * (0.6 + aSeed * 1.8) + aSeed * 40.0), 6.0);
    gl_PointSize = uPixel * (1.4 + vTwinkle * 2.2) / -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

const pointsFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uFocus;
  varying float vTwinkle;
  void main() {
    float d = length(gl_PointCoord - 0.5);
    float a = smoothstep(0.5, 0.0, d) * vTwinkle * 0.8 * uFocus;
    gl_FragColor = vec4(uColor, a);
  }
`;

const tumorVertex = /* glsl */ `
  uniform float uTime;
  uniform float uPulse;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    vec3 p = position + normal * uPulse * 0.006 * (0.5 + 0.5 * sin(uTime * 2.2));
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vView = -mv.xyz;
    gl_Position = projectionMatrix * mv;
  }
`;

const tumorFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uGlow;
  varying vec3 vNormal;
  varying vec3 vView;
  void main() {
    vec3 n = normalize(vNormal);
    float facing = abs(dot(n, normalize(vView)));
    float light = 0.45 + 0.55 * max(dot(n, normalize(vec3(0.4, 0.8, 0.6))), 0.0);
    float rim = pow(1.0 - facing, 2.0);
    vec3 color = uColor * light + uColor * rim * (0.6 + uGlow);
    gl_FragColor = vec4(color, uOpacity);
  }
`;

type Region = { id: string; mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; opacity: number };

export class BrainScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(32, 1, 0.1, 20);
  private pivot = new THREE.Group();
  private model = new THREE.Group();
  private brainMaterial: THREE.ShaderMaterial;
  private pointsMaterial: THREE.ShaderMaterial;
  private regions: Region[] = [];
  private clock = new THREE.Clock();
  private running = false;
  private disposed = false;

  // interação
  private tilt = new THREE.Vector2();
  private tiltTarget = new THREE.Vector2();
  private yaw = 0.5;
  private yawVelocity = 0;
  private dragging = false;
  private lastX = 0;
  private focusId: string | null = null;
  private scroll = 0;
  private reduced: boolean;

  constructor(canvas: HTMLCanvasElement, reducedMotion: boolean) {
    this.reduced = reducedMotion;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, window.matchMedia("(pointer: coarse)").matches ? 1.5 : 2));
    this.renderer.setClearColor(0x000000, 0);
    this.camera.position.set(0, 0.05, 3.1);

    const mint = new THREE.Color("#8ef0c8");
    this.brainMaterial = new THREE.ShaderMaterial({
      vertexShader: brainVertex,
      fragmentShader: brainFragment,
      uniforms: {
        uTime: { value: 0 },
        uScan: { value: 0 },
        uFocus: { value: 1 },
        uColor: { value: mint },
        uHot: { value: new THREE.Color("#ffffff") },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    this.pointsMaterial = new THREE.ShaderMaterial({
      vertexShader: pointsVertex,
      fragmentShader: pointsFragment,
      uniforms: { uTime: { value: 0 }, uPixel: { value: 2 }, uColor: { value: new THREE.Color("#c9ffe9") }, uFocus: { value: 1 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });

    // O volume é z-y-x com z axial; giramos para que o eixo superior do paciente aponte para cima.
    this.model.rotation.x = -Math.PI / 2;
    this.pivot.add(this.model);
    this.scene.add(this.pivot);
  }

  setMeshes(meshes: MeshData[], spacing: [number, number, number], shape: [number, number, number]) {
    const [nz, ny, nx] = shape;
    const [sz, sy, sx] = spacing;
    const extent = new THREE.Vector3(nx * sx, ny * sy, nz * sz);
    extent.divideScalar(Math.max(extent.x, extent.y, extent.z));
    this.model.scale.copy(extent).multiplyScalar(1.5);

    meshes.forEach((data) => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.BufferAttribute(data.positions, 3));
      geometry.setIndex(new THREE.BufferAttribute(data.indices, 1));
      geometry.computeVertexNormals();

      if (data.id === "cerebro") {
        const shell = new THREE.Mesh(geometry, this.brainMaterial);
        shell.renderOrder = 2;
        this.model.add(shell);
        // uma partícula a cada 3 vértices basta para desenhar a superfície
        const all = data.positions;
        const count = Math.floor(all.length / 9);
        const pts = new Float32Array(count * 3);
        const seeds = new Float32Array(count);
        for (let i = 0; i < count; i++) {
          pts.set(all.subarray(i * 9, i * 9 + 3), i * 3);
          seeds[i] = Math.abs((Math.sin(i * 12.9898) * 43758.5453) % 1);
        }
        const cloud = new THREE.BufferGeometry();
        cloud.setAttribute("position", new THREE.BufferAttribute(pts, 3));
        cloud.setAttribute("aSeed", new THREE.BufferAttribute(seeds, 1));
        const points = new THREE.Points(cloud, this.pointsMaterial);
        points.renderOrder = 3;
        this.model.add(points);
        return;
      }

      const opacity = data.id === "edema" ? 0.38 : 0.95;
      const material = new THREE.ShaderMaterial({
        vertexShader: tumorVertex,
        fragmentShader: tumorFragment,
        uniforms: {
          uTime: { value: 0 },
          uPulse: { value: data.id === "edema" ? 0.6 : 1 },
          uColor: { value: new THREE.Color(data.cor) },
          uOpacity: { value: opacity },
          uGlow: { value: 0 },
        },
        transparent: true,
        depthWrite: data.id !== "edema",
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.renderOrder = data.id === "edema" ? 1 : 0;
      this.model.add(mesh);
      this.regions.push({ id: data.id, mesh, opacity });
    });

    // centraliza o modelo pelo cérebro (a malha local já é centrada no volume)
    const box = new THREE.Box3().setFromObject(this.model);
    const center = box.getCenter(new THREE.Vector3());
    this.model.position.sub(center);
  }

  /** Destaca uma sub-região do tumor (ou nenhuma) e esmaece as demais. */
  focus(id: string | null) {
    this.focusId = id;
  }

  setScroll(progress: number) {
    this.scroll = Math.min(Math.max(progress, 0), 1);
  }

  pointerMove(nx: number, ny: number) {
    this.tiltTarget.set(nx, ny);
  }

  pointerDown(x: number) {
    this.dragging = true;
    this.lastX = x;
    this.yawVelocity = 0;
  }

  pointerDrag(x: number) {
    if (!this.dragging) return;
    const dx = x - this.lastX;
    this.lastX = x;
    this.yawVelocity = dx * 0.006;
    this.yaw += this.yawVelocity;
  }

  pointerUp() {
    this.dragging = false;
  }

  resize(width: number, height: number) {
    if (!width || !height) return;
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    // em telas estreitas afasta a câmera para o cérebro caber inteiro
    this.camera.position.z = width / height < 0.9 ? 3.5 : 3.05;
    this.camera.updateProjectionMatrix();
    this.pointsMaterial.uniforms.uPixel.value = height * this.renderer.getPixelRatio() * 0.0042;
  }

  start() {
    if (this.running || this.disposed) return;
    this.running = true;
    this.clock.getDelta();
    this.renderer.setAnimationLoop(this.loop);
  }

  stop() {
    this.running = false;
    this.renderer.setAnimationLoop(null);
  }

  /** Um quadro estático (movimento reduzido ou primeiro desenho). */
  renderOnce() {
    this.update(0);
    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    this.disposed = true;
    this.stop();
    this.scene.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.Points) {
        object.geometry.dispose();
        (object.material as THREE.Material).dispose();
      }
    });
    this.renderer.dispose();
  }

  private loop = () => {
    const dt = Math.min(this.clock.getDelta(), 0.05);
    this.update(dt);
    this.renderer.render(this.scene, this.camera);
  };

  private update(dt: number) {
    const time = this.clock.elapsedTime;
    const ease = 1 - Math.pow(0.0015, dt);

    // giro: arrasto com inércia; sem arrasto, rotação lenta automática
    if (!this.dragging) {
      this.yawVelocity *= Math.pow(0.04, dt);
      const auto = this.reduced ? 0 : 0.18 * dt;
      this.yaw += this.yawVelocity + auto;
    }
    this.tilt.lerp(this.tiltTarget, ease * 0.6);

    this.pivot.rotation.y = this.yaw + this.tilt.x * 0.35 + this.scroll * 1.6;
    this.pivot.rotation.x = 0.18 - this.tilt.y * 0.22 + this.scroll * 0.35;
    const scale = 1 - this.scroll * 0.18;
    this.pivot.scale.setScalar(scale);
    this.pivot.position.y = Math.sin(time * 0.8) * 0.025 * (this.reduced ? 0 : 1);

    const brain = this.brainMaterial.uniforms;
    brain.uTime.value = time;
    brain.uScan.value = this.reduced ? 0.1 : Math.sin(time * 0.55) * 0.42;
    const focusTarget = this.focusId ? 0.45 : 1;
    brain.uFocus.value += (focusTarget - brain.uFocus.value) * ease;
    this.pointsMaterial.uniforms.uTime.value = time;
    this.pointsMaterial.uniforms.uFocus.value = brain.uFocus.value;

    this.regions.forEach((region) => {
      const u = region.mesh.material.uniforms;
      u.uTime.value = this.reduced ? 0 : time;
      const active = this.focusId === region.id;
      const dimmed = this.focusId !== null && !active;
      const opacity = dimmed ? 0.07 : active ? Math.max(region.opacity, 0.9) : region.opacity;
      u.uOpacity.value += (opacity - u.uOpacity.value) * ease;
      u.uGlow.value += ((active ? 1.4 : 0) - u.uGlow.value) * ease;
    });
  }
}
