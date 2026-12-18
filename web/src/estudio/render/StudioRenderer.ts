import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { gsap } from "../../lib/motion";
import { sliceFragment, sliceVertex, volumeFragment, volumeVertex } from "./studioShaders";
import type { CameraPreset, MeshData, StudioState, StudioVolume, Vec3 } from "../types";

const AXIS_TINTS = { sagittal: "#eb6263", coronal: "#0aac23", axial: "#338ced" } as const;
const CUT_CODES = { nenhum: 0, ortogonal: 0, obliquo: 1, caixa: 2, esfera: 3, octante: 4 } as const;
const MESH_LABEL: Record<string, keyof StudioState["labelOn"] | null> = { edema: "edema", realcante: "realcante", necrose: "necrose", cerebro: null };

const planeNormal = (azimuth: number, elevation: number) => {
  const az = THREE.MathUtils.degToRad(azimuth);
  const el = THREE.MathUtils.degToRad(elevation);
  return new THREE.Vector3(Math.cos(el) * Math.cos(az), Math.cos(el) * Math.sin(az), Math.sin(el));
};

const makeTexture3D = (data: Uint8Array, [nz, ny, nx]: Vec3, linear: boolean) => {
  const texture = new THREE.Data3DTexture(data, nx, ny, nz);
  texture.format = THREE.RedFormat;
  texture.type = THREE.UnsignedByteType;
  texture.minFilter = texture.magFilter = linear ? THREE.LinearFilter : THREE.NearestFilter;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
};

/**
 * Cena do Estúdio. O grupo `volume` vive no espaço local [-0,5; 0,5]³, escalado pela proporção física
 * em mm e girado para o polo superior (z local) apontar para cima na tela.
 */
export class StudioRenderer {
  readonly renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(32, 1, 0.01, 50);
  private controls: OrbitControls;
  private group = new THREE.Group();
  private shared: Record<string, THREE.IUniform>;
  private volumeMaterial: THREE.ShaderMaterial;
  private volumeMesh: THREE.Mesh;
  private slices: Record<keyof typeof AXIS_TINTS, THREE.Mesh>;
  private meshGroup = new THREE.Group();
  private meshes: { data: MeshData; mesh: THREE.Mesh<THREE.BufferGeometry, THREE.MeshStandardMaterial> }[] = [];
  private volumeTexture: THREE.Data3DTexture;
  private labelTexture: THREE.Data3DTexture;
  private lutTexture: THREE.DataTexture;
  private resizeObserver: ResizeObserver;
  private forma: Vec3 = [2, 2, 2];
  private interactive = false;
  private baseSteps: number;

  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: false, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    this.renderer.setClearColor(0x000000, 0);
    this.renderer.localClippingEnabled = true;
    host.appendChild(this.renderer.domElement);

    this.camera.position.set(1.55, 0.75, 1.7);
    this.scene.add(this.camera);
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(1, 1.5, 2);
    this.camera.add(key);
    this.scene.add(new THREE.AmbientLight(0xffffff, 0.55));

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.08;
    this.controls.minDistance = 0.5;
    this.controls.maxDistance = 5;
    this.controls.autoRotateSpeed = 0.7;
    // Qualidade adaptativa: menos passos de raymarching enquanto o usuário arrasta
    this.baseSteps = window.innerWidth < 768 ? 180 : 320;
    this.controls.addEventListener("start", () => (this.interactive = true));
    this.controls.addEventListener("end", () => (this.interactive = false));

    this.group.rotation.x = -Math.PI / 2;
    this.scene.add(this.group);

    this.volumeTexture = makeTexture3D(new Uint8Array(8), [2, 2, 2], true);
    this.labelTexture = makeTexture3D(new Uint8Array(8), [2, 2, 2], false);
    this.lutTexture = new THREE.DataTexture(new Uint8Array(256 * 4), 256, 1, THREE.RGBAFormat);
    this.lutTexture.minFilter = this.lutTexture.magFilter = THREE.LinearFilter;

    this.shared = {
      uVolume: { value: this.volumeTexture },
      uLabels: { value: this.labelTexture },
      uLut: { value: this.lutTexture },
      uWindowCenter: { value: 0.5 },
      uWindowWidth: { value: 1 },
      uLabelMode: { value: 1 },
      uLabelOn: { value: new THREE.Vector3(1, 1, 1) },
    };

    this.volumeMaterial = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: {
        ...this.shared,
        uCameraLocal: { value: new THREE.Vector3() },
        uMode: { value: 1 },
        uSteps: { value: this.baseSteps },
        uOpacity: { value: 0.6 },
        uThreshold: { value: 0.1 },
        uIso: { value: 0.35 },
        uTexel: { value: new THREE.Vector3(0.5, 0.5, 0.5) },
        uScale: { value: new THREE.Vector3(1, 1, 1) },
        uCutMode: { value: 0 },
        uCap: { value: true },
        uPlaneN: { value: new THREE.Vector3(1, 0, 0) },
        uPlaneD: { value: 0 },
        uBoxMin: { value: new THREE.Vector3(-0.5, -0.5, -0.5) },
        uBoxMax: { value: new THREE.Vector3(0.5, 0.5, 0.5) },
        uCenter: { value: new THREE.Vector3() },
        uRadius: { value: 0.2 },
        uOctSign: { value: new THREE.Vector3(1, 1, 1) },
      },
      vertexShader: volumeVertex,
      fragmentShader: volumeFragment,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      premultipliedAlpha: true,
    });
    this.volumeMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), this.volumeMaterial);
    this.volumeMesh.renderOrder = 2;
    this.group.add(this.volumeMesh);

    const plane = new THREE.PlaneGeometry(1, 1);
    const sliceMaterial = (axis: number, tint: string) =>
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: { ...this.shared, uWorldToVolume: { value: new THREE.Matrix4() }, uTint: { value: new THREE.Color(tint) }, uAxis: { value: axis } },
        vertexShader: sliceVertex,
        fragmentShader: sliceFragment,
        side: THREE.DoubleSide,
        transparent: true,
        premultipliedAlpha: true,
      });
    this.slices = {
      sagittal: new THREE.Mesh(plane, sliceMaterial(0, AXIS_TINTS.sagittal)),
      coronal: new THREE.Mesh(plane, sliceMaterial(1, AXIS_TINTS.coronal)),
      axial: new THREE.Mesh(plane, sliceMaterial(2, AXIS_TINTS.axial)),
    };
    this.slices.sagittal.rotation.y = Math.PI / 2;
    this.slices.coronal.rotation.x = Math.PI / 2;
    Object.values(this.slices).forEach((m) => {
      m.renderOrder = 3;
      this.group.add(m);
    });

    this.group.add(this.meshGroup);
    this.group.add(
      new THREE.LineSegments(
        new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)),
        new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.12 }),
      ),
    );

    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(host);
    this.resize();
    this.renderer.setAnimationLoop(this.loop);
  }

  /* ------------------------------------------------------------- dados */

  setVolume(volume: StudioVolume) {
    this.forma = volume.forma;
    const [nz, ny, nx] = volume.forma;
    const [sz, sy, sx] = volume.spacing;
    const extent = new THREE.Vector3(nx * sx, ny * sy, nz * sz);
    extent.divideScalar(Math.max(extent.x, extent.y, extent.z));
    this.group.scale.copy(extent);
    this.group.updateMatrixWorld(true);
    const worldToVolume = this.group.matrixWorld.clone().invert();
    Object.values(this.slices).forEach((m) => ((m.material as THREE.ShaderMaterial).uniforms.uWorldToVolume.value = worldToVolume));

    this.volumeTexture.dispose();
    this.volumeTexture = makeTexture3D(volume.data, volume.forma, true);
    this.shared.uVolume.value = this.volumeTexture;
    this.setLabels(volume.labels);

    const u = this.volumeMaterial.uniforms;
    u.uTexel.value.set(1 / nx, 1 / ny, 1 / nz);
    u.uScale.value.copy(extent);
    this.setMeshes([]);
  }

  /** Troca só os voxels (mesmo tamanho): usado quando o filtro muda. */
  setData(data: Uint8Array) {
    const [nz, ny, nx] = this.forma;
    if (data.length !== nx * ny * nz) return;
    this.volumeTexture.image.data = data;
    this.volumeTexture.needsUpdate = true;
  }

  setLabels(labels: Uint8Array | null) {
    this.labelTexture.dispose();
    const [nz, ny, nx] = this.forma;
    this.labelTexture = makeTexture3D(labels ?? new Uint8Array(nx * ny * nz), this.forma, false);
    this.shared.uLabels.value = this.labelTexture;
  }

  setLut(lut: number[][]) {
    const data = this.lutTexture.image.data as Uint8Array;
    lut.forEach(([r, g, b], i) => data.set([r, g, b, 255], i * 4));
    this.lutTexture.needsUpdate = true;
  }

  setMeshes(list: MeshData[]) {
    this.meshes.forEach(({ mesh }) => {
      mesh.geometry.dispose();
      mesh.material.dispose();
      this.meshGroup.remove(mesh);
    });
    this.meshes = list.map((data) => {
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.BufferAttribute(data.positions, 3));
      geometry.setIndex(new THREE.BufferAttribute(data.indices, 1));
      geometry.computeVertexNormals();
      const brain = data.id === "cerebro";
      const material = new THREE.MeshStandardMaterial({
        color: data.cor,
        roughness: brain ? 0.9 : 0.45,
        metalness: 0,
        transparent: true,
        opacity: brain ? 0.12 : 0.85,
        depthWrite: !brain,
        side: THREE.DoubleSide,
      });
      // Faces internas mais escuras: onde um plano corta a malha, o interior fica legível
      material.onBeforeCompile = (shader) => {
        shader.fragmentShader = shader.fragmentShader.replace(
          "#include <dithering_fragment>",
          "#include <dithering_fragment>\n  if (!gl_FrontFacing) gl_FragColor.rgb *= 0.38;",
        );
      };
      const mesh = new THREE.Mesh(geometry, material);
      mesh.renderOrder = brain ? 1 : 0;
      this.meshGroup.add(mesh);
      return { data, mesh };
    });
  }

  /* ------------------------------------------------------------- estado */

  apply(state: StudioState) {
    const s = this.shared;
    s.uWindowCenter.value = state.windowCenter;
    s.uWindowWidth.value = state.windowWidth;
    s.uLabelMode.value = { off: 0, tint: 1, only: 2 }[state.labelMode];
    s.uLabelOn.value.set(+state.labelOn.edema, +state.labelOn.realcante, +state.labelOn.necrose);

    const u = this.volumeMaterial.uniforms;
    u.uMode.value = { mip: 0, dvr: 1, iso: 2, malha: 1 }[state.renderMode];
    u.uOpacity.value = state.opacity;
    u.uThreshold.value = state.threshold;
    u.uIso.value = state.isoLevel;

    // Corte (no espaço local, x y z)
    const { cut, slices } = state;
    const center = new THREE.Vector3(slices.sagittal - 0.5, slices.coronal - 0.5, slices.axial - 0.5);
    const normal = planeNormal(cut.plane.azimuth, cut.plane.elevation);
    u.uCutMode.value = CUT_CODES[cut.mode];
    u.uCap.value = cut.cap;
    u.uPlaneN.value.copy(normal);
    u.uPlaneD.value = cut.plane.offset;
    u.uBoxMin.value.set(cut.boxMin[0] - 0.5, cut.boxMin[1] - 0.5, cut.boxMin[2] - 0.5);
    u.uBoxMax.value.set(cut.boxMax[0] - 0.5, cut.boxMax[1] - 0.5, cut.boxMax[2] - 0.5);
    u.uCenter.value.copy(center);
    u.uRadius.value = cut.sphereRadius;
    u.uOctSign.value.set(...cut.octantFlip);

    // Fatias
    this.slices.sagittal.position.x = slices.sagittal - 0.5;
    this.slices.coronal.position.y = slices.coronal - 0.5;
    this.slices.axial.position.z = slices.axial - 0.5;
    const ortho = cut.mode === "ortogonal";
    Object.values(this.slices).forEach((m) => (m.visible = state.showSlices || ortho));

    // Visibilidade: no modo "malha" e no corte ortogonal o volume sai e as malhas entram
    const meshMode = state.renderMode === "malha";
    this.volumeMesh.visible = !meshMode && !ortho;
    this.meshGroup.visible = meshMode || (ortho && this.meshes.length > 0);
    const clipping = this.meshClipping(state, center, normal);
    this.meshes.forEach(({ data, mesh }) => {
      const label = MESH_LABEL[data.id];
      mesh.visible = data.id === "cerebro" ? state.showBrainMesh && meshMode : label ? state.labelOn[label] : true;
      // Camadas aninhadas: cérebro fantasma, edema translúcido, núcleo (realçante + necrose) sólido
      const opacity = { cerebro: 0.12, edema: state.meshOpacity * 0.45 }[data.id] ?? state.meshOpacity;
      mesh.material.opacity = opacity;
      mesh.material.transparent = opacity < 0.99;
      mesh.material.depthWrite = opacity > 0.95;
      mesh.material.clippingPlanes = clipping.planes;
      mesh.material.clipIntersection = clipping.intersection;
    });

    this.controls.autoRotate = state.autoRotate;
  }

  /** Planos de recorte equivalentes ao corte do shader (a esfera não tem equivalente com planos). */
  private meshClipping(state: StudioState, center: THREE.Vector3, normal: THREE.Vector3) {
    const local: THREE.Plane[] = [];
    let intersection = false;
    const { cut } = state;
    if (cut.mode === "obliquo") local.push(new THREE.Plane(normal.clone().negate(), cut.plane.offset));
    if (cut.mode === "caixa") {
      for (let a = 0; a < 3; a++) {
        const axis = new THREE.Vector3().setComponent(a, 1);
        local.push(new THREE.Plane(axis.clone(), -(cut.boxMin[a] - 0.5)));
        local.push(new THREE.Plane(axis.clone().negate(), cut.boxMax[a] - 0.5));
      }
    }
    if (cut.mode === "octante") {
      intersection = true;
      for (let a = 0; a < 3; a++) {
        const sign = cut.octantFlip[a];
        local.push(new THREE.Plane(new THREE.Vector3().setComponent(a, -sign), sign * center.getComponent(a)));
      }
    }
    this.group.updateMatrixWorld(true);
    return { planes: local.map((p) => p.applyMatrix4(this.group.matrixWorld)), intersection };
  }

  /** Transição GSAP ao trocar de corte: o corte "abre" a partir do estado sem recorte. */
  revealCut(state: StudioState) {
    const u = this.volumeMaterial.uniforms;
    gsap.killTweensOf([u.uRadius, u.uPlaneD, u.uBoxMin.value, u.uBoxMax.value, u.uCenter.value]);
    const d = { duration: 0.9, ease: "expo.out" };
    const [fx, fy, fz] = state.cut.octantFlip;
    if (state.cut.mode === "esfera") gsap.from(u.uRadius, { value: 0, ...d });
    if (state.cut.mode === "obliquo") gsap.from(u.uPlaneD, { value: 0.9, ...d });
    if (state.cut.mode === "caixa") {
      gsap.from(u.uBoxMin.value, { x: -0.5, y: -0.5, z: -0.5, ...d });
      gsap.from(u.uBoxMax.value, { x: 0.5, y: 0.5, z: 0.5, ...d });
    }
    if (state.cut.mode === "octante") gsap.from(u.uCenter.value, { x: 0.5 * fx, y: 0.5 * fy, z: 0.5 * fz, ...d });
  }

  /** Entrada: a câmera chega de longe e desacelera. */
  intro() {
    gsap.from(this.camera.position, { x: 3.4, y: 2.4, z: 3.8, duration: 1.8, ease: "expo.out" });
  }

  /* ------------------------------------------------------------- câmera */

  flyTo(preset: CameraPreset, lesion: Vec3 = [0.5, 0.5, 0.5]) {
    const target = new THREE.Vector3();
    let position: THREE.Vector3;
    if (preset === "lesao") {
      const [z, y, x] = lesion;
      target.set(x - 0.5, y - 0.5, z - 0.5).applyMatrix4(this.group.matrixWorld);
      const dir = this.camera.position.clone().sub(this.controls.target).normalize();
      position = target.clone().add(dir.multiplyScalar(1.1));
    } else {
      position = {
        perspectiva: new THREE.Vector3(1.55, 0.75, 1.7),
        superior: new THREE.Vector3(0.001, 2.4, 0.02),
        anterior: new THREE.Vector3(0, 0.15, 2.4),
        lateral: new THREE.Vector3(2.4, 0.15, 0),
      }[preset];
    }
    gsap.timeline({ defaults: { duration: 1.1, ease: "expo.inOut" } })
      .to(this.camera.position, { x: position.x, y: position.y, z: position.z }, 0)
      .to(this.controls.target, { x: target.x, y: target.y, z: target.z }, 0);
  }

  screenshot(): string {
    this.renderer.render(this.scene, this.camera);
    return this.renderer.domElement.toDataURL("image/png");
  }

  dispose() {
    this.renderer.setAnimationLoop(null);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.scene.traverse((o) => {
      if (o instanceof THREE.Mesh || o instanceof THREE.LineSegments) {
        o.geometry.dispose();
        (o.material as THREE.Material).dispose();
      }
    });
    this.volumeTexture.dispose();
    this.labelTexture.dispose();
    this.lutTexture.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  /* ------------------------------------------------------------- laço */

  private cameraLocal = new THREE.Vector3();

  private loop = () => {
    this.controls.update();
    this.volumeMaterial.uniforms.uSteps.value = this.interactive ? Math.round(this.baseSteps * 0.55) : this.baseSteps;
    this.cameraLocal.copy(this.camera.position);
    this.volumeMesh.worldToLocal(this.cameraLocal);
    this.volumeMaterial.uniforms.uCameraLocal.value.copy(this.cameraLocal);
    this.renderer.render(this.scene, this.camera);
  };

  private resize() {
    const { clientWidth: w, clientHeight: h } = this.host;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }
}
