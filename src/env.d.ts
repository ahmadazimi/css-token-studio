/// <reference types="vite/client" />

declare module "culori/fn" {
  export interface Color {
    mode: string;
    alpha?: number;
    [key: string]: unknown;
  }
  export interface Rgb extends Color {
    mode: "rgb";
    r: number;
    g: number;
    b: number;
  }
  export interface Oklch extends Color {
    mode: "oklch";
    l: number;
    c: number;
    h?: number;
  }
  export interface Hsl extends Color {
    mode: "hsl";
    h?: number;
    s: number;
    l: number;
  }
  export const modeRgb: unknown;
  export const modeOklch: unknown;
  export const modeHsl: unknown;
  export function useMode<T extends Color = Color>(mode: unknown): (color: Color) => T;
  export function parse(color: string): Color | undefined;
  export function formatHex(color: Color): string;
  export function formatHex8(color: Color): string;
  export function formatRgb(color: Color): string;
  export function formatHsl(color: Color): string;
  export function formatCss(color: Color): string;
  export function inGamut(mode: string): (color: Color) => boolean;
  export function clampChroma(color: Color, mode?: string): Color;
  export function wcagContrast(a: Color, b: Color): number;
  export function wcagLuminance(color: Color): number;
}
