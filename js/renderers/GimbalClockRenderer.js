/**
 * GimbalClockRenderer.js
 * 3D Gimbal Clock renderer for CoolweirdClocks using THREE.js.
 *
 * Kinematics:
 * - Outer horizontal ring (stationary): 24-hour scale using 12-hour numerals repeated twice
 *   (black 12, 1..11 for AM; red 12, 1..11 for PM), advancing clockwise when viewed from above.
 * - Middle vertical ring: nested inside the horizontal ring, rotates around the vertical (Y) axis
 *   once per 24 hours. Carries one red hour indicator on one side of its outer rim. Marked on both
 *   faces (0 at top, every 5 minutes) with directly opposite numerals so the minute pointer reads
 *   accurately from either side.
 * - Inner disk: plane always perpendicular to the vertical ring, rotates once per hour around the
 *   normal axis of the vertical ring. Carries one red minute indicator on its edge pointing at the
 *   minute scale. Both faces carry conventional clockwise seconds dials (60 at the red marker,
 *   5..55 clockwise) and separate ticking second hands that each rotate clockwise when viewed
 *   straight-on (rotating in opposite directions in 3D space).
 */

class GimbalClockRenderer {
  constructor(containerId = 'gimbal-container', options = {}) {
    this.containerId = containerId;
    this.options = options;
    this.active = false;
    this.initialized = false;

    // Geometry dimensions (3D world units)
    this.R_HOUR_OUT = 215;
    this.R_HOUR_IN = 178;
    this.H_HOUR = 16;

    this.R_MIN_OUT = 168;
    this.R_MIN_IN = 132;
    this.T_MIN = 14;

    this.R_DISK = 122;
    this.T_DISK = 8;

    this.POST_X = this.R_HOUR_OUT + 20;
    this.POST_RADIUS = 7.5;
    this.BASE_TOP_Y = -196;
    this.BASE_HEIGHT = 28;
    this.BASE_WIDTH = 520;
    this.BASE_DEPTH = 210;

    // Camera framing defaults
    this.targetY = -22;
    this.baseCameraDistance = 760;
    this.userInteracted = false;

    // Follow mode (ON by default; turns off automatically if user manually orbits/zooms)
    this.followEnabled = options.followEnabled !== undefined ? options.followEnabled : true;
    this.onFollowChange = options.onFollowChange || null;
    this._needsInitialFollowSnap = true;
    this._updatingFollowCamera = false;
    this._lastUpdateTimeMs = null;

    // Demo (fast) mode: OFF by default. Advances 1 simulated hour every 10 real seconds
    // so the inner disk flips faces (every 30 simulated minutes) once every 5 real seconds.
    this.demoEnabled = options.demoEnabled !== undefined ? options.demoEnabled : false;
    this._demoStartRealMs = null;
    this._demoStartHour24 = 0;
    this._lastRealHour24 = 0;

    // Three.js objects
    this.container = null;
    this.scene = null;
    this.camera = null;
    this.renderer = null;
    this.controls = null;

    // Kinematic hierarchy references
    this.clockRoot = null;
    this.verticalRingGroup = null;
    this.innerDiskPivot = null;
    this.secondHandPivotA = null;
    this.secondHandPivotB = null;
  }

  init() {
    if (this.initialized) return;
    this.initialized = true;

    this.container = document.getElementById(this.containerId) || document.body;

    // Scene (transparent background so CoolweirdClocks dark backdrop shows through)
    this.scene = new THREE.Scene();
    this.scene.background = null;

    // Camera
    const width = window.innerWidth || 1280;
    const height = window.innerHeight || 720;
    this.camera = new THREE.PerspectiveCamera(40, width / height, 1, 5000);

    // WebGL Renderer
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setSize(width, height);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputEncoding = THREE.sRGBEncoding;
    this.container.appendChild(this.renderer.domElement);

    // OrbitControls
    if (typeof THREE.OrbitControls !== 'undefined') {
      this.controls = new THREE.OrbitControls(this.camera, this.renderer.domElement);
      this.controls.enableDamping = true;
      this.controls.dampingFactor = 0.06;
      this.controls.zoomSpeed = 0.6;
      this.controls.minDistance = 260;
      this.controls.maxDistance = 1800;
      this.controls.target.set(0, this.targetY, 0);
      this.controls.addEventListener('start', () => {
        if (this._updatingFollowCamera) return;
        this.userInteracted = true;
        if (this.followEnabled) {
          this.setFollowEnabled(false, true);
        }
      });
    }

    this._positionDefaultCamera(width, height);
    this._setupLights();
    this._buildMaterials();
    this._buildClockAssembly();
  }

  _positionDefaultCamera(width, height) {
    const aspect = width / Math.max(height, 1);
    const distScale = aspect < 1.0 ? 1.0 / Math.max(aspect, 0.52) : 1.0;
    const dist = this.baseCameraDistance * distScale;

    // Flattering slightly elevated 3/4 view matching the concept angle
    const azim = THREE.MathUtils.degToRad(26);
    const elev = THREE.MathUtils.degToRad(24);
    const cosElev = Math.cos(elev);

    this.camera.position.set(
      dist * Math.sin(azim) * cosElev,
      this.targetY + dist * Math.sin(elev),
      dist * Math.cos(azim) * cosElev
    );

    if (this.controls) {
      this.controls.target.set(0, this.targetY, 0);
      this.controls.update();
    } else {
      this.camera.lookAt(0, this.targetY, 0);
    }
  }

  _setupLights() {
    // Bright balanced studio lighting so light metal faces and black/red markings stay legible from every angle
    const hemiLight = new THREE.HemisphereLight(0xf6f8fc, 0x4b4f58, 0.85);
    hemiLight.position.set(0, 600, 0);
    this.scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight(0xfffaf0, 0.72);
    keyLight.position.set(360, 520, 460);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.width = 2048;
    keyLight.shadow.mapSize.height = 2048;
    const d = 340;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.camera.near = 100;
    keyLight.shadow.camera.far = 1600;
    keyLight.shadow.bias = -0.0006;
    this.scene.add(keyLight);

    const fillLight = new THREE.DirectionalLight(0xdce8ff, 0.45);
    fillLight.position.set(-420, 260, -320);
    this.scene.add(fillLight);

    const rimLight = new THREE.DirectionalLight(0xffffff, 0.30);
    rimLight.position.set(0, -280, -360);
    this.scene.add(rimLight);
  }

  _buildMaterials() {
    this.materials = {
      metalBody: new THREE.MeshStandardMaterial({
        color: 0xc8ced6,
        roughness: 0.36,
        metalness: 0.28
      }),
      metalDarkTrim: new THREE.MeshStandardMaterial({
        color: 0x9aa3ae,
        roughness: 0.40,
        metalness: 0.35
      }),
      brassAccent: new THREE.MeshStandardMaterial({
        color: 0xc9a350,
        roughness: 0.34,
        metalness: 0.45
      }),
      redIndicator: new THREE.MeshStandardMaterial({
        color: 0xd62028,
        emissive: 0x330508,
        roughness: 0.34,
        metalness: 0.10
      }),
      secondHand: new THREE.MeshStandardMaterial({
        color: 0x181a20,
        roughness: 0.32,
        metalness: 0.25
      }),
      handCap: new THREE.MeshStandardMaterial({
        color: 0xb0b8c2,
        roughness: 0.28,
        metalness: 0.45
      }),
      woodBase: new THREE.MeshStandardMaterial({
        map: this._createWoodTexture(),
        roughness: 0.72,
        metalness: 0.04
      })
    };
  }

  _buildClockAssembly() {
    this.clockRoot = new THREE.Group();
    this.scene.add(this.clockRoot);

    this._buildStandAndBase();
    this._buildHorizontalHourRing();
    this._buildVerticalMinuteRingAndDisk();
  }

  // =========================================================================
  // 1. STAND & WOODEN BASE
  // =========================================================================
  _buildStandAndBase() {
    const standGroup = new THREE.Group();
    this.clockRoot.add(standGroup);

    // Wooden plinth base
    const baseGeo = new THREE.BoxGeometry(this.BASE_WIDTH, this.BASE_HEIGHT, this.BASE_DEPTH);
    const baseMesh = new THREE.Mesh(baseGeo, this.materials.woodBase);
    baseMesh.position.set(0, this.BASE_TOP_Y - this.BASE_HEIGHT / 2, 0);
    baseMesh.receiveShadow = true;
    baseMesh.castShadow = true;
    standGroup.add(baseMesh);

    // Two vertical cylindrical posts on left (-X) and right (+X)
    const postTopY = 18;
    const postHeight = postTopY - this.BASE_TOP_Y;
    const postCenterY = (postTopY + this.BASE_TOP_Y) / 2;

    const postGeo = new THREE.CylinderGeometry(this.POST_RADIUS, this.POST_RADIUS, postHeight, 32);
    const footFlangeGeo = new THREE.CylinderGeometry(this.POST_RADIUS * 1.6, this.POST_RADIUS * 1.75, 4, 32);
    const topCapGeo = new THREE.CylinderGeometry(this.POST_RADIUS * 0.92, this.POST_RADIUS * 0.92, 4, 32);

    // Horizontal mounting pin connecting each post to the outer horizontal ring
    const pinLength = (this.POST_X - this.R_HOUR_OUT) + this.POST_RADIUS + 6;
    const pinGeo = new THREE.CylinderGeometry(4.5, 4.5, pinLength, 24);
    pinGeo.rotateZ(Math.PI / 2);

    const brassKnobGeo = new THREE.CylinderGeometry(5.5, 5.5, 6, 24);
    brassKnobGeo.rotateZ(Math.PI / 2);

    [-1, 1].forEach((side) => {
      const xPos = side * this.POST_X;

      const post = new THREE.Mesh(postGeo, this.materials.metalBody);
      post.position.set(xPos, postCenterY, 0);
      post.castShadow = true;
      post.receiveShadow = true;
      standGroup.add(post);

      const foot = new THREE.Mesh(footFlangeGeo, this.materials.metalDarkTrim);
      foot.position.set(xPos, this.BASE_TOP_Y + 2, 0);
      foot.receiveShadow = true;
      standGroup.add(foot);

      const topCap = new THREE.Mesh(topCapGeo, this.materials.brassAccent);
      topCap.position.set(xPos, postTopY + 2, 0);
      standGroup.add(topCap);

      // Pin bridging post to horizontal ring outer edge
      const pin = new THREE.Mesh(pinGeo, this.materials.brassAccent);
      pin.position.set(side * (this.R_HOUR_OUT + (this.POST_X - this.R_HOUR_OUT) / 2), 0, 0);
      pin.castShadow = true;
      standGroup.add(pin);

      // Small outer brass cap on outside of post
      const knob = new THREE.Mesh(brassKnobGeo, this.materials.brassAccent);
      knob.position.set(side * (this.POST_X + this.POST_RADIUS + 3), 0, 0);
      standGroup.add(knob);
    });
  }

  // =========================================================================
  // 2. OUTER HORIZONTAL 24-HOUR RING (STATIONARY)
  // =========================================================================
  _buildHorizontalHourRing() {
    const group = new THREE.Group();
    this.clockRoot.add(group);

    // Solid extruded metal annulus (centered vertically on y = 0)
    const ringGeo = this._createExtrudedAnnulus(this.R_HOUR_OUT, this.R_HOUR_IN, this.H_HOUR, 128);
    ringGeo.rotateX(-Math.PI / 2); // Lay flat in XZ plane
    const ringBody = new THREE.Mesh(ringGeo, this.materials.metalBody);
    ringBody.castShadow = true;
    ringBody.receiveShadow = true;
    group.add(ringBody);

    // High-resolution crisp dial texture on the top face (y = +H_HOUR/2 + epsilon)
    const topDialTex = this._createHourRingTexture();
    const topDialMat = new THREE.MeshStandardMaterial({
      map: topDialTex,
      roughness: 0.42,
      metalness: 0.14
    });

    const topFaceGeo = this._createPlanarRingGeometry(this.R_HOUR_IN, this.R_HOUR_OUT, 128);
    const topFace = new THREE.Mesh(topFaceGeo, topDialMat);
    topFace.rotation.x = -Math.PI / 2;
    topFace.position.y = this.H_HOUR / 2 + 0.15;
    topFace.receiveShadow = true;
    group.add(topFace);
  }

  // =========================================================================
  // 3. MIDDLE VERTICAL MINUTE RING + INNER SECONDS DISK
  // =========================================================================
  _buildVerticalMinuteRingAndDisk() {
    // Rotates around world Y axis once per 24 hours
    this.verticalRingGroup = new THREE.Group();
    this.clockRoot.add(this.verticalRingGroup);

    // --- Vertical Ring Body (lies in local XY plane, centered on z = 0) ---
    const vRingGeo = this._createExtrudedAnnulus(this.R_MIN_OUT, this.R_MIN_IN, this.T_MIN, 128);
    const vRingBody = new THREE.Mesh(vRingGeo, this.materials.metalBody);
    vRingBody.castShadow = true;
    vRingBody.receiveShadow = true;
    this.verticalRingGroup.add(vRingBody);

    // Front face (+Z): 0 at top, 5..55 clockwise
    const frontMinTex = this._createMinuteRingTexture(false);
    const frontMinMat = new THREE.MeshStandardMaterial({
      map: frontMinTex,
      roughness: 0.42,
      metalness: 0.14
    });
    const frontFaceGeo = this._createPlanarRingGeometry(this.R_MIN_IN, this.R_MIN_OUT, 128);
    const frontFace = new THREE.Mesh(frontFaceGeo, frontMinMat);
    frontFace.position.z = this.T_MIN / 2 + 0.15;
    frontFace.receiveShadow = true;
    this.verticalRingGroup.add(frontFace);

    // Back face (-Z): matching numbers directly opposite the front face
    // (reads cleanly left-to-right, running CCW around the back so the minute pointer matches)
    const backMinTex = this._createMinuteRingTexture(true);
    const backMinMat = new THREE.MeshStandardMaterial({
      map: backMinTex,
      roughness: 0.42,
      metalness: 0.14
    });
    const backFaceGeo = this._createPlanarRingGeometry(this.R_MIN_IN, this.R_MIN_OUT, 128);
    const backFace = new THREE.Mesh(backFaceGeo, backMinMat);
    backFace.rotation.y = Math.PI;
    backFace.position.z = -this.T_MIN / 2 - 0.15;
    backFace.receiveShadow = true;
    this.verticalRingGroup.add(backFace);

    // --- Red Hour Indicator on ONE side (-X outer edge of vertical ring) ---
    const hourIndicator = this._createHourIndicatorMesh();
    this.verticalRingGroup.add(hourIndicator);

    // --- Subtle neutral metal support coupler on the opposite side (+X, no red) ---
    const gap = this.R_HOUR_IN - this.R_MIN_OUT;
    const oppositeCouplerGeo = new THREE.BoxGeometry(gap + 2, 10, 10);
    const oppositeCoupler = new THREE.Mesh(oppositeCouplerGeo, this.materials.metalDarkTrim);
    oppositeCoupler.position.set(this.R_MIN_OUT + gap / 2, 0, 0);
    oppositeCoupler.castShadow = true;
    this.verticalRingGroup.add(oppositeCoupler);

    // --- Inner Disk Pivot (rotates around local Z axis once per hour) ---
    this.innerDiskPivot = new THREE.Group();
    this.verticalRingGroup.add(this.innerDiskPivot);

    // Solid metallic disk lying in local YZ plane (perpendicular to vertical ring's XY plane)
    const diskBodyGeo = new THREE.CylinderGeometry(this.R_DISK, this.R_DISK, this.T_DISK, 96);
    diskBodyGeo.rotateZ(Math.PI / 2); // Cylinder axis along X -> flat faces on ±X (YZ plane)
    const diskBody = new THREE.Mesh(diskBodyGeo, this.materials.metalBody);
    diskBody.castShadow = true;
    diskBody.receiveShadow = true;
    this.innerDiskPivot.add(diskBody);

    // Red minute indicator at the +Y edge of the disk (pointing out toward the minute ring)
    const minuteIndicator = this._createMinuteIndicatorMesh();
    this.innerDiskPivot.add(minuteIndicator);

    // Subtle neutral metal pin on the opposite edge (-Y, no red) connecting to vertical ring
    const diskGap = this.R_MIN_IN - this.R_DISK;
    const oppDiskPinGeo = new THREE.CylinderGeometry(3.2, 3.2, diskGap + 2, 20);
    const oppDiskPin = new THREE.Mesh(oppDiskPinGeo, this.materials.metalDarkTrim);
    oppDiskPin.position.set(0, -(this.R_DISK + diskGap / 2), 0);
    this.innerDiskPivot.add(oppDiskPin);

    // Shared texture for both sides of the inner seconds disk:
    // conventional clockwise 60 (at red marker), 5, 10, ..., 55
    const secondsTex = this._createSecondsDiskTexture();

    // Face A (+X side of inner disk)
    const faceA = this._createSecondsFaceGroup(secondsTex);
    faceA.group.position.set(this.T_DISK / 2 + 0.15, 0, 0);
    faceA.group.rotation.y = Math.PI / 2;
    this.innerDiskPivot.add(faceA.group);
    this.secondHandPivotA = faceA.handPivot;

    // Face B (-X side of inner disk)
    const faceB = this._createSecondsFaceGroup(secondsTex);
    faceB.group.position.set(-this.T_DISK / 2 - 0.15, 0, 0);
    faceB.group.rotation.y = -Math.PI / 2;
    this.innerDiskPivot.add(faceB.group);
    this.secondHandPivotB = faceB.handPivot;
  }

  /**
   * Creates one seconds face (dial + ticking clockwise second hand) in its own local XY plane facing +Z.
   * Mounting two copies back-to-back on +X and -X gives conventional clockwise numbering and
   * clockwise hand motion when viewing either side directly.
   */
  _createSecondsFaceGroup(secondsTex) {
    const group = new THREE.Group();

    const dialGeo = this._createPlanarCircleGeometry(this.R_DISK - 1.5, 96);
    const dialMat = new THREE.MeshStandardMaterial({
      map: secondsTex,
      roughness: 0.44,
      metalness: 0.12
    });
    const dialMesh = new THREE.Mesh(dialGeo, dialMat);
    dialMesh.receiveShadow = true;
    group.add(dialMesh);

    // Second hand pivot slightly proud of the dial surface
    const handPivot = new THREE.Group();
    handPivot.position.z = 2.4;
    group.add(handPivot);

    // Tapered second hand pointing along +Y (toward 60 / red marker when rotation.z = 0)
    const handShape = new THREE.Shape();
    const tailLen = 22;
    const tipLen = this.R_DISK - 18;
    handShape.moveTo(-2.4, -tailLen);
    handShape.lineTo(2.4, -tailLen);
    handShape.lineTo(1.7, 0);
    handShape.lineTo(0.85, tipLen);
    handShape.lineTo(0, tipLen + 5);
    handShape.lineTo(-0.85, tipLen);
    handShape.lineTo(-1.7, 0);
    handShape.closePath();

    const handGeo = new THREE.ExtrudeGeometry(handShape, {
      depth: 1.6,
      bevelEnabled: false
    });
    const handMesh = new THREE.Mesh(handGeo, this.materials.secondHand);
    handMesh.castShadow = true;
    handPivot.add(handMesh);

    // Center hub pin/cap
    const capGeo = new THREE.CylinderGeometry(5.5, 6.2, 4.2, 24);
    capGeo.rotateX(Math.PI / 2);
    const capMesh = new THREE.Mesh(capGeo, this.materials.handCap);
    capMesh.position.z = 1.6;
    group.add(capMesh);

    return { group, handPivot };
  }

  /**
   * Red triangular wedge indicator on the -X outer edge of the vertical ring,
   * pointing outward across the gap to the 24-hour markings on the horizontal ring.
   */
  _createHourIndicatorMesh() {
    const group = new THREE.Group();

    // Main bridge block + sharp pointer wedge overhanging just above the inner edge of the hour ring
    const baseX = -this.R_MIN_OUT + 1;
    const tipX = -this.R_HOUR_IN - 6; // Reaches slightly over the inner edge of the hour ring

    const shape = new THREE.Shape();
    shape.moveTo(baseX, -7.5);
    shape.lineTo(baseX, 7.5);
    shape.lineTo(tipX + 6, 4.0);
    shape.lineTo(tipX, 0);
    shape.lineTo(tipX + 6, -4.0);
    shape.closePath();

    const depth = this.H_HOUR + 4;
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: depth,
      bevelEnabled: true,
      bevelThickness: 0.8,
      bevelSize: 0.6,
      bevelSegments: 2
    });
    // ExtrudeGeometry extrudes in +Z; rotateX(PI/2) puts shape in XZ plane and thickness along Y
    geo.translate(0, 0, -depth / 2);
    geo.rotateX(Math.PI / 2);

    const mesh = new THREE.Mesh(geo, this.materials.redIndicator);
    mesh.position.y = 1.5; // Slightly proud on top so it's unmistakable from above
    mesh.castShadow = true;
    group.add(mesh);

    return group;
  }

  /**
   * Red triangular pointer on the +Y edge of the inner disk,
   * pointing outward at the 60-minute markings on the vertical ring.
   */
  _createMinuteIndicatorMesh() {
    const baseY = this.R_DISK - 2;
    const tipY = this.R_MIN_IN + 3; // Reaches cleanly to the inner rim of the minute ring

    const shape = new THREE.Shape();
    shape.moveTo(-6.0, baseY);
    shape.lineTo(6.0, baseY);
    shape.lineTo(0, tipY);
    shape.closePath();

    const depth = this.T_MIN + 4; // Slightly wider than the vertical ring so it's clearly visible from both faces
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: depth,
      bevelEnabled: true,
      bevelThickness: 0.6,
      bevelSize: 0.5,
      bevelSegments: 2
    });
    geo.translate(0, 0, -depth / 2);

    const mesh = new THREE.Mesh(geo, this.materials.redIndicator);
    mesh.castShadow = true;
    return mesh;
  }

  // =========================================================================
  // GEOMETRY HELPERS (Deterministic Planar UVs)
  // =========================================================================
  _createExtrudedAnnulus(outerR, innerR, depth, segments = 128) {
    const shape = new THREE.Shape();
    shape.absarc(0, 0, outerR, 0, Math.PI * 2, false);
    const hole = new THREE.Path();
    hole.absarc(0, 0, innerR, 0, Math.PI * 2, true);
    shape.holes.push(hole);

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: depth,
      curveSegments: segments / 2,
      bevelEnabled: false
    });
    // Center along Z from -depth/2 to +depth/2
    geo.translate(0, 0, -depth / 2);
    return geo;
  }

  _createPlanarRingGeometry(innerR, outerR, segments = 128) {
    const geo = new THREE.RingGeometry(innerR, outerR, segments, 1);
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      uv.setXY(i, (x / outerR + 1) / 2, (y / outerR + 1) / 2);
    }
    uv.needsUpdate = true;
    return geo;
  }

  _createPlanarCircleGeometry(radius, segments = 96) {
    const geo = new THREE.CircleGeometry(radius, segments);
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      uv.setXY(i, (x / radius + 1) / 2, (y / radius + 1) / 2);
    }
    uv.needsUpdate = true;
    return geo;
  }

  // =========================================================================
  // PROCEDURAL CANVAS DIAL TEXTURES
  // =========================================================================

  /**
   * 24-hour horizontal ring top face:
   * - Midnight (h=0) at back (-Z), advancing clockwise when viewed from above:
   *   6 AM at right (+X), Noon (h=12) at front (+Z), 6 PM at left (-X).
   * - AM hours (0..11): black 12, 1, 2, ..., 11
   * - PM hours (12..23): red 12, 1, 2, ..., 11
   */
  _createHourRingTexture() {
    const size = 2048;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const c = size / 2;
    const scale = c / this.R_HOUR_OUT;

    // Clean light brushed-aluminum backdrop
    ctx.fillStyle = '#e3e6eb';
    ctx.fillRect(0, 0, size, size);

    // Subtle concentric brushed finish rings
    ctx.strokeStyle = 'rgba(120, 128, 140, 0.08)';
    ctx.lineWidth = 1.5;
    for (let r = this.R_HOUR_IN * scale; r <= this.R_HOUR_OUT * scale; r += 6) {
      ctx.beginPath();
      ctx.arc(c, c, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Subtle rim border lines
    ctx.strokeStyle = 'rgba(60, 65, 75, 0.35)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(c, c, (this.R_HOUR_IN + 1.2) * scale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(c, c, (this.R_HOUR_OUT - 1.2) * scale, 0, Math.PI * 2);
    ctx.stroke();

    const rInnerPx = this.R_HOUR_IN * scale;
    const rTextPx = ((this.R_HOUR_IN + this.R_HOUR_OUT) * 0.5 + 3.5) * scale;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // 48 half-hour sub-ticks + 24 major hour ticks and numerals
    for (let i = 0; i < 48; i++) {
      const alpha = (i / 48) * Math.PI * 2;
      const isHour = (i % 2 === 0);
      const hour = i / 2;
      const isPM = (i >= 24);
      const color = isPM ? '#c81d25' : '#14161a';

      const sinA = Math.sin(alpha);
      const cosA = Math.cos(alpha);

      // Tick mark along inner edge
      const tickLen = isHour ? (hour % 6 === 0 ? 11 : 8) * scale : 4.5 * scale;
      ctx.strokeStyle = color;
      ctx.lineWidth = isHour ? (hour % 6 === 0 ? 5.5 : 3.8) : 2.2;
      ctx.beginPath();
      ctx.moveTo(c + rInnerPx * sinA, c - rInnerPx * cosA);
      ctx.lineTo(c + (rInnerPx + tickLen) * sinA, c - (rInnerPx + tickLen) * cosA);
      ctx.stroke();

      if (isHour) {
        const label = (hour % 12 === 0) ? '12' : String(hour % 12);
        const tx = c + rTextPx * sinA;
        const ty = c - rTextPx * cosA;

        ctx.save();
        ctx.translate(tx, ty);
        // Orient radially inward so front daytime numerals (around Noon at +Z) read right-side-up
        ctx.rotate(alpha + Math.PI);
        ctx.fillStyle = color;
        ctx.font = (hour % 12 === 0)
          ? '700 84px "Segoe UI", "Helvetica Neue", Arial, sans-serif'
          : '600 76px "Segoe UI", "Helvetica Neue", Arial, sans-serif';
        ctx.fillText(label, 0, 0);
        ctx.restore();
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  /**
   * 60-minute vertical ring texture:
   * - 0 at top, every 5 minutes labeled (0, 5, 10, ..., 55) + 1-minute ticks.
   * - isBack = false (front +Z face): clockwise 0 -> 5 -> 10 ...
   * - isBack = true  (back  -Z face): mirrored angular positions so every numeral sits
   *   directly behind its matching front numeral, while the digits themselves remain readable.
   */
  _createMinuteRingTexture(isBack) {
    const size = 2048;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const c = size / 2;
    const scale = c / this.R_MIN_OUT;

    ctx.fillStyle = '#e6e9ee';
    ctx.fillRect(0, 0, size, size);

    // Subtle concentric brushed lines
    ctx.strokeStyle = 'rgba(120, 128, 140, 0.08)';
    ctx.lineWidth = 1.5;
    for (let r = this.R_MIN_IN * scale; r <= this.R_MIN_OUT * scale; r += 6) {
      ctx.beginPath();
      ctx.arc(c, c, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Crisp rim hairlines
    ctx.strokeStyle = 'rgba(60, 65, 75, 0.35)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(c, c, (this.R_MIN_IN + 1.2) * scale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(c, c, (this.R_MIN_OUT - 1.2) * scale, 0, Math.PI * 2);
    ctx.stroke();

    const rInnerPx = this.R_MIN_IN * scale;
    const rTextPx = ((this.R_MIN_IN + this.R_MIN_OUT) * 0.5 + 3.0) * scale;
    const dirSign = isBack ? -1 : 1;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let m = 0; m < 60; m++) {
      const beta = (m / 60) * Math.PI * 2;
      const angle = dirSign * beta;
      const sinA = Math.sin(angle);
      const cosA = Math.cos(angle);
      const isMajor = (m % 5 === 0);

      // Tick mark along inner edge of minute ring
      const tickLen = isMajor ? 9.5 * scale : 4.5 * scale;
      ctx.strokeStyle = (m === 0) ? '#c81d25' : '#181a20';
      ctx.lineWidth = isMajor ? 5.0 : 2.2;
      ctx.beginPath();
      ctx.moveTo(c + rInnerPx * sinA, c - rInnerPx * cosA);
      ctx.lineTo(c + (rInnerPx + tickLen) * sinA, c - (rInnerPx + tickLen) * cosA);
      ctx.stroke();

      if (isMajor) {
        const tx = c + rTextPx * sinA;
        const ty = c - rTextPx * cosA;
        ctx.save();
        ctx.translate(tx, ty);
        // Radially outward (0 upright at top)
        ctx.rotate(angle);
        ctx.fillStyle = (m === 0) ? '#c81d25' : '#14161a';
        ctx.font = '700 94px "Segoe UI", "Helvetica Neue", Arial, sans-serif';
        ctx.fillText(String(m), 0, 0);
        ctx.restore();
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  /**
   * Inner seconds disk dial texture (used on BOTH faces):
   * - Conventional clockwise layout: 60 at top (aligned with red minute marker),
   *   5, 10, 15, ..., 55 going clockwise.
   */
  _createSecondsDiskTexture() {
    const size = 1024;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const c = size / 2;
    const rOuter = c;
    const scale = c / (this.R_DISK - 1.5);

    // Light satin silver dial background
    ctx.fillStyle = '#eceff3';
    ctx.fillRect(0, 0, size, size);

    // Subtle radial brushed sheen rings
    ctx.strokeStyle = 'rgba(130, 138, 150, 0.08)';
    ctx.lineWidth = 1.2;
    for (let r = 24; r < rOuter; r += 8) {
      ctx.beginPath();
      ctx.arc(c, c, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Outer track border
    ctx.strokeStyle = 'rgba(60, 65, 75, 0.35)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(c, c, rOuter - 4, 0, Math.PI * 2);
    ctx.stroke();

    const rTickOuter = rOuter - 6;
    const rText = rOuter - 25 * scale;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    for (let s = 0; s < 60; s++) {
      const gamma = (s / 60) * Math.PI * 2;
      const sinG = Math.sin(gamma);
      const cosG = Math.cos(gamma);
      const isMajor = (s % 5 === 0);

      const tickLen = isMajor ? 10 * scale : 5 * scale;
      ctx.strokeStyle = (s === 0) ? '#c81d25' : '#1a1c22';
      ctx.lineWidth = isMajor ? 4.2 : 1.8;
      ctx.beginPath();
      ctx.moveTo(c + rTickOuter * sinG, c - rTickOuter * cosG);
      ctx.lineTo(c + (rTickOuter - tickLen) * sinG, c - (rTickOuter - tickLen) * cosG);
      ctx.stroke();

      if (isMajor) {
        const label = (s === 0) ? '60' : String(s);
        const tx = c + rText * sinG;
        const ty = c - rText * cosG;

        ctx.save();
        ctx.translate(tx, ty);
        ctx.rotate(gamma);
        ctx.fillStyle = (s === 0) ? '#c81d25' : '#14161a';
        ctx.font = '700 54px "Segoe UI", "Helvetica Neue", Arial, sans-serif';
        ctx.fillText(label, 0, 0);
        ctx.restore();
      }
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  /**
   * Subtle procedural warm oak wood texture for the plinth base.
   */
  _createWoodTexture() {
    const w = 512;
    const h = 256;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#b98d58';
    ctx.fillRect(0, 0, w, h);

    for (let y = 0; y < h; y += 2) {
      const wave = Math.sin(y * 0.09) * 10 + Math.sin(y * 0.27) * 5;
      const alpha = 0.04 + 0.05 * Math.abs(Math.sin(y * 0.14));
      ctx.strokeStyle = (y % 4 === 0)
        ? `rgba(110, 72, 34, ${alpha})`
        : `rgba(225, 190, 140, ${alpha * 0.8})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(0, y);
      for (let x = 0; x <= w; x += 32) {
        ctx.lineTo(x, y + Math.sin(x * 0.015 + y * 0.04) * 2.5 + wave * 0.1);
      }
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  // =========================================================================
  // LIFECYCLE & KINEMATICS UPDATE
  // =========================================================================
  activate() {
    this.active = true;
    this._lastUpdateTimeMs = null;
    const el = document.getElementById(this.containerId);
    if (el) {
      el.classList.remove('hidden');
      el.style.display = '';
    }
  }

  deactivate() {
    this.active = false;
    this._lastUpdateTimeMs = null;
    const el = document.getElementById(this.containerId);
    if (el) {
      el.classList.add('hidden');
    }
  }

  /**
   * Enable or disable Follow camera mode.
   * @param {boolean} enabled
   * @param {boolean} fromUserControl - true when disabled because user manually took camera control
   */
  setFollowEnabled(enabled, fromUserControl = false) {
    const next = Boolean(enabled);
    if (this.followEnabled === next) return;
    this.followEnabled = next;
    this._lastUpdateTimeMs = null;

    if (next && this.controls) {
      // Flush any residual OrbitControls drag inertia before smoothly gliding into Follow pose
      this._updatingFollowCamera = true;
      const wasDamping = this.controls.enableDamping;
      this.controls.enableDamping = false;
      this.controls.update();
      this.controls.enableDamping = wasDamping;
      this._updatingFollowCamera = false;
    }

    if (typeof this.onFollowChange === 'function') {
      this.onFollowChange(this.followEnabled, fromUserControl);
    }
  }

  /**
   * Enable or disable Demo (speeded-up) mode.
   * Advances 30 simulated minutes every 5 real seconds (1 hour per 10s) starting seamlessly
   * from the current real time; returns to real time when turned off.
   */
  setDemoEnabled(enabled) {
    const next = Boolean(enabled);
    if (this.demoEnabled === next) return;
    this.demoEnabled = next;
    if (next) {
      this._demoStartRealMs = performance.now();
      this._demoStartHour24 = this._lastRealHour24;
    } else {
      this._demoStartRealMs = null;
    }
  }

  resize(width, height) {
    if (!this.renderer || !this.camera) return;
    const w = width || window.innerWidth;
    const h = height || window.innerHeight;
    this.camera.aspect = w / Math.max(h, 1);
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);

    if (!this.userInteracted && !this.followEnabled) {
      this._positionDefaultCamera(w, h);
    }
  }

  update(timeKeeper) {
    if (!this.active || !this.renderer) return;

    const continuousMin = this._updateKinematics(timeKeeper);

    if (this.followEnabled) {
      this._updateFollowCamera(continuousMin);
    } else if (this.controls) {
      this.controls.update();
    }

    this.renderer.render(this.scene, this.camera);
  }

  /**
   * Smoothly steers the camera in spherical coordinates to keep:
   * 1. A comfortable, natural elevation: 27° normally, rising only to 39.5° as the minute pointer sweeps
   *    across the bottom (:20..:42) — just above the 37° grazing line needed to see the lower edge and
   *    numerals of the minute ring over the horizontal ring without looking steeply from above.
   * 2. The red hour pointer (-X side of vertical ring) biased toward the front-left foreground
   *    (psi in [-46°, +8°]), while gliding closer to front (-18°) around :35..:40 so 39.5° elevation
   *    still clears the lower-left numerals cleanly.
   * 3. Front clockwise surface of the vertical minute ring and whichever face of the seconds disk is
   *    tilted toward the viewer open and readable (with smooth flips at :27.5 and :57.5).
   * 4. Stationary left/right support posts dodged when the camera passes near ±X.
   */
  _updateFollowCamera(continuousMin) {
    const nowMs = performance.now();
    let dt = 1 / 60;
    if (this._lastUpdateTimeMs !== null) {
      dt = Math.min(0.1, Math.max(0.001, (nowMs - this._lastUpdateTimeMs) / 1000));
    }
    this._lastUpdateTimeMs = nowMs;

    const min60 = ((continuousMin % 60) + 60) % 60;

    // 1a. Camera elevation: 27° baseline, rising smoothly to 39.5° across the bottom (:25..:40) —
    //     just 2.5° above the 37° grazing threshold of the minute ring's lower outer edge.
    const baseElev = 27.0;
    const bottomElev = 39.5;
    let elevDeg;
    if (min60 >= 14.0 && min60 < 25.0) {
      const s = 0.5 - 0.5 * Math.cos(Math.PI * (min60 - 14.0) / 11.0);
      elevDeg = baseElev + (bottomElev - baseElev) * s;
    } else if (min60 >= 25.0 && min60 < 40.0) {
      elevDeg = bottomElev;
    } else if (min60 >= 40.0 && min60 < 47.0) {
      const s = 0.5 - 0.5 * Math.cos(Math.PI * (min60 - 40.0) / 7.0);
      elevDeg = bottomElev - (bottomElev - baseElev) * s;
    } else {
      elevDeg = baseElev;
    }
    const targetElev = THREE.MathUtils.degToRad(elevDeg);

    // 1b. Relative azimuth psi in vertical ring frame (biased front-left [-46°, +8°] to keep the
    //     -90° red hour indicator near the front, easing to -18° across :35..:40 so 39.5° elevation
    //     clears the lower-left numerals without needing a high overhead angle).
    let psiDeg;
    if (min60 >= 27.5 && min60 < 57.5) {
      if (min60 < 38.0) {
        const s = 0.5 - 0.5 * Math.cos(Math.PI * (min60 - 27.5) / 10.5);
        psiDeg = -44.0 + 26.0 * s; // -44° -> -18°
      } else {
        const s = 0.5 - 0.5 * Math.cos(Math.PI * (min60 - 38.0) / 19.5);
        psiDeg = -18.0 + 26.0 * s; // -18° -> +8° at :57.5
      }
    } else {
      const u = min60 >= 57.5 ? (min60 - 57.5) : (min60 + 2.5); // [0, 30)
      if (u <= 15.0) {
        psiDeg = -46.0;
      } else {
        const s = 0.5 - 0.5 * Math.cos(Math.PI * (u - 15.0) / 15.0);
        psiDeg = -46.0 + 54.0 * s; // -46° -> +8° at :27.5
      }
    }
    const psi = THREE.MathUtils.degToRad(psiDeg);

    // 2. Convert to world azimuth and dodge stationary vertical support posts at ±X (±PI/2)
    const ringYaw = this.verticalRingGroup.rotation.y;
    let targetAzim = ringYaw + psi;
    const postClearance = THREE.MathUtils.degToRad(10);
    const postAzimuths = [Math.PI / 2, -Math.PI / 2];
    for (let i = 0; i < postAzimuths.length; i++) {
      const postAz = postAzimuths[i];
      const diff = Math.atan2(Math.sin(targetAzim - postAz), Math.cos(targetAzim - postAz));
      if (Math.abs(diff) < postClearance) {
        targetAzim = postAz + (diff >= 0 ? postClearance : -postClearance);
      }
    }

    // 3. Responsive viewing distance
    const aspect = this.camera.aspect || 1;
    const distScale = aspect < 1.0 ? 1.0 / Math.max(aspect, 0.52) : 1.0;
    const targetDist = this.baseCameraDistance * distScale;

    // 4. Snap on very first frame, otherwise damp smoothly in spherical coordinates around the clock.
    //    Use slightly brisker damping during Demo mode so the twice-per-hour flip settles cleanly within ~0.8s
    //    of each 5-second half-cycle.
    const snap = this._needsInitialFollowSnap;
    this._needsInitialFollowSnap = false;
    const dampRate = this.demoEnabled ? 4.5 : 2.6;
    const t = snap ? 1.0 : (1.0 - Math.exp(-dampRate * dt));

    const curTarget = this.controls
      ? this.controls.target
      : new THREE.Vector3(0, this.targetY, 0);

    if (snap) {
      curTarget.set(0, this.targetY, 0);
    } else {
      curTarget.x += (0 - curTarget.x) * t;
      curTarget.y += (this.targetY - curTarget.y) * t;
      curTarget.z += (0 - curTarget.z) * t;
    }

    let newAzim, newElev, newDist;
    if (snap) {
      newAzim = targetAzim;
      newElev = targetElev;
      newDist = targetDist;
    } else {
      const dx = this.camera.position.x - curTarget.x;
      const dy = this.camera.position.y - curTarget.y;
      const dz = this.camera.position.z - curTarget.z;
      const curDist = Math.max(10, Math.sqrt(dx * dx + dy * dy + dz * dz));
      const curHoriz = Math.sqrt(dx * dx + dz * dz);
      const curElev = Math.atan2(dy, Math.max(curHoriz, 1e-5));
      const curAzim = Math.atan2(dx, dz);

      const deltaAz = Math.atan2(Math.sin(targetAzim - curAzim), Math.cos(targetAzim - curAzim));
      newAzim = curAzim + deltaAz * t;
      newElev = curElev + (targetElev - curElev) * t;
      newDist = curDist + (targetDist - curDist) * t;
    }

    const cosElev = Math.cos(newElev);
    this.camera.position.set(
      curTarget.x + newDist * cosElev * Math.sin(newAzim),
      curTarget.y + newDist * Math.sin(newElev),
      curTarget.z + newDist * cosElev * Math.cos(newAzim)
    );

    if (this.controls) {
      this._updatingFollowCamera = true;
      this.controls.update();
      this._updatingFollowCamera = false;
    } else {
      this.camera.lookAt(curTarget);
    }
  }

  _updateKinematics(timeKeeper) {
    let hour24, rawMin, rawSec, ms;
    if (timeKeeper) {
      hour24 = timeKeeper.hours;
      rawMin = timeKeeper.minutes;
      rawSec = timeKeeper.seconds;
      ms = timeKeeper.millis;
    } else {
      const now = new Date();
      hour24 = now.getHours();
      rawMin = now.getMinutes();
      rawSec = now.getSeconds();
      ms = now.getMilliseconds();
    }

    // Continuous seconds/minutes/hours for smooth gimbal ring & inner disk rotation
    const continuousSec = rawSec + ms / 1000;
    const realContinuousMin = rawMin + continuousSec / 60;
    const realContinuousHour24 = hour24 + realContinuousMin / 60;
    this._lastRealHour24 = realContinuousHour24;

    let continuousMin = realContinuousMin;
    let continuousHour24 = realContinuousHour24;

    if (this.demoEnabled) {
      if (this._demoStartRealMs === null) {
        this._demoStartRealMs = performance.now();
        this._demoStartHour24 = realContinuousHour24;
      }
      // 1 simulated hour per 10 real seconds => 30-minute disk flip every 5 real seconds
      const elapsedSec = (performance.now() - this._demoStartRealMs) / 1000;
      const totalDemoHours = this._demoStartHour24 + (elapsedSec / 10.0);
      continuousHour24 = ((totalDemoHours % 24) + 24) % 24;
      continuousMin = (continuousHour24 * 60) % 60;
    }

    // 1. Vertical ring rotates around Y once per 24 hours (clockwise viewed from above)
    //    Red hour indicator sits on local -X; theta_y = -alpha - PI/2 aligns it with
    //    (sin(alpha), 0, -cos(alpha)) where h=0 (midnight) is at -Z and h=12 (noon) is at +Z.
    const hourAlpha = (continuousHour24 / 24) * Math.PI * 2;
    this.verticalRingGroup.rotation.y = -hourAlpha - Math.PI / 2;

    // 2. Inner disk rotates around vertical ring's local Z normal once per hour
    //    Red minute indicator sits at local +Y; rotation.z = -beta aligns it with
    //    (sin(beta), cos(beta), 0) matching 0 at top and 5..55 clockwise on the front face.
    const minuteBeta = (continuousMin / 60) * Math.PI * 2;
    this.innerDiskPivot.rotation.z = -minuteBeta;

    // 3. Ticking second hands (1 Hz) on both faces of the inner disk.
    //    Each face group faces its own +Z, so rotation.z = -gamma rotates BOTH hands
    //    clockwise when viewed straight-on from their respective faces (opposite in 3D space).
    const discreteSec = Math.floor(rawSec) % 60;
    const secGamma = (discreteSec / 60) * Math.PI * 2;
    this.secondHandPivotA.rotation.z = -secGamma;
    this.secondHandPivotB.rotation.z = -secGamma;

    return continuousMin;
  }
}
