# UI/UX Pro Max - Design Intelligence (Complete Reference)

## Document Overview

This comprehensive design guide provides 50+ UI styles, 161 color palettes, 57 font pairings, 161 product types, 99 UX guidelines, and 25 chart types across 10 technology stacks.

## When to Use This Skill

Apply this resource for tasks involving **UI structure, visual design decisions, interaction patterns, or user experience quality control**.

### Must Use Scenarios
- Designing new pages (landing pages, dashboards, admin panels, SaaS applications, mobile apps)
- Creating or refactoring UI components (buttons, modals, forms, tables, charts)
- Selecting color schemes, typography systems, spacing standards, layout systems
- Reviewing UI code for user experience, accessibility, visual consistency
- Implementing navigation structures, animations, responsive behavior
- Making product-level design decisions regarding style and hierarchy
- Improving perceived quality, clarity, usability of interfaces

### Recommended Scenarios
- Unclear UI professionalism issues
- Receiving usability or experience feedback
- Pre-launch UI quality optimization
- Aligning cross-platform designs (Web/iOS/Android)
- Building design systems or component libraries

### Skip Scenarios
- Pure backend logic development
- API or database design only
- Performance optimization unrelated to interface
- Infrastructure or DevOps work
- Non-visual scripts or automation

**Key Decision**: Use this when the task changes how something **looks, feels, moves, or is interacted with**.

## Ten Priority Rule Categories

### 1. Accessibility (CRITICAL Priority)
**Impact**: Essential for inclusive design

Key requirements include:
- "Minimum 4.5:1 ratio for normal text (large text 3:1)"
- Visible focus rings on interactive elements (2–4px)
- Descriptive alt text for meaningful images
- aria-label for icon-only buttons
- Tab order matches visual order
- Use label with for attribute
- Skip-to-main-content links
- Sequential h1→h6 hierarchy without skipping levels
- Information conveyed via multiple channels, not color alone
- System text scaling support
- "Respect prefers-reduced-motion; reduce/disable animations when requested"
- Meaningful accessibilityLabel/accessibilityHint
- Cancel/back options in modals and multi-step flows
- Preserved system shortcuts with keyboard alternatives

### 2. Touch & Interaction (CRITICAL Priority)
**Impact**: Core to mobile usability

Essential standards:
- "Min 44×44pt (Apple) / 48×48dp (Material); extend hit area beyond visual bounds if needed"
- Minimum 8px/8dp gap between touch targets
- Use click/tap for primary interactions; don't rely on hover alone
- Disable button during async operations; show spinner or progress
- Clear error messages near problem area
- Add cursor-pointer to clickable elements
- Avoid horizontal swipe on main content
- Use touch-action: manipulation to reduce 300ms delay
- Platform standard gestures used consistently
- Don't block system gestures (Control Center, back swipe, etc.)
- Visual feedback on press (ripple/highlight)
- Haptic feedback for confirmations and important actions
- Gesture-only interactions need visible control alternatives
- Keep primary touch targets away from notch, Dynamic Island, gesture bar, edges
- Avoid requiring pixel-perfect taps
- Swipe actions must show clear affordance or hint
- Use movement threshold before starting drag to avoid accidental drags

### 3. Performance (HIGH Priority)
**Impact**: User experience speed and responsiveness

Critical optimizations:
- Use WebP/AVIF, responsive images (srcset/sizes), lazy load non-critical assets
- Declare width/height or use aspect-ratio to prevent layout shift
- Use font-display: swap/optional to avoid invisible text
- Reserve space to reduce layout shift
- Prioritize above-the-fold CSS
- Lazy load non-hero components via dynamic import
- Split code by route/feature
- Load third-party scripts async/defer
- Avoid frequent layout reads/writes; batch operations
- Reserve space for async content to avoid layout jumps
- Use loading="lazy" for below-the-fold images
- Virtualize lists with 50+ items
- "Keep per-frame work under ~16ms for 60fps"
- Use skeleton screens/shimmer instead of long blocking spinners
- "Keep input latency under ~100ms for taps/scrolls"
- "Provide visual feedback within 100ms of tap"
- Use debounce/throttle for high-frequency events
- Provide offline state messaging and fallback
- Offer degraded modes for slow networks

### 4. Style Selection (HIGH Priority)
**Impact**: Visual coherence and brand expression

Essentials:
- Match style to product type
- Use same style across all pages
- "Use SVG icons (Heroicons, Lucide), not emojis"
- Choose palette from product/industry
- Align shadows, blur, radius with chosen style
- Respect platform idioms (iOS HIG vs Material)
- Make hover/pressed/disabled states visually distinct
- Use consistent elevation/shadow scale
- Design light/dark variants together
- Use one icon set/visual language consistently
- Prefer native/system controls over fully custom ones
- Use blur to indicate background dismissal (modals, sheets)
- Each screen should have only one primary CTA

### 5. Layout & Responsive (HIGH Priority)
**Impact**: Cross-device usability and readability

Standards:
- width=device-width initial-scale=1 viewport meta tag
- Design mobile-first, then scale up to tablet and desktop
- Use systematic breakpoints (e.g., 375 / 768 / 1024 / 1440)
- Minimum 16px body text on mobile
- Mobile 35–60 chars per line; desktop 60–75 chars
- No horizontal scroll on mobile
- Use 4pt/8dp incremental spacing system
- Keep component spacing comfortable for touch
- Consistent max-width on desktop
- Define layered z-index scale
- Fixed navbar/bottom bar must reserve safe padding
- Avoid nested scroll regions interfering with main scroll
- Prefer min-h-dvh over 100vh on mobile
- Keep layout readable and operable in landscape
- Show core content first on mobile
- Establish hierarchy via size, spacing, contrast

### 6. Typography & Color (MEDIUM Priority)
**Impact**: Readability and visual hierarchy

Guidelines:
- "Use 1.5-1.75 line-height for body text"
- Limit to 65-75 characters per line
- Match heading/body font personalities
- Consistent type scale (e.g., 12 14 16 18 24 32)
- Darker text on light backgrounds (e.g., slate-900 on white)
- Use platform type system (iOS Dynamic Type / Material type roles)
- Use font-weight to reinforce hierarchy
- Define semantic color tokens (primary, secondary, error, surface, on-surface)
- Dark mode uses desaturated/lighter tonal variants, not inverted colors
- "Foreground/background pairs must meet 4.5:1 (AA) or 7:1 (AAA)"
- Functional color (error red, success green) must include icon/text
- Prefer wrapping over truncation
- Respect default letter-spacing per platform
- "Use tabular/monospaced figures for data columns, prices, and timers to prevent layout shift"
- Use whitespace intentionally to group and separate

### 7. Animation (MEDIUM Priority)
**Impact**: Perceived responsiveness and natural feel

Best practices:
- "Use 150–300ms for micro-interactions; complex transitions ≤400ms; avoid >500ms"
- Use transform/opacity only; avoid animating width/height/top/left
- Show skeleton or progress indicator when loading exceeds 300ms
- Animate 1-2 key elements per view max
- Use ease-out for entering, ease-in for exiting
- Every animation must express a cause-effect relationship
- State changes should animate smoothly, not snap
- Maintain spatial continuity (shared element, directional slide)
- Use parallax sparingly; must respect reduced-motion
- Prefer spring/physics-based curves for natural feel
- "Exit animations shorter than enter (~60–70% of enter duration) to feel responsive"
- Stagger list/grid items by 30–50ms per item
- Use shared element transitions for visual continuity
- Animations must be interruptible; user tap/gesture cancels in-progress animation
- Never block user input during animation
- Use crossfade for content replacement
- Subtle scale (0.95–1.05) on press for cards/buttons
- Drag, swipe, pinch must provide real-time visual response
- Use translate/scale direction to express hierarchy
- Unify duration/easing tokens globally
- Fading elements should not linger below opacity 0.2
- Modals/sheets should animate from trigger source
- Forward navigation animates left/up; backward animates right/down
- Animations must not cause layout reflow or CLS

### 8. Forms & Feedback (MEDIUM Priority)
**Impact**: User confidence and error recovery

Essentials:
- Visible label per input (not placeholder-only)
- Show error below related field
- Show loading then success/error state on submit
- Mark required fields (e.g., asterisk)
- Helpful message and action when no content
- Auto-dismiss toasts in 3-5s
- Confirm before destructive actions
- Provide persistent helper text below complex inputs
- Disabled elements use reduced opacity (0.38–0.5)
- Reveal complex options progressively
- Validate on blur; show error after user finishes input
- Use semantic input types (email, tel, number) for correct mobile keyboard
- Provide show/hide toggle for password fields
- Use autocomplete/textContentType attributes for autofill
- Allow undo for destructive or bulk actions
- Confirm completed actions with brief visual feedback
- "Error messages must include a clear recovery path (retry, edit, help link)"
- Group related fields logically
- Read-only state should be visually different from disabled
- Auto-focus first invalid field after submit error
- Show summary at top with anchor links for multiple errors
- Mobile input height ≥44px
- Destructive actions use semantic danger color and visual separation
- Toasts must not steal focus; use aria-live="polite"
- Form errors use aria-live region or role="alert"
- Error and success state colors must meet 4.5:1 contrast
- Request timeout must show clear feedback with retry option

### 9. Navigation Patterns (HIGH Priority)
**Impact**: Wayfinding and user orientation

Standards:
- "Bottom navigation max 5 items; use labels with icons"
- Use drawer/sidebar for secondary navigation
- Back navigation must be predictable and consistent
- "All key screens must be reachable via deep link / URL for sharing and notifications"
- iOS: use bottom Tab Bar for top-level navigation
- Android: use Top App Bar with navigation icon
- Navigation items must have both icon and text label
- Current location must be visually highlighted
- Primary nav (tabs/bottom bar) vs secondary nav (drawer/settings) must be clearly separated
- Modals/sheets must offer clear close/dismiss affordance
- Search must be easily reachable
- Web: use breadcrumbs for 3+ level deep hierarchies
- Navigating back must restore scroll position and filter/input state
- Support system gesture navigation without conflict
- Never silently reset the navigation stack
- Navigation placement must stay consistent across pages
- Don't mix Tab + Sidebar + Bottom Nav at same hierarchy level
- Modals must not be used for primary navigation flows
- Move focus to main content region after page transition
- Core navigation must remain reachable from deep pages
- Dangerous actions must be visually and spatially separated
- Explain why nav destination is unavailable instead of hiding it

### 10. Charts & Data (LOW Priority)
**Impact**: Data comprehension and accessibility

Recommendations:
- Match chart type to data type (trend → line, comparison → bar, proportion → pie/donut)
- Use accessible color palettes; avoid red/green only pairs
- Provide table alternative for accessibility
- Supplement color with patterns, textures, or shapes
- Always show legend
- Provide tooltips/data labels on hover (Web) or tap (mobile)
- Label axes with units and readable scale
- Charts must reflow or simplify on small screens
- Show meaningful empty state when no data exists
- Use skeleton or shimmer placeholder while loading
- Chart entrance animations must respect prefers-reduced-motion
- Aggregate or sample for 1000+ data points
- "Use locale-aware formatting for numbers, dates, currencies"
- Interactive chart elements must have ≥44pt tap area
- Avoid pie/donut for >5 categories
- Data lines/bars vs background ≥3:1; data text labels ≥4.5:1
- Legends should be clickable to toggle series visibility
- Label values directly on chart for small datasets
- Tooltip content must be keyboard-reachable
- Data tables must support sorting
- Maintain readable axis spacing; auto-skip on small screens
- Limit information density to avoid cognitive overload
- Emphasize data trends over decoration
- Grid lines should be low-contrast
- Interactive chart elements must be keyboard-navigable
- Provide text summary or aria-label describing chart's key insight
- Data load failure must show error message with retry
- Offer CSV/image export of chart data
- Drill-down interactions must maintain back-path and hierarchy
- Time series charts must clearly label time granularity

## How to Use This Skill

### Workflow Steps

**Step 1: Analyze User Requirements**
Extract from request:
- Product type (Entertainment, Tool, Productivity, hybrid)
- Target audience (age group, usage context)
- Style keywords (playful, vibrant, minimal, dark mode, etc.)
- Technology stack

**Step 2: Generate Design System (REQUIRED)**

Always start with the design-system command:

```bash
python3 skills/ui-ux-pro-max/scripts/search.py "<product_type> <industry> <keywords>" --design-system [-p "Project Name"]
```

This command:
1. Searches domains in parallel (product, style, color, landing, typography)
2. Applies reasoning rules to select best matches
3. Returns complete design system with pattern, style, colors, typography, effects
4. Includes anti-patterns to avoid

**Example:**
```bash
python3 skills/ui-ux-pro-max/scripts/search.py "beauty spa wellness service" --design-system -p "Serenity Spa"
```

**Step 2b: Persist Design System**

To save design system for hierarchical retrieval across sessions, add `--persist`:

```bash
python3 skills/ui-ux-pro-max/scripts/search.py "<query>" --design-system --persist -p "Project Name"
```

This creates:
- `design-system/MASTER.md` — Global Source of Truth
- `design-system/pages/` — Page-specific overrides folder

With page-specific override:
```bash
python3 skills/ui-ux-pro-max/scripts/search.py "<query>" --design-system --persist -p "Project Name" --page "dashboard"
```

Also creates:
- `design-system/pages/dashboard.md` — Page-specific deviations

**Hierarchical retrieval works as:**
1. When building specific page, check `design-system/pages/[page-name].md`
2. If page file exists, its rules **override** the Master file
3. If not, use `design-system/MASTER.md` exclusively

**Context-aware retrieval prompt:**
```
I am building the [Page Name] page. Please read design-system/MASTER.md.
Also check if design-system/pages/[page-name].md exists.
If the page file exists, prioritize its rules.
If not, use the Master rules exclusively.
Now, generate the code...
```

### Step 3: Supplement with Detailed Searches (as needed)

After design system, use domain searches for additional details:

```bash
python3 skills/ui-ux-pro-max/scripts/search.py "<keyword>" --domain <domain> [-n <max_results>]
```

**When to use detailed searches:**

| Need | Domain | Example |
|------|--------|---------|
| Product type patterns | `product` | `--domain product "entertainment social"` |
| More style options | `style` | `--domain style "glassmorphism dark"` |
| Color palettes | `color` | `--domain color "entertainment vibrant"` |
| Font pairings | `typography` | `--domain typography "playful modern"` |
| Chart recommendations | `chart` | `--domain chart "real-time dashboard"` |
| UX best practices | `ux` | `--domain ux "animation accessibility"` |
| Alternative fonts | `typography` | `--domain typography "elegant luxury"` |
| Individual Google Fonts | `google-fonts` | `--domain google-fonts "sans serif popular variable"` |
| Landing structure | `landing` | `--domain landing "hero social-proof"` |
| React Native perf | `react` | `--domain react "rerender memo list"` |
| App interface a11y | `web` | `--domain web "accessibilityLabel touch safe-areas"` |
| AI prompt/CSS keywords | `prompt` | `--domain prompt "minimalism"` |

### Step 4: Stack Guidelines

Get React Native implementation-specific best practices:

```bash
python3 skills/ui-ux-pro-max/scripts/search.py "<keyword>" --stack react-native
```

## Available Domains for Search

| Domain | Use For | Example Keywords |
|--------|---------|------------------|
| `product` | Product type recommendations | SaaS, e-commerce, portfolio, healthcare, beauty, service |
| `style` | UI styles, colors, effects | glassmorphism, minimalism, dark mode, brutalism |
| `typography` | Font pairings, Google Fonts | elegant, playful, professional, modern |
| `color` | Color palettes by product type | saas, ecommerce, healthcare, beauty, fintech, service |
| `landing` | Page structure, CTA strategies | hero, hero-centric, testimonial, pricing, social-proof |
| `chart` | Chart types, library recommendations | trend, comparison, timeline, funnel, pie |
| `ux` | Best practices, anti-patterns | animation, accessibility, z-index, loading |
| `google-fonts` | Individual Google Fonts lookup | sans serif, monospace, japanese, variable font, popular |
| `react` | React/Next.js performance | waterfall, bundle, suspense, memo, rerender, cache |
| `web` | App interface guidelines | accessibilityLabel, touch targets, safe areas, Dynamic Type |
| `prompt` | AI prompts, CSS keywords | (style name) |

## Available Stacks

| Stack | Focus |
|-------|-------|
| `react-native` | Components, Navigation, Lists |

## Pre-Delivery Checklist

Before delivering UI code, verify:

### Visual Quality
- [ ] No emojis used as icons (use SVG instead)
- [ ] All icons from consistent icon family and style
- [ ] Official brand assets used with correct proportions
- [ ] Pressed-state visuals don't shift layout or cause jitter
- [ ] Semantic theme tokens used consistently

### Interaction
- [ ] All tappable elements provide clear pressed feedback
- [ ] Touch targets meet minimum size (≥44x44pt iOS, ≥48x48dp Android)
- [ ] Micro-interaction timing in 150-300ms range
- [ ] Disabled states visually clear and non-interactive
- [ ] Screen reader focus order matches visual order
- [ ] Descriptive interactive labels provided
- [ ] Gesture regions avoid nested/conflicting interactions

### Light/Dark Mode
- [ ] Primary text contrast ≥4.5:1 in both modes
- [ ] Secondary text contrast ≥3:1 in both modes
- [ ] Dividers/borders distinguishable in both modes
- [ ] Modal/drawer scrim opacity preserves foreground legibility (typically 40-60% black)
- [ ] Both themes tested before delivery

### Layout
- [ ] Safe areas respected for headers, tab bars, bottom CTA bars
- [ ] Scroll content not hidden behind fixed/sticky bars
- [ ] Verified on small phone, large phone, and tablet (portrait + landscape)
- [ ] Horizontal insets/gutters adapt by device size and orientation
- [ ] 4/8dp spacing rhythm maintained
- [ ] Long-form text measure readable on larger devices

### Accessibility
- [ ] Meaningful images/icons have accessibility labels
- [ ] Form fields have labels, hints, clear error messages
- [ ] Color not the only indicator
- [ ] Reduced motion and dynamic text size supported
- [ ] Accessibility traits/roles/states announced correctly
