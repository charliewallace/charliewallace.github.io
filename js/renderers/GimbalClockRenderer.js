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
 *
 * Modes:
 * - Follow (ON by default): smoothly orbits the camera in spherical coordinates to keep the top of
 *   the horizontal hour ring, the clockwise front face of the vertical minute ring, both red pointers,
 *   and the upward-tilting face of the seconds disk clearly readable. Auto-disables on manual drag/zoom.
 * - Demo (OFF by default): advances 1 simulated hour every 10 real seconds (5s per 30-min disk flip).
 * - Gears (OFF by default): elaborates both gimbal axes with nested rotating carrier rings, smooth
 *   flanged/double support rollers, drive motors, and angular trapezoidal spur gears.
 */

class GimbalClockRenderer {
  constructor(containerId = 'gimbal-container', options = {}) {
    this.containerId = containerId;
    this.options = options;
    this.active = false;
    this.initialized = false;

    // Geometry dimensions (3D world units) — Classic mode
    this.R_HOUR_OUT = 215;
    this.R_HOUR_IN = 178;
    this.H_HOUR = 16;

    // Shared chunky angular spur-gear module & tooth proportions (flat top, flat root, angled flanks)
    this.GEAR_MODULE = 1.68;
    this.GEAR_ADDENDUM = 0.78 * this.GEAR_MODULE; // 1.3104
    this.GEAR_DEDENDUM = 0.98 * this.GEAR_MODULE; // 1.6464

    // Gears mode nested horizontal hours ring & 2-gear drive dimensions:
    // Inner hours ring has a single wide lower recess (bottom 2/3 of thickness) for smooth support wheels
    // and an upper 1/3 raised brass spur gear (223 teeth) meshing with a 12-tooth horizontal motor gear.
    this.N_HOUR_RING_TEETH = 223;
    this.N_HOUR_DRIVE_TEETH = 12;
    this.R_HOUR_RING_PITCH = 0.5 * this.GEAR_MODULE * this.N_HOUR_RING_TEETH;   // 187.32
    this.R_HOUR_DRIVE_PITCH = 0.5 * this.GEAR_MODULE * this.N_HOUR_DRIVE_TEETH; // 10.08
    this.R_CARRIER_IN = 170;
    this.R_CARRIER_RECESS = 184.4; // Lower 2/3 recessed outer radius (root 185.67 sits +1.27 proud)
    this.R_CARRIER_OUT = this.R_HOUR_RING_PITCH + this.GEAR_ADDENDUM; // 188.63 gear tip radius
    this.H_CARRIER = 14;
    this.R_GEARS_HOUR_IN = 193.5;
    this.R_GEARS_HOUR_OUT = 230.5;
    this.R_MOTOR = this.R_HOUR_RING_PITCH + this.R_HOUR_DRIVE_PITCH; // 197.40 exact center distance
    this.R_DRIVE_ROLLER = this.R_HOUR_DRIVE_PITCH;
    this.R_MOTOR_CUTOUT = 13.0; // Clears drive gear tip radius (11.39) by 1.61 units
    this.MOTOR_HOUR_POS = 17.5; // Front-left near the 18h left support post (between 5 and 6 PM)
    this.R_HOUR_SUPPORT_BARREL = 5.2; // Smooth underside load-bearing wheel barrel radius
    this.R_HOUR_SUPPORT_FLANGE = 9.8; // Smooth outer flange extending partway up into lower recess

    this.R_MIN_OUT = 168;
    this.R_MIN_IN = 132;
    this.T_MIN = 14;

    // Gears mode nested vertical minute rings & 3-gear seconds-disk drive dimensions:
    // Gear A: 160-tooth brass ring gear on central raised band of inner minutes ring
    // Gear B: 21-tooth thin intermediate steel gear embedded inside outer minutes ring
    // Gear C: 9-tooth steel pinion gear on underside +X motor shaft
    this.N_MIN_RING_TEETH = 160;
    this.N_MIN_MID_TEETH = 21;
    this.N_MIN_PINION_TEETH = 9;
    this.R_MIN_RING_PITCH = 0.5 * this.GEAR_MODULE * this.N_MIN_RING_TEETH;     // 134.40
    this.R_MIN_MID_PITCH = 0.5 * this.GEAR_MODULE * this.N_MIN_MID_TEETH;       // 17.64
    this.R_MIN_PINION_PITCH = 0.5 * this.GEAR_MODULE * this.N_MIN_PINION_TEETH; // 7.56

    this.R_GEARS_OUTER_MIN_IN = 136.8; // Clears 135.71 inner ring gear tips by 1.09 units
    this.R_GEARS_INNER_MIN_IN = 122.0; // Meets R_DISK (122)
    this.R_GEARS_INNER_GROOVE = 132.0; // Smooth open recessed step floor on front & back (root 132.75 sits +0.75 proud)
    this.R_GEARS_INNER_RAISED = this.R_MIN_RING_PITCH;
    this.T_GEARS_INNER_MIN = 10.8;     // z in [-5.4, +5.4]

    // Embedded large thin intermediate gear (Gear B, diameter 37.9 > 31.2 outer minute ring width)
    this.MIN_DRIVE_ROLLER_MIN_POS = 16.95; // Just below 15-min (+X) midline, cleanly between 15 and 20
    this.R_MIN_DRIVE_CENTER = this.R_MIN_RING_PITCH + this.R_MIN_MID_PITCH; // 152.04 exact pitch center distance
    this.R_MIN_DRIVE_ROLLER = this.R_MIN_MID_PITCH;

    // Small motor under +X side of inner hours ring (diameter 10.4 < 15, axis along local Z).
    // Exact X is computed from R_MIN_MID_PITCH + R_MIN_PINION_PITCH = 25.20 center distance (~169.81),
    // keeping Gear C & motor within R <= 178.7 so they clear inside the R >= 180.15 underside support wheels over 360°.
    this.SEC_MOTOR_Y = -16.8;
    const _driveBeta = (this.MIN_DRIVE_ROLLER_MIN_POS / 60) * Math.PI * 2;
    const _largeX = this.R_MIN_DRIVE_CENTER * Math.sin(_driveBeta);
    const _largeY = this.R_MIN_DRIVE_CENTER * Math.cos(_driveBeta);
    const _distBC = this.R_MIN_MID_PITCH + this.R_MIN_PINION_PITCH; // 25.20
    const _dyBC = this.SEC_MOTOR_Y - _largeY;
    this.SEC_MOTOR_X = _largeX + Math.sqrt(Math.max(0, _distBC * _distBC - _dyBC * _dyBC));
    this.R_SEC_MOTOR_BODY = 5.2; // Diameter 10.4 (< 15 width of inner hours ring)
    this.L_SEC_MOTOR_BODY = 12.0;

    // Three smooth embedded support double-rollers (diameter 16.8 < half of intermediate gear), tangent to R_GROOVE
    this.R_MIN_SUPPORT_ROLLER = 8.4;
    this.R_MIN_SUPPORT_CENTER = this.R_GEARS_INNER_GROOVE + this.R_MIN_SUPPORT_ROLLER + 0.05; // 140.45
    this.MIN_SUPPORT_MIN_POSITIONS = [2.5, 32.5, 47.5];

    this.R_DISK = 122;
    this.T_DISK = 8;

    this.POST_OFFSET = 20;
    this.POST_X = this.R_HOUR_OUT + this.POST_OFFSET;             // 235 (Classic)
    this.POST_X_GEARS = this.R_GEARS_HOUR_OUT + this.POST_OFFSET; // 250.5 (Gears)
    this.POST_RADIUS = 7.5;
    this.BASE_TOP_Y = -196;
    this.BASE_HEIGHT = 28;
    this.BASE_WIDTH = 544;
    this.BASE_DEPTH = 210;

    // Camera framing defaults
    this.targetY = -22;
    this.baseCameraDistance = 760;
    this.userInteracted = false;
    this._fallbackTarget = new THREE.Vector3(0, this.targetY, 0);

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

    // Gears mode: OFF by default. Elaborates the clock with nested rotating carrier rings,
    // support rollers, drive motors, circular cutout, and meshing spur gears.
    this.gearsEnabled = options.gearsEnabled !== undefined ? options.gearsEnabled : false;

    // Mode-switched mesh groups & animated gear/roller references
    this.postAssemblies = []; // { group, side }
    this.classicHourGroup = null;
    this.classicHourIndicator = null;
    this.classicOppositeCoupler = null;
    this.classicMinuteRingGroup = null;
    this.classicMinuteIndicator = null;
    this.classicDiskPin = null;

    this.gearsStatHourGroup = null;
    this.gearsCarrierGroup = null;
    this.gearsOuterMinuteGroup = null;
    this.gearsInnerMinuteGroup = null;
    this.gearsDriveGearPivot = null;
    this.gearsBearingRollerPivots = [];
    this.gearsMinLargeDrivePivot = null;
    this.gearsMinSmallPinionPivot = null;
    this.gearsMinSupportPivots = [];
    this._gearsHourMotorPhi12 = 0;
    this._gearsMinPhiAB = 0;
    this._gearsMinPhiBC = 0;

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
      this.controls.zoomSpeed = 0.15;
      this.controls.minDistance = 80;
      this.controls.maxDistance = 1800;
      this.controls.screenSpacePanning = true;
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
      metalCarrier: new THREE.MeshStandardMaterial({
        color: 0xbac2cd,
        roughness: 0.34,
        metalness: 0.36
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
      motorHousing: new THREE.MeshStandardMaterial({
        color: 0x4b515c,
        roughness: 0.38,
        metalness: 0.48
      }),
      gearSteel: new THREE.MeshStandardMaterial({
        color: 0x525a66,
        roughness: 0.33,
        metalness: 0.50
      }),
      rollerTire: new THREE.MeshStandardMaterial({
        color: 0x262930,
        roughness: 0.55,
        metalness: 0.18
      }),
      steelShaft: new THREE.MeshStandardMaterial({
        color: 0xe2e7ee,
        roughness: 0.22,
        metalness: 0.60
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
    this._buildGearsStationaryHourAssembly();
    this._buildVerticalMinuteRingAndDisk();
    this._buildGearsRotatingCarrierAssembly();
    this._buildGearsMinutesAndSecondsDriveAssembly();
    this._applyGearsVisibility();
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

    // Two vertical cylindrical posts on left (-X) and right (+X), each in its own sub-group
    // so X shifts cleanly between Classic (R_HOUR_OUT + 20) and Gears (R_GEARS_HOUR_OUT + 20).
    const postTopY = 18;
    const postHeight = postTopY - this.BASE_TOP_Y;
    const postCenterY = (postTopY + this.BASE_TOP_Y) / 2;

    const postGeo = new THREE.CylinderGeometry(this.POST_RADIUS, this.POST_RADIUS, postHeight, 32);
    const footFlangeGeo = new THREE.CylinderGeometry(this.POST_RADIUS * 1.6, this.POST_RADIUS * 1.75, 4, 32);
    const topCapGeo = new THREE.CylinderGeometry(this.POST_RADIUS * 0.92, this.POST_RADIUS * 0.92, 4, 32);

    // Horizontal mounting pin connecting each post inward by POST_OFFSET to the outer horizontal ring
    const pinLength = this.POST_OFFSET + this.POST_RADIUS + 6;
    const pinGeo = new THREE.CylinderGeometry(4.5, 4.5, pinLength, 24);
    pinGeo.rotateZ(Math.PI / 2);

    const brassKnobGeo = new THREE.CylinderGeometry(5.5, 5.5, 6, 24);
    brassKnobGeo.rotateZ(Math.PI / 2);

    this.postAssemblies = [];
    [-1, 1].forEach((side) => {
      const postSubGroup = new THREE.Group();
      postSubGroup.position.x = side * this.POST_X;
      standGroup.add(postSubGroup);

      const post = new THREE.Mesh(postGeo, this.materials.metalBody);
      post.position.set(0, postCenterY, 0);
      post.castShadow = true;
      post.receiveShadow = true;
      postSubGroup.add(post);

      const foot = new THREE.Mesh(footFlangeGeo, this.materials.metalDarkTrim);
      foot.position.set(0, this.BASE_TOP_Y + 2, 0);
      foot.receiveShadow = true;
      postSubGroup.add(foot);

      const topCap = new THREE.Mesh(topCapGeo, this.materials.brassAccent);
      topCap.position.set(0, postTopY + 2, 0);
      postSubGroup.add(topCap);

      // Pin bridging post inward to horizontal ring outer edge
      const pin = new THREE.Mesh(pinGeo, this.materials.brassAccent);
      pin.position.set(-side * (this.POST_OFFSET / 2), 0, 0);
      pin.castShadow = true;
      postSubGroup.add(pin);

      // Small outer brass cap on outside of post
      const knob = new THREE.Mesh(brassKnobGeo, this.materials.brassAccent);
      knob.position.set(side * (this.POST_RADIUS + 3), 0, 0);
      postSubGroup.add(knob);

      this.postAssemblies.push({ group: postSubGroup, side });
    });
  }

  // =========================================================================
  // 2. OUTER HORIZONTAL 24-HOUR RING (CLASSIC MODE — STATIONARY)
  // =========================================================================
  _buildHorizontalHourRing() {
    const group = new THREE.Group();
    this.classicHourGroup = group;
    this.clockRoot.add(group);

    // Solid extruded metal annulus (centered vertically on y = 0)
    const ringGeo = this._createExtrudedAnnulus(this.R_HOUR_OUT, this.R_HOUR_IN, this.H_HOUR, 128);
    ringGeo.rotateX(-Math.PI / 2); // Lay flat in XZ plane
    const ringBody = new THREE.Mesh(ringGeo, this.materials.metalBody);
    ringBody.castShadow = true;
    ringBody.receiveShadow = true;
    group.add(ringBody);

    // High-resolution crisp dial texture on the top face (y = +H_HOUR/2 + epsilon)
    const topDialTex = this._createHourRingTexture(this.R_HOUR_IN, this.R_HOUR_OUT, false);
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
  // 2B. GEARS MODE STATIONARY OUTER HOUR RING + MOTOR + CUTOUT + BEARINGS
  // =========================================================================
  _buildGearsStationaryHourAssembly() {
    const group = new THREE.Group();
    this.gearsStatHourGroup = group;
    this.clockRoot.add(group);

    const outerR = this.R_GEARS_HOUR_OUT;
    const innerR = this.R_GEARS_HOUR_IN;
    const motorAlpha = (this.MOTOR_HOUR_POS / 24) * Math.PI * 2;

    // 1. Stationary outer 24-hour ring WITH circular motor cutout in its inner edge
    const ringShape = this._createAnnulusShapeWithCutout(
      outerR,
      innerR,
      this.R_MOTOR,
      this.R_MOTOR_CUTOUT,
      motorAlpha
    );

    const ringBodyGeo = new THREE.ExtrudeGeometry(ringShape, {
      depth: this.H_HOUR,
      curveSegments: 96,
      bevelEnabled: false
    });
    ringBodyGeo.translate(0, 0, -this.H_HOUR / 2);
    ringBodyGeo.rotateX(-Math.PI / 2);
    const ringBody = new THREE.Mesh(ringBodyGeo, this.materials.metalBody);
    ringBody.castShadow = true;
    ringBody.receiveShadow = true;
    group.add(ringBody);

    // Matching top dial surface with exact geometric circular cutout
    const topFaceGeo = new THREE.ShapeGeometry(ringShape, 96);
    this._applyPlanarUVs(topFaceGeo, outerR);

    const topDialTex = this._createHourRingTexture(innerR, outerR, true);
    const topDialMat = new THREE.MeshStandardMaterial({
      map: topDialTex,
      roughness: 0.42,
      metalness: 0.14
    });
    const topFace = new THREE.Mesh(topFaceGeo, topDialMat);
    topFace.rotation.x = -Math.PI / 2;
    topFace.position.y = this.H_HOUR / 2 + 0.15;
    topFace.receiveShadow = true;
    group.add(topFace);

    // 2. Vertical Cylindrical Drive Motor + Shaft + Drive Roller at front-left (17.5h)
    const motorX = this.R_MOTOR * Math.sin(motorAlpha);
    const motorZ = -this.R_MOTOR * Math.cos(motorAlpha);

    const motorUnit = new THREE.Group();
    motorUnit.position.set(motorX, 0, motorZ);
    // Orient local +X radially outward from clock center so mounting bracket points under the stationary ring
    const radialOutAngle = Math.atan2(motorZ, motorX); // standard XZ angle from +X
    motorUnit.rotation.y = -radialOutAngle;
    this._gearsHourMotorPhi12 = Math.atan2(-motorZ, motorX); // Polar angle in (X, -Z) gear plane
    group.add(motorUnit);

    // Main cylindrical motor body (vertical axis, hanging below bottom edge y = -8 of stationary ring)
    const motorBodyH = 28;
    const motorBodyGeo = new THREE.CylinderGeometry(11.5, 11.5, motorBodyH, 32);
    const motorBody = new THREE.Mesh(motorBodyGeo, this.materials.motorHousing);
    motorBody.position.y = -this.H_HOUR / 2 - 4 - motorBodyH / 2; // y = -26 (-12..-40)
    motorBody.castShadow = true;
    motorBody.receiveShadow = true;
    motorUnit.add(motorBody);

    // Upper brass gearhead collar flush against underside of stationary ring (y = -12..-8)
    const collarGeo = new THREE.CylinderGeometry(8.8, 9.5, 4.2, 28);
    const collar = new THREE.Mesh(collarGeo, this.materials.brassAccent);
    collar.position.y = -this.H_HOUR / 2 - 2.0;
    motorUnit.add(collar);

    // Bottom end-cap on motor
    const endCapGeo = new THREE.CylinderGeometry(10.8, 9.8, 2.5, 28);
    const endCap = new THREE.Mesh(endCapGeo, this.materials.metalDarkTrim);
    endCap.position.y = -this.H_HOUR / 2 - 4 - motorBodyH - 1.25;
    motorUnit.add(endCap);

    // Mounting flange bolting the motor housing solidly to the underside of the stationary outer ring
    const bracketGeo = new THREE.BoxGeometry(24, 3.2, 18);
    const bracket = new THREE.Mesh(bracketGeo, this.materials.metalDarkTrim);
    bracket.position.set(11, -this.H_HOUR / 2 - 1.6, 0);
    bracket.castShadow = true;
    motorUnit.add(bracket);

    const screwGeo = new THREE.CylinderGeometry(1.6, 1.6, 1.2, 14);
    [-5.5, 5.5].forEach((sz) => {
      const screw = new THREE.Mesh(screwGeo, this.materials.brassAccent);
      screw.position.set(18.5, -this.H_HOUR / 2 - 3.4, sz);
      motorUnit.add(screw);
    });

    // Vertical motor shaft projecting upward into the circular cutout (recessed below y = +8 so red pointer clears)
    const shaftBottomY = -this.H_HOUR / 2 - 2;
    const shaftTopY = 7.3;
    const shaftGeo = new THREE.CylinderGeometry(2.0, 2.0, shaftTopY - shaftBottomY, 20);
    const shaft = new THREE.Mesh(shaftGeo, this.materials.steelShaft);
    shaft.position.y = (shaftTopY + shaftBottomY) / 2;
    motorUnit.add(shaft);

    // Spinning 12-tooth Horizontal Spur Drive Gear inside the circular cutout, aligned vertically with the
    // top 1/3 raised 223-tooth brass gear rim (y in [+2.33, +7.0], center y = +4.67) of the inner hours ring!
    const raisedH = this.H_CARRIER / 3;
    const raisedCenterY = this.H_CARRIER / 2 - raisedH / 2; // +4.67
    this.gearsDriveGearPivot = new THREE.Group();
    this.gearsDriveGearPivot.position.y = raisedCenterY;
    motorUnit.add(this.gearsDriveGearPivot);
    this._addMeshingDriveGearWheel(this.gearsDriveGearPivot, {
      numTeeth: this.N_HOUR_DRIVE_TEETH,
      thickness: raisedH - 0.25,
      boreRadius: 2.0,
      hubRadius: 4.8,
      spokeCount: 2,
      spokeWidth: 1.3,
      axis: 'y',
      castShadow: true
    });

    // 3. Five Smooth Horizontal-Axle Flanged "Railroad" Support Wheels underneath the inner hours ring
    //    (60° spacing, skipping 17.5h motor slot):
    //    - Main barrel rolls underneath y = -7.0 (carrying downward gravity directly from below),
    //    - Outer flange extends partway up into the 2/3-height lower recess (R = 184.4) to center the ring radially!
    this.gearsBearingRollerPivots = [];
    const bearingHours = [1.5, 5.5, 9.5, 13.5, 21.5];
    const rRecess = this.R_CARRIER_RECESS; // 184.4
    const barrelR = this.R_HOUR_SUPPORT_BARREL; // 5.2
    const flangeR = this.R_HOUR_SUPPORT_FLANGE; // 9.8
    const ringBottomY = -this.H_CARRIER / 2;    // -7.0
    const axleY = ringBottomY - barrelR;        // -12.2 (top of barrel touches y = -7.0!)
    const barrelWidth = 4.2;                    // Spans x_local in [-4.25, -0.05] -> R = 180.15..184.35
    const flangeThick = 1.2;                    // Spans x_local in [+0.04, +1.24] -> R = 184.44..185.64

    bearingHours.forEach((bh) => {
      const bAlpha = (bh / 24) * Math.PI * 2;
      const bx = rRecess * Math.sin(bAlpha);
      const bz = -rRecess * Math.cos(bAlpha);

      const bUnit = new THREE.Group();
      bUnit.position.set(bx, 0, bz);
      const bOutAngle = Math.atan2(bz, bx);
      bUnit.rotation.y = -bOutAngle; // +X_local points radially outward, -X_local radially inward
      group.add(bUnit);

      // Sturdy underside hanger bracket bolted under the stationary outer ring (x_local >= +9.5 is under R >= 192.5)
      const topPlateGeo = new THREE.BoxGeometry(16.0, 2.4, 10.0);
      const topPlate = new THREE.Mesh(topPlateGeo, this.materials.metalDarkTrim);
      topPlate.position.set(17.5, -this.H_HOUR / 2 - 1.2, 0); // x_local in [9.5, 25.5]
      bUnit.add(topPlate);

      const dropArmGeo = new THREE.BoxGeometry(14.5, 6.4, 7.6);
      const dropArm = new THREE.Mesh(dropArmGeo, this.materials.metalDarkTrim);
      dropArm.position.set(11.5, -12.0, 0); // Reaches inward to x_local = +4.25 at axle height y = -12.2
      dropArm.castShadow = true;
      bUnit.add(dropArm);

      // Cantilevered horizontal radial steel axle (along X_local at y = -12.2, stopping at x_local = -4.20 so R >= 180.20)
      const axleLen = 10.85; // x_local in [-4.20, +6.65]
      const axleGeo = new THREE.CylinderGeometry(1.3, 1.3, axleLen, 16);
      axleGeo.rotateZ(Math.PI / 2);
      const axle = new THREE.Mesh(axleGeo, this.materials.steelShaft);
      axle.position.set(-4.20 + axleLen / 2, axleY, 0);
      bUnit.add(axle);

      // Spinning horizontal-axle flanged wheel pivot (rotates around X_local)
      const bPivot = new THREE.Group();
      bPivot.position.set(0, axleY, 0);
      bUnit.add(bPivot);

      // Load-bearing barrel rolling underneath y = -7.0 (x_local center = -2.225)
      this._addSpokedRollerWheel(bPivot, {
        radius: barrelR,
        thickness: barrelWidth,
        tireInset: 1.0,
        coreMat: this.materials.steelShaft,
        axis: 'x',
        spokeCount: 2,
        spokeWidth: 0.95,
        offset: -0.05 - barrelWidth / 2
      });

      // Outer vertical brass/dark-rimmed flange extending partway (+4.6 units, up to y = -2.4)
      // into the y in [-7.0, +2.33] lower recess of the inner hours ring
      const flangeTireGeo = new THREE.CylinderGeometry(flangeR, flangeR, flangeThick, 36);
      flangeTireGeo.rotateZ(Math.PI / 2);
      const flangeTire = new THREE.Mesh(flangeTireGeo, this.materials.rollerTire);
      flangeTire.position.x = 0.04 + flangeThick / 2;
      bPivot.add(flangeTire);

      const flangeCoreGeo = new THREE.CylinderGeometry(flangeR - 1.1, flangeR - 1.1, flangeThick + 0.14, 32);
      flangeCoreGeo.rotateZ(Math.PI / 2);
      const flangeCore = new THREE.Mesh(flangeCoreGeo, this.materials.brassAccent);
      flangeCore.position.x = 0.04 + flangeThick / 2;
      bPivot.add(flangeCore);

      const flangeBarGeo = new THREE.BoxGeometry(flangeThick + 0.26, (flangeR - 1.4) * 2, 1.0);
      for (let k = 0; k < 2; k++) {
        const fBar = new THREE.Mesh(flangeBarGeo, this.materials.motorHousing);
        fBar.position.x = 0.04 + flangeThick / 2;
        fBar.rotation.x = (k * Math.PI) / 2;
        bPivot.add(fBar);
      }

      this.gearsBearingRollerPivots.push(bPivot);
    });
  }

  // =========================================================================
  // 3B. GEARS MODE INNER ROTATING HORIZONTAL CARRIER RING (ATTACHED TO MINUTE RING)
  // =========================================================================
  _buildGearsRotatingCarrierAssembly() {
    // Child of verticalRingGroup so it rotates around world Y in exact lockstep with the minute ring!
    const group = new THREE.Group();
    this.gearsCarrierGroup = group;
    this.verticalRingGroup.add(group);

    // 1. Inner rotating horizontal carrier ring (y in [-7, +7]):
    //    - Full-height core body out to R_CARRIER_RECESS (183.0), giving a single 2/3-height lower recess
    //      (y in [-7.0, +2.33]) with a uniform medium-gray recessed wall and a smooth bottom raceway,
    //    - Upper 1/3 raised brass rim (y in [+2.33, +7.0], R out to R_CARRIER_OUT = 186.0, future gear!).
    const carrierCoreGeo = this._createExtrudedAnnulus(
      this.R_CARRIER_RECESS,
      this.R_CARRIER_IN,
      this.H_CARRIER,
      256
    );
    carrierCoreGeo.rotateX(-Math.PI / 2);
    const carrierCoreMesh = new THREE.Mesh(
      carrierCoreGeo,
      [this.materials.metalCarrier, this.materials.metalDarkTrim]
    );
    carrierCoreMesh.castShadow = true;
    carrierCoreMesh.receiveShadow = true;
    group.add(carrierCoreMesh);

    const raisedRimH = this.H_CARRIER / 3; // 4.67 (top 1/3; lower recess is 9.33 = 2x as wide!)
    const raisedRimGeo = this._createSpurGearGeometry({
      numTeeth: this.N_HOUR_RING_TEETH,
      module: this.GEAR_MODULE,
      innerRadius: this.R_CARRIER_RECESS - 0.3,
      depth: raisedRimH
    });
    raisedRimGeo.rotateX(-Math.PI / 2);
    const raisedRimMesh = new THREE.Mesh(raisedRimGeo, this.materials.brassAccent);
    // Offset +0.03 proud at y = +7.03 so the brass gear face never z-fights the y = +7.0 carrier top
    raisedRimMesh.position.y = this.H_CARRIER / 2 - raisedRimH / 2 + 0.03;
    raisedRimMesh.castShadow = true;
    group.add(raisedRimMesh);

    // 10 small brass rivets on the TOP face only (keeping the y = -7.0 bottom raceway completely smooth
    // for the 5 underside load-bearing support wheels!)
    const rivetH = 2.4;
    const rivetGeo = new THREE.CylinderGeometry(1.5, 1.5, rivetH, 14);
    const rMid = (this.R_CARRIER_IN + this.R_CARRIER_RECESS) * 0.5;
    for (let i = 0; i < 12; i++) {
      // Skip i = 3 (+X) and i = 9 (-X) where the structural mounting brackets sit
      if (i === 3 || i === 9) continue;
      const a = (i / 12) * Math.PI * 2;
      const rivet = new THREE.Mesh(rivetGeo, this.materials.brassAccent);
      rivet.position.set(rMid * Math.sin(a), this.H_CARRIER / 2 - rivetH / 2 + 0.25, -rMid * Math.cos(a));
      group.add(rivet);
    }

    // 2. Physical structural saddle brackets joining the vertical minute ring (R_MIN_OUT = 168)
    //    to the inner rotating carrier ring (R_CARRIER_IN = 170) at both -X and +X
    const saddleSpan = (this.R_CARRIER_IN - this.R_MIN_OUT) + 4;
    const saddleGeo = new THREE.BoxGeometry(saddleSpan, this.H_CARRIER, 13);
    [-1, 1].forEach((side) => {
      const saddle = new THREE.Mesh(saddleGeo, this.materials.metalDarkTrim);
      saddle.position.set(side * ((this.R_MIN_OUT + this.R_CARRIER_IN) * 0.5), 0, 0);
      saddle.castShadow = true;
      group.add(saddle);
    });

    // 3. Extended Red Hour Indicator Bridge:
    //    Bridges from the vertical minute ring's -X edge (-167), across the top of the rotating
    //    horizontal carrier ring (-170..-185), and steps cleanly at y >= +8.5 across the bearing gap
    //    (-185..-192, clearing above the drive roller & bearings) to point at the outer stationary hour ring!
    const bridgeGroup = new THREE.Group();
    group.add(bridgeGroup);

    // Lower red anchor saddle sitting right on the carrier ring top (x = -167..-185, y = +6.8..+10.8)
    const anchorGeo = new THREE.BoxGeometry(18.5, 4.0, 12.0);
    const anchor = new THREE.Mesh(anchorGeo, this.materials.redIndicator);
    anchor.position.set(-176.0, 8.8, 0);
    anchor.castShadow = true;
    bridgeGroup.add(anchor);

    // Upper cantilevered red pointer arm (y = +8.6..+11.4) spanning from -167 out to sharp tip at -200
    const baseX = -this.R_MIN_OUT + 1;        // -167
    const shoulderX = -this.R_GEARS_HOUR_IN;  // -193.5
    const tipX = -this.R_GEARS_HOUR_IN - 6.5; // -200.0 (over inner ticks of outer stationary hour ring)

    const ptrShape = new THREE.Shape();
    ptrShape.moveTo(baseX, -6.2);
    ptrShape.lineTo(baseX, 6.2);
    ptrShape.lineTo(shoulderX, 4.2);
    ptrShape.lineTo(tipX, 0);
    ptrShape.lineTo(shoulderX, -4.2);
    ptrShape.closePath();

    const ptrThickness = 2.8;
    const ptrGeo = new THREE.ExtrudeGeometry(ptrShape, {
      depth: ptrThickness,
      bevelEnabled: true,
      bevelThickness: 0.45,
      bevelSize: 0.4,
      bevelSegments: 2
    });
    ptrGeo.translate(0, 0, -ptrThickness / 2);
    ptrGeo.rotateX(Math.PI / 2);

    const ptrMesh = new THREE.Mesh(ptrGeo, this.materials.redIndicator);
    ptrMesh.position.y = 10.2; // Bottom at ~8.6 (clears stationary ring top 8.15 & recessed rollers <= 6.2)
    ptrMesh.castShadow = true;
    bridgeGroup.add(ptrMesh);
  }

  // =========================================================================
  // 3C. GEARS MODE OUTER MINUTES RING (INTERMEDIATE GEAR + ROLLERS + PINS), MOTOR & INNER MINUTES RING
  // =========================================================================
  _buildGearsMinutesAndSecondsDriveAssembly() {
    // --- PART A: Slotted Outer Minutes Ring + Intermediate Gear + Rollers + Underside Motor (in verticalRingGroup) ---
    const outerGroup = new THREE.Group();
    this.gearsOuterMinuteGroup = outerGroup;
    this.verticalRingGroup.add(outerGroup);

    const rOut = this.R_MIN_OUT;            // 168.0
    const rIn = this.R_GEARS_OUTER_MIN_IN;  // 136.8
    const halfT = this.T_MIN / 2;           // 7.0
    const slotHalfT = 4.25;                 // Internal roller slot spans z in [-4.25, +4.25]
    const plateDepth = halfT - slotHalfT;   // 2.75 front and back solid face plates (no cutouts)

    // Front & back solid metal face plates sandwiching the internal roller slot
    const plateGeo = this._createExtrudedAnnulus(rOut, rIn, plateDepth, 128);
    [-1, 1].forEach((zSide) => {
      const plate = new THREE.Mesh(plateGeo, this.materials.metalBody);
      plate.position.z = zSide * (slotHalfT + plateDepth / 2);
      plate.castShadow = true;
      plate.receiveShadow = true;
      outerGroup.add(plate);
    });

    // Internal arc spacers filling z in [-4.25, +4.25] everywhere EXCEPT the 4 embedded pockets
    // (pockets centered at 2.5m, 16.95m intermediate gear, 32.5m, 47.5m)
    const spacerIntervals = [
      [3.8, 14.2],
      [19.5, 31.2],
      [33.8, 46.2],
      [48.8, 61.2]
    ];
    spacerIntervals.forEach(([mStart, mEnd]) => {
      const spacerGeo = this._createArcSpacerGeometry(rIn, rOut, slotHalfT * 2, mStart, mEnd);
      const spacer = new THREE.Mesh(spacerGeo, this.materials.metalBody);
      spacer.castShadow = true;
      spacer.receiveShadow = true;
      outerGroup.add(spacer);
    });

    // Continuous front (+Z) & back (-Z) minute dial faces (no cutouts)
    this._addDoubleSidedMinuteDialFaces(outerGroup, rIn, rOut);

    // --- Embedded Large Thin 21-Tooth Intermediate Spur Gear (at 16.95 min, just below +X / 15-min midline) ---
    const driveBeta = (this.MIN_DRIVE_ROLLER_MIN_POS / 60) * Math.PI * 2;
    const largeX = this.R_MIN_DRIVE_CENTER * Math.sin(driveBeta);
    const largeY = this.R_MIN_DRIVE_CENTER * Math.cos(driveBeta);
    this._gearsMinPhiAB = Math.atan2(largeY, largeX);

    // Contrasting dark-gray axle pin projecting slightly proud of both front & back surfaces (z = ±7.45)
    const pinLength = this.T_MIN + 0.9; // 14.9 -> ±7.45 (proud of ±7.15 dial surfaces)
    const largePinGeo = new THREE.CylinderGeometry(2.5, 2.5, pinLength, 24);
    largePinGeo.rotateX(Math.PI / 2);
    const largePin = new THREE.Mesh(largePinGeo, this.materials.motorHousing);
    largePin.position.set(largeX, largeY, 0);
    outerGroup.add(largePin);

    // Spinning 21-tooth intermediate gear (z in [-1.25, +1.25], meshing with 160-tooth inner ring gear)
    this.gearsMinLargeDrivePivot = new THREE.Group();
    this.gearsMinLargeDrivePivot.position.set(largeX, largeY, 0);
    outerGroup.add(this.gearsMinLargeDrivePivot);
    this._addMeshingDriveGearWheel(this.gearsMinLargeDrivePivot, {
      numTeeth: this.N_MIN_MID_TEETH,
      thickness: 2.5,
      boreRadius: 2.5,
      hubRadius: 5.0,
      webInset: 1.7,
      spokeCount: 2,
      spokeWidth: 1.5,
      axis: 'z'
    });

    // --- Three Embedded Support Double-Rollers (at 2.5m, 32.5m, 47.5m) ---
    this.gearsMinSupportPivots = [];
    const supPinGeo = new THREE.CylinderGeometry(1.8, 1.8, pinLength, 20);
    supPinGeo.rotateX(Math.PI / 2);
    const dblWheelZ = 3.0; // Centered over the open stepped recesses at z in [1.5, 5.4] and [-5.4, -1.5]

    this.MIN_SUPPORT_MIN_POSITIONS.forEach((mPos) => {
      const b = (mPos / 60) * Math.PI * 2;
      const sx = this.R_MIN_SUPPORT_CENTER * Math.sin(b);
      const sy = this.R_MIN_SUPPORT_CENTER * Math.cos(b);

      // Contrasting dark-gray axle pin projecting to both front & back surfaces
      const pin = new THREE.Mesh(supPinGeo, this.materials.motorHousing);
      pin.position.set(sx, sy, 0);
      outerGroup.add(pin);

      // Double-roller spinning pivot
      const sPivot = new THREE.Group();
      sPivot.position.set(sx, sy, 0);
      outerGroup.add(sPivot);

      [-dblWheelZ, dblWheelZ].forEach((wz) => {
        this._addSpokedRollerWheel(sPivot, {
          radius: this.R_MIN_SUPPORT_ROLLER,
          thickness: 1.45,
          tireInset: 1.2,
          coreMat: this.materials.steelShaft,
          axis: 'z',
          spokeCount: 1,
          spokeWidth: 1.0,
          zOffset: wz
        });
      });

      this.gearsMinSupportPivots.push(sPivot);
    });

    // --- Small Cylindrical Motor on Underside of Inner Hours Ring (+X side, away from red pointer) ---
    // Axis parallel to local Z (perpendicular to minutes ring & tangent to inner hours ring at +X)
    const motorX = this.SEC_MOTOR_X;
    const motorY = this.SEC_MOTOR_Y;
    this._gearsMinPhiBC = Math.atan2(motorY - largeY, motorX - largeX);

    const secMotorUnit = new THREE.Group();
    secMotorUnit.position.set(motorX, motorY, 0);
    outerGroup.add(secMotorUnit);

    // Cylindrical motor body tucked on -Z half (z in [-16.2, -2.7]) so shaft & small roller at z = 0
    // are unobstructed when viewed from the front (+Z)
    const secBodyGeo = new THREE.CylinderGeometry(
      this.R_SEC_MOTOR_BODY,
      this.R_SEC_MOTOR_BODY,
      this.L_SEC_MOTOR_BODY,
      28
    );
    secBodyGeo.rotateX(Math.PI / 2);
    const secBody = new THREE.Mesh(secBodyGeo, this.materials.motorHousing);
    const bodyCenterZ = -(2.7 + this.L_SEC_MOTOR_BODY / 2);
    secBody.position.z = bodyCenterZ;
    secBody.castShadow = true;
    secMotorUnit.add(secBody);

    // Brass front gearhead collar on motor (z in [-2.7, -1.5])
    const secCollarGeo = new THREE.CylinderGeometry(4.4, 4.8, 1.4, 24);
    secCollarGeo.rotateX(Math.PI / 2);
    const secCollar = new THREE.Mesh(secCollarGeo, this.materials.brassAccent);
    secCollar.position.z = -2.1;
    secMotorUnit.add(secCollar);

    // Underside mounting saddle bolting the motor cylinder upward to y = -7.0 (underside of inner hours ring,
    // kept within R < 177.9 so it clears inside the R >= 178.6 underside support wheels)
    const mountTopY = -this.H_CARRIER / 2; // -7.0 in verticalRingGroup
    const mountBotY = motorY + this.R_SEC_MOTOR_BODY - 0.5;
    const mountH = mountTopY - mountBotY;
    const mountGeo = new THREE.BoxGeometry(8.4, mountH, this.L_SEC_MOTOR_BODY - 1.5);
    const mountMesh = new THREE.Mesh(mountGeo, this.materials.metalDarkTrim);
    mountMesh.position.set(0.5, (mountTopY - motorY) - mountH / 2, bodyCenterZ);
    mountMesh.castShadow = true;
    secMotorUnit.add(mountMesh);

    // Motor shaft projecting along +Z through z = 0 (carrying the small pinion roller)
    const secShaftGeo = new THREE.CylinderGeometry(1.5, 1.5, 5.2, 18);
    secShaftGeo.rotateX(Math.PI / 2);
    const secShaft = new THREE.Mesh(secShaftGeo, this.materials.steelShaft);
    secShaft.position.z = -0.2;
    secMotorUnit.add(secShaft);

    // 9-tooth steel pinion gear meshing directly with the 21-tooth intermediate gear at z = 0
    this.gearsMinSmallPinionPivot = new THREE.Group();
    secMotorUnit.add(this.gearsMinSmallPinionPivot);
    this._addMeshingDriveGearWheel(this.gearsMinSmallPinionPivot, {
      numTeeth: this.N_MIN_PINION_TEETH,
      thickness: 2.8,
      boreRadius: 1.5,
      hubRadius: 3.5,
      spokeCount: 1,
      spokeWidth: 1.1,
      axis: 'z'
    });

    // --- PART B: Thinner Grooved Inner Rotating Minutes Ring + Forked Red Pointer (in innerDiskPivot) ---
    const innerGroup = new THREE.Group();
    this.gearsInnerMinuteGroup = innerGroup;
    this.innerDiskPivot.add(innerGroup);

    const rInnerIn = this.R_GEARS_INNER_MIN_IN;  // 122.0
    const rGroove = this.R_GEARS_INNER_GROOVE;   // 132.0
    const innerT = this.T_GEARS_INNER_MIN;       // 10.8 (z in [-5.4, +5.4])

    // Core annulus body from R = 122.0 out to smooth open recessed step floor R = 132.0 across [-5.4, +5.4].
    // Passing [faceMat, sideWallMat] colors the recessed step floor a completely uniform medium gray with
    // zero overlapping geometry.
    const coreAnnulusGeo = this._createExtrudedAnnulus(rGroove, rInnerIn, innerT, 256);
    const coreAnnulus = new THREE.Mesh(
      coreAnnulusGeo,
      [this.materials.metalCarrier, this.materials.metalDarkTrim]
    );
    coreAnnulus.castShadow = true;
    coreAnnulus.receiveShadow = true;
    innerGroup.add(coreAnnulus);

    // 160-tooth brass ring gear between the two smooth open recessed steps (z in [-1.5, +1.5])
    const raisedThick = 3.0;
    const raisedGeo = this._createSpurGearGeometry({
      numTeeth: this.N_MIN_RING_TEETH,
      module: this.GEAR_MODULE,
      innerRadius: rGroove - 0.3,
      depth: raisedThick
    });
    const raisedBand = new THREE.Mesh(raisedGeo, this.materials.brassAccent);
    innerGroup.add(raisedBand);

    // 12 small recessed brass rivets around the faces of the inner rotating minutes ring
    const innerRivetGeo = new THREE.CylinderGeometry(1.2, 1.2, innerT + 0.4, 12);
    innerRivetGeo.rotateX(Math.PI / 2);
    const rInnerMid = (rInnerIn + rGroove) * 0.5;
    for (let i = 0; i < 12; i++) {
      // Skip +Y (i=0, red minute pointer) and -Y (i=6, disk saddle)
      if (i === 0 || i === 6) continue;
      const a = (i / 12) * Math.PI * 2;
      const rv = new THREE.Mesh(innerRivetGeo, this.materials.brassAccent);
      rv.position.set(rInnerMid * Math.sin(a), rInnerMid * Math.cos(a), 0);
      innerGroup.add(rv);
    }

    // Physical mounting collars joining the perpendicular seconds disk (YZ plane) to the inner minutes ring at ±Y
    const diskCollarGeo = new THREE.BoxGeometry(this.T_DISK + 3.0, 5.0, innerT);
    const southCollar = new THREE.Mesh(diskCollarGeo, this.materials.metalDarkTrim);
    southCollar.position.set(0, -rInnerIn, 0);
    innerGroup.add(southCollar);

    const northCollar = new THREE.Mesh(diskCollarGeo, this.materials.redIndicator);
    northCollar.position.set(0, rInnerIn - 0.5, 0);
    innerGroup.add(northCollar);

    // Forked Front/Back Red Minute Pointer at +Y:
    // Wraps cleanly over the front (z in [+5.65, +8.25]) and back (z in [-8.25, -5.65]) faces of the inner
    // minutes ring and points to R = 137.0 (over the inner ticks of the outer minutes ring R = 135.8 while
    // clearing inside the R >= 139.05 projecting roller pins AND leaving z in [-5.4, +5.4] open for all 4 rollers).
    const forkBaseGeo = new THREE.BoxGeometry(10.0, 4.5, 16.6); // Inside R <= 124.5 (well inside R = 132.4 step)
    const forkBase = new THREE.Mesh(forkBaseGeo, this.materials.redIndicator);
    forkBase.position.set(0, rInnerIn + 0.2, 0);
    innerGroup.add(forkBase);

    const bladeShape = new THREE.Shape();
    bladeShape.moveTo(-5.2, rInnerIn - 0.5);
    bladeShape.lineTo(5.2, rInnerIn - 0.5);
    bladeShape.lineTo(3.6, rGroove);
    bladeShape.lineTo(0, 137.9);
    bladeShape.lineTo(-3.6, rGroove);
    bladeShape.closePath();

    const bladeThick = 2.6;
    const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, {
      depth: bladeThick,
      bevelEnabled: true,
      bevelThickness: 0.35,
      bevelSize: 0.3,
      bevelSegments: 2
    });
    bladeGeo.translate(0, 0, -bladeThick / 2);

    [-1, 1].forEach((zSide) => {
      const blade = new THREE.Mesh(bladeGeo, this.materials.redIndicator);
      blade.position.z = zSide * (innerT / 2 + bladeThick / 2 + 0.25); // ±6.95 (spans ±5.65..±8.25)
      blade.castShadow = true;
      innerGroup.add(blade);
    });
  }

  /**
   * Builds an extruded annular arc spacer in the XY plane between minute positions mStart and mEnd
   * (clockwise from +Y, matching the vertical minute ring layout).
   */
  _createArcSpacerGeometry(innerR, outerR, depth, mStart, mEnd) {
    const theta1 = Math.PI / 2 - (mStart / 60) * Math.PI * 2;
    const theta2 = Math.PI / 2 - (mEnd / 60) * Math.PI * 2;

    const shape = new THREE.Shape();
    shape.absarc(0, 0, outerR, theta1, theta2, true);
    shape.absarc(0, 0, innerR, theta2, theta1, false);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: depth,
      curveSegments: 32,
      bevelEnabled: false
    });
    geo.translate(0, 0, -depth / 2);
    return geo;
  }

  // =========================================================================
  // 3. MIDDLE VERTICAL MINUTE RING + INNER SECONDS DISK
  // =========================================================================
  _buildVerticalMinuteRingAndDisk() {
    // Rotates around world Y axis once per 24 hours
    this.verticalRingGroup = new THREE.Group();
    this.clockRoot.add(this.verticalRingGroup);

    // --- Classic Vertical Minute Ring Body & Faces (hidden when Gears mode is active) ---
    this.classicMinuteRingGroup = new THREE.Group();
    this.verticalRingGroup.add(this.classicMinuteRingGroup);

    const vRingGeo = this._createExtrudedAnnulus(this.R_MIN_OUT, this.R_MIN_IN, this.T_MIN, 128);
    const vRingBody = new THREE.Mesh(vRingGeo, this.materials.metalBody);
    vRingBody.castShadow = true;
    vRingBody.receiveShadow = true;
    this.classicMinuteRingGroup.add(vRingBody);

    this._addDoubleSidedMinuteDialFaces(this.classicMinuteRingGroup, this.R_MIN_IN, this.R_MIN_OUT);

    // --- Red Hour Indicator on ONE side (-X outer edge of vertical ring, Classic mode) ---
    const hourIndicator = this._createHourIndicatorMesh();
    this.classicHourIndicator = hourIndicator;
    this.verticalRingGroup.add(hourIndicator);

    // --- Subtle neutral metal support coupler on the opposite side (+X, no red, Classic mode) ---
    const gap = this.R_HOUR_IN - this.R_MIN_OUT;
    const oppositeCouplerGeo = new THREE.BoxGeometry(gap + 2, 10, 10);
    const oppositeCoupler = new THREE.Mesh(oppositeCouplerGeo, this.materials.metalDarkTrim);
    oppositeCoupler.position.set(this.R_MIN_OUT + gap / 2, 0, 0);
    oppositeCoupler.castShadow = true;
    this.classicOppositeCoupler = oppositeCoupler;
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

    // Red minute indicator at the +Y edge of the disk (Classic mode)
    const minuteIndicator = this._createMinuteIndicatorMesh();
    this.classicMinuteIndicator = minuteIndicator;
    this.innerDiskPivot.add(minuteIndicator);

    // Subtle neutral metal pin on the opposite edge (-Y, no red, Classic mode) connecting to vertical ring
    const diskGap = this.R_MIN_IN - this.R_DISK;
    const oppDiskPinGeo = new THREE.CylinderGeometry(3.2, 3.2, diskGap + 2, 20);
    const oppDiskPin = new THREE.Mesh(oppDiskPinGeo, this.materials.metalDarkTrim);
    oppDiskPin.position.set(0, -(this.R_DISK + diskGap / 2), 0);
    this.classicDiskPin = oppDiskPin;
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

    // Tapered second hand pointing along +Y (toward 60 / red marker when rotation.z = 0),
    // with a matching red indicator tip on both faces
    const tailLen = 22;
    const tipLen = this.R_DISK - 18; // 104
    const redBaseY = tipLen - 17;    // 87 (~22-unit red tip reaching out to 109)
    const stemTopHalfW = 1.15;

    const handShape = new THREE.Shape();
    handShape.moveTo(-2.4, -tailLen);
    handShape.lineTo(2.4, -tailLen);
    handShape.lineTo(1.75, 0);
    handShape.lineTo(stemTopHalfW, redBaseY);
    handShape.lineTo(-stemTopHalfW, redBaseY);
    handShape.lineTo(-1.75, 0);
    handShape.closePath();

    const handGeo = new THREE.ExtrudeGeometry(handShape, {
      depth: 1.6,
      bevelEnabled: false
    });
    const handMesh = new THREE.Mesh(handGeo, this.materials.secondHand);
    handMesh.castShadow = true;
    handPivot.add(handMesh);

    const tipShape = new THREE.Shape();
    tipShape.moveTo(-stemTopHalfW, redBaseY);
    tipShape.lineTo(stemTopHalfW, redBaseY);
    tipShape.lineTo(0.95, tipLen);
    tipShape.lineTo(0, tipLen + 5);
    tipShape.lineTo(-0.95, tipLen);
    tipShape.closePath();

    const tipGeo = new THREE.ExtrudeGeometry(tipShape, {
      depth: 1.6,
      bevelEnabled: false
    });
    const tipMesh = new THREE.Mesh(tipGeo, this.materials.redIndicator);
    tipMesh.castShadow = true;
    handPivot.add(tipMesh);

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

  /**
   * Builds a 2D annulus THREE.Shape (outerR, innerR) whose inner hole includes a circular
   * arc cutout of radius cutoutR centered at distance cutoutDist and hour-angle cutoutAlpha.
   */
  _createAnnulusShapeWithCutout(outerR, innerR, cutoutDist, cutoutR, cutoutAlpha) {
    const shape = new THREE.Shape();
    shape.absarc(0, 0, outerR, 0, Math.PI * 2, false);

    const xm = cutoutDist * Math.sin(cutoutAlpha);
    const ym = cutoutDist * Math.cos(cutoutAlpha);
    const thetaM = Math.atan2(ym, xm);
    const delta1 = Math.acos(
      (innerR * innerR + cutoutDist * cutoutDist - cutoutR * cutoutR) / (2 * innerR * cutoutDist)
    );

    const pPlusX = innerR * Math.cos(thetaM + delta1);
    const pPlusY = innerR * Math.sin(thetaM + delta1);
    const pMinusX = innerR * Math.cos(thetaM - delta1);
    const pMinusY = innerR * Math.sin(thetaM - delta1);

    const psiPlus = Math.atan2(pPlusY - ym, pPlusX - xm);
    let psiMinus = Math.atan2(pMinusY - ym, pMinusX - xm);
    while (psiMinus > psiPlus) {
      psiMinus -= Math.PI * 2;
    }

    const hole = new THREE.Path();
    // Trace main inner circle clockwise from P_minus around to P_plus, then bite outward CW around cutout circle
    hole.absarc(0, 0, innerR, thetaM - delta1, thetaM + delta1 - Math.PI * 2, true);
    hole.absarc(xm, ym, cutoutR, psiPlus, psiMinus, true);
    shape.holes.push(hole);

    return shape;
  }

  /**
   * Attaches front (+Z, clockwise) and back (-Z, directly opposite numerals) minute dial faces
   * onto a vertical minute-ring group.
   */
  _addDoubleSidedMinuteDialFaces(targetGroup, innerR, outerR) {
    const halfT = this.T_MIN / 2;

    const frontFace = new THREE.Mesh(
      this._createPlanarRingGeometry(innerR, outerR, 128),
      new THREE.MeshStandardMaterial({
        map: this._createMinuteRingTexture(false, innerR, outerR),
        roughness: 0.42,
        metalness: 0.14
      })
    );
    frontFace.position.z = halfT + 0.15;
    frontFace.receiveShadow = true;
    targetGroup.add(frontFace);

    const backFace = new THREE.Mesh(
      this._createPlanarRingGeometry(innerR, outerR, 128),
      new THREE.MeshStandardMaterial({
        map: this._createMinuteRingTexture(true, innerR, outerR),
        roughness: 0.42,
        metalness: 0.14
      })
    );
    backFace.rotation.y = Math.PI;
    backFace.position.z = -halfT - 0.15;
    backFace.receiveShadow = true;
    targetGroup.add(backFace);
  }

  /**
   * Builds an angular trapezoidal spur-gear ExtrudeGeometry centered on Z in [-depth/2, +depth/2].
   * Tooth 0 is centered along +X (polar angle 0), with flat top lands, flat root valleys, and
   * 2-segment beveled straight flanks (18° root-to-pitch, 28° pitch-to-tip) for clean zero-interference
   * meshing down to 9-tooth pinions.
   */
  _createSpurGearGeometry({
    numTeeth,
    module = this.GEAR_MODULE,
    innerRadius = 0,
    depth = 3.0,
    addendum = this.GEAR_ADDENDUM,
    dedendum = this.GEAR_DEDENDUM
  }) {
    const pitchR = 0.5 * module * numTeeth;
    const tipR = pitchR + addendum;
    const rootR = pitchR - dedendum;
    const pitchAngle = (Math.PI * 2) / numTeeth;

    const halfLin = 0.222 * Math.PI * module;
    const halfMid = halfLin / pitchR;
    const tanUpper = Math.tan((28 * Math.PI) / 180);
    const tanLower = Math.tan((18 * Math.PI) / 180);
    const halfTop = Math.max(0.055 * pitchAngle, (halfLin - addendum * tanUpper) / tipR);
    const halfRoot = Math.min(0.40 * pitchAngle, (halfLin + dedendum * tanLower) / rootR);

    const shape = new THREE.Shape();
    const startA = -0.5 * pitchAngle;
    shape.moveTo(rootR * Math.cos(startA), rootR * Math.sin(startA));

    for (let i = 0; i < numTeeth; i++) {
      const base = i * pitchAngle;
      const a1 = base - halfRoot;
      const a2 = base - halfMid;
      const a3 = base - halfTop;
      const a4 = base + halfTop;
      const a5 = base + halfMid;
      const a6 = base + halfRoot;
      const a7 = base + 0.5 * pitchAngle;

      shape.lineTo(rootR * Math.cos(a1), rootR * Math.sin(a1)); // Flat root valley
      shape.lineTo(pitchR * Math.cos(a2), pitchR * Math.sin(a2)); // Lower straight flank
      shape.lineTo(tipR * Math.cos(a3), tipR * Math.sin(a3));     // Upper beveled flank
      shape.lineTo(tipR * Math.cos(a4), tipR * Math.sin(a4));     // Flat tooth top
      shape.lineTo(pitchR * Math.cos(a5), pitchR * Math.sin(a5)); // Upper beveled flank
      shape.lineTo(rootR * Math.cos(a6), rootR * Math.sin(a6));   // Lower straight flank
      shape.lineTo(rootR * Math.cos(a7), rootR * Math.sin(a7));   // Flat root valley
    }
    shape.closePath();

    if (innerRadius > 0) {
      const hole = new THREE.Path();
      hole.absarc(0, 0, innerRadius, 0, Math.PI * 2, true);
      shape.holes.push(hole);
    }

    const holeSegs = innerRadius > 30 ? 128 : 28;
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: depth,
      curveSegments: holeSegs,
      bevelEnabled: false
    });
    geo.translate(0, 0, -depth / 2);
    return geo;
  }

  /**
   * Builds a contrasting dark-steel drive spur gear with a machined brass center hub/web and spoke bars,
   * aligned along local Y (horizontal gear) or local Z (vertical gear).
   */
  _addMeshingDriveGearWheel(targetGroup, {
    numTeeth,
    thickness,
    boreRadius = 2.0,
    hubRadius = 4.5,
    webInset = 0,
    spokeCount = 2,
    spokeWidth = 1.3,
    axis = 'z',
    castShadow = false
  }) {
    const pitchR = 0.5 * this.GEAR_MODULE * numTeeth;
    const rootR = pitchR - this.GEAR_DEDENDUM;

    const gearGeo = this._createSpurGearGeometry({
      numTeeth,
      module: this.GEAR_MODULE,
      innerRadius: boreRadius,
      depth: thickness
    });
    if (axis === 'y') {
      gearGeo.rotateX(-Math.PI / 2);
    }
    const gearMesh = new THREE.Mesh(gearGeo, this.materials.gearSteel);
    gearMesh.castShadow = castShadow;
    targetGroup.add(gearMesh);

    // Brass center hub boss collar around shaft/pin
    const safeHubR = Math.min(hubRadius, rootR - 0.8);
    if (safeHubR > boreRadius + 0.4) {
      const hubGeo = this._createExtrudedAnnulus(safeHubR, boreRadius + 0.05, thickness + 0.36, 48);
      if (axis === 'y') hubGeo.rotateX(-Math.PI / 2);
      const hubMesh = new THREE.Mesh(hubGeo, this.materials.brassAccent);
      targetGroup.add(hubMesh);
    }

    // Optional brass recessed web ring for larger intermediate gears
    if (webInset > 0 && rootR - webInset > safeHubR + 0.6) {
      const webR = rootR - webInset;
      const webInR = Math.max(boreRadius + 0.05, safeHubR - 0.05);
      const webGeo = this._createExtrudedAnnulus(webR, webInR, thickness + 0.14, 48);
      if (axis === 'y') webGeo.rotateX(-Math.PI / 2);
      const webMesh = new THREE.Mesh(webGeo, this.materials.brassAccent);
      targetGroup.add(webMesh);
    }

    // Radial spoke ribs outside the hub bore so rotation is crisp without crossing the shaft hole
    const spokeInnerR = Math.max(boreRadius + 0.2, safeHubR - 0.1);
    const spokeOuterR = rootR - 0.9;
    const armLen = spokeOuterR - spokeInnerR;
    if (spokeCount > 0 && armLen > 0.7) {
      const armCenter = 0.5 * (spokeInnerR + spokeOuterR);
      const totalArms = spokeCount * 2;
      const armGeo = axis === 'y'
        ? new THREE.BoxGeometry(armLen, thickness + 0.22, spokeWidth)
        : new THREE.BoxGeometry(armLen, spokeWidth, thickness + 0.22);
      for (let k = 0; k < totalArms; k++) {
        const angle = (k * Math.PI * 2) / totalArms;
        const armPivot = new THREE.Group();
        if (axis === 'y') {
          armPivot.rotation.y = angle;
        } else {
          armPivot.rotation.z = angle;
        }
        const arm = new THREE.Mesh(armGeo, this.materials.motorHousing);
        arm.position.x = armCenter;
        armPivot.add(arm);
        targetGroup.add(armPivot);
      }
    }
  }

  /**
   * Builds a traction-rimmed roller wheel (dark outer tire + metallic core + machined spoke bars)
   * aligned with the local X, Y, or Z axis.
   */
  _addSpokedRollerWheel(targetGroup, {
    radius,
    thickness,
    tireInset = 1.4,
    coreMat = this.materials.brassAccent,
    axis = 'z',
    spokeCount = 2,
    spokeWidth = 1.2,
    zOffset = 0,
    offset = undefined,
    castShadow = false
  }) {
    const posOffset = offset !== undefined ? offset : zOffset;
    const radialSegs = radius > 12 ? 44 : 32;
    const tireGeo = new THREE.CylinderGeometry(radius, radius, thickness, radialSegs);
    const coreGeo = new THREE.CylinderGeometry(
      radius - tireInset,
      radius - tireInset,
      thickness + 0.2,
      radialSegs - 4
    );

    const barSpan = Math.max(1, (radius - tireInset - 0.3) * 2);
    let spokeGeo;
    if (axis === 'z') {
      tireGeo.rotateX(Math.PI / 2);
      coreGeo.rotateX(Math.PI / 2);
      spokeGeo = new THREE.BoxGeometry(barSpan, spokeWidth, thickness + 0.35);
    } else if (axis === 'x') {
      tireGeo.rotateZ(Math.PI / 2);
      coreGeo.rotateZ(Math.PI / 2);
      spokeGeo = new THREE.BoxGeometry(thickness + 0.35, barSpan, spokeWidth);
    } else {
      spokeGeo = new THREE.BoxGeometry(barSpan, thickness + 0.45, spokeWidth);
    }

    const applyOffset = (mesh) => {
      if (axis === 'x') mesh.position.x = posOffset;
      else if (axis === 'y') mesh.position.y = posOffset;
      else mesh.position.z = posOffset;
    };

    const tire = new THREE.Mesh(tireGeo, this.materials.rollerTire);
    applyOffset(tire);
    tire.castShadow = castShadow;
    targetGroup.add(tire);

    const core = new THREE.Mesh(coreGeo, coreMat);
    applyOffset(core);
    targetGroup.add(core);

    for (let k = 0; k < spokeCount; k++) {
      const bar = new THREE.Mesh(spokeGeo, this.materials.motorHousing);
      applyOffset(bar);
      if (axis === 'z') {
        bar.rotation.z = (k * Math.PI) / 2;
      } else if (axis === 'x') {
        bar.rotation.x = (k * Math.PI) / 2;
      } else {
        bar.rotation.y = (k * Math.PI) / 2;
      }
      targetGroup.add(bar);
    }
  }

  _applyPlanarUVs(geo, outerRadius) {
    const pos = geo.attributes.position;
    const uv = geo.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      uv.setXY(i, (x / outerRadius + 1) / 2, (y / outerRadius + 1) / 2);
    }
    uv.needsUpdate = true;
    return geo;
  }

  _createPlanarRingGeometry(innerR, outerR, segments = 128) {
    const geo = new THREE.RingGeometry(innerR, outerR, segments, 1);
    return this._applyPlanarUVs(geo, outerR);
  }

  _createPlanarCircleGeometry(radius, segments = 96) {
    const geo = new THREE.CircleGeometry(radius, segments);
    return this._applyPlanarUVs(geo, radius);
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
  _createHourRingTexture(innerR = this.R_HOUR_IN, outerR = this.R_HOUR_OUT, withMotorCutout = false) {
    const size = 2048;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const c = size / 2;
    const scale = c / outerR;

    // Clean light brushed-aluminum backdrop
    ctx.fillStyle = '#e3e6eb';
    ctx.fillRect(0, 0, size, size);

    // Subtle concentric brushed finish rings
    ctx.strokeStyle = 'rgba(120, 128, 140, 0.08)';
    ctx.lineWidth = 1.5;
    for (let r = innerR * scale; r <= outerR * scale; r += 6) {
      ctx.beginPath();
      ctx.arc(c, c, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Subtle rim border lines
    ctx.strokeStyle = 'rgba(60, 65, 75, 0.35)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(c, c, (innerR + 1.2) * scale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(c, c, (outerR - 1.2) * scale, 0, Math.PI * 2);
    ctx.stroke();

    // Machined rim accent around the circular drive-gear cutout in Gears mode
    if (withMotorCutout) {
      const mAlpha = (this.MOTOR_HOUR_POS / 24) * Math.PI * 2;
      const mCx = c + this.R_MOTOR * scale * Math.sin(mAlpha);
      const mCy = c - this.R_MOTOR * scale * Math.cos(mAlpha);
      ctx.strokeStyle = 'rgba(60, 65, 75, 0.45)';
      ctx.lineWidth = 3.5;
      ctx.beginPath();
      ctx.arc(mCx, mCy, (this.R_MOTOR_CUTOUT + 1.1) * scale, 0, Math.PI * 2);
      ctx.stroke();
    }

    const rInnerPx = innerR * scale;
    const rTextPx = ((innerR + outerR) * 0.5 + 3.5) * scale;

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // 48 half-hour sub-ticks + 24 major hour ticks and numerals
    for (let i = 0; i < 48; i++) {
      // Skip the single half-hour sub-tick right at 17.5h when the circular motor cutout occupies that spot
      if (withMotorCutout && i === Math.round(this.MOTOR_HOUR_POS * 2)) continue;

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
  _createMinuteRingTexture(isBack, innerR = this.R_MIN_IN, outerR = this.R_MIN_OUT) {
    const size = 2048;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    const c = size / 2;
    const scale = c / outerR;

    ctx.fillStyle = '#e6e9ee';
    ctx.fillRect(0, 0, size, size);

    // Subtle concentric brushed lines
    ctx.strokeStyle = 'rgba(120, 128, 140, 0.08)';
    ctx.lineWidth = 1.5;
    for (let r = innerR * scale; r <= outerR * scale; r += 6) {
      ctx.beginPath();
      ctx.arc(c, c, r, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Crisp rim hairlines
    ctx.strokeStyle = 'rgba(60, 65, 75, 0.35)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(c, c, (innerR + 1.2) * scale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(c, c, (outerR - 1.2) * scale, 0, Math.PI * 2);
    ctx.stroke();

    const rInnerPx = innerR * scale;
    const rTextPx = ((innerR + outerR) * 0.5 + 3.0) * scale;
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

  /**
   * Toggle Gears mode (nested carrier rings, smooth support rollers, drive motors & meshing spur gears).
   */
  setGearsEnabled(enabled) {
    const next = Boolean(enabled);
    if (this.gearsEnabled === next) return;
    this.gearsEnabled = next;
    this._applyGearsVisibility();
  }

  _applyGearsVisibility() {
    const isGears = this.gearsEnabled;
    if (this.classicHourGroup) this.classicHourGroup.visible = !isGears;
    if (this.classicHourIndicator) this.classicHourIndicator.visible = !isGears;
    if (this.classicOppositeCoupler) this.classicOppositeCoupler.visible = !isGears;
    if (this.classicMinuteRingGroup) this.classicMinuteRingGroup.visible = !isGears;
    if (this.classicMinuteIndicator) this.classicMinuteIndicator.visible = !isGears;
    if (this.classicDiskPin) this.classicDiskPin.visible = !isGears;

    if (this.gearsStatHourGroup) this.gearsStatHourGroup.visible = isGears;
    if (this.gearsCarrierGroup) this.gearsCarrierGroup.visible = isGears;
    if (this.gearsOuterMinuteGroup) this.gearsOuterMinuteGroup.visible = isGears;
    if (this.gearsInnerMinuteGroup) this.gearsInnerMinuteGroup.visible = isGears;

    const targetPostX = isGears ? this.POST_X_GEARS : this.POST_X;
    for (let i = 0; i < this.postAssemblies.length; i++) {
      const item = this.postAssemblies[i];
      item.group.position.x = item.side * targetPostX;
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

    // 1a. Camera elevation: 27° baseline, rising smoothly to 38.5° across the bottom (:24..:29) and
    //     then adding a targeted lift to 46.0° across :32..:40.5 right after the :27.5 flip so the
    //     lower-left minute numerals (35, 40) clear cleanly above the horizontal hour ring (including
    //     Gears mode's wider nested horizontal rings).
    const baseElev = 27.0;
    const bottomElev = 38.5;
    const lowerLeftElev = 46.0;
    let elevDeg;
    if (min60 >= 13.0 && min60 < 24.0) {
      const s = 0.5 - 0.5 * Math.cos(Math.PI * (min60 - 13.0) / 11.0);
      elevDeg = baseElev + (bottomElev - baseElev) * s;
    } else if (min60 >= 24.0 && min60 < 29.0) {
      elevDeg = bottomElev;
    } else if (min60 >= 29.0 && min60 < 34.5) {
      const s = 0.5 - 0.5 * Math.cos(Math.PI * (min60 - 29.0) / 5.5);
      elevDeg = bottomElev + (lowerLeftElev - bottomElev) * s;
    } else if (min60 >= 34.5 && min60 < 40.5) {
      elevDeg = lowerLeftElev;
    } else if (min60 >= 40.5 && min60 < 47.5) {
      const s = 0.5 - 0.5 * Math.cos(Math.PI * (min60 - 40.5) / 7.0);
      elevDeg = lowerLeftElev - (lowerLeftElev - baseElev) * s;
    } else {
      elevDeg = baseElev;
    }
    const targetElev = THREE.MathUtils.degToRad(elevDeg);

    // 1b. Relative azimuth psi in vertical ring frame (biased front-left [-46°, +8°] to keep the
    //     -90° red hour indicator near the front, easing to -16° across :35..:40 so the 46° lift
    //     clears the lower-left numerals cleanly in both Classic and Gears modes).
    let psiDeg;
    if (min60 >= 27.5 && min60 < 57.5) {
      if (min60 < 37.0) {
        const s = 0.5 - 0.5 * Math.cos(Math.PI * (min60 - 27.5) / 9.5);
        psiDeg = -44.0 + 28.0 * s; // -44° -> -16°
      } else {
        const s = 0.5 - 0.5 * Math.cos(Math.PI * (min60 - 37.0) / 20.5);
        psiDeg = -16.0 + 24.0 * s; // -16° -> +8° at :57.5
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
      : this._fallbackTarget;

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
    const ringYaw = -hourAlpha - Math.PI / 2;
    this.verticalRingGroup.rotation.y = ringYaw;

    // 1b. In Gears mode, drive the 12-tooth horizontal motor gear in exact tooth-meshing phase with the
    //     223-tooth inner hours ring gear, and spin the 5 smooth underside support wheels without slip!
    if (this.gearsEnabled) {
      if (this.gearsDriveGearPivot) {
        const ratioH = this.N_HOUR_RING_TEETH / this.N_HOUR_DRIVE_TEETH;
        this.gearsDriveGearPivot.rotation.y =
          Math.PI + (this._gearsHourMotorPhi12 - ringYaw) * ratioH - Math.PI / this.N_HOUR_DRIVE_TEETH;
      }
      const contactR = this.R_CARRIER_RECESS - 2.1;
      const wheelRatio = -(contactR / this.R_HOUR_SUPPORT_BARREL);
      for (let i = 0; i < this.gearsBearingRollerPivots.length; i++) {
        this.gearsBearingRollerPivots[i].rotation.x = wheelRatio * ringYaw;
      }
    }

    // 2. Inner disk (+ Gears inner grooved minutes ring) rotates around vertical ring's local Z normal once per hour
    //    Red minute indicator sits at local +Y; rotation.z = -beta aligns it with
    //    (sin(beta), cos(beta), 0) matching 0 at top and 5..55 clockwise on the front face.
    const minuteBeta = (continuousMin / 60) * Math.PI * 2;
    const innerMinAngle = -minuteBeta;
    this.innerDiskPivot.rotation.z = innerMinAngle;

    // 2b. In Gears mode, mesh the 3-gear minutes train (160-tooth brass inner ring gear -> 21-tooth thin
    //     intermediate gear -> 9-tooth motor pinion gear) with exact tooth-to-valley phase alignment,
    //     and roll the 3 smooth support double-rollers without slip!
    if (this.gearsEnabled) {
      if (this.gearsMinLargeDrivePivot) {
        const phiAB = this._gearsMinPhiAB;
        const ratioAB = this.N_MIN_RING_TEETH / this.N_MIN_MID_TEETH;
        const rotB = (phiAB + Math.PI) + (phiAB - innerMinAngle) * ratioAB - Math.PI / this.N_MIN_MID_TEETH;
        this.gearsMinLargeDrivePivot.rotation.z = rotB;

        if (this.gearsMinSmallPinionPivot) {
          const phiBC = this._gearsMinPhiBC;
          const ratioBC = this.N_MIN_MID_TEETH / this.N_MIN_PINION_TEETH;
          const rotC = (phiBC + Math.PI) + (phiBC - rotB) * ratioBC - Math.PI / this.N_MIN_PINION_TEETH;
          this.gearsMinSmallPinionPivot.rotation.z = rotC;
        }
      }
      const supportRatio = -(this.R_GEARS_INNER_GROOVE / this.R_MIN_SUPPORT_ROLLER);
      for (let i = 0; i < this.gearsMinSupportPivots.length; i++) {
        this.gearsMinSupportPivots[i].rotation.z = supportRatio * innerMinAngle;
      }
    }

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
