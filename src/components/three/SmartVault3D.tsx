import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  afterSoftwareDraw,
  createBrushedMetalBumpTexture,
  createRadialShadowTexture,
  detectSoftwareWebGL,
} from './webglUtils';

interface SmartVault3DProps {
  unlocked?: boolean;
  darkMode?: boolean;
  compact?: boolean;
  className?: string;
}

export function SmartVault3D({
  unlocked = false,
  darkMode = true,
  compact = false,
  className = '',
}: SmartVault3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const unlockedRef = useRef(unlocked);
  const darkRef = useRef(darkMode);

  useEffect(() => {
    unlockedRef.current = unlocked;
  }, [unlocked]);

  useEffect(() => {
    darkRef.current = darkMode;
  }, [darkMode]);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareWebGL();
    const width = container.clientWidth || 420;
    const height = container.clientHeight || 360;

    const scene = new THREE.Scene();
    const bgHex = darkRef.current ? 0x060d1f : 0xeef3fa;
    scene.background = new THREE.Color(bgHex);
    scene.fog = new THREE.FogExp2(bgHex, 0.045);

    const camera = new THREE.PerspectiveCamera(40, width / height, 0.1, 100);
    camera.position.set(0, 0.55, compact ? 6.4 : 6.1);
    camera.lookAt(0, 0, 0);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    container.innerHTML = '';
    container.appendChild(renderer.domElement);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTexture = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTexture;
    pmrem.dispose();

    // Lighting rig: warm key, cool hemisphere fill, cyan rim
    const hemiLight = new THREE.HemisphereLight(0x93c5fd, 0x0f172a, 0.9);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfff1d6, 2.1);
    keyLight.position.set(4, 6, 5);
    if (!isSoftwareGl) {
      keyLight.castShadow = true;
      keyLight.shadow.mapSize.set(1024, 1024);
      keyLight.shadow.bias = -0.0005;
      keyLight.shadow.normalBias = 0.02;
    }
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x22d3ee, 1.35);
    rimLight.position.set(-4, -2, -4);
    scene.add(rimLight);

    const bumpTex = createBrushedMetalBumpTexture();
    const shadowTex = createRadialShadowTexture();

    // Materials
    const armoredNavyMat = new THREE.MeshPhysicalMaterial({
      color: 0x0f2557,
      metalness: 0.85,
      roughness: 0.34,
      bumpMap: bumpTex,
      bumpScale: 0.015,
      clearcoat: 0.4,
    });

    const royalSteelMat = new THREE.MeshPhysicalMaterial({
      color: 0x1e40af,
      metalness: 0.9,
      roughness: 0.22,
      bumpMap: bumpTex,
      bumpScale: 0.01,
    });

    const goldMat = new THREE.MeshPhysicalMaterial({
      color: 0xd4af37,
      metalness: 0.96,
      roughness: 0.16,
      clearcoat: 0.6,
    });

    const cyanRingMat = new THREE.MeshStandardMaterial({
      color: 0x22d3ee,
      emissive: 0x06b6d4,
      emissiveIntensity: 1.4,
      metalness: 0.3,
      roughness: 0.2,
    });

    const vaultGroup = new THREE.Group();
    scene.add(vaultGroup);

    // 1. Primary silhouette: Beveled octagonal armored outer frame
    const octShape = new THREE.Shape();
    const outerR = 1.65;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
      const x = Math.cos(a) * outerR;
      const y = Math.sin(a) * outerR;
      if (i === 0) octShape.moveTo(x, y);
      else octShape.lineTo(x, y);
    }
    octShape.closePath();

    const frameGeo = new THREE.ExtrudeGeometry(octShape, {
      depth: 0.44,
      bevelEnabled: true,
      bevelThickness: 0.08,
      bevelSize: 0.07,
      bevelSegments: 3,
    });
    frameGeo.center();
    const frameMesh = new THREE.Mesh(frameGeo, armoredNavyMat);
    frameMesh.castShadow = !isSoftwareGl;
    frameMesh.receiveShadow = !isSoftwareGl;
    vaultGroup.add(frameMesh);

    // 2. Inner recessed circular vault door
    const doorGeo = new THREE.CylinderGeometry(1.18, 1.22, 0.56, 36);
    doorGeo.rotateX(Math.PI / 2);
    const doorMesh = new THREE.Mesh(doorGeo, royalSteelMat);
    doorMesh.position.z = 0.04;
    vaultGroup.add(doorMesh);

    // 3. Cyan security telemetry ring
    const ringGeo = new THREE.TorusGeometry(1.22, 0.028, 16, 48);
    const ringMesh = new THREE.Mesh(ringGeo, cyanRingMat);
    ringMesh.position.z = 0.31;
    vaultGroup.add(ringMesh);

    // 4. 8 Radial gold locking bolts (animate outward/inward on lock state)
    const boltGeo = new THREE.CylinderGeometry(0.065, 0.065, 0.36, 12);
    const bolts: THREE.Mesh[] = [];
    for (let i = 0; i < 8; i++) {
      const angle = (i / 8) * Math.PI * 2;
      const bolt = new THREE.Mesh(boltGeo, goldMat);
      bolt.rotation.z = angle - Math.PI / 2;
      bolt.userData.angle = angle;
      bolt.position.set(Math.cos(angle) * 1.15, Math.sin(angle) * 1.15, 0.14);
      vaultGroup.add(bolt);
      bolts.push(bolt);
    }

    // 5. Rotating spoked handwheel assembly
    const wheelGroup = new THREE.Group();
    wheelGroup.position.z = 0.42;
    vaultGroup.add(wheelGroup);

    const wheelRimGeo = new THREE.TorusGeometry(0.62, 0.055, 16, 36);
    const wheelRim = new THREE.Mesh(wheelRimGeo, goldMat);
    wheelGroup.add(wheelRim);

    const spokeGeo = new THREE.CylinderGeometry(0.035, 0.035, 1.2, 12);
    for (let i = 0; i < 3; i++) {
      const spoke = new THREE.Mesh(spokeGeo, goldMat);
      spoke.rotation.z = (i * Math.PI) / 3;
      wheelGroup.add(spoke);
    }

    // 6. Central diamond crest hub
    const hubGeo = new THREE.CylinderGeometry(0.24, 0.28, 0.18, 24);
    hubGeo.rotateX(Math.PI / 2);
    const hubMesh = new THREE.Mesh(hubGeo, armoredNavyMat);
    hubMesh.position.z = 0.04;
    wheelGroup.add(hubMesh);

    const crestGeo = new THREE.OctahedronGeometry(0.16, 0);
    const crestMesh = new THREE.Mesh(crestGeo, cyanRingMat);
    crestMesh.position.z = 0.15;
    crestMesh.scale.set(1, 1.25, 0.5);
    wheelGroup.add(crestMesh);

    // 7. Outer orbital gyroscope shield ring
    const gyroGeo = new THREE.TorusGeometry(2.02, 0.018, 12, 64);
    const gyroMat = new THREE.MeshStandardMaterial({
      color: 0xd4af37,
      metalness: 0.9,
      roughness: 0.25,
    });
    const gyroRing = new THREE.Mesh(gyroGeo, gyroMat);
    gyroRing.rotation.x = 0.35;
    scene.add(gyroRing);

    // 8. Ground contact shadow disc
    const shadowPlane = new THREE.Mesh(
      new THREE.CircleGeometry(2.3, 32),
      new THREE.MeshBasicMaterial({
        map: shadowTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.5,
      }),
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -1.95;
    scene.add(shadowPlane);

    // Pointer parallax state
    let targetRotX = 0.06;
    let targetRotY = -0.22;
    const onPointerMove = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
      targetRotY = nx * 0.45;
      targetRotX = -ny * 0.25;
    };
    renderer.domElement.addEventListener('pointermove', onPointerMove);

    const onResize = () => {
      if (!container) return;
      const w = container.clientWidth || 420;
      const h = container.clientHeight || 360;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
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
    let boltOffset = 0;
    let wheelAngle = 0;

    const tick = () => {
      if (disposed) return;
      const nowMs = performance.now();
      const dt = Math.min((nowMs - prevMs) / 1000, 0.1);
      const elapsed = (nowMs - startMs) / 1000;
      prevMs = nowMs;

      // Theme sync
      const desiredBg = darkRef.current ? 0x060d1f : 0xeef3fa;
      if ((scene.background as THREE.Color).getHex() !== desiredBg) {
        (scene.background as THREE.Color).setHex(desiredBg);
        if (scene.fog instanceof THREE.FogExp2) scene.fog.color.setHex(desiredBg);
      }

      // Smoothly damp vault orientation & hover
      vaultGroup.rotation.y = THREE.MathUtils.damp(
        vaultGroup.rotation.y,
        targetRotY + Math.sin(elapsed * 0.6) * 0.12,
        4,
        dt,
      );
      vaultGroup.rotation.x = THREE.MathUtils.damp(
        vaultGroup.rotation.x,
        targetRotX + Math.cos(elapsed * 0.45) * 0.05,
        4,
        dt,
      );
      vaultGroup.position.y = Math.sin(elapsed * 1.1) * 0.08;

      // Gyroscope ring rotation
      gyroRing.rotation.z += dt * 0.35;
      gyroRing.rotation.y = Math.sin(elapsed * 0.4) * 0.28;

      // Handwheel & locking bolts kinematics
      const targetWheelSpeed = unlockedRef.current ? 1.8 : 0.45;
      wheelAngle += dt * targetWheelSpeed;
      wheelGroup.rotation.z = wheelAngle;
      crestMesh.rotation.z = -wheelAngle * 1.5;

      const targetBoltOffset = unlockedRef.current ? -0.18 : 0.06;
      boltOffset = THREE.MathUtils.damp(boltOffset, targetBoltOffset, 6, dt);
      for (const b of bolts) {
        const a = b.userData.angle as number;
        const r = 1.12 + boltOffset;
        b.position.x = Math.cos(a) * r;
        b.position.y = Math.sin(a) * r;
      }

      cyanRingMat.emissive.setHex(unlockedRef.current ? 0x10b981 : 0x06b6d4);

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
      renderer.domElement.removeEventListener('pointermove', onPointerMove);
      envTexture.dispose();
      bumpTex.dispose();
      shadowTex.dispose();
      frameGeo.dispose();
      doorGeo.dispose();
      ringGeo.dispose();
      boltGeo.dispose();
      wheelRimGeo.dispose();
      spokeGeo.dispose();
      hubGeo.dispose();
      crestGeo.dispose();
      gyroGeo.dispose();
      armoredNavyMat.dispose();
      royalSteelMat.dispose();
      goldMat.dispose();
      cyanRingMat.dispose();
      gyroMat.dispose();
      renderer.dispose();
    };
  }, [compact]);

  return (
    <div
      ref={mountRef}
      data-testid="smart-vault-3d"
      className={`w-full h-full min-h-[260px] select-none cursor-grab active:cursor-grabbing ${className}`}
      aria-label="Interactive 3D SmartBank Security Vault"
    />
  );
}
