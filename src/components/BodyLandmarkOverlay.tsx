import type { PersonLandmarks } from "../lib/overlayWarp";

/** SVG uses photo-normalized points; it scales with the same uncropped image as the mesh. */
export default function BodyLandmarkOverlay({ landmarks, width, height }: {
  landmarks: PersonLandmarks; width: number; height: number;
}) {
  const { shoulders, shoulderEdges, hips, elbows, wrists, waist } = landmarks;
  const pairs = [shoulders, shoulderEdges, hips, waist];
  const points = [
    ...pairs.flatMap(({ left, right }) => [left, right]),
    elbows.left, elbows.right, wrists.left, wrists.right, landmarks.chestCenter, landmarks.hipCenter,
  ].filter((point) => point !== null);
  const arms = [
    [shoulders.left, elbows.left, wrists.left],
    [shoulders.right, elbows.right, wrists.right],
  ];
  return (
    <svg viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Detected body landmarks: shoulders, hips, waist and visible arm joints"
      style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none", zIndex: 4 }}>
      {pairs.map(({ left, right }, index) => left && right && (
        <line key={index} x1={left.x * width} y1={left.y * height} x2={right.x * width} y2={right.y * height}
          stroke="#16a34a" strokeWidth={2} />
      ))}
      {arms.map((arm, side) => arm.slice(0, -1).map((point, index) => {
        const next = arm[index + 1];
        return point && next && <line key={`${side}-${index}`} x1={point.x * width} y1={point.y * height}
          x2={next.x * width} y2={next.y * height} stroke="#f97316" strokeWidth={2} />;
      }))}
      {points.map((point, index) => <circle key={index} cx={point.x * width} cy={point.y * height}
        r={4} fill="#15803d" stroke="white" strokeWidth={1.5} />)}
    </svg>
  );
}
