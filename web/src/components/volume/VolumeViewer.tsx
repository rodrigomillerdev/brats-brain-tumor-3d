import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { gsap, prefersReducedMotion } from "../../lib/motion";
import type { LoadedManifest } from "../../lib/volume";
import { raymarchFragment, raymarchVertex, sliceFragment, sliceVertex } from "./volumeShaders";
import { AXIS_COLORS, clipNormal, type SliceAxis, type ViewerSettings } from "./types";

type Props = {
  manifest: LoadedManifest;
  volume: Uint8Array | null;
  labels: Uint8Array | null;
  settings: ViewerSettings;
  resetSignal: number;
};

type SceneRefs = {
  renderer: THREE.WebGLRenderer;
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  shared: Record<string, THREE.IUniform>;
  raymarch: THREE.ShaderMaterial;
  volumeMesh: THREE.Mesh;
  slices: Record<SliceAxis, THREE.Mesh>;
  oblique: THREE.Mesh;
  volumeTexture: THREE.Data3DTexture;
  labelTexture: THREE.Data3DTexture;
  lutTexture: THREE.DataTexture;
  /** pede um novo quadro (o laço só desenha quando algo mudou) */
  invalidate: () => void;
};

const INITIAL_CAMERA = new THREE.Vector3(1.55, 0.75, 1.7);

const makeTexture3D = (data: Uint8Array, nx: number, ny: number, nz: number, linear: boolean) => {
  const texture = new THREE.Data3DTexture(data, nx, ny, nz);
  texture.format = THREE.RedFormat;
  texture.type = THREE.UnsignedByteType;
  texture.minFilter = texture.magFilter = linear ? THREE.LinearFilter : THREE.NearestFilter;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
};

const hasWebGL2 = () => {
  try {
    return Boolean(document.createElement("canvas").getContext("webgl2"));
  } catch {
    return false;
  }
};

export const VolumeViewer = ({ manifest, volume, labels, settings, resetSignal }: Props) => {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<SceneRefs | null>(null);
  const [supported] = useState(hasWebGL2);
  const [nz, ny, nx] = manifest.forma;

  /* ---------- 1. Monta a cena uma vez por forma de volume ---------- */
  useEffect(() => {
    const host = hostRef.current;
    if (!host || !supported) return;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    // telas de toque: menos pixels por quadro para a rolagem não engasgar
    const coarse = window.matchMedia("(pointer: coarse)").matches;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, coarse ? 1.25 : 1.75));
    renderer.setClearColor(0x000000, 0);
    host.appendChild(renderer.domElement);
    renderer.domElement.setAttribute("aria-label", "Volume 3D de ressonância magnética; arraste para girar, role para aproximar, botão direito para deslocar");
    renderer.domElement.setAttribute("role", "img");

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, 0.01, 50);
    camera.position.copy(INITIAL_CAMERA);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 0.7;
    controls.maxDistance = 5;
    controls.autoRotateSpeed = 0.8;
    // OrbitControls põe touch-action:none no canvas; com pan-y o dedo na vertical rola a página
    // e na horizontal gira o volume.
    renderer.domElement.style.touchAction = "pan-y";

    // Zoom pela roda só depois de um clique no canvas: assim a página continua rolando por cima do 3D
    controls.enableZoom = false;
    const armZoom = (event: PointerEvent) => {
      // no toque não há roda: o zoom armado só prenderia a rolagem
      if (event.pointerType === "touch") return;
      controls.enableZoom = true;
      host.setAttribute("data-lenis-prevent-wheel", "");
      host.dataset.zoom = "on";
    };
    const disarmZoom = () => {
      controls.enableZoom = false;
      host.removeAttribute("data-lenis-prevent-wheel");
      host.dataset.zoom = "off";
    };
    renderer.domElement.addEventListener("pointerdown", armZoom);
    renderer.domElement.addEventListener("pointerleave", disarmZoom);

    // Grupo no espaço físico: proporção em mm e eixo z (superior) apontando para cima na tela
    const [sz, sy, sx] = manifest.spacing_mm;
    const extent = new THREE.Vector3(nx * sx, ny * sy, nz * sz);
    extent.divideScalar(Math.max(extent.x, extent.y, extent.z));
    const group = new THREE.Group();
    group.rotation.x = -Math.PI / 2;
    group.scale.copy(extent);
    scene.add(group);
    group.updateMatrixWorld(true);

    const volumeTexture = makeTexture3D(new Uint8Array(nx * ny * nz), nx, ny, nz, true);
    const labelTexture = makeTexture3D(new Uint8Array(nx * ny * nz), nx, ny, nz, false);
    const lutTexture = new THREE.DataTexture(new Uint8Array(256 * 4), 256, 1, THREE.RGBAFormat);
    lutTexture.minFilter = lutTexture.magFilter = THREE.LinearFilter;

    // Uniforms compartilhados por referência entre volume e todas as fatias
    const shared: Record<string, THREE.IUniform> = {
      uVolume: { value: volumeTexture },
      uLabels: { value: labelTexture },
      uLut: { value: lutTexture },
      uWindowCenter: { value: 0.5 },
      uWindowWidth: { value: 1 },
      uShowLabels: { value: false },
    };

    const raymarch = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: {
        ...shared,
        uCameraLocal: { value: new THREE.Vector3() },
        uMode: { value: 1 },
        uSteps: { value: window.innerWidth < 768 ? 160 : 300 },
        uOpacity: { value: 0.5 },
        uThreshold: { value: 0.1 },
        uClip: { value: false },
        uClipNormal: { value: new THREE.Vector3(1, 0, 0) },
        uClipOffset: { value: 0 },
      },
      vertexShader: raymarchVertex,
      fragmentShader: raymarchFragment,
      side: THREE.BackSide,
      transparent: true,
      depthWrite: false,
      premultipliedAlpha: true,
    });
    const volumeMesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), raymarch);
    volumeMesh.renderOrder = 0;
    group.add(volumeMesh);

    const worldToVolume = group.matrixWorld.clone().invert();
    const sliceMaterial = (axis: number, tint: string) =>
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: {
          ...shared,
          uWorldToVolume: { value: worldToVolume },
          uAlpha: { value: 0.95 },
          uTint: { value: new THREE.Color(tint) },
          uAxis: { value: axis },
        },
        vertexShader: sliceVertex,
        fragmentShader: sliceFragment,
        side: THREE.DoubleSide,
        transparent: true,
        premultipliedAlpha: true,
      });

    const plane = new THREE.PlaneGeometry(1, 1);
    const slices: Record<SliceAxis, THREE.Mesh> = {
      sagittal: new THREE.Mesh(plane, sliceMaterial(0, AXIS_COLORS.sagittal)),
      coronal: new THREE.Mesh(plane, sliceMaterial(1, AXIS_COLORS.coronal)),
      axial: new THREE.Mesh(plane, sliceMaterial(2, AXIS_COLORS.axial)),
    };
    slices.sagittal.rotation.y = Math.PI / 2;
    slices.coronal.rotation.x = Math.PI / 2;
    Object.values(slices).forEach((mesh) => {
      mesh.renderOrder = 1;
      group.add(mesh);
    });

    // Plano oblíquo grande; o shader descarta tudo que cai fora da caixa
    const oblique = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), sliceMaterial(3, AXIS_COLORS.oblique));
    oblique.renderOrder = 2;
    group.add(oblique);

    const outline = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)),
      new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.14 }),
    );
    group.add(outline);

    // Desenho sob demanda: o raymarching do volume é caro, e redesenhar a cada quadro com a cena
    // parada ocupava a GPU do celular e travava a rolagem da página. Só desenha quando a câmera
    // se move (arrasto, inércia, giro automático) ou quando algo pede (invalidate).
    let dirty = true;
    const invalidate = () => {
      dirty = true;
    };
    const cameraLocal = new THREE.Vector3();
    const loop = () => {
      const moved = controls.update();
      if (!moved && !dirty) return;
      dirty = false;
      cameraLocal.copy(camera.position);
      volumeMesh.worldToLocal(cameraLocal);
      raymarch.uniforms.uCameraLocal.value.copy(cameraLocal);
      renderer.render(scene, camera);
    };

    const resize = () => {
      const { clientWidth: w, clientHeight: h } = host;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      invalidate();
    };
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(host);
    resize();

    // Só renderiza quando o visualizador está na tela
    const visibility = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) invalidate();
      renderer.setAnimationLoop(entry.isIntersecting ? loop : null);
    });
    visibility.observe(host);

    sceneRef.current = { renderer, camera, controls, shared, raymarch, volumeMesh, slices, oblique, volumeTexture, labelTexture, lutTexture, invalidate };

    return () => {
      renderer.setAnimationLoop(null);
      renderer.domElement.removeEventListener("pointerdown", armZoom);
      renderer.domElement.removeEventListener("pointerleave", disarmZoom);
      visibility.disconnect();
      resizeObserver.disconnect();
      controls.dispose();
      scene.traverse((object) => {
        if (object instanceof THREE.Mesh || object instanceof THREE.LineSegments) {
          object.geometry.dispose();
          (object.material as THREE.Material).dispose();
        }
      });
      volumeTexture.dispose();
      labelTexture.dispose();
      lutTexture.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      sceneRef.current = null;
    };
  }, [manifest.spacing_mm, nx, ny, nz, supported]);

  /* ---------- 2. Dados: troca o volume sem recriar a cena ---------- */
  useEffect(() => {
    const refs = sceneRef.current;
    if (!refs || !volume) return;
    refs.volumeTexture.image.data = volume;
    refs.volumeTexture.needsUpdate = true;
  }, [volume]);

  useEffect(() => {
    const refs = sceneRef.current;
    if (!refs || !labels) return;
    refs.labelTexture.image.data = labels;
    refs.labelTexture.needsUpdate = true;
  }, [labels]);

  /* ---------- 3. Pseudo-cor ---------- */
  useEffect(() => {
    const refs = sceneRef.current;
    const lut = manifest.colormaps[settings.colormap] ?? manifest.colormaps.gray;
    if (!refs || !lut) return;
    const data = refs.lutTexture.image.data as Uint8Array;
    lut.forEach(([r, g, b], i) => data.set([r, g, b, 255], i * 4));
    refs.lutTexture.needsUpdate = true;
  }, [manifest.colormaps, settings.colormap]);

  /* ---------- 4. Demais controles viram uniforms ---------- */
  useEffect(() => {
    const refs = sceneRef.current;
    if (!refs) return;
    const { shared, raymarch, volumeMesh, slices, oblique, controls } = refs;
    shared.uWindowCenter.value = settings.windowCenter;
    shared.uWindowWidth.value = settings.windowWidth;
    shared.uShowLabels.value = settings.showLabels;

    const u = raymarch.uniforms;
    u.uMode.value = settings.mode === "mip" ? 0 : 1;
    u.uOpacity.value = settings.opacity;
    u.uThreshold.value = settings.threshold;
    volumeMesh.visible = settings.showVolume;

    const normal = new THREE.Vector3(...clipNormal(settings.clip.azimuth, settings.clip.elevation));
    u.uClip.value = settings.clip.enabled;
    u.uClipNormal.value.copy(normal);
    u.uClipOffset.value = settings.clip.offset;
    oblique.visible = settings.clip.enabled;
    oblique.position.copy(normal).multiplyScalar(settings.clip.offset);
    oblique.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), normal);

    slices.sagittal.position.x = settings.slices.sagittal - 0.5;
    slices.coronal.position.y = settings.slices.coronal - 0.5;
    slices.axial.position.z = settings.slices.axial - 0.5;
    Object.values(slices).forEach((mesh) => (mesh.visible = settings.showSlices));

    controls.autoRotate = settings.autoRotate && !prefersReducedMotion();
  }, [settings]);

  /* ---------- 5. Reset de câmera animado ---------- */
  useEffect(() => {
    const refs = sceneRef.current;
    if (!refs || resetSignal === 0) return;
    const { camera, controls } = refs;
    const tween = gsap.timeline({ defaults: { duration: prefersReducedMotion() ? 0 : 0.9, ease: "expo.inOut" } });
    tween.to(camera.position, { x: INITIAL_CAMERA.x, y: INITIAL_CAMERA.y, z: INITIAL_CAMERA.z }, 0);
    tween.to(controls.target, { x: 0, y: 0, z: 0 }, 0);
    return () => {
      tween.kill();
    };
  }, [resetSignal]);

  // Qualquer novo render do React (filtro, cortes, janela, pseudo-cor…) já aplicou as mudanças
  // nos efeitos acima; este roda por último e pede um quadro novo.
  useEffect(() => {
    sceneRef.current?.invalidate();
  });

  if (!supported) {
    return (
      <div className="grid h-full place-items-center p-8 text-center text-sm text-bone-400">
        Este navegador não oferece WebGL2. Os cortes 2D ao lado continuam funcionando.
      </div>
    );
  }

  return (
    <div className="relative h-full w-full">
      <div ref={hostRef} data-zoom="off" className="peer absolute inset-0 cursor-grab touch-pan-y active:cursor-grabbing [&>canvas]:h-full [&>canvas]:w-full" />
      <p className="pointer-events-none absolute right-4 bottom-4 rounded-full border border-line bg-ink-950/70 px-3 py-1 font-mono text-[10px] text-bone-400 opacity-0 backdrop-blur transition-opacity duration-300 peer-hover:opacity-100 peer-data-[zoom=on]:opacity-0 sm:right-5 sm:bottom-5">
        clique para ativar o zoom
      </p>
      {!volume && (
        <div className="pointer-events-none absolute inset-0 grid place-items-center">
          <div className="flex items-center gap-3 rounded-full border border-line bg-ink-900/80 px-4 py-2 font-mono text-xs text-bone-300 backdrop-blur">
            <span className="size-2 animate-pulse rounded-full bg-signal" />
            carregando volume…
          </div>
        </div>
      )}
    </div>
  );
};
