import type { CSSProperties } from "react";
import type { Sprite } from "../api";
import { nearestIndex } from "../lib/scale";

/** The sprite tile nearest to time `t` (seconds), scaled to fill its box. */
export function spriteStyle(sprite: Sprite, t: number): CSSProperties {
  const i = Math.max(0, nearestIndex(sprite.times, t));
  const col = i % sprite.cols;
  const row = Math.floor(i / sprite.cols);
  return {
    backgroundImage: `url(${sprite.url})`,
    backgroundSize: `${sprite.cols * 100}% ${sprite.rows * 100}%`,
    backgroundPosition: `${sprite.cols > 1 ? (col / (sprite.cols - 1)) * 100 : 0}% ${
      sprite.rows > 1 ? (row / (sprite.rows - 1)) * 100 : 0
    }%`,
  };
}

export function SpriteFrame({ sprite, t, width = 200 }: { sprite: Sprite; t: number; width?: number }) {
  return (
    <div
      style={{
        width,
        aspectRatio: `${sprite.tile_w} / ${sprite.tile_h}`,
        borderRadius: 4,
        ...spriteStyle(sprite, t),
      }}
    />
  );
}
