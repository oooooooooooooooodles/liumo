import React from "react";
import { generateBookmarkAvatar } from "./avatar";

const SQUIRCLE_MASK =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Cpath d='M 100 50 C 100.00 58.27 99.89 69.39 99.69 74.82 C 99.48 80.24 99.19 80.37 98.77 82.55 C 98.35 84.73 97.84 86.33 97.2 87.89 C 96.56 89.45 95.82 90.73 94.94 91.9 C 94.06 93.08 93.08 94.06 91.9 94.94 C 90.73 95.82 89.45 96.56 87.89 97.2 C 86.33 97.84 84.73 98.35 82.55 98.77 C 80.37 99.19 80.24 99.48 74.82 99.69 C 69.39 99.89 58.27 100.00 50 100 C 41.73 100.00 30.61 99.89 25.18 99.69 C 19.75 99.48 19.63 99.19 17.45 98.77 C 15.27 98.35 13.67 97.84 12.11 97.2 C 10.55 96.56 9.28 95.82 8.1 94.94 C 6.92 94.06 5.94 93.08 5.06 91.9 C 4.18 90.73 3.44 89.45 2.8 87.89 C 2.16 86.33 1.65 84.73 1.23 82.55 C 0.81 80.37 0.52 80.24 0.31 74.82 C 0.11 69.39 0.00 58.27 0 50 C 0.00 41.73 0.11 30.61 0.31 25.18 C 0.52 19.75 0.81 19.63 1.23 17.45 C 1.65 15.27 2.16 13.67 2.8 12.11 C 3.44 10.55 4.18 9.28 5.06 8.1 C 5.94 6.92 6.92 5.94 8.1 5.06 C 9.28 4.18 10.55 3.44 12.11 2.8 C 13.67 2.16 15.27 1.65 17.45 1.23 C 19.63 0.81 19.75 0.52 25.18 0.31 C 30.61 0.11 41.73 0.00 50 0 C 58.27 0.00 69.39 0.11 74.82 0.31 C 80.24 0.52 80.37 0.81 82.55 1.23 C 84.73 1.65 86.33 2.16 87.89 2.8 C 89.45 3.44 90.73 4.18 91.9 5.06 C 93.08 5.94 94.06 6.92 94.94 8.1 C 95.82 9.28 96.56 10.55 97.2 12.11 C 97.84 13.67 98.35 15.27 98.77 17.45 C 99.19 19.63 99.48 19.75 99.69 25.18 C 99.89 30.61 100.00 41.73 100 50 Z' fill='black'/%3E%3C/svg%3E";

export interface FallbackAvatarProps {
  input: string;
  size?: number;
  radius?: number | string;
  className?: string;
  style?: React.CSSProperties;
}

export function FallbackAvatar({
  input,
  size = 40,
  radius = "22.37%",
  className,
  style
}: FallbackAvatarProps) {
  const data = generateBookmarkAvatar(input);

  return (
    <span
      className={className}
      role="img"
      aria-label={input || "bookmark"}
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        background: data.backgroundStyle,
        color: "#fff",
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
        fontWeight: 300,
        fontSize: Math.max(12, Math.round(size * 0.55)),
        lineHeight: 1,
        userSelect: "none",
        overflow: "hidden",
        flex: "none",
        WebkitMaskImage: `url("${SQUIRCLE_MASK}")`,
        maskImage: `url("${SQUIRCLE_MASK}")`,
        WebkitMaskSize: "100% 100%",
        maskSize: "100% 100%",
        WebkitMaskRepeat: "no-repeat",
        maskRepeat: "no-repeat",
        ...style
      }}
    >
      {data.char}
    </span>
  );
}
