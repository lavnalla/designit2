"use client";
/* eslint-disable @next/next/no-img-element -- Local cutout preview shares exact pixel coordinates with anchor JSON. */
import { useState } from "react";
import { readGarmentProfile, type GarmentProfile, type Point } from "../tryon/schema";
import { defaultNeckline, necklineY } from "../tryon/neck";

type AnchorName = "upper.left" | "upper.right" | "waist.left" | "waist.right" | "hem.left" | "hem.right" | "crotch" | "sleeves.left.cuff" | "sleeves.right.cuff" | "neckline.left" | "neckline.right" | "neckline.front";
const names: AnchorName[] = ["upper.left", "upper.right", "waist.left", "waist.right", "hem.left", "hem.right", "crotch", "sleeves.left.cuff", "sleeves.right.cuff", "neckline.left", "neckline.right", "neckline.front"];
const labels = ["Upper image-left", "Upper image-right", "Waist image-left", "Waist image-right", "Hem image-left", "Hem image-right", "Crotch (pants)", "Image-left sleeve cuff", "Image-right sleeve cuff", "Neckline image-left", "Neckline image-right", "Neckline front / lowest point"];
function getPoint(profile: GarmentProfile, key: AnchorName): Point | null {
  if (key === "crotch") return profile.crotch;
  const keys = key.split(".");
  if (keys[0] === "neckline") return profile.neckline?.[keys[1] as "left" | "right" | "front"] ?? null;
  if (keys[0] === "sleeves") return profile.sleeves[keys[1] as "left" | "right"]?.cuff ?? null;
  return profile[keys[0] as "upper" | "waist" | "hem"][keys[1] as "left" | "right"];
}
export default function GarmentAnchorEditor({ profile, preview, onChange }: { profile: GarmentProfile; preview: string; onChange(profile: GarmentProfile): void }) {
  const [selected, setSelected] = useState<AnchorName>("upper.left");
  const [error, setError] = useState<string | null>(null);
  const availableNames = profile.kind === "custom" ? names.slice(0, 2) : names;
  const current = getPoint(profile, selected) ?? { x: 0.5, y: 0.45 };
  const update = (point: Point) => {
    const next = structuredClone(profile), keys = selected.split(".");
    if (selected === "crotch") next.crotch = point;
    else if (keys[0] === "neckline") {
      next.neckline ??= defaultNeckline(next.upper, next.image);
      delete next.neckline.curve;
      next.neckline[keys[1] as "left" | "right" | "front"] = point;
    }
    else if (keys[0] === "sleeves") {
      const side = keys[1] as "left" | "right";
      next.sleeves[side] = { shoulder: next.upper[side], cuff: point };
    } else {
      const part = keys[0] as "upper" | "waist" | "hem", side = keys[1] as "left" | "right";
      next[part][side] = point;
      if (part === "upper" && next.sleeves[side]) next.sleeves[side]!.shoulder = point;
    }
    try { onChange(readGarmentProfile(next)); setError(null); }
    catch (reason) { setError(reason instanceof Error ? reason.message : "Invalid anchor position."); }
  };
  return (
    <details className="rounded-xl border border-stone-300 bg-white p-3">
      <summary className="cursor-pointer font-semibold">Calibrate garment anchors</summary>
      <p className="my-2 text-sm">Choose an anchor, then click its position on the garment or enter normalized coordinates. Upper anchors are shoulder seams for tops/dresses and waistband edges for skirts/pants.</p>
      {profile.kind === "custom" && <p className="my-2 text-sm">Custom placement uses only these two upper anchors. Put them at the garment points that should meet the selected shoulder or waist/hip targets. Natural photo proportions are retained at default fit settings.</p>}
      {(profile.kind === "top" || profile.kind === "dress") && <>
        <p className="my-2 text-sm">Mark the front inner rim, rather than the product photo’s back collar. Enable the opening cutout to hide the fabric above that curve.</p>
        {profile.neckline && <label className="block"><input type="checkbox" checked={profile.neckline.cutOpening ?? false} onChange={(event) => onChange({ ...profile, neckline: { ...profile.neckline!, cutOpening: event.target.checked } })} /> Cut out neck opening</label>}
        <button type="button" className="my-2 min-h-11 rounded border px-3 py-2" onClick={() => {
          try { onChange(readGarmentProfile({ ...profile, neckline: profile.neckline ? null : defaultNeckline(profile.upper, profile.image) })); setSelected(profile.neckline ? "upper.left" : "neckline.front"); setError(null); }
          catch (reason) { setError(reason instanceof Error ? reason.message : "Could not initialize the neckline."); }
        }}>{profile.neckline ? "Disable neckline fitting" : "Add neckline calibration"}</button>
        {profile.neckline && <label className="block">Neckline fit <select className="m-2 rounded border p-2" value={profile.neckline.fit ?? "neck"} onChange={(event) => onChange({ ...profile, neckline: { ...profile.neckline!, fit: event.target.value as "neck" | "preserve" } })}>
          <option value="neck">Follow measured neck (crew collar)</option><option value="preserve">Preserve lower neckline (V / scoop)</option>
        </select></label>}
      </>}
      <label className="block">Anchor <select className="m-2 rounded border p-2" value={selected} onChange={(event) => setSelected(event.target.value as AnchorName)}>
        {availableNames.map((name) => <option key={name} value={name}>{labels[names.indexOf(name)]}</option>)}
      </select></label>
      <div className="flex flex-wrap gap-3">{(["x", "y"] as const).map((axis) => <label key={axis}>{axis.toUpperCase()} <input aria-label={`${labels[names.indexOf(selected)]} ${axis}`} className="w-24 rounded border p-2" type="number" min={0} max={1} step={0.005} value={Number(current[axis].toFixed(4))} onChange={(event) => update({ ...current, [axis]: Number(event.target.value) })} /></label>)}</div>
      {error && <p role="alert" className="my-2 text-red-800">{error}</p>}
      <div className="relative mx-auto my-3 max-w-sm overflow-hidden rounded bg-stone-100" style={{ aspectRatio: `${profile.image.width}/${profile.image.height}` }}>
        <img src={preview} alt="Prepared garment with editable fitting anchors" className="absolute inset-0 h-full w-full" />
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full cursor-crosshair" aria-hidden="true" onPointerDown={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          if (rect.width && rect.height) update({ x: Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width)), y: Math.min(1, Math.max(0, (event.clientY - rect.top) / rect.height)) });
        }}>
          {profile.neckline && (() => {
            const neck = profile.neckline;
            const curve = Array.from({ length: 41 }, (_, i) => { const x = neck.left.x + (neck.right.x - neck.left.x) * i / 40; return `${x * 100},${necklineY(neck, x) * 100}`; }).join(" ");
            return <polygon points={`${neck.left.x * 100},0 ${curve} ${neck.right.x * 100},0`} fill={neck.cutOpening ? "#f5f5f4" : "none"} stroke="#c2410c" strokeWidth={0.3} />;
          })()}
          {availableNames.map((name) => { const p = getPoint(profile, name); return p && <circle key={name} cx={p.x * 100} cy={p.y * 100} r={name === selected ? 2 : 1.2} fill={name === selected ? "#c2410c" : "#166534"} stroke="white" strokeWidth={0.4} />; })}
        </svg>
      </div>
    </details>
  );
}
