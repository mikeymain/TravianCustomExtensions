# Macro Recorder Pro v4.3.0

A Firefox extension for recording, saving, and replaying browser macros with human-like behavior and anti-detection features.

## 🔄 Refactoring Summary

### Version 4.2.0 Changes

This release includes a comprehensive refactoring to improve code quality, maintainability, and reliability:

#### 🏗️ Architecture Improvements

1. **Modular Organization**
   - Each file now has clearly delineated sections with visual separators
   - Related functions grouped together by feature (Recording, Playback, Library, etc.)
   - Consistent naming conventions across all files

2. **State Management**
   - Centralized state declarations at the top of each module
   - Clear TypeScript-style JSDoc type definitions
   - Proper encapsulation of state mutations

3. **Constants & Configuration**
   - All magic numbers extracted to named constants
   - Timing values, colors, and configuration centralized
   - Object.freeze() used for immutable constants

#### 📝 Documentation

- Comprehensive JSDoc comments on all public functions
- File-level documentation explaining purpose and responsibilities
- Type annotations for function parameters and return values
- Inline comments explaining complex logic

#### 🔧 Code Quality

1. **Reduced Duplication**
   - Helper functions consolidated (formatDuration, sanitizeString, etc.)
   - Common patterns extracted to reusable functions
   - Icon SVGs organized into a single ICONS object

2. **Cleaner Functions**
   - Long functions split into smaller, focused units
   - Single responsibility principle applied
   - Early returns for cleaner control flow

3. **Error Handling**
   - Consistent error logging with context
   - Proper async/await error boundaries
   - Graceful degradation when operations fail

4. **Event Listener Management**
   - Options objects for scroll listeners match between add/remove
   - Proper cleanup of intervals and timers
   - Memory leak prevention

## 📁 File Structure

```
macro-recorder-refactored/
├── manifest.json      # Extension manifest (MV3)
├── background.js      # Service worker - scheduling, execution queue
├── content.js         # Recording & playback - DOM interaction
├── popup.js           # UI logic - library, settings, tab management
├── popup.html         # Popup structure
├── popup.css          # Styling with CSS variables
├── icon.png           # Extension icon
└── README.md          # This file
```

## 🎯 Key Features

### Multi-Macro Execution
- Run multiple macros simultaneously on the same tab
- Each runner has independent state and scheduling
- Execution queue prevents race conditions

### Human-Like Behavior
- Randomized timing with configurable jitter
- Realistic mouse movement simulation
- Random micro-pauses during typing
- Variable delays between steps

### Persistence
- Runners survive browser sleep/wake cycles
- Macro library stored locally
- Timer settings saved per-macro

### Import/Export
- Export individual macros or entire library
- Import with duplicate name handling
- Step validation on import

## 🛠️ Technical Details

### Background Script (`background.js`)
- **Execution Queue**: Sequential macro execution with FIFO queue
- **Runner Locks**: Prevents concurrent execution of same runner
- **Alarm-based Scheduling**: Uses browser.alarms for reliable timing
- **State Persistence**: Runners saved to storage during wait periods

### Content Script (`content.js`)
- **Recording**: Captures clicks, inputs, scrolls, and special keys
- **Input Debouncing**: Prevents duplicate step recording during typing
- **Playback**: Human-like execution with anti-detection measures
- **HUD Overlay**: On-screen display of active runners

### Popup Script (`popup.js`)
- **Safe Expression Parser**: Arithmetic without eval()
- **Library Management**: CRUD operations for macros
- **Timer Settings**: Per-macro interval, variance, speed
- **Tab Management**: Browse and control runners across tabs

## 🔒 Security

- **No eval()**: Safe expression parser using recursive descent
- **XSS Prevention**: Input sanitization for display
- **CSS Escape**: Proper escaping in selectors

## 📊 Performance Optimizations

- Debounced input recording prevents storage spam
- Efficient DOM queries with caching
- Countdown timer only runs when needed
- Message broadcasting batched to tabs

## 🧪 Testing Checklist

- [ ] Record a macro with clicks, inputs, scrolls, keys
- [ ] Save macro with custom name
- [ ] Load saved macro
- [ ] Run macro once
- [ ] Loop macro with interval
- [ ] Stop individual runner
- [ ] Stop all runners
- [ ] Export single macro
- [ ] Export all macros
- [ ] Import macros (with duplicates)
- [ ] Rename macro
- [ ] Delete macro
- [ ] Timer settings persist per-macro
- [ ] HUD overlay shows countdown
- [ ] Warning flash before run
- [ ] Survives browser sleep/wake
- [ ] Multiple macros on same tab

## 📝 Changelog

### v4.3.0 (Current)
- **Travian-Aware Element Recognition** — deep understanding of Travian T4.5/T4.6 UI
  - 🌾 Farm Lists: Identifies Start buttons by list name + farm count
  - 🏘️ Village Sidebar: Recognizes village switches with name + coordinates
  - ⚔️ Rally Point: Labels tabs (Management, Overview, Send Troops, Farm List)
  - 🔨 Buildings: Identifies upgrade/construct/demolish actions
  - ⚔️ Troops: Recognizes training buttons and troop inputs
  - 📦 Resources: Labels resource field clicks
  - 🔗 Link List: Identifies sidebar quick-links
  - 🧭 Navigation: Detects dorf1/dorf2/map/reports/hero page links
  - 🦸 Hero: Identifies hero actions and adventures
- URL-based Travian page type detection
- Travian CSS class mapping (groupWrapper, villageWrapper, buildingSlot, etc.)
- Falls back to generic heuristics on non-Travian sites
- Editable labels in step editor
- Color-coded role badges per action category

### v4.2.0
- Complete code refactoring
- Improved documentation
- Better error handling
- Cleaner state management
- Reduced code duplication
- Enhanced type safety with JSDoc

### v4.1.0
- Multi-macro support per tab
- Execution queue system
- Import/Export functionality
- Custom scrollbar styling

### v4.0.0
- Initial release with recording and playback
- Alarm-based scheduling
- Human-like behavior simulation
