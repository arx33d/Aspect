# Alpine Telemetry App — Design & Architecture Spec

## Visual Identity
- **Reference Aesthetic:** Aviation glass cockpit + Garmin Fenix / Suunto topographic instruments.
- **Map-First Layout:** 3D MapLibre canvas is always 100vw x 100vh full-bleed. All UI controls sit inside docked HUD panels or a draggable bottom sheet.

## Color System (iOS 27 Liquid Glass + Swiss Topo-Night)
- Canvas Base: `#0B0D0F`
- Liquid Glass Surface: `rgba(18, 22, 28, 0.36)` with `backdrop-filter: blur(36px) saturate(210%)`
- Specular Rim & Ambient Depth: `1px solid rgba(255, 255, 255, 0.20)`, `box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.32), inset 0 -1px 0 rgba(255, 255, 255, 0.06), 0 16px 40px rgba(0, 0, 0, 0.38)`
- Inset Grouped Tile Surface: `rgba(255, 255, 255, 0.07)` with `1px solid rgba(255, 255, 255, 0.12)` and `border-radius: 18px`
- Primary Text & All Large Metric Numbers: `#F5F7FA`
- Secondary / Label Text: `#8A949E` (uppercase for micro-labels `10px`, `letter-spacing: 0.04em`; Sentence Case for location headers)
- Signal Orange (Active UI Selection Only — active waypoint, active pin, logo accent): `#FF6B1A`
- Semantic Severity Tokens (restricted exclusively to `2px` bottom hairline bars & small status labels):
  - Mild / Nominal / Calm: `#10B981`
  - Moderate / Caution / Strong: `#F59E0B`
  - Extreme / Gale / No-Fall Hazard: `#F43F5E`

## Typography Rules
- Headings & Location Names: `-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Archivo', sans-serif` (Sentence Case, tight tracking `-0.02em`).
- All Numbers (Temps, Wind, Elevation, Coordinates, Time): `IBM Plex Mono` with `font-variant-numeric: tabular-nums`.
- Never allow number widths to shift during timeline scrubbing.

## Strict Anti-Slop Prohibitions
- NO purple, indigo, or rainbow gradients.
- NO generic rounded SaaS cards floating in the middle of the screen.
- NO cartoonish weather icons (no yellow sun/cloud clipart); use thin-stroke monochrome technical glyphs and exact-degree wind vectors.
- NO default `Inter` or `Roboto` fonts.
- NO marketing fluff or empty placeholder widgets.

## Core HUD Components
1. **Top Floating Liquid Glass Capsules:** Full capsule pills (`border-radius: 9999px`) for the search bar (`Search peak, pass, or coordinates...`), Global View toggle, and iOS 27 Segmented Controls (`°C/°F`, `m/ft`, `km/h/mph`) with sliding translucent thumbs.
2. **3D Map Elevation Callouts:** Unlimited elevation-tethered Liquid Glass pills (`border-radius: 16px`) on vertical leader lines with a glowing `#FF6B1A` terrain anchor dot, showing Elevation, Aspect/Slope, Actual, TrueFeel, and Wind with inline removal (`×`).
3. **Floating Right-Hand Liquid Glass Telemetry Sheet (`356px`):** Edge-inset (`16px` margin, `border-radius: 28px`) sheet with a top drag-handle pill, Sentence Case mountain & face header, capsule Waypoint Strip, and iOS Inset Grouped glass tiles (`border-radius: 18px`) with `2px` severity hairline bars and folded secondary accordions.

## Motion Physics (iOS 27 Spring & Glass)
- `--ease-spring-snappy`: `cubic-bezier(0.22, 1, 0.36, 1)` (`180ms` tactile button hover/release; `120ms` `:active` `scale(0.96)` press)
- `--ease-spring-sheet`: `cubic-bezier(0.32, 0.72, 0, 1)` (`340ms` drawers, modals, and `0fr -> 1fr` accordion height transitions)
- `--ease-spring-pill`: `cubic-bezier(0.34, 1.36, 0.64, 1)` (`260ms` subtle overshoot for sliding segmented control thumbs)
- Respect `prefers-reduced-motion: reduce` by collapsing animations and transitions to instant state updates.