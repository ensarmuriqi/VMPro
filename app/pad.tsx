"use client";

import { useId, type PointerEventHandler } from "react";
import { imageLayout, initialDesign, outline, type Design } from "../lib/domain";

export type Photo = { url: string; width: number; height: number };
type Props = {
  size: number;
  label?: string;
  photo?: Photo;
  design?: Design;
  artwork?: "green" | "silver" | "orange";
  onPointerDown?: PointerEventHandler<SVGSVGElement>;
  onPointerMove?: PointerEventHandler<SVGSVGElement>;
  onPointerUp?: PointerEventHandler<SVGSVGElement>;
  onLostPointerCapture?: PointerEventHandler<SVGSVGElement>;
};

export function Pad({ size, label, photo, design = initialDesign, artwork, ...events }: Props) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const path = outline(size);
  const layout = photo && imageLayout(photo.width, photo.height, design);
  const accent = artwork === "green" ? "#d5ff3f" : artwork === "orange" ? "#fa784d" : "#c6ced2";

  return <svg viewBox="0 0 160 240" role="img" aria-label={label ?? (photo ? "Personalized shin pad preview" : "VMPRO shin pad illustration")} {...events}>
    <defs>
      <clipPath id={`mask${id}`}><path d={path} /></clipPath>
      <linearGradient id={`surface${id}`} x2="1" y2="1">
        <stop stopColor="#44494b" /><stop offset=".48" stopColor="#22272a" /><stop offset="1" stopColor="#111416" />
      </linearGradient>
      <linearGradient id={`edge${id}`}>
        <stop stopColor="#ffffff" stopOpacity=".35" /><stop offset=".25" stopColor="#ffffff" stopOpacity="0" />
        <stop offset=".83" stopColor="#000000" stopOpacity="0" /><stop offset="1" stopColor="#000000" stopOpacity=".35" />
      </linearGradient>
      <pattern id={`grid${id}`} width="7" height="7" patternUnits="userSpaceOnUse">
        <path d="M0 7L7 0" stroke="#fff" strokeOpacity=".08" />
      </pattern>
    </defs>
    <g clipPath={`url(#mask${id})`}>
      <path d={path} fill={photo ? "#111111" : `url(#surface${id})`} />
      {photo && layout ? <image href={photo.url} x={layout.x - layout.width / 2} y={layout.y - layout.height / 2}
        width={layout.width} height={layout.height} transform={`rotate(${design.rotation} ${layout.x} ${layout.y})`} /> : <>
        <path d={path} fill={`url(#grid${id})`} />
        {artwork && <g fill={accent}>
          <path d="M-5 170L163 48L163 74L-5 196z M-5 208L163 86L163 96L-5 218z" opacity=".8" />
          <path d="M-5 146L163 24L163 40L-5 162z" opacity=".14" />
          <text x="80" y="138" textAnchor="middle" fontSize="64" fontStyle="italic" fontWeight="900" fill="#f4f4ef" stroke="#101211" strokeWidth="1">{artwork === "green" ? "07" : artwork === "orange" ? "11" : "10"}</text>
        </g>}
        <text x="80" y={artwork ? "43" : "117"} textAnchor="middle" fill="#eee" fontSize="17" fontWeight="900" fontStyle="italic">VMPRO</text>
      </>}
      <path d={path} fill={`url(#edge${id})`} />
    </g>
    <path d={path} fill="none" stroke="#f8f8f2" strokeOpacity=".26" strokeWidth="1" />
  </svg>;
}
