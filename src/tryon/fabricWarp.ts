/** A sleeve may turn edge-on to the camera. Its projected 2D triangle can reverse while its actual 3D
 * surface is still valid. Only use this test when measured arm depth is available; flat JSON keeps the
 * stricter 2D guard. Depth testing, not array draw order, then resolves overlapping fabric panels. */
export function keepFabricArea3D(base: Float32Array, proposed: Float32Array, triangles: ArrayLike<number>, aspect: number) {
  const area = (a: number, b: number, c: number, strength: number) => {
    const p = (i: number) => base[i] + (proposed[i] - base[i]) * strength;
    const x1 = p(b) - p(a), y1 = (p(b + 1) - p(a + 1)) * aspect, z1 = p(b + 2) - p(a + 2);
    const x2 = p(c) - p(a), y2 = (p(c + 1) - p(a + 1)) * aspect, z2 = p(c + 2) - p(a + 2);
    return Math.hypot(y1 * z2 - z1 * y2, z1 * x2 - x1 * z2, x1 * y2 - y1 * x2);
  };
  const valid = (strength: number) => {
    for (let i = 0; i < triangles.length; i += 3) {
      const a = triangles[i] * 3, b = triangles[i + 1] * 3, c = triangles[i + 2] * 3;
      if (!(area(a, b, c, strength) / area(a, b, c, 0) >= 0.04)) return false;
    }
    return true;
  };
  if (valid(1)) return 1;
  let safe = 0, unsafe = 1;
  for (let i = 0; i < 9; i++) { const strength = (safe + unsafe) / 2; if (valid(strength)) safe = strength; else unsafe = strength; }
  for (let i = 0; i < proposed.length; i++) proposed[i] = base[i] + (proposed[i] - base[i]) * safe;
  return safe;
}
