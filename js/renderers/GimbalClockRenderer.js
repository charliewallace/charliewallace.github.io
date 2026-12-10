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
 * - Steampunk (OFF by default): transforms the clock into a Victorian astronomical chronometer with a
 *   molded circular dark-wood cabinet plinth, turned steel columns with brass fittings, burnished
 *   copper/steel/brass rings with worn edge chamfers, proud 3D inlaid silver & gold serif numerals,
 *   aged textured spur gears, smooth support rollers, detailed motors, and Breguet second hands.
 */

class GimbalClockRenderer {
  constructor(containerId = 'gimbal-container', options = {}) {
    this.containerId = containerId;
    this.options = options;
    this.texturePath = options.texturePath || 'assets/textures/steampunk/';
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

    // Steampunk mode: OFF by default. Elaborates the clock with Victorian cabinet plinth, turned brass/steel
    // columns, burnished tri-metal rings with worn edges, 3D proud numerals, aged spur gears, and motors.
    this.steampunkEnabled = options.steampunkEnabled !== undefined
      ? options.steampunkEnabled
      : Boolean(options.gearsEnabled);

    // Font & texture caches for Steampunk mode
    this._punkEnvMap = null;
    this._punkTextures = {};
    this._punkFont = null;
    this._textGeoCache = new Map();
    this._punkHourLabelAnchors = null;
    this._punkMinLabelAnchors = null;
    this._punkSecFaceLabelGroups = [];

    // Mode-switched mesh groups & animated gear/roller references
    this.classicStandGroup = null;
    this.punkStandGroup = null;
    this.classicHourGroup = null;
    this.classicHourIndicator = null;
    this.classicOppositeCoupler = null;
    this.classicMinuteRingGroup = null;
    this.classicMinuteIndicator = null;
    this.classicDiskPin = null;
    this.classicDiskGroup = null;
    this.punkDiskGroup = null;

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
    this.punkSecondHandPivotA = null;
    this.punkSecondHandPivotB = null;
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
    this._punkEnvMap = this._createWarmEnvMap();
    this._buildMaterials();
    this._loadSteampunkAssets();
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

    // --- Steampunk Mode Materials (burnished primary metals, worn edge trims, aged gears, 3D inlays) ---
    const env = this._punkEnvMap;
    const fineBrushBump = this._createBrushedMetalBumpTexture();
    const cabinetTopWood = this._createDarkCabinetWoodTextures(false);
    const cabinetRimWood = this._createDarkCabinetWoodTextures(true);

    this.punkMaterials = {
      cabinetWoodTop: new THREE.MeshStandardMaterial({
        map: cabinetTopWood.map,
        bumpMap: cabinetTopWood.bump,
        bumpScale: 0.18,
        roughness: 0.25,
        metalness: 0.06,
        envMap: env,
        envMapIntensity: 0.55
      }),
      cabinetWoodMolding: new THREE.MeshStandardMaterial({
        map: cabinetRimWood.map,
        bumpMap: cabinetRimWood.bump,
        bumpScale: 0.20,
        roughness: 0.23,
        metalness: 0.06,
        envMap: env,
        envMapIntensity: 0.60
      }),
      burnishedCopper: new THREE.MeshStandardMaterial({
        color: 0xc46b48,
        bumpMap: fineBrushBump,
        bumpScale: 0.06,
        roughness: 0.23,
        metalness: 0.88,
        envMap: env,
        envMapIntensity: 1.05
      }),
      burnishedSteel: new THREE.MeshStandardMaterial({
        color: 0xd5dce4,
        bumpMap: fineBrushBump,
        bumpScale: 0.06,
        roughness: 0.22,
        metalness: 0.88,
        envMap: env,
        envMapIntensity: 1.05
      }),
      burnishedBrass: new THREE.MeshStandardMaterial({
        color: 0xd9ae54,
        bumpMap: fineBrushBump,
        bumpScale: 0.06,
        roughness: 0.22,
        metalness: 0.88,
        envMap: env,
        envMapIntensity: 1.08
      }),
      wornCopperEdge: this._createAgedPunkMetalMaterial(0xc97858, 0.36, 0.85, 'copper', 1.6),
      wornSteelEdge: this._createAgedPunkMetalMaterial(0xc5cdd8, 0.38, 0.84, 'steel_light', 1.8),
      wornBrassEdge: this._createAgedPunkMetalMaterial(0xcda454, 0.38, 0.85, 'bronze_weather', 1.8),
      agedBrassGear: this._createAgedPunkMetalMaterial(0xd2a852, 0.40, 0.85, 'bronze_aged', 2.2),
      agedSteelGear: this._createAgedPunkMetalMaterial(0x8d96a3, 0.42, 0.83, 'steel_dark', 2.4),
      darkCastIron: this._createAgedPunkMetalMaterial(0x5d6470, 0.48, 0.76, 'steel_dark', 2.0),
      goldInlay: new THREE.MeshStandardMaterial({
        color: 0xffd046,
        emissive: 0x1a1000,
        roughness: 0.16,
        metalness: 0.92,
        envMap: env,
        envMapIntensity: 1.25
      }),
      silverInlay: new THREE.MeshStandardMaterial({
        color: 0xf4f8fd,
        emissive: 0x0c1016,
        roughness: 0.14,
        metalness: 0.90,
        envMap: env,
        envMapIntensity: 1.25
      }),
      rubyInlay: new THREE.MeshStandardMaterial({
        color: 0xc91422,
        emissive: 0x3b0408,
        roughness: 0.14,
        metalness: 0.18,
        envMap: env,
        envMapIntensity: 1.15
      }),
      bluedSteel: new THREE.MeshStandardMaterial({
        color: 0x1d2738,
        roughness: 0.22,
        metalness: 0.80,
        envMap: env,
        envMapIntensity: 1.0
      }),
      plaqueBrass: null // Created lazily with engraved "GIMBAL CHRONOMETER" canvas map
    };
  }

  /**
   * Generates a warm observatory/workshop PMREM environment reflection texture so high-metalness
   * Steampunk copper, steel, brass, gold, and silver surfaces gleam naturally without affecting Classic mode.
   */
  _createWarmEnvMap() {
    if (!this.renderer || typeof THREE.PMREMGenerator === 'undefined') return null;
    try {
      const pmrem = new THREE.PMREMGenerator(this.renderer);
      if (typeof pmrem.compileCubemapShader === 'function') {
        pmrem.compileCubemapShader();
      }
      const envScene = new THREE.Scene();

      // Soft warm dome gradient
      const skyGeo = new THREE.SphereGeometry(60, 24, 16);
      const skyMat = new THREE.MeshBasicMaterial({ color: 0x4c443b, side: THREE.BackSide });
      envScene.add(new THREE.Mesh(skyGeo, skyMat));

      // Bright warm studio softboxes & cool skylight accents for rich specular metal bands
      const panelGeo = new THREE.PlaneGeometry(38, 24);
      const addPanel = (color, x, y, z) => {
        const p = new THREE.Mesh(panelGeo, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }));
        p.position.set(x, y, z);
        p.lookAt(0, 0, 0);
        envScene.add(p);
      };
      addPanel(0xfff4dc, 28, 36, 26);
      addPanel(0xffe6bd, -32, 24, 24);
      addPanel(0xdce8ff, -26, 34, -28);
      addPanel(0xffdfa8, 26, -18, 30);
      addPanel(0x8c6d46, 0, -40, 0);

      const envRT = pmrem.fromScene(envScene, 0.04);
      pmrem.dispose();
      return envRT ? envRT.texture : null;
    } catch (err) {
      return null;
    }
  }

  /**
   * Builds a patinated/aged metallic MeshStandardMaterial with an immediate procedural patina fallback
   * that upgrades seamlessly when the corresponding 4K Steampunk texture asset loads.
   */
  _createAgedPunkMetalMaterial(tintHex, roughness, metalness, textureKey, repeatScale = 1.8) {
    const fallbackTex = this._createProceduralPatinaTexture(tintHex);
    fallbackTex.repeat.set(repeatScale, repeatScale);

    const mat = new THREE.MeshStandardMaterial({
      color: tintHex,
      map: fallbackTex,
      bumpMap: fallbackTex,
      bumpScale: 0.28,
      roughness,
      metalness,
      envMap: this._punkEnvMap,
      envMapIntensity: 0.95
    });
    mat.userData = { punkTextureKey: textureKey, repeatScale };
    return mat;
  }

  _createProceduralPatinaTexture(baseHex) {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#d8d8d8';
    ctx.fillRect(0, 0, size, size);

    // Deterministic brushed streaks + subtle aged mottling (neutral grayscale so material.color tints cleanly)
    for (let y = 0; y < size; y++) {
      const v = 208 + Math.round(16 * Math.sin(y * 0.43) + 10 * Math.cos(y * 1.17));
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(0, y, size, 1);
    }
    for (let i = 0; i < 340; i++) {
      const x = (i * 73) % size;
      const y = (i * 137) % size;
      const r = 3 + (i % 9);
      const dark = (i % 3 === 0);
      ctx.fillStyle = dark ? 'rgba(55, 50, 45, 0.14)' : 'rgba(255, 250, 240, 0.10)';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.encoding = THREE.sRGBEncoding;
    return tex;
  }

  /**
   * Rich dark walnut/mahogany cabinet woodgrain + subtle pore bump map for the Steampunk circular plinth.
   * @param {boolean} forTurnedMolding - adjusts grain repeat/orientation for lathe-turned outer molding
   */
  _createDarkCabinetWoodTextures(forTurnedMolding = false) {
    const w = 1024;
    const h = 512;
    const colorCanvas = document.createElement('canvas');
    colorCanvas.width = w;
    colorCanvas.height = h;
    const ctx = colorCanvas.getContext('2d');

    const bumpCanvas = document.createElement('canvas');
    bumpCanvas.width = w;
    bumpCanvas.height = h;
    const bctx = bumpCanvas.getContext('2d');

    // Deep warm walnut-mahogany base
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    grad.addColorStop(0.0, '#412314');
    grad.addColorStop(0.35, '#4f2b18');
    grad.addColorStop(0.68, '#3b1f11');
    grad.addColorStop(1.0, '#462616');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    bctx.fillStyle = '#888888';
    bctx.fillRect(0, 0, w, h);

    // Subtle cathedral & flowing cabinet woodgrain veins
    for (let y = 0; y < h; y++) {
      const ny = y / h;
      for (let k = 0; k < 2; k++) {
        const phase = ny * 26 + k * 1.7;
        const ribbon = Math.sin(phase + Math.sin(ny * 7.5) * 1.4);
        if (Math.abs(ribbon) > 0.72) {
          const dark = ribbon > 0;
          ctx.strokeStyle = dark ? 'rgba(26, 12, 6, 0.16)' : 'rgba(115, 66, 36, 0.11)';
          bctx.strokeStyle = dark ? 'rgba(60, 60, 60, 0.16)' : 'rgba(180, 180, 180, 0.10)';
          ctx.lineWidth = 1.6;
          bctx.lineWidth = 1.4;
          ctx.beginPath();
          bctx.beginPath();
          ctx.moveTo(0, y);
          bctx.moveTo(0, y);
          for (let x = 0; x <= w; x += 32) {
            const arch = Math.sin((x / w) * Math.PI * 2) * 5.5 + Math.sin(x * 0.018 + y * 0.05) * 2.2;
            ctx.lineTo(x, y + arch);
            bctx.lineTo(x, y + arch);
          }
          ctx.stroke();
          bctx.stroke();
        }
      }
    }

    // Fine cabinetmaker's wood pores
    for (let i = 0; i < 900; i++) {
      const px = (i * 193) % w;
      const py = (i * 89) % h;
      const plen = 8 + (i % 18);
      ctx.fillStyle = 'rgba(20, 9, 4, 0.15)';
      bctx.fillStyle = 'rgba(42, 42, 42, 0.22)';
      ctx.fillRect(px, py, plen, 1);
      bctx.fillRect(px, py, plen, 1);
    }

    const map = new THREE.CanvasTexture(colorCanvas);
    map.wrapS = THREE.RepeatWrapping;
    map.wrapT = THREE.RepeatWrapping;
    map.encoding = THREE.sRGBEncoding;

    const bump = new THREE.CanvasTexture(bumpCanvas);
    bump.wrapS = THREE.RepeatWrapping;
    bump.wrapT = THREE.RepeatWrapping;

    if (forTurnedMolding) {
      map.repeat.set(4, 1);
      bump.repeat.set(4, 1);
    } else {
      map.repeat.set(1.4, 1.4);
      bump.repeat.set(1.4, 1.4);
    }
    if (this.renderer) {
      const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
      map.anisotropy = maxAniso;
      bump.anisotropy = maxAniso;
    }
    return { map, bump };
  }

  /**
   * Builds a clean concentric lathe-burnished metal face material (copper or stainless steel)
   * whose broad center band is bright and polished, while the inner/outer edges carry subtle engraved
   * chapter grooves, crevice patina, and worn edge highlights.
   */
  _createBurnishedDialFaceMaterial(innerR, outerR, metalKind = 'copper', withMotorCutout = false) {
    const size = 1024;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');

    const bumpCanvas = document.createElement('canvas');
    bumpCanvas.width = size;
    bumpCanvas.height = size;
    const bctx = bumpCanvas.getContext('2d');

    const c = size / 2;
    const scale = c / outerR;

    const palettes = {
      copper: {
        base: '#bf6846',
        highlight: 'rgba(244, 178, 142, 0.14)',
        lowlight: 'rgba(112, 48, 26, 0.12)',
        patina: 'rgba(54, 24, 13, 0.52)',
        wornBright: 'rgba(248, 198, 166, 0.42)',
        roughness: 0.22,
        metalness: 0.88
      },
      steel: {
        base: '#cfd6df',
        highlight: 'rgba(252, 254, 255, 0.16)',
        lowlight: 'rgba(105, 114, 126, 0.12)',
        patina: 'rgba(46, 52, 62, 0.48)',
        wornBright: 'rgba(255, 255, 255, 0.45)',
        roughness: 0.21,
        metalness: 0.88
      }
    };
    const pal = palettes[metalKind] || palettes.copper;

    ctx.fillStyle = pal.base;
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = '#848484';
    bctx.fillRect(0, 0, size, size);

    const rInPx = Math.max(0, innerR * scale);
    const rOutPx = outerR * scale;

    // 1. Clean concentric lathe-burnished micro-rings across the broad surface
    for (let r = Math.max(4, rInPx); r <= rOutPx; r += 2.5) {
      const wave = Math.sin(r * 0.55) + 0.5 * Math.cos(r * 1.35);
      ctx.strokeStyle = wave >= 0 ? pal.highlight : pal.lowlight;
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(c, c, r, 0, Math.PI * 2);
      ctx.stroke();

      const bv = Math.max(85, Math.min(175, Math.round(132 + wave * 14)));
      bctx.strokeStyle = `rgb(${bv},${bv},${bv})`;
      bctx.lineWidth = 1.2;
      bctx.beginPath();
      bctx.arc(c, c, r, 0, Math.PI * 2);
      bctx.stroke();
    }

    // 2. Subtle edge darkening / patina & worn metallic scuffing concentrated ONLY near edges/corners
    const drawWornRimBand = (radiusPx, inwardSign) => {
      if (radiusPx <= 4) return;
      // Soft recessed patina band just inside the chamfered rim
      ctx.strokeStyle = pal.patina;
      ctx.lineWidth = 5.5;
      ctx.beginPath();
      ctx.arc(c, c, radiusPx + inwardSign * 3.0, 0, Math.PI * 2);
      ctx.stroke();

      // Engraved chapter hairline groove
      ctx.strokeStyle = pal.patina;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.arc(c, c, radiusPx + inwardSign * 9.0, 0, Math.PI * 2);
      ctx.stroke();

      bctx.strokeStyle = '#383838';
      bctx.lineWidth = 2.2;
      bctx.beginPath();
      bctx.arc(c, c, radiusPx + inwardSign * 9.0, 0, Math.PI * 2);
      bctx.stroke();

      // Irregular worn-corner bright rubs & patina specks around the very edge
      for (let i = 0; i < 96; i++) {
        const a0 = (i / 96) * Math.PI * 2 + ((i * 17) % 7) * 0.01;
        const span = 0.02 + ((i * 13) % 5) * 0.008;
        ctx.strokeStyle = (i % 2 === 0) ? pal.wornBright : pal.patina;
        ctx.lineWidth = 2.6 + (i % 3);
        ctx.beginPath();
        ctx.arc(c, c, radiusPx + inwardSign * 1.6, a0, a0 + span);
        ctx.stroke();
      }
    };

    drawWornRimBand(rOutPx, -1);
    if (innerR > 5) {
      drawWornRimBand(rInPx, +1);
    }

    // Worn patinated collar around the 17.5h drive-gear cutout
    if (withMotorCutout) {
      const mAlpha = (this.MOTOR_HOUR_POS / 24) * Math.PI * 2;
      const mCx = c + this.R_MOTOR * scale * Math.sin(mAlpha);
      const mCy = c - this.R_MOTOR * scale * Math.cos(mAlpha);
      ctx.strokeStyle = pal.patina;
      ctx.lineWidth = 5.0;
      ctx.beginPath();
      ctx.arc(mCx, mCy, (this.R_MOTOR_CUTOUT + 1.4) * scale, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = pal.wornBright;
      ctx.lineWidth = 2.0;
      ctx.beginPath();
      ctx.arc(mCx, mCy, (this.R_MOTOR_CUTOUT + 0.5) * scale, 0, Math.PI * 2);
      ctx.stroke();
    }

    const map = new THREE.CanvasTexture(canvas);
    map.encoding = THREE.sRGBEncoding;
    const bump = new THREE.CanvasTexture(bumpCanvas);
    if (this.renderer) {
      const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
      map.anisotropy = maxAniso;
      bump.anisotropy = maxAniso;
    }

    return new THREE.MeshStandardMaterial({
      map,
      bumpMap: bump,
      bumpScale: 0.14,
      roughness: pal.roughness,
      metalness: pal.metalness,
      envMap: this._punkEnvMap,
      envMapIntensity: 1.08
    });
  }

  /**
   * Creates an engraved burnished-brass maker's nameplate material ("GIMBAL CHRONOMETER")
   * for the front bevel of the circular dark-wood cabinet plinth.
   */
  _createMakerPlaqueMaterial() {
    if (this.punkMaterials.plaqueBrass) return this.punkMaterials.plaqueBrass;

    const w = 512;
    const h = 128;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');

    const grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0.0, '#cfa249');
    grad.addColorStop(0.5, '#e6be6a');
    grad.addColorStop(1.0, '#c2943d');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // Recessed dark-patinated border line
    ctx.strokeStyle = '#3a2810';
    ctx.lineWidth = 6;
    ctx.strokeRect(12, 12, w - 24, h - 24);
    ctx.lineWidth = 2;
    ctx.strokeRect(20, 20, w - 40, h - 40);

    ctx.fillStyle = '#261808';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '700 34px Georgia, "Times New Roman", serif';
    ctx.fillText('GIMBAL CHRONOMETER', w / 2, h / 2 + 1);

    const tex = new THREE.CanvasTexture(canvas);
    tex.encoding = THREE.sRGBEncoding;
    if (this.renderer) {
      tex.anisotropy = this.renderer.capabilities.getMaxAnisotropy();
    }

    this.punkMaterials.plaqueBrass = new THREE.MeshStandardMaterial({
      map: tex,
      bumpMap: tex,
      bumpScale: 0.16,
      roughness: 0.25,
      metalness: 0.86,
      envMap: this._punkEnvMap,
      envMapIntensity: 1.05
    });
    return this.punkMaterials.plaqueBrass;
  }

  /**
   * Scales ExtrudeGeometry world-unit UVs into normalized tiling coordinates so 4K metal textures
   * map cleanly across both cap faces and extruded gear tooth flanks.
   */
  _normalizeExtrudeUVs(geo, tileWorldSize = 150) {
    const uv = geo.attributes.uv;
    if (!uv) return geo;
    const inv = 1 / tileWorldSize;
    for (let i = 0; i < uv.count; i++) {
      uv.setXY(i, uv.getX(i) * inv, uv.getY(i) * inv);
    }
    uv.needsUpdate = true;
    return geo;
  }

  _createBrushedMetalBumpTexture() {
    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    for (let y = 0; y < size; y++) {
      const v = 128 + Math.round(28 * Math.sin(y * 0.9) + 18 * Math.cos(y * 2.3));
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(0, y, size, 1);
    }
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(4, 4);
    return tex;
  }

  /**
   * Asynchronously loads the 4K Steampunk aged metal textures and the Victorian serif 3D font
   * (optimer_bold, with automatic fallback to helvetiker_bold).
   */
  _loadSteampunkAssets() {
    if (typeof THREE.TextureLoader !== 'undefined') {
      const loader = new THREE.TextureLoader();
      const tp = this.texturePath;
      const files = {
        bronze_aged: tp + 'Gemini4kAgedBrushedBronze.png',
        copper: tp + 'Gemini4kAgedBrushedCopper.png',
        steel_dark: tp + 'Gemini4kDistressedDarkSteel.png',
        bronze_weather: tp + 'Gemini4kWeatheredBrushedBronze.png',
        steel_light: tp + 'Gemini4kWeatheredSteel.png'
      };

      Object.keys(files).forEach((key) => {
        loader.load(
          files[key],
          (tex) => {
            tex.wrapS = THREE.RepeatWrapping;
            tex.wrapT = THREE.RepeatWrapping;
            tex.encoding = THREE.sRGBEncoding;
            this._punkTextures[key] = tex;

            Object.keys(this.punkMaterials).forEach((mKey) => {
              const mat = this.punkMaterials[mKey];
              if (mat && mat.userData && mat.userData.punkTextureKey === key) {
                const cloned = tex.clone();
                cloned.wrapS = THREE.RepeatWrapping;
                cloned.wrapT = THREE.RepeatWrapping;
                cloned.encoding = THREE.sRGBEncoding;
                const rep = mat.userData.repeatScale || 1.8;
                cloned.repeat.set(rep, rep);
                cloned.needsUpdate = true;
                // White base color when full-color 4K metal texture is active (or subtle tint for gear contrast)
                if (mKey === 'agedSteelGear') mat.color.setHex(0xc8d0dc);
                else if (mKey === 'darkCastIron') mat.color.setHex(0x88909c);
                else mat.color.setHex(0xffffff);
                mat.map = cloned;
                mat.bumpMap = cloned;
                mat.needsUpdate = true;
              }
            });
          },
          undefined,
          () => {}
        );
      });
    }

    if (typeof THREE.FontLoader !== 'undefined') {
      const fontLoader = new THREE.FontLoader();
      const primaryUrl = 'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/fonts/optimer_bold.typeface.json';
      const fallbackUrl = 'https://cdn.jsdelivr.net/npm/three@0.128.0/examples/fonts/helvetiker_bold.typeface.json';
      fontLoader.load(
        primaryUrl,
        (font) => {
          this._punkFont = font;
          this._populateSteampunk3DNumerals(font);
        },
        undefined,
        () => {
          fontLoader.load(fallbackUrl, (font) => {
            this._punkFont = font;
            this._populateSteampunk3DNumerals(font);
          });
        }
      );
    }
  }

  _buildClockAssembly() {
    this.clockRoot = new THREE.Group();
    this.scene.add(this.clockRoot);

    this._buildStandAndBase();
    this._buildSteampunkStandAndBase();
    this._buildHorizontalHourRing();
    this._buildSteampunkStationaryHourAssembly();
    this._buildVerticalMinuteRingAndDisk();
    this._buildSteampunkRotatingCarrierAssembly();
    this._buildSteampunkMinutesAndSecondsDriveAssembly();
    if (this._punkFont) {
      this._populateSteampunk3DNumerals(this._punkFont);
    }
    this._applySteampunkVisibility();
  }

  // =========================================================================
  // 1A. CLASSIC STAND & WOODEN BASE
  // =========================================================================
  _buildStandAndBase() {
    const standGroup = new THREE.Group();
    this.classicStandGroup = standGroup;
    this.clockRoot.add(standGroup);

    // Wooden plinth base
    const baseGeo = new THREE.BoxGeometry(this.BASE_WIDTH, this.BASE_HEIGHT, this.BASE_DEPTH);
    const baseMesh = new THREE.Mesh(baseGeo, this.materials.woodBase);
    baseMesh.position.set(0, this.BASE_TOP_Y - this.BASE_HEIGHT / 2, 0);
    baseMesh.receiveShadow = true;
    baseMesh.castShadow = true;
    standGroup.add(baseMesh);

    const postTopY = 18;
    const postHeight = postTopY - this.BASE_TOP_Y;
    const postCenterY = (postTopY + this.BASE_TOP_Y) / 2;

    const postGeo = new THREE.CylinderGeometry(this.POST_RADIUS, this.POST_RADIUS, postHeight, 32);
    const footFlangeGeo = new THREE.CylinderGeometry(this.POST_RADIUS * 1.6, this.POST_RADIUS * 1.75, 4, 32);
    const topCapGeo = new THREE.CylinderGeometry(this.POST_RADIUS * 0.92, this.POST_RADIUS * 0.92, 4, 32);

    const pinLength = this.POST_OFFSET + this.POST_RADIUS + 6;
    const pinGeo = new THREE.CylinderGeometry(4.5, 4.5, pinLength, 24);
    pinGeo.rotateZ(Math.PI / 2);

    const brassKnobGeo = new THREE.CylinderGeometry(5.5, 5.5, 6, 24);
    brassKnobGeo.rotateZ(Math.PI / 2);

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

      const pin = new THREE.Mesh(pinGeo, this.materials.brassAccent);
      pin.position.set(-side * (this.POST_OFFSET / 2), 0, 0);
      pin.castShadow = true;
      postSubGroup.add(pin);

      const knob = new THREE.Mesh(brassKnobGeo, this.materials.brassAccent);
      knob.position.set(side * (this.POST_RADIUS + 3), 0, 0);
      postSubGroup.add(knob);
    });
  }

  // =========================================================================
  // 1B. STEAMPUNK CIRCULAR CABINET WOOD PLATFORM + TURNED COLUMNS & BRASS FITTINGS
  // =========================================================================
  _buildSteampunkStandAndBase() {
    const standGroup = new THREE.Group();
    this.punkStandGroup = standGroup;
    this.clockRoot.add(standGroup);

    const topY = this.BASE_TOP_Y; // -196
    const pm = this.punkMaterials;

    // 1. Circular Dark-Wood Cabinet Platform:
    //    - Planar circular tabletop cap (straight flowing woodgrain, zero radial UV pinch)
    //    - Lathe-turned cabinetmaker's ogee / cove-and-bead outer molding flaring to R = 281
    const tableR = 265.5;
    const tableCapGeo = this._createPlanarCircleGeometry(tableR, 96);
    tableCapGeo.rotateX(-Math.PI / 2);
    const tableCap = new THREE.Mesh(tableCapGeo, pm.cabinetWoodTop);
    tableCap.position.y = topY + 0.06;
    tableCap.receiveShadow = true;
    standGroup.add(tableCap);

    // Subtle inlaid burnished-brass stringing ring around the tabletop perimeter
    const inlayRingGeo = this._createExtrudedAnnulus(262.8, 261.0, 0.4, 128);
    inlayRingGeo.rotateX(-Math.PI / 2);
    const inlayRing = new THREE.Mesh(inlayRingGeo, pm.burnishedBrass);
    inlayRing.position.y = topY + 0.02;
    inlayRing.receiveShadow = true;
    standGroup.add(inlayRing);

    const moldingPts = [
      new THREE.Vector2(tableR - 0.3, topY),
      new THREE.Vector2(267.4, topY - 1.1),
      new THREE.Vector2(269.6, topY - 2.8), // Upper half-round bead
      new THREE.Vector2(269.2, topY - 4.5),
      new THREE.Vector2(267.8, topY - 5.6), // Fillet quirk
      new THREE.Vector2(268.6, topY - 8.5), // Concave cove / ogee sweep
      new THREE.Vector2(271.5, topY - 12.2),
      new THREE.Vector2(275.4, topY - 15.8),
      new THREE.Vector2(278.4, topY - 18.4), // Step fillet
      new THREE.Vector2(280.8, topY - 20.6), // Lower bullnose torus
      new THREE.Vector2(281.2, topY - 23.0),
      new THREE.Vector2(279.6, topY - 25.2),
      new THREE.Vector2(276.8, topY - 26.2), // Recessed shadow plinth foot
      new THREE.Vector2(276.8, topY - 29.0),
      new THREE.Vector2(0, topY - 29.0)
    ];
    const moldingGeo = new THREE.LatheGeometry(moldingPts, 96);
    const moldingMesh = new THREE.Mesh(moldingGeo, pm.cabinetWoodMolding);
    moldingMesh.castShadow = true;
    moldingMesh.receiveShadow = true;
    standGroup.add(moldingMesh);

    // Curved Engraved Brass Maker's Plaque ("GIMBAL CHRONOMETER") pinned to the front (+Z) ogee bevel
    const plaqueSpan = 0.27;
    const plaqueMat = this._createMakerPlaqueMaterial();
    plaqueMat.side = THREE.DoubleSide;
    const plaqueGeo = new THREE.CylinderGeometry(
      270.1,
      277.5,
      7.8,
      28,
      1,
      true,
      -plaqueSpan / 2,
      plaqueSpan
    );
    const plaqueMesh = new THREE.Mesh(plaqueGeo, plaqueMat);
    plaqueMesh.position.y = topY - 12.6;
    standGroup.add(plaqueMesh);

    // Two tiny domed silver/brass mounting pins flanking the plaque
    const plaquePinGeo = new THREE.SphereGeometry(0.95, 12, 10);
    [-1, 1].forEach((s) => {
      const a = s * (plaqueSpan * 0.42);
      const rPin = 274.1;
      const pPin = new THREE.Mesh(plaquePinGeo, pm.silverInlay);
      pPin.position.set(rPin * Math.sin(a), topY - 12.6, rPin * Math.cos(a));
      standGroup.add(pPin);
    });

    // 2. Lathe-Turned Steel Support Columns with Molded Brass Bottom Sockets & Top Trunnion Finials
    // Bottom stepped brass plinth socket (y = -196..-167)
    const baseSocketPts = [
      new THREE.Vector2(0.1, topY),
      new THREE.Vector2(14.6, topY),
      new THREE.Vector2(14.6, topY + 2.6),
      new THREE.Vector2(13.2, topY + 4.2),
      new THREE.Vector2(13.5, topY + 5.8),
      new THREE.Vector2(11.4, topY + 8.0),
      new THREE.Vector2(9.8, topY + 13.5),
      new THREE.Vector2(10.8, topY + 19.0),
      new THREE.Vector2(11.4, topY + 21.5),
      new THREE.Vector2(9.5, topY + 24.5),
      new THREE.Vector2(8.3, topY + 29.0)
    ];
    const baseSocketGeo = new THREE.LatheGeometry(baseSocketPts, 40);

    // Turned burnished steel column shaft (y = -167..-16) with central turned collar at y = -92
    const steelShaftPts = [
      new THREE.Vector2(8.1, topY + 29.0),
      new THREE.Vector2(8.3, topY + 44.0),
      new THREE.Vector2(7.9, topY + 96.0),
      new THREE.Vector2(9.4, topY + 101.0),
      new THREE.Vector2(9.8, topY + 104.0),
      new THREE.Vector2(9.4, topY + 107.0),
      new THREE.Vector2(7.7, topY + 112.0),
      new THREE.Vector2(7.2, topY + 166.0),
      new THREE.Vector2(7.6, topY + 180.0) // y = -16
    ];
    const steelColGeo = new THREE.LatheGeometry(steelShaftPts, 40);

    // Central worn-brass accent ring on column astragal (y = -92)
    const midBandGeo = new THREE.CylinderGeometry(10.05, 10.05, 2.4, 36);

    // Top brass trunnion bearing sleeve + turned Victorian acorn/urn finial (y = -16..+35)
    const topFittingPts = [
      new THREE.Vector2(7.6, -16.0),
      new THREE.Vector2(9.2, -13.5),
      new THREE.Vector2(9.2, -9.0),
      new THREE.Vector2(10.6, -6.5),
      new THREE.Vector2(10.6, 6.5),
      new THREE.Vector2(9.2, 9.0),
      new THREE.Vector2(9.2, 13.5),
      new THREE.Vector2(10.2, 15.2),
      new THREE.Vector2(7.4, 17.6),
      new THREE.Vector2(5.2, 20.5),
      new THREE.Vector2(7.6, 25.2),
      new THREE.Vector2(6.8, 29.2),
      new THREE.Vector2(3.0, 33.2),
      new THREE.Vector2(1.4, 35.0),
      new THREE.Vector2(0.0, 35.6)
    ];
    const topFittingGeo = new THREE.LatheGeometry(topFittingPts, 40);

    // Worn brass chamfer rings framing the trunnion block
    const trunnionLipGeo = new THREE.CylinderGeometry(10.85, 10.85, 1.5, 36);

    // Stepped inward brass trunnion axle & outer boss cap
    const pinLength = this.POST_OFFSET + 6;
    const pinGeo = new THREE.CylinderGeometry(4.4, 4.4, pinLength, 24);
    pinGeo.rotateZ(Math.PI / 2);

    const innerCollarGeo = new THREE.CylinderGeometry(6.4, 5.8, 3.6, 24);
    innerCollarGeo.rotateZ(Math.PI / 2);

    const outerKnobGeo = new THREE.CylinderGeometry(6.2, 7.0, 4.6, 24);
    outerKnobGeo.rotateZ(Math.PI / 2);

    const endScrewGeo = new THREE.CylinderGeometry(2.6, 2.6, 1.4, 18);
    endScrewGeo.rotateZ(Math.PI / 2);

    const footBoltGeo = new THREE.SphereGeometry(1.25, 12, 10);

    [-1, 1].forEach((side) => {
      const colGroup = new THREE.Group();
      colGroup.position.x = side * this.POST_X_GEARS; // ±250.5
      standGroup.add(colGroup);

      const baseSocket = new THREE.Mesh(baseSocketGeo, pm.burnishedBrass);
      baseSocket.castShadow = true;
      baseSocket.receiveShadow = true;
      colGroup.add(baseSocket);

      // 6 domed brass anchor bolts around the base socket flange
      for (let b = 0; b < 6; b++) {
        const ba = (b / 6) * Math.PI * 2;
        const bolt = new THREE.Mesh(footBoltGeo, pm.wornBrassEdge);
        bolt.position.set(12.6 * Math.cos(ba), topY + 2.6, 12.6 * Math.sin(ba));
        colGroup.add(bolt);
      }

      const steelCol = new THREE.Mesh(steelColGeo, pm.burnishedSteel);
      steelCol.castShadow = true;
      steelCol.receiveShadow = true;
      colGroup.add(steelCol);

      const midBand = new THREE.Mesh(midBandGeo, pm.wornBrassEdge);
      midBand.position.y = topY + 104.0;
      colGroup.add(midBand);

      const topFitting = new THREE.Mesh(topFittingGeo, pm.burnishedBrass);
      topFitting.castShadow = true;
      topFitting.receiveShadow = true;
      colGroup.add(topFitting);

      [-6.5, 6.5].forEach((ly) => {
        const lip = new THREE.Mesh(trunnionLipGeo, pm.wornBrassEdge);
        lip.position.y = ly;
        colGroup.add(lip);
      });

      const pin = new THREE.Mesh(pinGeo, pm.burnishedBrass);
      pin.position.set(-side * (this.POST_OFFSET / 2), 0, 0);
      pin.castShadow = true;
      colGroup.add(pin);

      // Brass shoulder collar flush where trunnion pin meets the outer copper 24h ring
      const innerCollar = new THREE.Mesh(innerCollarGeo, pm.wornBrassEdge);
      innerCollar.position.set(-side * (this.POST_OFFSET - 1.6), 0, 0);
      colGroup.add(innerCollar);

      // Outer turned brass trunnion cap + blued-steel retaining screw
      const outerKnob = new THREE.Mesh(outerKnobGeo, pm.burnishedBrass);
      outerKnob.position.set(side * 12.0, 0, 0);
      colGroup.add(outerKnob);

      const endScrew = new THREE.Mesh(endScrewGeo, pm.bluedSteel);
      endScrew.position.set(side * 14.5, 0, 0);
      colGroup.add(endScrew);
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
  // 2B. STEAMPUNK STATIONARY OUTER COPPER 24-HOUR RING + MOTOR + CUTOUT + BEARINGS
  // =========================================================================
  _buildSteampunkStationaryHourAssembly() {
    const group = new THREE.Group();
    this.gearsStatHourGroup = group;
    this.clockRoot.add(group);

    const pm = this.punkMaterials;
    const outerR = this.R_GEARS_HOUR_OUT; // 230.5
    const innerR = this.R_GEARS_HOUR_IN;  // 193.5
    const motorAlpha = (this.MOTOR_HOUR_POS / 24) * Math.PI * 2;

    // 1. Stationary outer 24-hour Burnished Copper ring WITH circular motor cutout in its inner edge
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
    this._normalizeExtrudeUVs(ringBodyGeo, 140);
    ringBodyGeo.rotateX(-Math.PI / 2);
    const ringBody = new THREE.Mesh(ringBodyGeo, [pm.burnishedCopper, pm.wornCopperEdge]);
    ringBody.castShadow = true;
    ringBody.receiveShadow = true;
    group.add(ringBody);

    // Clean concentric lathe-burnished copper top dial surface (with worn edge patina)
    const topFaceGeo = new THREE.ShapeGeometry(ringShape, 96);
    this._applyPlanarUVs(topFaceGeo, outerR);
    const topDialMat = this._createBurnishedDialFaceMaterial(innerR, outerR, 'copper', true);
    const topFace = new THREE.Mesh(topFaceGeo, topDialMat);
    topFace.rotation.x = -Math.PI / 2;
    topFace.position.y = this.H_HOUR / 2 + 0.12; // +8.12
    topFace.receiveShadow = true;
    group.add(topFace);

    // Physical 3D worn-copper chamfered corner rim moldings along outer & inner edges
    const outerRimGeo = this._normalizeExtrudeUVs(
      this._createExtrudedAnnulus(outerR + 0.2, outerR - 1.5, 0.55, 160),
      120
    );
    outerRimGeo.rotateX(-Math.PI / 2);
    [-1, 1].forEach((ySide) => {
      const oRim = new THREE.Mesh(outerRimGeo, pm.wornCopperEdge);
      oRim.position.y = ySide * (this.H_HOUR / 2 + 0.12);
      group.add(oRim);
    });

    // Inner worn-copper corner lip (pausing cleanly around the 17.5h motor cutout: 17.92h -> 41.08h)
    const innerRimGeo = this._normalizeExtrudeUVs(
      this._createArcSpacerGeometry(innerR - 0.15, innerR + 1.35, 0.50, (17.92 / 24) * 60, (41.08 / 24) * 60),
      120
    );
    innerRimGeo.rotateX(-Math.PI / 2);
    const innerTopRim = new THREE.Mesh(innerRimGeo, pm.wornCopperEdge);
    innerTopRim.position.y = this.H_HOUR / 2 + 0.12;
    group.add(innerTopRim);

    // Raised 3D embedded metallic hour & half-hour tick studs (Silver for AM 0..11.5h, Gold for PM 12..23.5h)
    const dialTopY = this.H_HOUR / 2 + 0.12; // +8.12
    const tickEmbedY = dialTopY + 0.12;      // Center of 0.85-tall bar -> spans [7.82, 8.67], +0.55 proud!
    const cardinalTickGeo = new THREE.BoxGeometry(1.7, 0.85, 9.6);
    const majorTickGeo = new THREE.BoxGeometry(1.35, 0.85, 7.2);
    const minorTickGeo = new THREE.BoxGeometry(0.85, 0.70, 4.2);

    for (let i = 0; i < 48; i++) {
      // Skip 17.5h half-hour sub-tick occupied by the circular drive-gear cutout
      if (i === Math.round(this.MOTOR_HOUR_POS * 2)) continue;
      const alpha = (i / 48) * Math.PI * 2;
      const isHour = (i % 2 === 0);
      const hour = i / 2;
      const isCardinal = isHour && (hour % 6 === 0);
      const isPM = (i >= 24);
      const tickMat = isPM ? pm.goldInlay : pm.silverInlay;
      const tGeo = isCardinal ? cardinalTickGeo : (isHour ? majorTickGeo : minorTickGeo);
      const tLen = isCardinal ? 9.6 : (isHour ? 7.2 : 4.2);
      const rMidTick = innerR + 1.6 + tLen * 0.5;

      const tickMesh = new THREE.Mesh(tGeo, tickMat);
      tickMesh.position.set(rMidTick * Math.sin(alpha), tickEmbedY, -rMidTick * Math.cos(alpha));
      tickMesh.rotation.y = -alpha;
      tickMesh.castShadow = true;
      group.add(tickMesh);
    }

    // Anchor group for 3D solid embedded Silver (AM) & Gold (PM) serif numerals
    this._punkHourLabelAnchors = new THREE.Group();
    group.add(this._punkHourLabelAnchors);

    // 2. Detailed Vertical Drive Motor + Copper Conduit + 12-Tooth Aged Steel Gear at 17.5h
    const motorX = this.R_MOTOR * Math.sin(motorAlpha);
    const motorZ = -this.R_MOTOR * Math.cos(motorAlpha);

    const motorUnit = new THREE.Group();
    motorUnit.position.set(motorX, 0, motorZ);
    const radialOutAngle = Math.atan2(motorZ, motorX);
    motorUnit.rotation.y = -radialOutAngle;
    this._gearsHourMotorPhi12 = Math.atan2(-motorZ, motorX);
    group.add(motorUnit);

    // Distressed cast-iron cylindrical motor body with 4 circumferential cooling ribs
    const motorBodyH = 27;
    const motorCenterY = -this.H_HOUR / 2 - 4.5 - motorBodyH / 2; // -26.0
    const motorBodyGeo = new THREE.CylinderGeometry(11.4, 11.4, motorBodyH, 32);
    const motorBody = new THREE.Mesh(motorBodyGeo, pm.darkCastIron);
    motorBody.position.y = motorCenterY;
    motorBody.castShadow = true;
    motorBody.receiveShadow = true;
    motorUnit.add(motorBody);

    const ribGeo = new THREE.CylinderGeometry(12.05, 12.05, 1.3, 32);
    [-8.5, -3.0, 2.5, 8.0].forEach((ry) => {
      const rib = new THREE.Mesh(ribGeo, pm.wornSteelEdge);
      rib.position.y = motorCenterY + ry;
      motorUnit.add(rib);
    });

    // Upper stepped brass gearhead bell flush under stationary ring
    const collarGeo = new THREE.CylinderGeometry(9.2, 10.6, 4.6, 28);
    const collar = new THREE.Mesh(collarGeo, pm.burnishedBrass);
    collar.position.y = -this.H_HOUR / 2 - 2.3;
    motorUnit.add(collar);

    // Lower turned brass motor end-bell + terminal gland
    const endBellPts = [
      new THREE.Vector2(11.3, motorCenterY - motorBodyH / 2),
      new THREE.Vector2(10.6, motorCenterY - motorBodyH / 2 - 2.2),
      new THREE.Vector2(8.0, motorCenterY - motorBodyH / 2 - 4.0),
      new THREE.Vector2(3.5, motorCenterY - motorBodyH / 2 - 4.8),
      new THREE.Vector2(0.0, motorCenterY - motorBodyH / 2 - 5.0)
    ];
    const endBell = new THREE.Mesh(new THREE.LatheGeometry(endBellPts, 28), pm.burnishedBrass);
    motorUnit.add(endBell);

    // Curved burnished-copper power conduit looping from lower end-bell up into underside mounting flange
    const conduitCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(5.2, motorCenterY - motorBodyH / 2 - 3.6, 0),
      new THREE.Vector3(13.5, motorCenterY - motorBodyH / 2 - 4.2, 0),
      new THREE.Vector3(17.2, motorCenterY - 4.0, 0),
      new THREE.Vector3(16.2, -this.H_HOUR / 2 - 2.8, 0)
    ]);
    const conduitGeo = new THREE.TubeGeometry(conduitCurve, 20, 1.05, 10, false);
    const conduit = new THREE.Mesh(conduitGeo, pm.burnishedCopper);
    motorUnit.add(conduit);

    // Riveted worn-brass mounting flange bolting motor housing to underside of copper outer ring
    const bracketGeo = new THREE.BoxGeometry(24, 3.2, 18);
    const bracket = new THREE.Mesh(bracketGeo, pm.wornBrassEdge);
    bracket.position.set(11, -this.H_HOUR / 2 - 1.6, 0);
    bracket.castShadow = true;
    motorUnit.add(bracket);

    const domeBoltGeo = new THREE.SphereGeometry(1.5, 12, 10);
    [-6.0, 6.0].forEach((sz) => {
      const screw = new THREE.Mesh(domeBoltGeo, pm.burnishedBrass);
      screw.position.set(19.0, -this.H_HOUR / 2 - 3.2, sz);
      motorUnit.add(screw);
    });

    // Vertical steel motor shaft + 12-tooth Aged Steel drive gear inside circular cutout
    const shaftBottomY = -this.H_HOUR / 2 - 2;
    const shaftTopY = 7.4;
    const shaftGeo = new THREE.CylinderGeometry(2.0, 2.0, shaftTopY - shaftBottomY, 20);
    const shaft = new THREE.Mesh(shaftGeo, pm.burnishedSteel);
    shaft.position.y = (shaftTopY + shaftBottomY) / 2;
    motorUnit.add(shaft);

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

    // 3. Five Smooth Horizontal-Axle Flanged Support Wheels in Aged Brass & Burnished Steel
    this.gearsBearingRollerPivots = [];
    const bearingHours = [1.5, 5.5, 9.5, 13.5, 21.5];
    const rRecess = this.R_CARRIER_RECESS;     // 184.4
    const barrelR = this.R_HOUR_SUPPORT_BARREL; // 5.2
    const flangeR = this.R_HOUR_SUPPORT_FLANGE; // 9.8
    const ringBottomY = -this.H_CARRIER / 2;    // -7.0
    const axleY = ringBottomY - barrelR;        // -12.2
    const barrelWidth = 4.2;                    // R = 180.15..184.35
    const flangeThick = 1.2;                    // R = 184.44..185.64
    const smallBoltGeo = new THREE.SphereGeometry(1.1, 10, 8);

    bearingHours.forEach((bh) => {
      const bAlpha = (bh / 24) * Math.PI * 2;
      const bx = rRecess * Math.sin(bAlpha);
      const bz = -rRecess * Math.cos(bAlpha);

      const bUnit = new THREE.Group();
      bUnit.position.set(bx, 0, bz);
      const bOutAngle = Math.atan2(bz, bx);
      bUnit.rotation.y = -bOutAngle;
      group.add(bUnit);

      const topPlateGeo = new THREE.BoxGeometry(16.0, 2.4, 10.0);
      const topPlate = new THREE.Mesh(topPlateGeo, pm.wornBrassEdge);
      topPlate.position.set(17.5, -this.H_HOUR / 2 - 1.2, 0);
      bUnit.add(topPlate);

      [-3.4, 3.4].forEach((rz) => {
        const rv = new THREE.Mesh(smallBoltGeo, pm.burnishedBrass);
        rv.position.set(22.5, -this.H_HOUR / 2 - 2.4, rz);
        bUnit.add(rv);
      });

      const dropArmGeo = new THREE.BoxGeometry(14.5, 6.4, 7.6);
      const dropArm = new THREE.Mesh(dropArmGeo, pm.wornBrassEdge);
      dropArm.position.set(11.5, -12.0, 0);
      dropArm.castShadow = true;
      bUnit.add(dropArm);

      const axleLen = 10.85;
      const axleGeo = new THREE.CylinderGeometry(1.3, 1.3, axleLen, 16);
      axleGeo.rotateZ(Math.PI / 2);
      const axle = new THREE.Mesh(axleGeo, pm.burnishedSteel);
      axle.position.set(-4.20 + axleLen / 2, axleY, 0);
      bUnit.add(axle);

      const bPivot = new THREE.Group();
      bPivot.position.set(0, axleY, 0);
      bUnit.add(bPivot);

      this._addSpokedRollerWheel(bPivot, {
        radius: barrelR,
        thickness: barrelWidth,
        tireInset: 1.0,
        tireMat: pm.agedSteelGear,
        coreMat: pm.burnishedSteel,
        spokeMat: pm.darkCastIron,
        axis: 'x',
        spokeCount: 2,
        spokeWidth: 0.95,
        offset: -0.05 - barrelWidth / 2
      });

      const flangeTireGeo = new THREE.CylinderGeometry(flangeR, flangeR, flangeThick, 36);
      flangeTireGeo.rotateZ(Math.PI / 2);
      const flangeTire = new THREE.Mesh(flangeTireGeo, pm.agedSteelGear);
      flangeTire.position.x = 0.04 + flangeThick / 2;
      bPivot.add(flangeTire);

      const flangeCoreGeo = new THREE.CylinderGeometry(flangeR - 1.1, flangeR - 1.1, flangeThick + 0.14, 32);
      flangeCoreGeo.rotateZ(Math.PI / 2);
      const flangeCore = new THREE.Mesh(flangeCoreGeo, pm.agedBrassGear);
      flangeCore.position.x = 0.04 + flangeThick / 2;
      bPivot.add(flangeCore);

      const flangeBarGeo = new THREE.BoxGeometry(flangeThick + 0.26, (flangeR - 1.4) * 2, 1.0);
      for (let k = 0; k < 2; k++) {
        const fBar = new THREE.Mesh(flangeBarGeo, pm.darkCastIron);
        fBar.position.x = 0.04 + flangeThick / 2;
        fBar.rotation.x = (k * Math.PI) / 2;
        bPivot.add(fBar);
      }

      this.gearsBearingRollerPivots.push(bPivot);
    });
  }

  // =========================================================================
  // 3B. STEAMPUNK INNER ROTATING BRASS CARRIER RING + 223-TOOTH AGED GEAR + RUBY POINTER
  // =========================================================================
  _buildSteampunkRotatingCarrierAssembly() {
    const group = new THREE.Group();
    this.gearsCarrierGroup = group;
    this.verticalRingGroup.add(group);

    const pm = this.punkMaterials;

    // 1. Burnished Brass inner carrier ring with worn-brass lower 2/3 recessed raceway
    const carrierCoreGeo = this._normalizeExtrudeUVs(
      this._createExtrudedAnnulus(this.R_CARRIER_RECESS, this.R_CARRIER_IN, this.H_CARRIER, 256),
      140
    );
    carrierCoreGeo.rotateX(-Math.PI / 2);
    const carrierCoreMesh = new THREE.Mesh(
      carrierCoreGeo,
      [pm.burnishedBrass, pm.wornBrassEdge]
    );
    carrierCoreMesh.castShadow = true;
    carrierCoreMesh.receiveShadow = true;
    group.add(carrierCoreMesh);

    // Aged 223-tooth Brass Spur Gear along upper 1/3 rim
    const raisedRimH = this.H_CARRIER / 3;
    const raisedRimGeo = this._createSpurGearGeometry({
      numTeeth: this.N_HOUR_RING_TEETH,
      module: this.GEAR_MODULE,
      innerRadius: this.R_CARRIER_RECESS - 0.3,
      depth: raisedRimH
    });
    raisedRimGeo.rotateX(-Math.PI / 2);
    const raisedRimMesh = new THREE.Mesh(raisedRimGeo, pm.agedBrassGear);
    raisedRimMesh.position.y = this.H_CARRIER / 2 - raisedRimH / 2 + 0.03;
    raisedRimMesh.castShadow = true;
    group.add(raisedRimMesh);

    // 10 domed silver/steel rivets on the top brass face only (keeping bottom raceway smooth)
    const domeRivetGeo = new THREE.SphereGeometry(1.55, 14, 10);
    const rMid = (this.R_CARRIER_IN + this.R_CARRIER_RECESS) * 0.5;
    for (let i = 0; i < 12; i++) {
      if (i === 3 || i === 9) continue;
      const a = (i / 12) * Math.PI * 2;
      const rivet = new THREE.Mesh(domeRivetGeo, pm.wornSteelEdge);
      rivet.scale.y = 0.65;
      rivet.position.set(rMid * Math.sin(a), this.H_CARRIER / 2 + 0.1, -rMid * Math.cos(a));
      group.add(rivet);
    }

    // 2. Riveted worn-brass structural saddle brackets joining vertical minute ring to carrier ring at ±X
    const saddleSpan = (this.R_CARRIER_IN - this.R_MIN_OUT) + 4;
    const saddleGeo = new THREE.BoxGeometry(saddleSpan, this.H_CARRIER, 13);
    [-1, 1].forEach((side) => {
      const saddle = new THREE.Mesh(saddleGeo, pm.wornBrassEdge);
      saddle.position.set(side * ((this.R_MIN_OUT + this.R_CARRIER_IN) * 0.5), 0, 0);
      saddle.castShadow = true;
      group.add(saddle);
    });

    // 3. Brass-Bezeled Faceted Ruby Hour Indicator Bridge (-X):
    //    Steps cleanly to y_bottom = +9.30 so it glides +0.63 above all raised 3D copper-ring ticks
    const bridgeGroup = new THREE.Group();
    group.add(bridgeGroup);

    const anchorGeo = new THREE.BoxGeometry(18.5, 4.4, 12.6);
    const anchor = new THREE.Mesh(anchorGeo, pm.burnishedBrass);
    anchor.position.set(-176.0, 9.1, 0);
    anchor.castShadow = true;
    bridgeGroup.add(anchor);

    const capScrewGeo = new THREE.SphereGeometry(1.25, 12, 10);
    [-3.8, 3.8].forEach((sz) => {
      const sc = new THREE.Mesh(capScrewGeo, pm.silverInlay);
      sc.position.set(-173.5, 11.4, sz);
      bridgeGroup.add(sc);
    });

    const baseX = -this.R_MIN_OUT + 1;        // -167
    const shoulderX = -this.R_GEARS_HOUR_IN;  // -193.5
    const tipX = -this.R_GEARS_HOUR_IN - 7.2; // -200.7

    // Outer Burnished Brass pointer bezel frame
    const bezelShape = new THREE.Shape();
    bezelShape.moveTo(baseX, -6.5);
    bezelShape.lineTo(baseX, 6.5);
    bezelShape.lineTo(shoulderX, 4.6);
    bezelShape.lineTo(tipX, 0);
    bezelShape.lineTo(shoulderX, -4.6);
    bezelShape.closePath();

    const bezelThick = 2.3;
    const bezelGeo = new THREE.ExtrudeGeometry(bezelShape, {
      depth: bezelThick,
      bevelEnabled: true,
      bevelThickness: 0.35,
      bevelSize: 0.35,
      bevelSegments: 2
    });
    bezelGeo.translate(0, 0, -bezelThick / 2);
    bezelGeo.rotateX(Math.PI / 2);
    const bezelMesh = new THREE.Mesh(bezelGeo, pm.burnishedBrass);
    bezelMesh.position.y = 10.8; // Bottom at ~9.30
    bezelMesh.castShadow = true;
    bridgeGroup.add(bezelMesh);

    // Inset gleaming Ruby jewel pointer core proud on top of the brass bezel
    const rubyShape = new THREE.Shape();
    rubyShape.moveTo(baseX - 2.0, -4.6);
    rubyShape.lineTo(baseX - 2.0, 4.6);
    rubyShape.lineTo(shoulderX + 0.6, 3.1);
    rubyShape.lineTo(tipX + 1.1, 0);
    rubyShape.lineTo(shoulderX + 0.6, -3.1);
    rubyShape.closePath();

    const rubyThick = 2.2;
    const rubyGeo = new THREE.ExtrudeGeometry(rubyShape, {
      depth: rubyThick,
      bevelEnabled: true,
      bevelThickness: 0.45,
      bevelSize: 0.3,
      bevelSegments: 2
    });
    rubyGeo.translate(0, 0, -rubyThick / 2);
    rubyGeo.rotateX(Math.PI / 2);
    const rubyMesh = new THREE.Mesh(rubyGeo, pm.rubyInlay);
    rubyMesh.position.y = 11.15;
    rubyMesh.castShadow = true;
    bridgeGroup.add(rubyMesh);
  }

  // =========================================================================
  // 3C. STEAMPUNK STAINLESS-STEEL OUTER MINUTES RING, 3-GEAR DRIVE & BRASS INNER MINUTES RING
  // =========================================================================
  _buildSteampunkMinutesAndSecondsDriveAssembly() {
    const pm = this.punkMaterials;

    // --- PART A: Slotted Burnished Stainless-Steel Outer Minutes Ring + Gears + Rollers + Motor ---
    const outerGroup = new THREE.Group();
    this.gearsOuterMinuteGroup = outerGroup;
    this.verticalRingGroup.add(outerGroup);

    const rOut = this.R_MIN_OUT;            // 168.0
    const rIn = this.R_GEARS_OUTER_MIN_IN;  // 136.8
    const halfT = this.T_MIN / 2;           // 7.0
    const slotHalfT = 4.25;
    const plateDepth = halfT - slotHalfT;   // 2.75

    const plateGeo = this._normalizeExtrudeUVs(
      this._createExtrudedAnnulus(rOut, rIn, plateDepth, 128),
      140
    );
    [-1, 1].forEach((zSide) => {
      const plate = new THREE.Mesh(plateGeo, [pm.burnishedSteel, pm.wornSteelEdge]);
      plate.position.z = zSide * (slotHalfT + plateDepth / 2);
      plate.castShadow = true;
      plate.receiveShadow = true;
      outerGroup.add(plate);
    });

    const spacerIntervals = [
      [3.8, 14.2],
      [19.5, 31.2],
      [33.8, 46.2],
      [48.8, 61.2]
    ];
    spacerIntervals.forEach(([mStart, mEnd]) => {
      const spacerGeo = this._normalizeExtrudeUVs(
        this._createArcSpacerGeometry(rIn, rOut, slotHalfT * 2, mStart, mEnd),
        140
      );
      const spacer = new THREE.Mesh(spacerGeo, [pm.burnishedSteel, pm.wornSteelEdge]);
      spacer.castShadow = true;
      spacer.receiveShadow = true;
      outerGroup.add(spacer);
    });

    // Front (+Z) & Back (-Z) concentric lathe-burnished stainless steel dial plates + worn steel edge rims
    const steelDialMat = this._createBurnishedDialFaceMaterial(rIn, rOut, 'steel', false);
    const steelFaceGeo = this._createPlanarRingGeometry(rIn, rOut, 128);
    const outerChamferGeo = this._normalizeExtrudeUVs(
      this._createExtrudedAnnulus(rOut + 0.18, rOut - 1.4, 0.48, 144),
      120
    );
    const innerChamferGeo = this._normalizeExtrudeUVs(
      this._createExtrudedAnnulus(rIn + 1.3, rIn - 0.14, 0.48, 144),
      120
    );

    [-1, 1].forEach((zSide) => {
      const faceMesh = new THREE.Mesh(steelFaceGeo, steelDialMat);
      if (zSide < 0) faceMesh.rotation.y = Math.PI;
      faceMesh.position.z = zSide * (halfT + 0.12); // ±7.12
      faceMesh.receiveShadow = true;
      outerGroup.add(faceMesh);

      const oRim = new THREE.Mesh(outerChamferGeo, pm.wornSteelEdge);
      oRim.position.z = zSide * (halfT + 0.12);
      outerGroup.add(oRim);

      const iRim = new THREE.Mesh(innerChamferGeo, pm.wornSteelEdge);
      iRim.position.z = zSide * (halfT + 0.12);
      outerGroup.add(iRim);
    });

    // Raised 3D Gold minute tick studs on BOTH front (+Z) and back (-Z) steel faces
    const frontLabelsGroup = new THREE.Group();
    outerGroup.add(frontLabelsGroup);
    const backLabelsGroup = new THREE.Group();
    backLabelsGroup.rotation.y = Math.PI;
    outerGroup.add(backLabelsGroup);
    this._punkMinLabelAnchors = { front: frontLabelsGroup, back: backLabelsGroup, rIn, rOut };

    const minMajorTickGeo = new THREE.BoxGeometry(1.3, 6.6, 0.85);
    const minMinorTickGeo = new THREE.BoxGeometry(0.75, 3.6, 0.70);
    const minZeroRubyGeo = new THREE.BoxGeometry(1.7, 7.6, 0.95);
    const faceZ = halfT + 0.12; // 7.12 -> center at 7.22 spans [6.80, 7.65] (+0.53 proud!)

    [
      { target: frontLabelsGroup, dirSign: 1 },
      { target: backLabelsGroup, dirSign: -1 }
    ].forEach(({ target, dirSign }) => {
      for (let m = 0; m < 60; m++) {
        const angle = dirSign * ((m / 60) * Math.PI * 2);
        const isMajor = (m % 5 === 0);
        const isZero = (m === 0);
        const tGeo = isZero ? minZeroRubyGeo : (isMajor ? minMajorTickGeo : minMinorTickGeo);
        const tLen = isZero ? 7.6 : (isMajor ? 6.6 : 3.6);
        const rMidT = rIn + 1.45 + tLen * 0.5;
        const tMat = isZero ? pm.rubyInlay : pm.goldInlay;

        const tick = new THREE.Mesh(tGeo, tMat);
        tick.position.set(rMidT * Math.sin(angle), rMidT * Math.cos(angle), faceZ + 0.10);
        tick.rotation.z = -angle;
        tick.castShadow = true;
        target.add(tick);
      }
    });

    // --- Embedded Large Thin 21-Tooth Aged Steel Intermediate Gear (at 16.95 min) ---
    const driveBeta = (this.MIN_DRIVE_ROLLER_MIN_POS / 60) * Math.PI * 2;
    const largeX = this.R_MIN_DRIVE_CENTER * Math.sin(driveBeta);
    const largeY = this.R_MIN_DRIVE_CENTER * Math.cos(driveBeta);
    this._gearsMinPhiAB = Math.atan2(largeY, largeX);

    // Brass journal bushings + blued-steel arbor pin projecting to both front & back surfaces
    const pinLength = this.T_MIN + 1.05;
    const largePinGeo = new THREE.CylinderGeometry(2.3, 2.3, pinLength, 24);
    largePinGeo.rotateX(Math.PI / 2);
    const largePin = new THREE.Mesh(largePinGeo, pm.bluedSteel);
    largePin.position.set(largeX, largeY, 0);
    outerGroup.add(largePin);

    const largeBushGeo = this._createExtrudedAnnulus(4.1, 2.25, 0.55, 32);
    [-1, 1].forEach((zs) => {
      const bush = new THREE.Mesh(largeBushGeo, pm.burnishedBrass);
      bush.position.set(largeX, largeY, zs * (halfT + 0.25));
      outerGroup.add(bush);
    });

    this.gearsMinLargeDrivePivot = new THREE.Group();
    this.gearsMinLargeDrivePivot.position.set(largeX, largeY, 0);
    outerGroup.add(this.gearsMinLargeDrivePivot);
    this._addMeshingDriveGearWheel(this.gearsMinLargeDrivePivot, {
      numTeeth: this.N_MIN_MID_TEETH,
      thickness: 2.5,
      boreRadius: 2.35,
      hubRadius: 5.0,
      webInset: 1.7,
      spokeCount: 2,
      spokeWidth: 1.5,
      axis: 'z'
    });

    // --- Three Smooth Embedded Support Double-Rollers with Brass Bushings (at 2.5m, 32.5m, 47.5m) ---
    this.gearsMinSupportPivots = [];
    const supPinGeo = new THREE.CylinderGeometry(1.7, 1.7, pinLength, 20);
    supPinGeo.rotateX(Math.PI / 2);
    const supBushGeo = this._createExtrudedAnnulus(3.1, 1.65, 0.50, 28);
    const dblWheelZ = 3.0;

    this.MIN_SUPPORT_MIN_POSITIONS.forEach((mPos) => {
      const b = (mPos / 60) * Math.PI * 2;
      const sx = this.R_MIN_SUPPORT_CENTER * Math.sin(b);
      const sy = this.R_MIN_SUPPORT_CENTER * Math.cos(b);

      const pin = new THREE.Mesh(supPinGeo, pm.bluedSteel);
      pin.position.set(sx, sy, 0);
      outerGroup.add(pin);

      [-1, 1].forEach((zs) => {
        const bush = new THREE.Mesh(supBushGeo, pm.burnishedBrass);
        bush.position.set(sx, sy, zs * (halfT + 0.23));
        outerGroup.add(bush);
      });

      const sPivot = new THREE.Group();
      sPivot.position.set(sx, sy, 0);
      outerGroup.add(sPivot);

      [-dblWheelZ, dblWheelZ].forEach((wz) => {
        this._addSpokedRollerWheel(sPivot, {
          radius: this.R_MIN_SUPPORT_ROLLER,
          thickness: 1.45,
          tireInset: 1.2,
          tireMat: pm.agedSteelGear,
          coreMat: pm.burnishedBrass,
          spokeMat: pm.darkCastIron,
          axis: 'z',
          spokeCount: 1,
          spokeWidth: 1.0,
          zOffset: wz
        });
      });

      this.gearsMinSupportPivots.push(sPivot);
    });

    // --- Detailed Small Motor on Underside of Inner Hours Ring (+X side) + Copper Conduit + 9-Tooth Pinion ---
    const motorX = this.SEC_MOTOR_X;
    const motorY = this.SEC_MOTOR_Y;
    this._gearsMinPhiBC = Math.atan2(motorY - largeY, motorX - largeX);

    const secMotorUnit = new THREE.Group();
    secMotorUnit.position.set(motorX, motorY, 0);
    outerGroup.add(secMotorUnit);

    const secBodyGeo = new THREE.CylinderGeometry(
      this.R_SEC_MOTOR_BODY,
      this.R_SEC_MOTOR_BODY,
      this.L_SEC_MOTOR_BODY,
      28
    );
    secBodyGeo.rotateX(Math.PI / 2);
    const secBody = new THREE.Mesh(secBodyGeo, pm.darkCastIron);
    const bodyCenterZ = -(2.7 + this.L_SEC_MOTOR_BODY / 2); // -8.7
    secBody.position.z = bodyCenterZ;
    secBody.castShadow = true;
    secMotorUnit.add(secBody);

    // Cooling ribs + brass rear end-cap + brass front gearhead collar
    const secRibGeo = new THREE.CylinderGeometry(this.R_SEC_MOTOR_BODY + 0.4, this.R_SEC_MOTOR_BODY + 0.4, 0.8, 24);
    secRibGeo.rotateX(Math.PI / 2);
    [-3.2, 0.0, 3.2].forEach((rz) => {
      const sRib = new THREE.Mesh(secRibGeo, pm.wornSteelEdge);
      sRib.position.z = bodyCenterZ + rz;
      secMotorUnit.add(sRib);
    });

    const secRearCapGeo = new THREE.CylinderGeometry(3.8, 5.1, 1.8, 24);
    secRearCapGeo.rotateX(Math.PI / 2);
    const secRearCap = new THREE.Mesh(secRearCapGeo, pm.burnishedBrass);
    secRearCap.position.z = bodyCenterZ - this.L_SEC_MOTOR_BODY / 2 - 0.9;
    secMotorUnit.add(secRearCap);

    const secCollarGeo = new THREE.CylinderGeometry(4.4, 4.9, 1.5, 24);
    secCollarGeo.rotateX(Math.PI / 2);
    const secCollar = new THREE.Mesh(secCollarGeo, pm.burnishedBrass);
    secCollar.position.z = -2.1;
    secMotorUnit.add(secCollar);

    // Miniature curved copper power conduit tucked inward (x_local <= +2.5 so R <= 176.0, clearing support wheels)
    const secConduitCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0.0, -1.8, bodyCenterZ - this.L_SEC_MOTOR_BODY / 2 - 1.5),
      new THREE.Vector3(1.8, 2.2, bodyCenterZ - this.L_SEC_MOTOR_BODY / 2 - 2.2),
      new THREE.Vector3(1.5, ( -this.H_CARRIER / 2 - motorY ) - 1.2, bodyCenterZ - 2.0)
    ]);
    const secConduit = new THREE.Mesh(
      new THREE.TubeGeometry(secConduitCurve, 14, 0.65, 8, false),
      pm.burnishedCopper
    );
    secMotorUnit.add(secConduit);

    const mountTopY = -this.H_CARRIER / 2;
    const mountBotY = motorY + this.R_SEC_MOTOR_BODY - 0.5;
    const mountH = mountTopY - mountBotY;
    const mountGeo = new THREE.BoxGeometry(8.4, mountH, this.L_SEC_MOTOR_BODY - 1.5);
    const mountMesh = new THREE.Mesh(mountGeo, pm.wornBrassEdge);
    mountMesh.position.set(0.5, (mountTopY - motorY) - mountH / 2, bodyCenterZ);
    mountMesh.castShadow = true;
    secMotorUnit.add(mountMesh);

    const secShaftGeo = new THREE.CylinderGeometry(1.5, 1.5, 5.2, 18);
    secShaftGeo.rotateX(Math.PI / 2);
    const secShaft = new THREE.Mesh(secShaftGeo, pm.burnishedSteel);
    secShaft.position.z = -0.2;
    secMotorUnit.add(secShaft);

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

    // --- PART B: Burnished Brass Inner Rotating Minutes Ring + 160-Tooth Aged Gear + Ruby Forked Pointer ---
    const innerGroup = new THREE.Group();
    this.gearsInnerMinuteGroup = innerGroup;
    this.innerDiskPivot.add(innerGroup);

    const rInnerIn = this.R_GEARS_INNER_MIN_IN;  // 122.0
    const rGroove = this.R_GEARS_INNER_GROOVE;   // 132.0
    const innerT = this.T_GEARS_INNER_MIN;       // 10.8 (z in [-5.4, +5.4])

    const coreAnnulusGeo = this._normalizeExtrudeUVs(
      this._createExtrudedAnnulus(rGroove, rInnerIn, innerT, 256),
      130
    );
    const coreAnnulus = new THREE.Mesh(
      coreAnnulusGeo,
      [pm.burnishedBrass, pm.wornBrassEdge]
    );
    coreAnnulus.castShadow = true;
    coreAnnulus.receiveShadow = true;
    innerGroup.add(coreAnnulus);

    // 160-tooth Aged Brass ring gear between the two smooth open recessed steps (z in [-1.5, +1.5])
    const raisedThick = 3.0;
    const raisedGeo = this._createSpurGearGeometry({
      numTeeth: this.N_MIN_RING_TEETH,
      module: this.GEAR_MODULE,
      innerRadius: rGroove - 0.3,
      depth: raisedThick
    });
    const raisedBand = new THREE.Mesh(raisedGeo, pm.agedBrassGear);
    innerGroup.add(raisedBand);

    // 10 contrasting silver/steel domed rivets on both faces of the brass inner minutes ring
    const innerRivetGeo = new THREE.CylinderGeometry(1.25, 1.25, innerT + 0.55, 14);
    innerRivetGeo.rotateX(Math.PI / 2);
    const rInnerMid = (rInnerIn + rGroove) * 0.5;
    for (let i = 0; i < 12; i++) {
      if (i === 0 || i === 6) continue;
      const a = (i / 12) * Math.PI * 2;
      const rv = new THREE.Mesh(innerRivetGeo, pm.silverInlay);
      rv.position.set(rInnerMid * Math.sin(a), rInnerMid * Math.cos(a), 0);
      innerGroup.add(rv);
    }

    // Mounting collars joining the perpendicular seconds disk (YZ plane) to the inner brass minutes ring at ±Y
    const diskCollarGeo = new THREE.BoxGeometry(this.T_DISK + 3.2, 5.0, innerT);
    const southCollar = new THREE.Mesh(diskCollarGeo, pm.wornBrassEdge);
    southCollar.position.set(0, -rInnerIn, 0);
    innerGroup.add(southCollar);

    const northCollar = new THREE.Mesh(diskCollarGeo, pm.burnishedBrass);
    northCollar.position.set(0, rInnerIn - 0.4, 0);
    innerGroup.add(northCollar);

    // Brass-Bezeled Forked Ruby Minute Pointer at +Y:
    // Anchor bridge spans z in [-9.2, +9.2] strictly inside R <= 125.0 (well inside R = 132.0 step),
    // and front/back pointer blades step out to z = ±8.45 (z in [7.70, 9.20]) so they glide cleanly proud
    // of the z = ±7.65 raised 3D Gold minute ticks while pointing to R = 138.1 (clearing R >= 138.65 pins!).
    const forkBaseGeo = new THREE.BoxGeometry(10.2, 4.6, 18.2);
    const forkBase = new THREE.Mesh(forkBaseGeo, pm.burnishedBrass);
    forkBase.position.set(0, rInnerIn + 0.3, 0);
    innerGroup.add(forkBase);

    const bezelBladeShape = new THREE.Shape();
    bezelBladeShape.moveTo(-5.2, rInnerIn - 0.5);
    bezelBladeShape.lineTo(5.2, rInnerIn - 0.5);
    bezelBladeShape.lineTo(3.8, rGroove);
    bezelBladeShape.lineTo(0, 138.2);
    bezelBladeShape.lineTo(-3.8, rGroove);
    bezelBladeShape.closePath();

    const bezelBladeThick = 1.4;
    const bezelBladeGeo = new THREE.ExtrudeGeometry(bezelBladeShape, {
      depth: bezelBladeThick,
      bevelEnabled: true,
      bevelThickness: 0.22,
      bevelSize: 0.22,
      bevelSegments: 2
    });
    bezelBladeGeo.translate(0, 0, -bezelBladeThick / 2);

    const rubyBladeShape = new THREE.Shape();
    rubyBladeShape.moveTo(-3.6, rInnerIn + 0.6);
    rubyBladeShape.lineTo(3.6, rInnerIn + 0.6);
    rubyBladeShape.lineTo(2.5, rGroove - 0.2);
    rubyBladeShape.lineTo(0, 137.5);
    rubyBladeShape.lineTo(-2.5, rGroove - 0.2);
    rubyBladeShape.closePath();

    const rubyBladeGeo = new THREE.ExtrudeGeometry(rubyBladeShape, {
      depth: bezelBladeThick,
      bevelEnabled: true,
      bevelThickness: 0.28,
      bevelSize: 0.2,
      bevelSegments: 2
    });
    rubyBladeGeo.translate(0, 0, -bezelBladeThick / 2);

    [-1, 1].forEach((zSide) => {
      const bezelBlade = new THREE.Mesh(bezelBladeGeo, pm.burnishedBrass);
      bezelBlade.position.z = zSide * 8.42; // Spans ±7.50..±9.34 (proud of ±7.65 raised ticks!)
      bezelBlade.castShadow = true;
      innerGroup.add(bezelBlade);

      const rubyBlade = new THREE.Mesh(rubyBladeGeo, pm.rubyInlay);
      rubyBlade.position.z = zSide * 8.65; // Proud ruby inlay on outward face of each brass fork blade
      rubyBlade.castShadow = true;
      innerGroup.add(rubyBlade);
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

    // A) Classic Seconds Disk Assembly (hidden when Steampunk mode is active)
    this.classicDiskGroup = new THREE.Group();
    this.innerDiskPivot.add(this.classicDiskGroup);

    const diskBodyGeo = new THREE.CylinderGeometry(this.R_DISK, this.R_DISK, this.T_DISK, 96);
    diskBodyGeo.rotateZ(Math.PI / 2);
    const diskBody = new THREE.Mesh(diskBodyGeo, this.materials.metalBody);
    diskBody.castShadow = true;
    diskBody.receiveShadow = true;
    this.classicDiskGroup.add(diskBody);

    const minuteIndicator = this._createMinuteIndicatorMesh();
    this.classicMinuteIndicator = minuteIndicator;
    this.classicDiskGroup.add(minuteIndicator);

    const diskGap = this.R_MIN_IN - this.R_DISK;
    const oppDiskPinGeo = new THREE.CylinderGeometry(3.2, 3.2, diskGap + 2, 20);
    const oppDiskPin = new THREE.Mesh(oppDiskPinGeo, this.materials.metalDarkTrim);
    oppDiskPin.position.set(0, -(this.R_DISK + diskGap / 2), 0);
    this.classicDiskPin = oppDiskPin;
    this.classicDiskGroup.add(oppDiskPin);

    const secondsTex = this._createSecondsDiskTexture();

    const faceA = this._createSecondsFaceGroup(secondsTex);
    faceA.group.position.set(this.T_DISK / 2 + 0.15, 0, 0);
    faceA.group.rotation.y = Math.PI / 2;
    this.classicDiskGroup.add(faceA.group);
    this.secondHandPivotA = faceA.handPivot;

    const faceB = this._createSecondsFaceGroup(secondsTex);
    faceB.group.position.set(-this.T_DISK / 2 - 0.15, 0, 0);
    faceB.group.rotation.y = -Math.PI / 2;
    this.classicDiskGroup.add(faceB.group);
    this.secondHandPivotB = faceB.handPivot;

    // B) Steampunk Seconds Disk Assembly (Burnished Copper dial plates in a Stainless-Steel bezel + Breguet hands)
    this._buildSteampunkSecondsDisk();
  }

  /**
   * Builds the Steampunk inner seconds disk: Stainless-steel body & worn-steel chamfered outer bezel,
   * burnished copper dial faces on ±X, inlaid brass chapter ring, raised 3D silver tick studs,
   * 3D silver numeral anchors, and counterbalanced Breguet second hands with ruby tips.
   */
  _buildSteampunkSecondsDisk() {
    const pm = this.punkMaterials;
    const diskGroup = new THREE.Group();
    this.punkDiskGroup = diskGroup;
    this.innerDiskPivot.add(diskGroup);

    const coreGeo = new THREE.CylinderGeometry(this.R_DISK, this.R_DISK, this.T_DISK, 96);
    coreGeo.rotateZ(Math.PI / 2);
    const coreMesh = new THREE.Mesh(coreGeo, pm.burnishedSteel);
    coreMesh.castShadow = true;
    coreMesh.receiveShadow = true;
    diskGroup.add(coreMesh);

    // Worn-steel outer bezel rims framing the recessed burnished-copper dial plates on ±X
    const bezelOuterGeo = this._normalizeExtrudeUVs(
      this._createExtrudedAnnulus(this.R_DISK + 0.12, this.R_DISK - 3.6, 0.55, 128),
      110
    );
    bezelOuterGeo.rotateY(Math.PI / 2);
    [-1, 1].forEach((xSide) => {
      const bMesh = new THREE.Mesh(bezelOuterGeo, pm.wornSteelEdge);
      bMesh.position.x = xSide * (this.T_DISK / 2 + 0.12);
      diskGroup.add(bMesh);
    });

    const copperDialMat = this._createBurnishedDialFaceMaterial(0, this.R_DISK - 3.4, 'copper', false);
    this._punkSecFaceLabelGroups = [];

    const punkFaceA = this._createSteampunkSecondsFaceGroup(copperDialMat);
    punkFaceA.group.position.set(this.T_DISK / 2 + 0.12, 0, 0);
    punkFaceA.group.rotation.y = Math.PI / 2;
    diskGroup.add(punkFaceA.group);
    this.punkSecondHandPivotA = punkFaceA.handPivot;
    this._punkSecFaceLabelGroups.push(punkFaceA.labelsGroup);

    const punkFaceB = this._createSteampunkSecondsFaceGroup(copperDialMat);
    punkFaceB.group.position.set(-this.T_DISK / 2 - 0.12, 0, 0);
    punkFaceB.group.rotation.y = -Math.PI / 2;
    diskGroup.add(punkFaceB.group);
    this.punkSecondHandPivotB = punkFaceB.handPivot;
    this._punkSecFaceLabelGroups.push(punkFaceB.labelsGroup);
  }

  _createSteampunkSecondsFaceGroup(copperDialMat) {
    const pm = this.punkMaterials;
    const group = new THREE.Group();
    const dialR = this.R_DISK - 3.4; // 118.6

    const dialGeo = this._createPlanarCircleGeometry(dialR, 96);
    const dialMesh = new THREE.Mesh(dialGeo, copperDialMat);
    dialMesh.receiveShadow = true;
    group.add(dialMesh);

    // Subtle inlaid burnished-brass inner chapter ring framing the center arbor
    const innerRingGeo = this._createExtrudedAnnulus(75.0, 73.6, 0.32, 96);
    const innerRing = new THREE.Mesh(innerRingGeo, pm.burnishedBrass);
    innerRing.position.z = 0.08;
    group.add(innerRing);

    // Raised 3D Silver seconds tick studs (60 around outer chapter track; ruby inlay at 60)
    const secMajorGeo = new THREE.BoxGeometry(1.15, 6.4, 0.75);
    const secMinorGeo = new THREE.BoxGeometry(0.68, 3.3, 0.62);
    const secZeroGeo = new THREE.BoxGeometry(1.5, 7.2, 0.85);
    const rTickOut = dialR - 1.5;

    for (let s = 0; s < 60; s++) {
      const gamma = (s / 60) * Math.PI * 2;
      const isMajor = (s % 5 === 0);
      const isZero = (s === 0);
      const tGeo = isZero ? secZeroGeo : (isMajor ? secMajorGeo : secMinorGeo);
      const tLen = isZero ? 7.2 : (isMajor ? 6.4 : 3.3);
      const rMid = rTickOut - tLen * 0.5;
      const tMat = isZero ? pm.rubyInlay : pm.silverInlay;

      const tick = new THREE.Mesh(tGeo, tMat);
      tick.position.set(rMid * Math.sin(gamma), rMid * Math.cos(gamma), 0.14); // Proud to +0.52
      tick.rotation.z = -gamma;
      group.add(tick);
    }

    const labelsGroup = new THREE.Group();
    group.add(labelsGroup);

    // Breguet-style counterbalanced second hand sweeping at z = +1.70 (safely above +0.90 proud 3D Silver numerals)
    const handPivot = new THREE.Group();
    handPivot.position.z = 1.70;
    group.add(handPivot);

    // 1. Blued-steel open Breguet counterbalance ring at y = -15.5
    const breguetRingGeo = this._createExtrudedAnnulus(4.8, 2.7, 1.2, 36);
    const breguetRing = new THREE.Mesh(breguetRingGeo, pm.bluedSteel);
    breguetRing.position.set(0, -15.5, 0.6);
    breguetRing.castShadow = true;
    handPivot.add(breguetRing);

    // Counterweight tail stem & terminal finial (y = -26..-20.1 and -10.9..0)
    const tailTipShape = new THREE.Shape();
    tailTipShape.moveTo(-1.1, -20.0);
    tailTipShape.lineTo(1.1, -20.0);
    tailTipShape.lineTo(1.8, -23.8);
    tailTipShape.lineTo(0, -27.2);
    tailTipShape.lineTo(-1.8, -23.8);
    tailTipShape.closePath();
    const tailTipMesh = new THREE.Mesh(
      new THREE.ExtrudeGeometry(tailTipShape, { depth: 1.2, bevelEnabled: false }),
      pm.bluedSteel
    );
    tailTipMesh.castShadow = true;
    handPivot.add(tailTipMesh);

    // Main blued-steel needle stem from -11.0 through center up to y = 85
    const tipLen = this.R_DISK - 18; // 104
    const redBaseY = tipLen - 18;    // 86
    const stemShape = new THREE.Shape();
    stemShape.moveTo(-1.35, -11.0);
    stemShape.lineTo(1.35, -11.0);
    stemShape.lineTo(1.9, 0);
    stemShape.lineTo(1.05, redBaseY);
    stemShape.lineTo(-1.05, redBaseY);
    stemShape.lineTo(-1.9, 0);
    stemShape.closePath();
    const stemMesh = new THREE.Mesh(
      new THREE.ExtrudeGeometry(stemShape, { depth: 1.2, bevelEnabled: false }),
      pm.bluedSteel
    );
    stemMesh.castShadow = true;
    handPivot.add(stemMesh);

    // Brass-collared Ruby spearhead pointer tip (y = 86..109)
    const collarBar = new THREE.Mesh(new THREE.BoxGeometry(3.1, 2.2, 1.35), pm.burnishedBrass);
    collarBar.position.set(0, redBaseY + 0.4, 0.65);
    handPivot.add(collarBar);

    const spearShape = new THREE.Shape();
    spearShape.moveTo(-1.0, redBaseY + 1.2);
    spearShape.lineTo(1.0, redBaseY + 1.2);
    spearShape.lineTo(2.1, redBaseY + 6.5);
    spearShape.lineTo(0.85, tipLen);
    spearShape.lineTo(0, tipLen + 5.2);
    spearShape.lineTo(-0.85, tipLen);
    spearShape.lineTo(-2.1, redBaseY + 6.5);
    spearShape.closePath();
    const spearMesh = new THREE.Mesh(
      new THREE.ExtrudeGeometry(spearShape, { depth: 1.3, bevelEnabled: false }),
      pm.rubyInlay
    );
    spearMesh.castShadow = true;
    handPivot.add(spearMesh);

    // Stepped Burnished Brass center collet + Blued-Steel arbor cap
    const colletGeo = new THREE.CylinderGeometry(5.6, 6.6, 2.4, 28);
    colletGeo.rotateX(Math.PI / 2);
    const colletMesh = new THREE.Mesh(colletGeo, pm.burnishedBrass);
    colletMesh.position.z = 1.9;
    group.add(colletMesh);

    const arborCapGeo = new THREE.CylinderGeometry(2.6, 3.1, 1.4, 20);
    arborCapGeo.rotateX(Math.PI / 2);
    const arborCap = new THREE.Mesh(arborCapGeo, pm.bluedSteel);
    arborCap.position.z = 3.2;
    group.add(arborCap);

    return { group, handPivot, labelsGroup };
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
    return this._normalizeExtrudeUVs(geo, 120);
  }

  /**
   * Builds an aged distressed-steel drive spur gear with an aged-brass center hub/web and dark-iron spoke ribs,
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
    const pm = this.punkMaterials;
    const gearMat = pm ? pm.agedSteelGear : this.materials.gearSteel;
    const brassMat = pm ? pm.agedBrassGear : this.materials.brassAccent;
    const ribMat = pm ? pm.darkCastIron : this.materials.motorHousing;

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
    const gearMesh = new THREE.Mesh(gearGeo, gearMat);
    gearMesh.castShadow = castShadow;
    targetGroup.add(gearMesh);

    const safeHubR = Math.min(hubRadius, rootR - 0.8);
    if (safeHubR > boreRadius + 0.4) {
      const hubGeo = this._normalizeExtrudeUVs(
        this._createExtrudedAnnulus(safeHubR, boreRadius + 0.05, thickness + 0.36, 48),
        90
      );
      if (axis === 'y') hubGeo.rotateX(-Math.PI / 2);
      const hubMesh = new THREE.Mesh(hubGeo, brassMat);
      targetGroup.add(hubMesh);
    }

    if (webInset > 0 && rootR - webInset > safeHubR + 0.6) {
      const webR = rootR - webInset;
      const webInR = Math.max(boreRadius + 0.05, safeHubR - 0.05);
      const webGeo = this._normalizeExtrudeUVs(
        this._createExtrudedAnnulus(webR, webInR, thickness + 0.14, 48),
        90
      );
      if (axis === 'y') webGeo.rotateX(-Math.PI / 2);
      const webMesh = new THREE.Mesh(webGeo, brassMat);
      targetGroup.add(webMesh);
    }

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
        const arm = new THREE.Mesh(armGeo, ribMat);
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
    tireMat = this.materials.rollerTire,
    coreMat = this.materials.brassAccent,
    spokeMat = this.materials.motorHousing,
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

    const tire = new THREE.Mesh(tireGeo, tireMat);
    applyOffset(tire);
    tire.castShadow = castShadow;
    targetGroup.add(tire);

    const core = new THREE.Mesh(coreGeo, coreMat);
    applyOffset(core);
    targetGroup.add(core);

    for (let k = 0; k < spokeCount; k++) {
      const bar = new THREE.Mesh(spokeGeo, spokeMat);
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

  /**
   * Returns a cached, XY-centered THREE.TextGeometry whose back sits at z = -bevel and front face sits
   * at z = depth + bevel, ready to be embedded partway into a metal ring or dial surface.
   */
  _getCached3DNumeralGeometry(font, label, size, depth, bevel) {
    const key = `${label}|${size.toFixed(2)}|${depth.toFixed(2)}|${bevel.toFixed(2)}`;
    if (this._textGeoCache.has(key)) {
      return this._textGeoCache.get(key);
    }
    const geo = new THREE.TextGeometry(label, {
      font,
      size,
      height: depth,
      curveSegments: 5,
      bevelEnabled: true,
      bevelThickness: bevel,
      bevelSize: bevel * 0.72,
      bevelSegments: 2
    });
    geo.computeBoundingBox();
    const bb = geo.boundingBox;
    const cx = 0.5 * (bb.min.x + bb.max.x);
    const cy = 0.5 * (bb.min.y + bb.max.y);
    geo.translate(-cx, -cy, 0);
    this._textGeoCache.set(key, geo);
    return geo;
  }

  /**
   * Populates proud 3D solid embedded Victorian serif numerals across all Steampunk rings and disk faces:
   * - Outer Copper 24-hour ring: Silver 3D numerals for AM (12, 1..11), Gold 3D numerals for PM (12, 1..11)
   * - Outer Stainless-Steel 60-minute ring (front & back): Gold 3D numerals (0, 5..55)
   * - Inner Copper seconds disk faces (Face A & Face B): Silver 3D numerals (60, 5..55)
   */
  _populateSteampunk3DNumerals(font) {
    if (!font || !this.punkMaterials) return;
    const pm = this.punkMaterials;

    const clearGroup = (grp) => {
      if (!grp) return;
      while (grp.children.length > 0) {
        grp.remove(grp.children[0]);
      }
    };

    // 1. Stationary Outer Burnished-Copper 24-Hour Ring (top surface at y = +8.12)
    if (this._punkHourLabelAnchors) {
      clearGroup(this._punkHourLabelAnchors);
      const dialTopY = this.H_HOUR / 2 + 0.12;
      const rText = (this.R_GEARS_HOUR_IN + this.R_GEARS_HOUR_OUT) * 0.5 + 3.8; // 215.8
      const embedY = dialTopY - 0.55; // Back embedded 0.79 inside copper, front projects +1.14 proud!

      for (let hour = 0; hour < 24; hour++) {
        const alpha = (hour / 24) * Math.PI * 2;
        const isPM = (hour >= 12);
        const isTwelve = (hour % 12 === 0);
        const label = isTwelve ? '12' : String(hour % 12);
        const fontSize = isTwelve ? 11.2 : 10.0;
        const geo = this._getCached3DNumeralGeometry(font, label, fontSize, 1.45, 0.24);
        const mat = isPM ? pm.goldInlay : pm.silverInlay;

        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(rText * Math.sin(alpha), embedY, -rText * Math.cos(alpha));
        mesh.rotation.order = 'YXZ';
        mesh.rotation.x = -Math.PI / 2;
        mesh.rotation.y = Math.PI - alpha;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this._punkHourLabelAnchors.add(mesh);
      }
    }

    // 2. Outer Burnished Stainless-Steel 60-Minute Ring (Gold 3D numerals on BOTH front & back faces)
    if (this._punkMinLabelAnchors) {
      const { front, back, rIn, rOut } = this._punkMinLabelAnchors;
      // Preserve the 60 tick meshes already in front/back; remove only previously added numeral sub-groups
      [
        { container: front, dirSign: 1 },
        { container: back, dirSign: -1 }
      ].forEach(({ container, dirSign }) => {
        if (!container) return;
        const old = container.getObjectByName('punkMinNumerals');
        if (old) container.remove(old);

        const numSubGroup = new THREE.Group();
        numSubGroup.name = 'punkMinNumerals';
        container.add(numSubGroup);

        const rText = (rIn + rOut) * 0.5 + 3.2; // 155.6
        const faceZ = this.T_MIN / 2 + 0.12;     // 7.12
        const embedZ = faceZ - 0.55;             // Back embedded 0.77 inside steel, front projects +1.02 proud!

        for (let m = 0; m < 60; m += 5) {
          const angle = dirSign * ((m / 60) * Math.PI * 2);
          const label = String(m);
          const geo = this._getCached3DNumeralGeometry(font, label, 9.6, 1.35, 0.22);
          const mesh = new THREE.Mesh(geo, pm.goldInlay);
          mesh.position.set(rText * Math.sin(angle), rText * cosAngle(angle), embedZ);
          mesh.rotation.z = -angle;
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          numSubGroup.add(mesh);
        }
      });
    }

    // 3. Inner Burnished-Copper Seconds Disk Faces (Silver 3D numerals on BOTH Face A & Face B)
    if (this._punkSecFaceLabelGroups && this._punkSecFaceLabelGroups.length > 0) {
      const rText = 93.2;
      const embedZ = -0.45; // Projects to +0.88 proud (sweeping Breguet hand clears at +1.70!)

      this._punkSecFaceLabelGroups.forEach((labelsGrp) => {
        clearGroup(labelsGrp);
        for (let s = 0; s < 60; s += 5) {
          const gamma = (s / 60) * Math.PI * 2;
          const label = (s === 0) ? '60' : String(s);
          const geo = this._getCached3DNumeralGeometry(font, label, 8.2, 1.15, 0.18);
          const mesh = new THREE.Mesh(geo, pm.silverInlay);
          mesh.position.set(rText * Math.sin(gamma), rText * Math.cos(gamma), embedZ);
          mesh.rotation.z = -gamma;
          mesh.castShadow = true;
          labelsGrp.add(mesh);
        }
      });
    }

    function cosAngle(a) {
      return Math.cos(a);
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
   * Toggle Steampunk mode (Victorian circular cabinet plinth, turned columns with brass fittings,
   * burnished copper/steel/brass rings with worn edge chamfers, proud 3D inlaid numerals, aged gears & motors).
   */
  setSteampunkEnabled(enabled) {
    const next = Boolean(enabled);
    if (this.steampunkEnabled === next) return;
    this.steampunkEnabled = next;
    this._applySteampunkVisibility();
  }

  _applySteampunkVisibility() {
    const isPunk = this.steampunkEnabled;
    if (this.classicStandGroup) this.classicStandGroup.visible = !isPunk;
    if (this.punkStandGroup) this.punkStandGroup.visible = isPunk;

    if (this.classicHourGroup) this.classicHourGroup.visible = !isPunk;
    if (this.classicHourIndicator) this.classicHourIndicator.visible = !isPunk;
    if (this.classicOppositeCoupler) this.classicOppositeCoupler.visible = !isPunk;
    if (this.classicMinuteRingGroup) this.classicMinuteRingGroup.visible = !isPunk;
    if (this.classicDiskGroup) this.classicDiskGroup.visible = !isPunk;

    if (this.gearsStatHourGroup) this.gearsStatHourGroup.visible = isPunk;
    if (this.gearsCarrierGroup) this.gearsCarrierGroup.visible = isPunk;
    if (this.gearsOuterMinuteGroup) this.gearsOuterMinuteGroup.visible = isPunk;
    if (this.gearsInnerMinuteGroup) this.gearsInnerMinuteGroup.visible = isPunk;
    if (this.punkDiskGroup) this.punkDiskGroup.visible = isPunk;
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

    // 1b. In Steampunk mode, drive the 12-tooth horizontal motor gear in exact tooth-meshing phase with the
    //     223-tooth inner hours ring gear, and spin the 5 smooth underside support wheels without slip!
    if (this.steampunkEnabled) {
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

    // 2. Inner disk (+ Steampunk inner grooved brass minutes ring) rotates around vertical ring's local Z normal once per hour
    //    Red minute indicator sits at local +Y; rotation.z = -beta aligns it with
    //    (sin(beta), cos(beta), 0) matching 0 at top and 5..55 clockwise on the front face.
    const minuteBeta = (continuousMin / 60) * Math.PI * 2;
    const innerMinAngle = -minuteBeta;
    this.innerDiskPivot.rotation.z = innerMinAngle;

    // 2b. In Steampunk mode, mesh the 3-gear minutes train (160-tooth brass inner ring gear -> 21-tooth thin
    //     intermediate gear -> 9-tooth motor pinion gear) with exact tooth-to-valley phase alignment,
    //     and roll the 3 smooth support double-rollers without slip!
    if (this.steampunkEnabled) {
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

    // 3. Ticking second hands (1 Hz) on both faces of the inner disk (Classic & Steampunk).
    //    Each face group faces its own +Z, so rotation.z = -gamma rotates BOTH hands
    //    clockwise when viewed straight-on from their respective faces (opposite in 3D space).
    const discreteSec = Math.floor(rawSec) % 60;
    const secGamma = (discreteSec / 60) * Math.PI * 2;
    if (this.secondHandPivotA) this.secondHandPivotA.rotation.z = -secGamma;
    if (this.secondHandPivotB) this.secondHandPivotB.rotation.z = -secGamma;
    if (this.punkSecondHandPivotA) this.punkSecondHandPivotA.rotation.z = -secGamma;
    if (this.punkSecondHandPivotB) this.punkSecondHandPivotB.rotation.z = -secGamma;

    return continuousMin;
  }
}
