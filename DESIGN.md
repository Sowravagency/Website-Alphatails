---
version: 1.0.0
name: AlphaTails Design System
description: Unified responsive design system for AlphaTails Pet Care & Accessories web portal.
colors:
  primary: "#0f766e"
  primary-dark: "#115e59"
  primary-light: "#2dd4bf"
  primary-tint: "#f0fdfa"
  primary-border: "#ccfbf1"
  text-main: "#023047"
  text-muted: "#64748b"
  text-light: "#94a3b8"
  accent-amber: "#f59e0b"
  bg-page: "#f8fafc"
  bg-card: "#ffffff"
  border-subtle: "#e2e8f0"
typography:
  font-family: "Inter, system-ui, -apple-system, sans-serif"
  hero-title:
    fontFamily: "{typography.font-family}"
    fontSize: "36px"
    fontWeight: 800
    lineHeight: 1.2
  section-title:
    fontFamily: "{typography.font-family}"
    fontSize: "28px"
    fontWeight: 700
    lineHeight: 1.3
  body-md:
    fontFamily: "{typography.font-family}"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.6
  label-bold:
    fontFamily: "{typography.font-family}"
    fontSize: "12px"
    fontWeight: 700
    lineHeight: 1.4
layout:
  max-width: "1440px"
  header-height: "80px"
  gutter-mobile: "16px"
  gutter-tablet: "24px"
  gutter-desktop: "32px"
  gutter-widescreen: "40px"
rounded:
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
  full: "9999px"
components:
  header:
    height: "80px"
    maxWidth: "{layout.max-width}"
  container:
    maxWidth: "{layout.max-width}"
---

# AlphaTails Design System & Layout Specification

## Overview
AlphaTails is a friendly, professional veterinary clinic, pet grooming, boarding, and accessories store. The interface must provide a seamless, non-jumping experience across all pages on mobile, tablet, and widescreen desktop monitors.

## Layout Principles & Screen Sizing
1. **Universal Container Width (`max-w-[1440px]` with fluid responsive scaling)**:
   - On PC / Widescreen (`>=1280px`), containers expand to `max-width: 1440px` (and up to `1536px` on ultra-wide screens) to fully fit PC monitors without looking like a narrow tablet app.
   - Side gutters scale responsively: `16px` on Mobile (`<640px`), `24px` on Tablet (`640px - 1024px`), `32px` on Desktop (`1024px - 1440px`), and `40px` on Widescreen (`>1440px`).
2. **Fixed Header Uniformity**:
   - Universal navigation header height is strictly fixed at `80px` across all views.
   - Responsive navbar breakpoint: on `<=1024px` (tablets and mobile), the navigation switches cleanly to the mobile drawer. On `>1024px`, the full desktop navigation with hover indicators is displayed.
3. **Responsive Grid Breakpoints**:
   - **Mobile (`<640px`)**: 1 column fluid layout, 3-column compact service tiles, touch-friendly buttons (`min-height: 44px`).
   - **Tablet (`640px - 1024px`)**: 2 columns for medical cards and shop products, responsive drawer navigation.
   - **Desktop / PC (`>1024px`)**: Widescreen 12-column hero, 4-column senior veterinarian board, 4-column product catalog, persistent inline horizontal navigation.

## Component Specifications
- **Navigation**: Clean sticky header with subtle backdrop blur, `#023047` links with `#0f766e` active pill indicators.
- **Buttons**: Rounded-xl or rounded-full, with `#0f766e` primary fills and `#023047` dark contrasts.
- **Cards**: Pure white `#ffffff` with `#ccfbf1` or `#e2e8f0` subtle borders and soft shadows.
