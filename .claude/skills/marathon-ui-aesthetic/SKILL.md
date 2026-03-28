---
name: marathon-ui-aesthetic
description: "Use when building UIs with a dark, tactical sci-fi aesthetic inspired by marathonthegame.com - sharp edges, monospace type, 1px grid separators, high-contrast black/white with a single accent color, and utilitarian constructivist layout."
---

# Marathon UI Aesthetic

A dark, utilitarian sci-fi design system inspired by [marathonthegame.com](https://marathonthegame.com/). Tactical, high-contrast, sharp-edged, and typographically driven. Zero softness - no rounded corners, no gradients, no shadows. Every element feels like a heads-up display from a military-grade interface.

## Core Principles

1. **Sharp geometry** - No border-radius anywhere. Every element is a hard rectangle.
2. **1px grid separators** - Elements are divided by single-pixel borders, not spacing or shadows.
3. **High contrast** - Pure black backgrounds, pure white text. No grays for primary content.
4. **Single accent color** - One bold accent (default: `#00ff41` tactical green). Never more than one.
5. **Monospace everywhere** - All UI text uses monospace fonts. Display headings use wide geometric sans.
6. **Uppercase hierarchy** - Headlines and labels are uppercase with tight letter-spacing.
7. **Utilitarian density** - Compact, information-dense layouts. Generous section padding but tight element spacing.

## Color Palette

```css
:root {
  /* Core */
  --bg-primary: #000000;
  --bg-secondary: #0a0a0a;
  --bg-tertiary: #111111;
  --fg-primary: #ffffff;
  --fg-secondary: #999999;
  --fg-tertiary: #666666;

  /* Accent - choose ONE per project */
  --accent: #00ff41;          /* Tactical green (default) */
  /* --accent: #ff3b30; */    /* Alert red */
  /* --accent: #0a84ff; */    /* System blue */
  /* --accent: #ffd60a; */    /* Warning amber */

  /* Borders */
  --border: #222222;
  --border-active: var(--accent);

  /* State */
  --error: #ff3b30;
  --success: var(--accent);
}
```

## Typography

```css
/* Display / Headlines - wide, geometric, uppercase */
.heading {
  font-family: 'Inter', 'Helvetica Neue', system-ui, sans-serif;
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  color: var(--fg-primary);
}

/* Body / UI text - monospace */
.body {
  font-family: 'JetBrains Mono', 'SF Mono', 'Fira Code', 'Cascadia Code', monospace;
  font-weight: 400;
  font-size: 13px;
  line-height: 1.5;
  color: var(--fg-secondary);
}

/* Labels / Detail text - small monospace uppercase */
.label {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.1em;
  color: var(--fg-tertiary);
}

/* Accent text */
.accent-text {
  color: var(--accent);
}
```

## Spacing System

```
Section padding:    60px vertical, 20px horizontal (mobile)
                    130px vertical, 40px horizontal (desktop)
Element gaps:       1px (grid separators) or 12px (grouped items)
Inner padding:      12px - 16px
Button height:      48px - 52px
```

## Component Patterns

### Buttons

```css
.btn {
  display: flex;
  align-items: center;
  justify-content: center;
  height: 48px;
  padding: 0 24px;
  border: 1px solid var(--fg-primary);
  background: transparent;
  color: var(--fg-primary);
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.15em;
  cursor: pointer;
  transition: background 0.15s, color 0.15s;
}
.btn:hover {
  background: var(--fg-primary);
  color: var(--bg-primary);
}
.btn-accent {
  border-color: var(--accent);
  color: var(--accent);
}
.btn-accent:hover {
  background: var(--accent);
  color: var(--bg-primary);
}
.btn-filled {
  background: var(--fg-primary);
  color: var(--bg-primary);
}
.btn-filled:hover {
  background: var(--accent);
  border-color: var(--accent);
}
```

### Cards / Panels

```css
.card {
  border: 1px solid var(--border);
  background: var(--bg-primary);
  padding: 16px;
}
.card-header {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.1em;
  color: var(--fg-tertiary);
  padding-bottom: 12px;
  border-bottom: 1px solid var(--border);
  margin-bottom: 12px;
}
.card-value {
  font-family: 'Inter', sans-serif;
  font-size: 32px;
  font-weight: 800;
  color: var(--fg-primary);
}
```

### Grid Layout (1px separator pattern)

```css
.grid {
  display: grid;
  gap: 1px;
  background: var(--border); /* the 1px gap reveals this as separator lines */
}
.grid > * {
  background: var(--bg-primary);
}
```

### Navigation

```css
.nav {
  display: flex;
  align-items: center;
  height: 56px;
  border-bottom: 1px solid var(--border);
  padding: 0 20px;
  background: var(--bg-primary);
}
.nav-link {
  font-family: 'JetBrains Mono', monospace;
  font-size: 11px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.1em;
  color: var(--fg-secondary);
  text-decoration: none;
  padding: 0 16px;
  transition: color 0.15s;
}
.nav-link:hover,
.nav-link.active {
  color: var(--fg-primary);
}
```

### Inputs

```css
.input {
  height: 48px;
  padding: 0 16px;
  border: 1px solid var(--border);
  background: var(--bg-secondary);
  color: var(--fg-primary);
  font-family: 'JetBrains Mono', monospace;
  font-size: 13px;
  outline: none;
  transition: border-color 0.15s;
}
.input:focus {
  border-color: var(--accent);
}
.input::placeholder {
  color: var(--fg-tertiary);
}
```

### Tables / Data

```css
.table {
  width: 100%;
  border-collapse: collapse;
}
.table th {
  font-family: 'JetBrains Mono', monospace;
  font-size: 10px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.1em;
  color: var(--fg-tertiary);
  text-align: left;
  padding: 12px 16px;
  border-bottom: 1px solid var(--border);
}
.table td {
  font-family: 'JetBrains Mono', monospace;
  font-size: 13px;
  color: var(--fg-secondary);
  padding: 12px 16px;
  border-bottom: 1px solid var(--border);
}
.table tr:hover td {
  color: var(--fg-primary);
  background: var(--bg-secondary);
}
```

### Status Indicators

```css
.status-dot {
  width: 6px;
  height: 6px;
  display: inline-block;
}
.status-dot.online { background: var(--accent); }
.status-dot.offline { background: var(--fg-tertiary); }
.status-dot.error { background: var(--error); }
.status-dot.pulse {
  animation: pulse 2s infinite;
}
@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.3; }
}
```

## Layout Rules

1. **Full-width sections** with constrained inner content (max-width: 1200px)
2. **Alternating content blocks** - text + media, side by side
3. **Grid with 1px gaps** for card grids - the background color bleeds through as separator lines
4. **Sticky navigation** at top with 1px bottom border
5. **Footer** uses same grid pattern, dense with links

## Animation Rules

- Transitions: `0.15s` for micro-interactions (hover, focus)
- No easing on color transitions (linear feels more mechanical)
- Avoid decorative animations - everything purposeful
- Use `opacity` and `transform` only (GPU-accelerated)
- Status indicators may pulse; nothing else should

## Anti-Patterns (NEVER do these)

- No `border-radius` - ever. Not even 2px. Square everything.
- No `box-shadow` - use borders only.
- No gradients - flat solid colors.
- No serif fonts.
- No emoji or decorative icons in UI chrome.
- No pastel colors - high contrast or nothing.
- No rounded buttons, pills, or tags.
- No card shadows or elevation.
- No playful or whimsical elements.
- No more than ONE accent color in the entire interface.

## Quick Reference

| Element       | Font                | Size  | Weight | Transform  | Color           |
|---------------|---------------------|-------|--------|------------|-----------------|
| Display H1    | Inter / geometric   | 48px+ | 800    | uppercase  | --fg-primary    |
| Section H2    | Inter / geometric   | 24px  | 800    | uppercase  | --fg-primary    |
| Body          | JetBrains Mono      | 13px  | 400    | none       | --fg-secondary  |
| Label         | JetBrains Mono      | 10px  | 700    | uppercase  | --fg-tertiary   |
| Button        | JetBrains Mono      | 11px  | 700    | uppercase  | --fg-primary    |
| Nav link      | JetBrains Mono      | 11px  | 700    | uppercase  | --fg-secondary  |
| Accent value  | Inter / geometric   | 32px  | 800    | none       | --accent        |
