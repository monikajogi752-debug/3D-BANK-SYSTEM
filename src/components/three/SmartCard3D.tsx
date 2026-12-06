import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import type { BankCard } from '../../types/banking';
import {
  afterSoftwareDraw,
  createRadialShadowTexture,
  detectSoftwareWebGL,
} from './webglUtils';

interface SmartCard3DProps {
  card: BankCard;
  flipped?: boolean;
  revealedCvv?: string | null;
  darkMode?: boolean;
  onToggleFlip?: () => void;
  className?: string;
}

function drawCardFrontTexture(card: BankCard): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 640;
  const ctx = canvas.getContext('2d')!;

  const palettes: Record<string, [string, string, string]> = {
    PLATINUM_NAVY: ['#081433', '#12317a', '#0ea5e9'],
    ROYAL_CYAN: ['#0a2540', '#1d4ed8', '#22d3ee'],
    RESERVE_GOLD: ['#1c1608', '#523c10', '#d4af37'],
  };
  const [c1, c2, c3] = palettes[card.tier] || palettes.PLATINUM_NAVY;

  const grad = ctx.createLinearGradient(0, 0, 1024, 640);
  grad.addColorStop(0, c1);
  grad.addColorStop(0.6, c2);
  grad.addColorStop(1, c3);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1024, 640);

  // Subtle geometric security guilloche arcs
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 12; i++) {
    ctx.beginPath();
    ctx.arc(820, 120, 140 + i * 28, 0, Math.PI * 2);
    ctx.stroke();
  }

  // Brand header
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px "Outfit", sans-serif';
  ctx.fillText('3D SMARTBANK', 64, 88);

  ctx.fillStyle = card.tier === 'RESERVE_GOLD' ? '#fde047' : '#67e8f9';
  ctx.font = '600 20px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(`${card.cardType} · ${card.tier.replace('_', ' ')}`, 64, 122);

  // Network emblem top right
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 42px "Outfit", sans-serif';
  ctx.textAlign = 'right';
  ctx.fillText(card.network, 956, 94);
  ctx.textAlign = 'left';

  // Card Number
  ctx.fillStyle = '#f8fafc';
  ctx.font = '600 48px "JetBrains Mono", monospace';
  ctx.fillText(card.maskedNumber, 64, 415);

  // Holder & Expiry
  ctx.fillStyle = 'rgba(241,245,249,0.72)';
  ctx.font = '600 18px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('CARD HOLDER', 64, 510);
  ctx.fillText('EXPIRES', 680, 510);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 28px "Outfit", sans-serif';
  ctx.fillText(card.cardHolderName, 64, 552);
  ctx.font = '600 28px "JetBrains Mono", monospace';
  ctx.fillText(card.expiryDate, 680, 552);

  if (card.status === 'BLOCKED') {
    ctx.fillStyle = 'rgba(15, 23, 42, 0.72)';
    ctx.fillRect(0, 0, 1024, 640);
    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 8;
    ctx.strokeRect(48, 48, 928, 544);
    ctx.fillStyle = '#fca5a5';
    ctx.font = 'bold 54px "Outfit", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('CARD FROZEN', 512, 330);
    ctx.textAlign = 'left';
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function drawCardBackTexture(card: BankCard, cvv: string | null): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 640;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#0c1836';
  ctx.fillRect(0, 0, 1024, 640);

  // Magnetic stripe
  ctx.fillStyle = '#020617';
  ctx.fillRect(0, 82, 1024, 118);

  // Signature strip + CVV box
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(64, 260, 620, 96);
  ctx.fillStyle = '#334155';
  ctx.font = 'italic 24px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(card.cardHolderName, 88, 318);

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(710, 260, 220, 96);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 34px "JetBrains Mono", monospace';
  ctx.fillText(cvv || '•••', 775, 322);

  ctx.fillStyle = '#94a3b8';
  ctx.font = '500 20px "Plus Jakarta Sans", sans-serif';
  ctx.fillText('3D SmartBank Global Treasury · 24/7 Card Protection', 64, 480);
  ctx.fillText(`Linked Account: ${card.accountNumber || 'Primary Vault'}`, 64, 520);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function SmartCard3D({
  card,
  flipped = false,
  revealedCvv = null,
  darkMode = true,
  onToggleFlip,
  className = '',
}: SmartCard3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const flippedRef = useRef(flipped);
  const darkRef = useRef(darkMode);
  const frontTexRef = useRef<THREE.CanvasTexture | null>(null);
  const backTexRef = useRef<THREE.CanvasTexture | null>(null);
  const frontMatRef = useRef<THREE.MeshStandardMaterial | null>(null);
  const backMatRef = useRef<THREE.MeshStandardMaterial | null>(null);

  useEffect(() => {
    flippedRef.current = flipped;
  }, [flipped]);

  useEffect(() => {
    darkRef.current = darkMode;
  }, [darkMode]);

  useEffect(() => {
    if (frontMatRef.current) {
      const nextFront = drawCardFrontTexture(card);
      frontTexRef.current?.dispose();
      frontTexRef.current = nextFront;
      frontMatRef.current.map = nextFront;
      frontMatRef.current.needsUpdate = true;
    }
    if (backMatRef.current) {
      const nextBack = drawCardBackTexture(card, revealedCvv);
      backTexRef.current?.dispose();
      backTexRef.current = nextBack;
      backMatRef.current.map = nextBack;
      backMatRef.current.needsUpdate = true;
    }
  }, [card, revealedCvv]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const width = container.clientWidth || 420;
    const height = container.clientHeight || 280;

    const scene = new THREE.Scene();
    const bgHex = darkRef.current ? 0x0b152d : 0xf1f5f9;
    scene.background = new THREE.Color(bgHex);

    const camera = new THREE.PerspectiveCamera(36, width / height, 0.1, 100);
    camera.position.set(0, 0.25, 5.2);
    camera.lookAt(0, 0, 0);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.1;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTexture;
    pmrem.dispose();

    const hemi = new THREE.HemisphereLight(0xe0f2fe, 0x0f172a, 0.85);
    scene.add(hemi);
    const key = new THREE.DirectionalLight(0xfff7ed, 1.9);
    key.position.set(4, 5, 6);
    scene.add(key);

    const cardGroup = new THREE.Group();
    scene.add(cardGroup);

    // 1. Rounded card core slab
    const w = 3.2;
    const h = 2.0;
    const r = 0.16;
    const shape = new THREE.Shape();
    shape.moveTo(-w / 2 + r, -h / 2);
    shape.lineTo(w / 2 - r, -h / 2);
    shape.quadraticCurveTo(w / 2, -h / 2, w / 2, -h / 2 + r);
    shape.lineTo(w / 2, h / 2 - r);
    shape.quadraticCurveTo(w / 2, h / 2, w / 2 - r, h / 2);
    shape.lineTo(-w / 2 + r, h / 2);
    shape.quadraticCurveTo(-w / 2, h / 2, -w / 2, h / 2 - r);
    shape.lineTo(-w / 2, -h / 2 + r);
    shape.quadraticCurveTo(-w / 2, -h / 2, -w / 2 + r, -h / 2);

    const slabGeo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.04,
      bevelEnabled: true,
      bevelThickness: 0.012,
      bevelSize: 0.012,
      bevelSegments: 2,
    });
    slabGeo.center();

    const rimMat = new THREE.MeshPhysicalMaterial({
      color: card.tier === 'RESERVE_GOLD' ? 0xd4af37 : 0x60a5fa,
      metalness: 0.92,
      roughness: 0.2,
    });
    const slabMesh = new THREE.Mesh(slabGeo, rimMat);
    cardGroup.add(slabMesh);

    // 2. Front face plane
    const frontTex = drawCardFrontTexture(card);
    frontTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    frontTexRef.current = frontTex;
    const frontMat = new THREE.MeshStandardMaterial({
      map: frontTex,
      roughness: 0.28,
      metalness: 0.35,
    });
    frontMatRef.current = frontMat;
    const faceGeo = new THREE.PlaneGeometry(3.12, 1.92);
    const frontMesh = new THREE.Mesh(faceGeo, frontMat);
    frontMesh.position.z = 0.036;
    cardGroup.add(frontMesh);

    // 3. Back face plane
    const backTex = drawCardBackTexture(card, revealedCvv);
    backTex.anisotropy = renderer.capabilities.getMaxAnisotropy();
    backTexRef.current = backTex;
    const backMat = new THREE.MeshStandardMaterial({
      map: backTex,
      roughness: 0.35,
      metalness: 0.3,
    });
    backMatRef.current = backMat;
    const backMesh = new THREE.Mesh(faceGeo, backMat);
    backMesh.rotation.y = Math.PI;
    backMesh.position.z = -0.036;
    cardGroup.add(backMesh);

    // 4. Raised 3D EMV Gold Chip
    const chipGeo = new THREE.BoxGeometry(0.42, 0.32, 0.025);
    const chipMat = new THREE.MeshPhysicalMaterial({
      color: 0xeab308,
      metalness: 0.96,
      roughness: 0.16,
      clearcoat: 0.5,
    });
    const chipMesh = new THREE.Mesh(chipGeo, chipMat);
    chipMesh.position.set(-0.98, 0.14, 0.042);
    cardGroup.add(chipMesh);

    // 5. Contact shadow plane
    const shadowTex = createRadialShadowTexture();
    const shadowPlane = new THREE.Mesh(
      new THREE.CircleGeometry(2.1, 32),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.42,
      }),
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -1.35;
    scene.add(shadowPlane);

    let dragTiltX = 0.08;
    let dragTiltY = -0.22;
    let dragging = false;
    let prevX = 0;
    let prevY = 0;

    const onPointerDown = (e: PointerEvent) => {
      dragging = true;
      prevX = e.clientX;
      prevY = e.clientY;
    };
    const onPointerMove = (e: PointerEvent) => {
      if (dragging) {
        dragTiltY += (e.clientX - prevX) * 0.01;
        dragTiltX += (e.clientY - prevY) * 0.01;
        dragTiltX = THREE.MathUtils.clamp(dragTiltX, -0.5, 0.5);
        prevX = e.clientX;
        prevY = e.clientY;
      } else {
        const rect = renderer.domElement.getBoundingClientRect();
        const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
        const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
        dragTiltY = nx * 0.3;
        dragTiltX = -ny * 0.18;
      }
    };
    const onPointerUp = () => {
      dragging = false;
    };

    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);

    const onResize = () => {
      if (!container) return;
      const wNew = container.clientWidth || 420;
      const hNew = container.clientHeight || 280;
      camera.aspect = wNew / hNew;
      camera.updateProjectionMatrix();
      renderer.setSize(wNew, hNew);
    };
    window.addEventListener('resize', onResize);

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }

    const startMs = performance.now();
    let prevMs = startMs;
    let frameId = 0;
    let timerId = 0;
    let disposed = false;

    const tick = () => {
      if (disposed) return;
      const nowMs = performance.now();
      const dt = Math.min((nowMs - prevMs) / 1000, 0.1);
      const elapsed = (nowMs - startMs) / 1000;
      prevMs = nowMs;

      const desiredBg = darkRef.current ? 0x0b152d : 0xf1f5f9;
      if ((scene.background as THREE.Color).getHex() !== desiredBg) {
        (scene.background as THREE.Color).setHex(desiredBg);
      }

      const flipAngle = flippedRef.current ? Math.PI : 0;
      cardGroup.rotation.y = THREE.MathUtils.damp(
        cardGroup.rotation.y,
        flipAngle + dragTiltY + Math.sin(elapsed * 0.8) * 0.08,
        6,
        dt,
      );
      cardGroup.rotation.x = THREE.MathUtils.damp(
        cardGroup.rotation.x,
        dragTiltX + Math.cos(elapsed * 0.7) * 0.04,
        6,
        dt,
      );
      cardGroup.position.y = Math.sin(elapsed * 1.3) * 0.05;

      renderer.render(scene, camera);

      if (isSoftwareGl) {
        afterSoftwareDraw(renderer, tick, (id) => {
          timerId = id;
        });
      } else {
        frameId = requestAnimationFrame(tick);
      }
    };

    tick();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(timerId);
      window.removeEventListener('resize', onResize);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      envTexture.dispose();
      frontTexRef.current?.dispose();
      backTexRef.current?.dispose();
      shadowTex.dispose();
      slabGeo.dispose();
      faceGeo.dispose();
      chipGeo.dispose();
      rimMat.dispose();
      frontMat.dispose();
      backMat.dispose();
      chipMat.dispose();
      renderer.dispose();
    };
  }, [card.cardId]);

  return (
    <div
      ref={mountRef}
      onDoubleClick={onToggleFlip}
      data-testid={`smart-card-3d-${card.cardId}`}
      className={`w-full h-full min-h-[240px] select-none cursor-grab active:cursor-grabbing ${className}`}
      aria-label={`Interactive 3D Card ending in ${card.lastFour}`}
    />
  );
}
