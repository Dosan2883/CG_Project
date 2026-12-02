'use strict';

function findNodeById(rootNode, targetId) {
  if (!rootNode) return null;
  if (rootNode.id === targetId) return rootNode;

  for (const child of rootNode.children ?? []) {
    const found = findNodeById(child, targetId);
    if (found) return found;
  }
  return null;
}

(function startBaseballProject() {
  const canvas = document.getElementById('glCanvas');
  const status = document.getElementById('status');
  if (!canvas) return;

  function setStatus(message) {
    if (status) status.textContent = message;
  }

  const gl = canvas.getContext('webgl');
  if (!gl) {
    setStatus('오류: 이 브라우저는 WebGL을 지원하지 않습니다.');
    return;
  }

  // 최대 보조 점광원 개수 (조명탑·지붕 조명 등). 셰이더 배열 크기와 같아야 합니다.
  const MAX_POINT_LIGHTS = 8;
  const SHADOW_MAP_SIZE = 1024;

  const vertexShaderSource = `
    attribute vec3 aPosition;
    attribute vec3 aNormal;
    attribute vec2 aTexCoord;

    uniform mat4 uModelMatrix;
    uniform mat4 uMvpMatrix;
    uniform mat3 uNormalMatrix;
    uniform mat4 uLightViewProjection;   // 그림자: 월드 좌표 → 광원 시점 클립 좌표

    varying highp vec3 vWorldPosition;
    varying mediump vec3 vNormal;
    varying mediump vec2 vTexCoord;
    varying highp vec4 vLightSpacePosition;

    void main() {
      vec4 worldPosition = uModelMatrix * vec4(aPosition, 1.0);
      vWorldPosition = worldPosition.xyz;
      vLightSpacePosition = uLightViewProjection * worldPosition;
      vNormal = uNormalMatrix * aNormal;
      vTexCoord = aTexCoord;
      gl_Position = uMvpMatrix * vec4(aPosition, 1.0);
    }
  `;

  const fragmentShaderSource = `
    #ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
    #else
    precision mediump float;
    #endif

    #define MAX_POINT_LIGHTS ${MAX_POINT_LIGHTS}

    uniform sampler2D uTexture;
    uniform vec3 uLightPosition;
    uniform vec3 uLightColor;
    uniform vec3 uAmbientLight;
    uniform bool uIsEmissive;

    // 정반사광 (Blinn-Phong): 노드마다 specular / shininess로 재질을 정함
    uniform vec3 uCameraPosition;
    uniform float uSpecularStrength;
    uniform float uShininess;

    // 안개 (대기 원근): 카메라에서 멀수록 안개 색과 섞임. uFogEnabled = 이 노드에 안개를 적용할지
    uniform bool uFogEnabled;
    uniform vec3 uFogColor;
    uniform float uFogDensity;

    // 투명도 (0~1): 반투명·빛 번짐 노드용. 불투명 노드는 1
    uniform float uOpacity;

    // 그림자 맵 (주 광원 하나에서만 그림자를 계산)
    uniform sampler2D uShadowMap;
    uniform bool uShadowEnabled;
    uniform float uShadowMapSize;

    // 보조 점광원 (그림자 없음, 거리에 따라 약해짐)
    uniform int uPointLightCount;
    uniform vec3 uPointLightPositions[MAX_POINT_LIGHTS];
    uniform vec3 uPointLightColors[MAX_POINT_LIGHTS];
    uniform float uPointLightRange;

    varying highp vec3 vWorldPosition;
    varying mediump vec3 vNormal;
    varying mediump vec2 vTexCoord;
    varying highp vec4 vLightSpacePosition;

    // 그림자 패스에서 RGBA 네 칸에 나눠 저장한 깊이를 다시 하나의 실수로
    float unpackDepth(vec4 color) {
      return dot(color, vec4(1.0, 1.0 / 255.0, 1.0 / 65025.0, 1.0 / 16581375.0));
    }

    // 1.0 = 빛을 받음, 0.0 = 그림자. 주변 3x3 칸을 평균해 그림자 경계를 부드럽게 (PCF)
    float shadowFactor(vec3 normal, vec3 lightDir) {
      if (!uShadowEnabled) return 1.0;
      vec3 p = vLightSpacePosition.xyz / vLightSpacePosition.w * 0.5 + 0.5;
      if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;

      // 같은 면이 자기 자신을 가리는 줄무늬(shadow acne)를 막는 여유값. 빛이 비스듬할수록 크게
      float texel = 1.0 / uShadowMapSize;
      float bias = max(2.25 * texel * (1.0 - dot(normal, lightDir)), 0.75 * texel);
      float lit = 0.0;
      for (int x = -1; x <= 1; x++) {
        for (int y = -1; y <= 1; y++) {
          float closest = unpackDepth(texture2D(uShadowMap, p.xy + vec2(float(x), float(y)) * texel));
          lit += (p.z - bias > closest) ? 0.0 : 1.0;
        }
      }
      return lit / 9.0;
    }

    // 지수 제곱 안개: f = 1 − e^−(거리 × 밀도)²  → 가까운 곳은 거의 맑고, 먼 곳에서 빠르게 짙어짐
    vec3 applyFog(vec3 color) {
      if (!uFogEnabled || uFogDensity <= 0.0) return color;
      float dist = length(vWorldPosition - uCameraPosition);
      float k = dist * uFogDensity;
      float fogAmount = 1.0 - exp(-k * k);
      return mix(color, uFogColor, fogAmount);
    }

    // Blinn-Phong 정반사: 빛 방향과 시선 방향의 중간(half vector)이 법선과 가까울수록 밝은 하이라이트
    //   uSpecularStrength = 반사 세기 (0이면 정반사 없음), uShininess = 광택 (클수록 하이라이트가 작고 날카로움)
    float blinnPhong(vec3 normal, vec3 lightDir, vec3 viewDir, float nDotL) {
      if (uSpecularStrength <= 0.0 || nDotL <= 0.0) return 0.0;
      vec3 halfDir = normalize(lightDir + viewDir);
      return uSpecularStrength * pow(max(dot(normal, halfDir), 0.0), uShininess);
    }

    void main() {
      vec4 texColor = texture2D(uTexture, vTexCoord);
      if (uIsEmissive) {
        gl_FragColor = vec4(applyFog(texColor.rgb), texColor.a * uOpacity);
        return;
      }

      vec3 normal = normalize(vNormal);
      vec3 viewDir = normalize(uCameraPosition - vWorldPosition);   // 표면 → 카메라

      // 주 광원: ambient + diffuse + specular (그림자는 diffuse·specular에만 적용)
      vec3 lightDir = normalize(uLightPosition - vWorldPosition);
      float diffuse = max(dot(normal, lightDir), 0.0);
      float shadow = diffuse > 0.0 ? shadowFactor(normal, lightDir) : 1.0;
      vec3 lighting = uAmbientLight + uLightColor * diffuse * shadow;
      vec3 specular = uLightColor * blinnPhong(normal, lightDir, viewDir, diffuse) * shadow;

      // 보조 점광원: diffuse + specular, 거리 감쇠
      for (int i = 0; i < MAX_POINT_LIGHTS; i++) {
        if (i >= uPointLightCount) break;
        vec3 toLight = uPointLightPositions[i] - vWorldPosition;
        float dist = length(toLight);
        vec3 pointDir = toLight / dist;
        float nDotL = max(dot(normal, pointDir), 0.0);
        float ratio = dist / uPointLightRange;
        float attenuation = 1.0 / (1.0 + ratio * ratio);
        lighting += uPointLightColors[i] * nDotL * attenuation;
        specular += uPointLightColors[i] * blinnPhong(normal, pointDir, viewDir, nDotL) * attenuation;
      }

      // 정반사광은 물체 색과 곱하지 않고 더함 → 빛 색 그대로의 하이라이트
      gl_FragColor = vec4(applyFog(texColor.rgb * lighting + specular), texColor.a * uOpacity);
    }
  `;

  // 그림자 패스: 광원 시점에서 본 깊이만 텍스처에 기록
  const shadowVertexShaderSource = `
    attribute vec3 aPosition;
    uniform mat4 uLightMvpMatrix;
    void main() {
      gl_Position = uLightMvpMatrix * vec4(aPosition, 1.0);
    }
  `;

  const shadowFragmentShaderSource = `
    #ifdef GL_FRAGMENT_PRECISION_HIGH
    precision highp float;
    #else
    precision mediump float;
    #endif

    // 깊이(0~1)를 8비트 RGBA 네 칸에 나눠 저장 (WebGL1 깊이 텍스처 확장 없이 사용)
    vec4 packDepth(float depth) {
      vec4 enc = fract(vec4(1.0, 255.0, 65025.0, 16581375.0) * depth);
      enc -= enc.yzww * vec4(1.0 / 255.0, 1.0 / 255.0, 1.0 / 255.0, 0.0);
      return enc;
    }

    void main() {
      gl_FragColor = packDepth(gl_FragCoord.z);
    }
  `;

  const defaultLighting = {
    skyColor: [0.45, 0.72, 0.95, 1],
    ambientLight: [0.55, 0.55, 0.55],
    mainLightPos: [0, 40, -20],
    mainLightColor: [1, 0.98, 0.9],
  };
  const defaultCamera = {
    eye: [0, 3, 16.5],
    target: [0, 1.2, 0],
    up: [0, 1, 0],
    fov: Math.PI / 4,
  };
  const origin = [0, 0, 0];
  const DEFAULT_COLOR = [200, 200, 200];
  const EMPTY = [];
  const colorTextures = new Map();
  const imageTextures = new Map();
  const sourceTextures = new WeakMap();
  const nodeTextures = new WeakMap();
  const customMeshes = new WeakMap();
  const renderData = new WeakMap();
  const boundTextures = [];
  let activeTextureUnit = -1;
  let currentMesh = null, currentDepthMesh = null, nextMeshId = 0;

  function useTextureUnit(unit) {
    if (activeTextureUnit === unit) return;
    gl.activeTexture(gl.TEXTURE0 + unit);
    activeTextureUnit = unit;
  }
  function bindTexture(texture, unit = 0) {
    useTextureUnit(unit);
    if (boundTextures[unit] === texture) return;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    boundTextures[unit] = texture;
  }

  function createShader(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);

    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const message = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new Error(`Shader 컴파일 오류:\n${message}`);
    }

    return shader;
  }

  function createProgram(vertexSource, fragmentSource) {
    const vertex = createShader(gl.VERTEX_SHADER, vertexSource);
    const fragment = createShader(gl.FRAGMENT_SHADER, fragmentSource);
    const program = gl.createProgram();
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const message = gl.getProgramInfoLog(program);
      gl.deleteProgram(program);
      throw new Error(`Program 연결 오류:\n${message}`);
    }

    return program;
  }

  function createAttributeBuffer(data, location, elementSize) {
    if (location < 0) return null;

    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data instanceof Float32Array ? data : new Float32Array(data), gl.STATIC_DRAW);
    return { buffer, location, elementSize };
  }

  function createMeshBuffers(geometry, locations) {
    // 새 메쉬 업로드도 버퍼 바인딩을 바꾸므로 드로 상태 캐시를 무효화한다.
    currentMesh = currentDepthMesh = null;
    let indices = geometry.indices;
    let indexType = gl.UNSIGNED_SHORT;
    if (indices instanceof Uint8Array) {
      indexType = gl.UNSIGNED_BYTE;
    } else if (indices instanceof Uint32Array || indices.some((index) => index > 65535)) {
      if (!gl.getExtension('OES_element_index_uint')) {
        throw new Error('이 WebGL 환경은 32비트 메쉬 인덱스를 지원하지 않습니다.');
      }
      indices = indices instanceof Uint32Array ? indices : new Uint32Array(indices);
      indexType = gl.UNSIGNED_INT;
    } else if (!(indices instanceof Uint16Array)) {
      indices = new Uint16Array(indices);
    }

    const indexBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);

    const positionAttribute = createAttributeBuffer(geometry.positions, locations.position, 3);
    const attributes = [
      positionAttribute,
      createAttributeBuffer(geometry.normals, locations.normal, 3),
      createAttributeBuffer(geometry.texCoords, locations.texCoord, 2),
    ].filter(Boolean);
    return {
      sortId: nextMeshId++,
      attributes,
      positionBuffer: positionAttribute && positionAttribute.buffer, // 그림자 패스용
      indexBuffer,
      indexType,
      indexCount: indices.length,
    };
  }

  // 그림자 맵: 광원 시점 깊이를 담을 RGBA 텍스처 + 깊이 테스트용 렌더버퍼
  function createShadowFramebuffer(size) {
    const texture = gl.createTexture();
    bindTexture(texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    const depthBuffer = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, depthBuffer);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, size, size);

    const framebuffer = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depthBuffer);
    const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    bindTexture(null);
    return complete ? { framebuffer, texture, size } : null;
  }

  // 직교 투영 (그림자 맵용: 햇빛처럼 평행한 빛)
  function orthographic(left, right, bottom, top, near, far) {
    return new Float32Array([
      2 / (right - left), 0, 0, 0,
      0, 2 / (top - bottom), 0, 0,
      0, 0, -2 / (far - near), 0,
      -(right + left) / (right - left), -(top + bottom) / (top - bottom), -(far + near) / (far - near), 1,
    ]);
  }

  // 광원 시점 행렬: shadow.center를 중심으로 halfSize 범위를 덮는 직교 카메라를 광원 쪽에 둡니다.
  function computeLightViewProjection(light) {
    const shadow = light.shadow;
    const center = shadow.center ?? origin;
    const half = shadow.halfSize ?? 50;
    const toLight = normalize([
      light.mainLightPos[0] - center[0],
      light.mainLightPos[1] - center[1],
      light.mainLightPos[2] - center[2],
    ]);
    const distance = half * 2;
    const eye = [
      center[0] + toLight[0] * distance,
      center[1] + toLight[1] * distance,
      center[2] + toLight[2] * distance,
    ];
    const up = Math.abs(toLight[1]) > 0.99 ? [0, 0, -1] : [0, 1, 0];
    const view = lookAt(eye, center, up);
    const projection = orthographic(-half, half, -half, half, 1, distance + half * 2);
    return multiply(projection, view);
  }

  function colorKey(color) {
    return (color[0] << 16) | (color[1] << 8) | color[2];
  }

  function createTexture(defaultColor) {
    const texture = gl.createTexture();
    bindTexture(texture);
    gl.texImage2D(
      gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE,
      new Uint8Array([defaultColor[0], defaultColor[1], defaultColor[2], 255])
    );
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    return texture;
  }

  function uploadTexture(texture, source) {
    bindTexture(texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  }

  function getOrCreateTexture(defaultColor = DEFAULT_COLOR, imagePath, version = 0) {
    // Canvas는 객체 자체로 조회한다. 인코딩·디코딩과 대용량 문자열 키 생성을 생략한다.
    if (imagePath && typeof imagePath === 'object') {
      let entry = sourceTextures.get(imagePath);
      if (!entry) {
        entry = { texture: createTexture(defaultColor), version };
        uploadTexture(entry.texture, imagePath);
        sourceTextures.set(imagePath, entry);
      } else if (entry.version !== version) {
        uploadTexture(entry.texture, imagePath);
        entry.version = version;
      }
      return entry.texture;
    }
    const rgb = colorKey(defaultColor);
    if (imagePath) {
      // 경로/기존 data URL은 원문을 1차 키로 사용하고 로딩 중 기본색만 2차 키로 구분한다.
      let variants = imageTextures.get(imagePath);
      if (!variants) { variants = new Map(); imageTextures.set(imagePath, variants); }
      if (variants.has(rgb)) return variants.get(rgb);
      const texture = createTexture(defaultColor);
      variants.set(rgb, texture);
      const image = new Image();
      image.onload = () => uploadTexture(texture, image);
      image.onerror = () => {
        if (status) status.textContent += ` | 텍스처 로딩 실패: ${imagePath}`;
      };
      image.src = imagePath;
      return texture;
    }
    if (!colorTextures.has(rgb)) colorTextures.set(rgb, createTexture(defaultColor));
    return colorTextures.get(rgb);
  }

  function nodeTexture(node) {
    const color = node.color ?? DEFAULT_COLOR, rgb = colorKey(color), source = node.texture;
    const version = node.textureVersion ?? (source && typeof source === 'object' ? source.textureVersion ?? 0 : 0);
    let entry = nodeTextures.get(node);
    if (!entry) { entry = {}; nodeTextures.set(node, entry); }
    if (entry.source !== source || entry.rgb !== rgb || entry.version !== version || !entry.texture) {
      entry.texture = getOrCreateTexture(color, source, version);
      entry.source = source; entry.rgb = rgb; entry.version = version;
    }
    return entry.texture;
  }

  const rootMatrix = identity();
  const IDENTITY_MAT3 = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  const localScratch = new Float32Array(16);

  function computeJointWorldMatrix(parentMatrix, node, out) {
    const [x, y, z] = node.position ?? origin;
    const [rx, ry, rz] = node.rotation ?? origin;
    if (x === 0 && y === 0 && z === 0 && !rx && !ry && !rz && node.scale == null) return parentMatrix;
    const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry);
    const cz = Math.cos(rz), sz = Math.sin(rz), scale = node.scale ?? 1;
    const kx = typeof scale === 'number' ? scale : scale[0];
    const ky = typeof scale === 'number' ? scale : scale[1];
    const kz = typeof scale === 'number' ? scale : scale[2];
    // T * Ry * Rx * Rz * S를 스크래치 버퍼에 직접 작성한다.
    const m = localScratch;
    m[0] = (cy * cz + sy * sx * sz) * kx; m[1] = cx * sz * kx;
    m[2] = (-sy * cz + cy * sx * sz) * kx; m[3] = 0;
    m[4] = (-cy * sz + sy * sx * cz) * ky; m[5] = cx * cz * ky;
    m[6] = (sy * sz + cy * sx * cz) * ky; m[7] = 0;
    m[8] = sy * cx * kz; m[9] = -sx * kz; m[10] = cy * cx * kz; m[11] = 0;
    m[12] = x; m[13] = y; m[14] = z; m[15] = 1;
    if (parentMatrix === rootMatrix) { out.set(m); return out; }
    return multiplyInto(out, parentMatrix, m);
  }

  function computeMeshMatrix(m, node, out) {
    if (!node.meshOffset && node.meshScale == null) return m;
    const offset = node.meshOffset ?? origin, scale = node.meshScale ?? 1;
    const sx = typeof scale === 'number' ? scale : scale[0];
    const sy = typeof scale === 'number' ? scale : scale[1];
    const sz = typeof scale === 'number' ? scale : scale[2];
    for (let row = 0; row < 4; row++) {
      out[row] = m[row] * sx;
      out[4 + row] = m[4 + row] * sy;
      out[8 + row] = m[8 + row] * sz;
      out[12 + row] = m[12 + row] + m[row] * offset[0] + m[4 + row] * offset[1] + m[8 + row] * offset[2];
    }
    return out;
  }

  function computeNormalMatrix(m, out) {
    out[0] = m[5] * m[10] - m[6] * m[9];
    out[1] = m[6] * m[8] - m[4] * m[10];
    out[2] = m[4] * m[9] - m[5] * m[8];
    out[3] = m[9] * m[2] - m[10] * m[1];
    out[4] = m[10] * m[0] - m[8] * m[2];
    out[5] = m[8] * m[1] - m[9] * m[0];
    out[6] = m[1] * m[6] - m[2] * m[5];
    out[7] = m[2] * m[4] - m[0] * m[6];
    out[8] = m[0] * m[5] - m[1] * m[4];
    // 역전치 행렬과 같은 방향을 유지하며, 한 축을 0으로 줄인 평면도 처리합니다.
    const sign = m[0] * out[0] + m[1] * out[1] + m[2] * out[2] < 0 ? -1 : 1;
    let max = 0;
    for (let i = 0; i < 9; i++) max = Math.max(max, Math.abs(out[i]));
    const factor = sign / (max || 1);
    for (let i = 0; i < 9; i++) out[i] *= factor;
    return out;
  }

  function reportError(error) {
    console.error(error);
    setStatus(error.message);
  }

  try {
    const program = createProgram(vertexShaderSource, fragmentShaderSource);
    gl.useProgram(program);
    const locations = {
      position: gl.getAttribLocation(program, 'aPosition'),
      normal: gl.getAttribLocation(program, 'aNormal'),
      texCoord: gl.getAttribLocation(program, 'aTexCoord'),
      modelMatrix: gl.getUniformLocation(program, 'uModelMatrix'),
      mvpMatrix: gl.getUniformLocation(program, 'uMvpMatrix'),
      normalMatrix: gl.getUniformLocation(program, 'uNormalMatrix'),
      texture: gl.getUniformLocation(program, 'uTexture'),
      lightPosition: gl.getUniformLocation(program, 'uLightPosition'),
      lightColor: gl.getUniformLocation(program, 'uLightColor'),
      ambientLight: gl.getUniformLocation(program, 'uAmbientLight'),
      isEmissive: gl.getUniformLocation(program, 'uIsEmissive'),
      lightViewProjection: gl.getUniformLocation(program, 'uLightViewProjection'),
      shadowMap: gl.getUniformLocation(program, 'uShadowMap'),
      shadowEnabled: gl.getUniformLocation(program, 'uShadowEnabled'),
      shadowMapSize: gl.getUniformLocation(program, 'uShadowMapSize'),
      pointLightCount: gl.getUniformLocation(program, 'uPointLightCount'),
      pointLightPositions: gl.getUniformLocation(program, 'uPointLightPositions'),
      pointLightColors: gl.getUniformLocation(program, 'uPointLightColors'),
      pointLightRange: gl.getUniformLocation(program, 'uPointLightRange'),
      cameraPosition: gl.getUniformLocation(program, 'uCameraPosition'),
      specularStrength: gl.getUniformLocation(program, 'uSpecularStrength'),
      shininess: gl.getUniformLocation(program, 'uShininess'),
      fogEnabled: gl.getUniformLocation(program, 'uFogEnabled'),
      fogColor: gl.getUniformLocation(program, 'uFogColor'),
      fogDensity: gl.getUniformLocation(program, 'uFogDensity'),
      opacity: gl.getUniformLocation(program, 'uOpacity'),
    };

    const shadowProgram = createProgram(shadowVertexShaderSource, shadowFragmentShaderSource);
    const shadowLocations = {
      position: gl.getAttribLocation(shadowProgram, 'aPosition'),
      lightMvpMatrix: gl.getUniformLocation(shadowProgram, 'uLightMvpMatrix'),
    };
    const shadowTarget = createShadowFramebuffer(SHADOW_MAP_SIZE);
    if (!shadowTarget) console.warn('그림자 맵 프레임버퍼를 만들 수 없어 그림자를 끕니다.');

    const meshRegistry = new Map();
    for (const [name, geometry] of Object.entries(window.getPrimitives())) {
      meshRegistry.set(name, createMeshBuffers(geometry, locations));
    }

    function resolveMesh(primitive) {
      if (typeof primitive === 'string') return meshRegistry.get(primitive);
      if (!customMeshes.has(primitive)) {
        customMeshes.set(primitive, createMeshBuffers(primitive, locations));
      }
      return customMeshes.get(primitive);
    }

    const mvpScratch = new Float32Array(16);
    const depthMvpScratch = new Float32Array(16);
    const normalScratch = new Float32Array(9);
    const materialState = {};
    const meshOrder = (a, b) => a.mesh.sortId - b.mesh.sortId;
    const sceneMeshes = [], opaqueQueue = [], blendQueue = [], casterQueue = [];

    // 노드 재질: specular(정반사 세기, 기본 0 = 없음), shininess(광택, 기본 32)
    function bindAndDrawMesh(mesh, modelMatrix, viewProjectionMatrix, texture, isEmissive, specular = 0, shininess = 32, fog = true, opacity = 1) {
      if (currentMesh !== mesh) {
        for (const { buffer, location, elementSize } of mesh.attributes) {
          gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
          gl.enableVertexAttribArray(location);
          gl.vertexAttribPointer(location, elementSize, gl.FLOAT, false, 0, 0);
        }
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.indexBuffer);
        currentMesh = mesh;
      }

      gl.uniformMatrix4fv(locations.modelMatrix, false, modelMatrix);
      const worldSpaceMesh = modelMatrix === rootMatrix;
      gl.uniformMatrix4fv(locations.mvpMatrix, false,
        worldSpaceMesh ? viewProjectionMatrix : multiplyInto(mvpScratch, viewProjectionMatrix, modelMatrix));
      gl.uniformMatrix3fv(locations.normalMatrix, false,
        worldSpaceMesh ? IDENTITY_MAT3 : computeNormalMatrix(modelMatrix, normalScratch));
      bindTexture(texture);
      const emissive = Boolean(isEmissive);
      if (materialState.emissive !== emissive) {
        gl.uniform1i(locations.isEmissive, emissive ? 1 : 0); materialState.emissive = emissive;
      }
      if (materialState.specular !== specular) {
        gl.uniform1f(locations.specularStrength, specular); materialState.specular = specular;
      }
      if (materialState.shininess !== shininess) {
        gl.uniform1f(locations.shininess, shininess); materialState.shininess = shininess;
      }
      if (materialState.fog !== fog) {
        gl.uniform1i(locations.fogEnabled, fog ? 1 : 0); materialState.fog = fog;
      }
      if (materialState.opacity !== opacity) {
        gl.uniform1f(locations.opacity, opacity); materialState.opacity = opacity;
      }
      gl.drawElements(gl.TRIANGLES, mesh.indexCount, mesh.indexType, 0);
    }

    // 그림자 패스용: 위치 버퍼만 연결하고 광원 시점 MVP로 깊이만 그림
    function drawMeshDepth(mesh, modelMatrix, lightViewProjection) {
      if (!mesh.positionBuffer) return;
      if (currentDepthMesh !== mesh) {
        gl.bindBuffer(gl.ARRAY_BUFFER, mesh.positionBuffer);
        gl.enableVertexAttribArray(shadowLocations.position);
        gl.vertexAttribPointer(shadowLocations.position, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, mesh.indexBuffer);
        currentDepthMesh = mesh;
      }
      gl.uniformMatrix4fv(shadowLocations.lightMvpMatrix, false,
        modelMatrix === rootMatrix ? lightViewProjection : multiplyInto(depthMvpScratch, lightViewProjection, modelMatrix));
      gl.drawElements(gl.TRIANGLES, mesh.indexCount, mesh.indexType, 0);
    }

    // 프레임마다 모델 행렬을 한 번 구해 화면과 그림자 패스에서 공유합니다.
    function collectMeshes(node, parentMatrix) {
      if (!node || node.visible === false) return;
      let data = renderData.get(node);
      if (!data) {
        data = { current: node, joint: new Float32Array(16), model: new Float32Array(16), mesh: null, meshMatrix: null };
        renderData.set(node, data);
      }
      const jointWorldMatrix = computeJointWorldMatrix(parentMatrix, node, data.joint);

      if (node.primitive) {
        const mesh = resolveMesh(node.primitive);
        if (mesh) {
          data.mesh = mesh;
          data.meshMatrix = computeMeshMatrix(jointWorldMatrix, node, data.model);
          sceneMeshes.push(data);
        }
      }

      for (const child of node.children ?? EMPTY) {
        collectMeshes(child, jointWorldMatrix);
      }
    }

    // blend가 있는 노드(반투명·빛 번짐)는 바로 그리지 않고 모아 두었다가, 불투명 물체를 다 그린 뒤에 그림
    function drawNode(mesh, meshMatrix, current, viewProjectionMatrix) {
      const texture = nodeTexture(current);
      bindAndDrawMesh(mesh, meshMatrix, viewProjectionMatrix, texture, current.emissive,
        current.specular ?? 0, current.shininess ?? 32, current.fog !== false, // fog: false면 안개 제외 (태양 등)
        current.opacity ?? 1);
    }
    // 2단계: 반투명 노드. 깊이 테스트는 켜서 불투명 물체 뒤에 있으면 가려지고,
    //   깊이 기록은 꺼서 반투명끼리는 서로 가리지 않게 함.
    //   blend: 'add' = 더하기(빛 번짐, 겹칠수록 밝아짐) / 'alpha' = 일반 반투명
    function renderBlendQueue(blendQueue, viewProjectionMatrix) {
      if (blendQueue.length === 0) return;
      gl.enable(gl.BLEND);
      gl.depthMask(false);
      let lastBlend = null;
      for (const { mesh, meshMatrix, current } of blendQueue) {
        const blend = current.blend === 'add' ? 'add' : 'alpha';
        if (blend !== lastBlend) {
          gl.blendFunc(gl.SRC_ALPHA, blend === 'add' ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
          lastBlend = blend;
        }
        drawNode(mesh, meshMatrix, current, viewProjectionMatrix);
      }
      gl.depthMask(true);
      gl.disable(gl.BLEND);
    }

    // 1패스: 광원 시점 깊이를 그림자 맵에 기록 (발광체·castShadow:false 노드는 제외)
    function renderShadowMap(lightViewProjection, casters) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, shadowTarget.framebuffer);
      gl.viewport(0, 0, shadowTarget.size, shadowTarget.size);
      gl.clearColor(1, 1, 1, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

      gl.useProgram(shadowProgram);
      currentDepthMesh = null;
      // 메인 프로그램에서 켜 둔 법선·UV 속성은 그림자 패스에서 쓰지 않으므로 끔
      for (const location of [locations.normal, locations.texCoord]) {
        if (location >= 0 && location !== shadowLocations.position) gl.disableVertexAttribArray(location);
      }
      for (const { mesh, meshMatrix } of casters) {
        drawMeshDepth(mesh, meshMatrix, lightViewProjection);
      }

      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.useProgram(program);
      // 두 프로그램이 정점 속성 상태를 공유하므로 화면 패스 첫 메쉬는 다시 연결한다.
      currentMesh = null;
    }

    const shadowLightInputs = new Float64Array(7);
    shadowLightInputs.fill(NaN);
    const shadowCasters = [];
    let shadowCasterCount = 0;
    let shadowViewProjection = null;
    function updateShadowMap(light, sceneMeshes) {
      if (!shadowTarget || !light.shadow?.enabled) return null;

      const center = light.shadow.center ?? origin, half = light.shadow.halfSize ?? 50;
      let lightChanged = !shadowViewProjection || half !== shadowLightInputs[6];
      for (let i = 0; i < 3; i++) {
        if (light.mainLightPos[i] !== shadowLightInputs[i] || center[i] !== shadowLightInputs[i + 3]) lightChanged = true;
      }
      casterQueue.length = 0;
      for (const entry of sceneMeshes) {
        const { mesh, current } = entry;
        if (mesh.positionBuffer && !current.emissive && !current.blend && current.castShadow !== false) casterQueue.push(entry);
      }
      casterQueue.sort(meshOrder);
      let castersChanged = casterQueue.length !== shadowCasterCount;
      for (let i = 0; !castersChanged && i < casterQueue.length; i++) {
        const entry = casterQueue[i], previous = shadowCasters[i];
        if (entry.mesh !== previous.mesh) { castersChanged = true; break; }
        for (let j = 0; j < 16; j++) {
          if (entry.meshMatrix[j] !== previous.matrix[j]) { castersChanged = true; break; }
        }
      }
      if (lightChanged) shadowViewProjection = computeLightViewProjection(light);
      if (lightChanged || castersChanged) {
        bindTexture(null, 1); // 기록 중인 그림자 텍스처를 동시에 읽지 않도록 해제한다.
        useTextureUnit(0);
        renderShadowMap(shadowViewProjection, casterQueue);
        for (let i = 0; i < 3; i++) {
          shadowLightInputs[i] = light.mainLightPos[i]; shadowLightInputs[i + 3] = center[i];
        }
        shadowLightInputs[6] = half;
        // 렌더 데이터 행렬은 다음 프레임에 재사용되므로 그림자 비교용 값은 별도로 보관한다.
        shadowCasterCount = casterQueue.length;
        for (let i = 0; i < shadowCasterCount; i++) {
          const entry = casterQueue[i];
          const previous = shadowCasters[i] ?? (shadowCasters[i] = { mesh: null, matrix: new Float32Array(16) });
          previous.mesh = entry.mesh;
          previous.matrix.set(entry.meshMatrix);
        }
      }
      return shadowViewProjection;
    }

    const pointPositions = new Float32Array(MAX_POINT_LIGHTS * 3);
    const pointColors = new Float32Array(MAX_POINT_LIGHTS * 3);
    function applyLighting(light, lightViewProjection) {
      gl.uniform3fv(locations.lightPosition, light.mainLightPos);
      gl.uniform3fv(locations.lightColor, light.mainLightColor);
      gl.uniform3fv(locations.ambientLight, light.ambientLight);

      gl.uniform1i(locations.shadowEnabled, lightViewProjection ? 1 : 0);
      gl.uniformMatrix4fv(locations.lightViewProjection, false, lightViewProjection ?? rootMatrix);
      gl.uniform1f(locations.shadowMapSize, SHADOW_MAP_SIZE);

      const pointLights = light.pointLights ?? EMPTY, count = Math.min(pointLights.length, MAX_POINT_LIGHTS);
      for (let i = 0; i < count; i++) {
        pointPositions.set(pointLights[i].position, i * 3);
        pointColors.set(pointLights[i].color, i * 3);
      }
      gl.uniform1i(locations.pointLightCount, count);
      gl.uniform3fv(locations.pointLightPositions, pointPositions);
      gl.uniform3fv(locations.pointLightColors, pointColors);
      gl.uniform1f(locations.pointLightRange, light.pointLightRange ?? 50);

      // 안개: ACTIVE_LIGHTING.fog = { color: [r,g,b], density } (없으면 안개 없음)
      const fog = light.fog;
      gl.uniform3fv(locations.fogColor, fog ? fog.color : origin);
      gl.uniform1f(locations.fogDensity, fog ? fog.density : 0);
    }

    gl.enable(gl.DEPTH_TEST);
    gl.uniform1i(locations.shadowMap, 1);
    useTextureUnit(0);
    gl.uniform1i(locations.texture, 0);

    let lastTime;
    const viewProjection = new Float32Array(16);
    function drawScene(timeSec) {
      const dt = timeSec - (lastTime ?? timeSec);
      lastTime = timeSec;
      if (typeof window.updateBaseballScene === 'function') {
        window.updateBaseballScene(timeSec, dt);
      }
      window.STADIUM_PARTS?.updateFrame?.(timeSec, dt);

      const light = window.ACTIVE_LIGHTING ?? defaultLighting;
      sceneMeshes.length = opaqueQueue.length = blendQueue.length = 0;
      for (const modelRoot of window.SCENE_MODELS ?? EMPTY) {
        collectMeshes(modelRoot, rootMatrix);
      }

      // 1패스: 광원이나 그림자를 만드는 메시가 바뀌었을 때 깊이 맵 갱신
      const lightViewProjection = updateShadowMap(light, sceneMeshes);

      // 2패스: 화면에 그리기
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(...light.skyColor);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      bindTexture(lightViewProjection ? shadowTarget.texture : null, 1);
      useTextureUnit(0);
      applyLighting(light, lightViewProjection);

      const cam = window.ACTIVE_CAMERA ?? defaultCamera;
      // near/far는 ACTIVE_CAMERA에서 바꿀 수 있음 (없으면 기존 값 0.1 / 200)
      const projection = perspective(
        cam.fov ?? defaultCamera.fov, canvas.width / canvas.height, cam.near ?? 0.1, cam.far ?? 200
      );
      const view = lookAt(cam.eye, cam.target, cam.up ?? defaultCamera.up);
      multiplyInto(viewProjection, projection, view);
      gl.uniform3fv(locations.cameraPosition, cam.eye); // 정반사광 계산용 시선 방향
      for (const part of sceneMeshes) {
        if (part.current.blend) blendQueue.push(part);
        else opaqueQueue.push(part);
      }
      opaqueQueue.sort(meshOrder);
      for (const { mesh, meshMatrix, current } of opaqueQueue) {
        drawNode(mesh, meshMatrix, current, viewProjection);
      }
      renderBlendQueue(blendQueue, viewProjection);                         // 2단계: 반투명
    }

    function animate(nowMs) {
      try {
        drawScene(nowMs * 0.001);
        requestAnimationFrame(animate);
      } catch (error) {
        reportError(error);
      }
    }

    setStatus('야구 프로젝트 초기 엔진 준비 완료');
    requestAnimationFrame(animate);
  } catch (error) {
    reportError(error);
  }
})();
