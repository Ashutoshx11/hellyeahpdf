/*
 * Canvas sizes for the Screenshot Editor.
 *
 * The list of social, store and standard sizes is derived from Screenshot Studio
 * (https://github.com/opennookorg/screenshot-studio, lib/constants/aspect-ratios.ts).
 * Copyright 2025 Kartik Labhshetwar. Licensed under the Apache License, Version 2.0
 * (http://www.apache.org/licenses/LICENSE-2.0).
 *
 * Modified for HellYeah: every entry is an exact export size in pixels (not a ratio), the App Store and Chrome
 * Web Store sizes follow the stores' current requirements, and Google Play, Product Hunt, Open Graph and banner
 * sizes were added. Plain data, so it runs in Node tests.
 */

export type PresetGroup = "Social" | "Stores" | "Standard"

export type CanvasPreset = { id: string; label: string; group: PresetGroup; width: number; height: number; /** A shorter name for buttons. */ short?: string }

export const CANVAS_PRESETS: CanvasPreset[] = [
  { id: "x-post", label: "X post", group: "Social", width: 1600, height: 900 },
  { id: "og-image", label: "Open Graph image", group: "Social", width: 1200, height: 630 },
  { id: "linkedin-post", label: "LinkedIn post", group: "Social", width: 1200, height: 627 },
  { id: "instagram-square", label: "Instagram square", group: "Social", width: 1080, height: 1080 },
  { id: "instagram-portrait", label: "Instagram portrait", group: "Social", width: 1080, height: 1350 },
  { id: "story", label: "Story / Reel", group: "Social", width: 1080, height: 1920 },
  { id: "youtube-thumbnail", label: "YouTube thumbnail", group: "Social", width: 1280, height: 720 },
  { id: "pinterest-pin", label: "Pinterest pin", group: "Social", width: 1000, height: 1500 },
  { id: "x-header", label: "X header", group: "Social", width: 1500, height: 500 },
  { id: "linkedin-banner", label: "LinkedIn banner", group: "Social", width: 1584, height: 396 },
  { id: "youtube-banner", label: "YouTube banner", group: "Social", width: 2560, height: 1440 },

  { id: "chrome-screenshot", label: "Chrome Web Store screenshot", group: "Stores", width: 1280, height: 800, short: "Chrome screenshot" },
  { id: "chrome-small-promo", label: "Chrome Web Store small promo", group: "Stores", width: 440, height: 280, short: "Chrome promo tile" },
  { id: "chrome-marquee", label: "Chrome Web Store marquee", group: "Stores", width: 1400, height: 560, short: "Chrome marquee" },
  { id: "app-store-69", label: "App Store iPhone 6.9″", group: "Stores", width: 1320, height: 2868, short: "iPhone 6.9″" },
  { id: "app-store-65", label: "App Store iPhone 6.5″", group: "Stores", width: 1284, height: 2778, short: "iPhone 6.5″" },
  { id: "app-store-ipad-13", label: "App Store iPad 13″", group: "Stores", width: 2064, height: 2752, short: "iPad 13″" },
  { id: "play-phone", label: "Google Play phone", group: "Stores", width: 1080, height: 1920, short: "Play phone" },
  { id: "play-feature", label: "Google Play feature graphic", group: "Stores", width: 1024, height: 500, short: "Play feature graphic" },
  { id: "product-hunt", label: "Product Hunt gallery", group: "Stores", width: 1270, height: 760, short: "Product Hunt" },

  { id: "16-9", label: "16:9", group: "Standard", width: 1920, height: 1080 },
  { id: "16-10", label: "16:10", group: "Standard", width: 1600, height: 1000 },
  { id: "4-3", label: "4:3", group: "Standard", width: 1600, height: 1200 },
  { id: "3-2", label: "3:2", group: "Standard", width: 1800, height: 1200 },
  { id: "1-1", label: "1:1", group: "Standard", width: 1600, height: 1600 },
  { id: "4-5", label: "4:5", group: "Standard", width: 1280, height: 1600 },
  { id: "9-16", label: "9:16", group: "Standard", width: 1080, height: 1920 },
]

export const PRESET_GROUPS: PresetGroup[] = ["Social", "Stores", "Standard"]

export const presetById = (id: string) => CANVAS_PRESETS.find((preset) => preset.id === id)

/** "1600 × 900" */
export const sizeLabel = (size: { width: number; height: number }) => `${size.width} × ${size.height}`
