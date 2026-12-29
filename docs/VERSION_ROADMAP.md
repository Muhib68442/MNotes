# 🚀 MNote — Version Roadmap

This document is the single source of truth for MNote's planned features and version scope.

The roadmap is progressive. Each version builds on the previous one, and features may be adjusted during development based on technical decisions, usability, and project requirements.

---

## Dependency Timeline

| Dependency   | Introduced | Purpose                                               |
| ------------ | ---------- | ----------------------------------------------------- |
| CodeMirror 6 | v0.1       | Core editor engine                                    |
| SQLite       | v0.2       | Recent files, settings, workspace/session persistence |

---

## v0.1 — Basic Notepad

**Status:** ✅ Implemented

**Goal:** Build the core text editing experience.

**Features**

- Create new document
- Open text files
- Edit text
- Save
- Save As
- Unsaved-change detection
- Word count
- Character count
- Line count
- Basic keyboard shortcuts

---

## v0.2 — Tabs & File Management

**Status:** ✅ Implemented

**Goal:** Make MNote practical for working with multiple files.

**Features**

- Multiple tabs
- New tab
- Close tab
- Switch between tabs
- File explorer
- Open files from explorer
- Drag & drop files
- Recent files
- Auto-save
- File management improvements

---

## v0.3 — Search & Productivity

**Status:** ✅ Implemented

**Goal:** Improve navigation and editing efficiency.

**Features**

- Find
- Replace
- Find next / previous
- Go to Line (Ctrl+G)
- Bookmarks (Ctrl+F2 / F2 / Shift+F2)
- Command Palette (Ctrl+Shift+P)
- Productivity shortcuts
- Help — Keyboard Shortcuts reference
- About MNotes

---

## v0.4 — Themes & Personalization

**Status:** ✅ Implemented

**Goal:** Allow users to customize the MNote experience.

**Features**

- Light / Dark / System themes (live OS detection)
- Theme presets (Classic, Ocean, Midnight, Forest, Sunset, Contrast)
- Custom accent color
- Custom editor colors (background, text, selection, line highlight)
- Personalize popup with live preview
- Zen Mode (F11 fullscreen, distraction-free)
- Minimap
- Word wrap toggle
- Unsaved untitled-tab session persistence
- Dialog open/close transitions

---

## v0.5 — Markdown

**Status:** ✅ Implemented

**Goal:** Turn MNote into a capable Markdown editor.

**Features**

- Markdown file support (.md, .markdown, .mdown, .mkd)
- Markdown syntax highlighting
- Markdown preview (live split pane, Ctrl+M)
- Split editor / preview
- Headings
- Lists
- Links
- Images (relative, resolved to data-URLs)
- Tables (GFM)
- Code blocks (with fenced language tags)
- Task lists
- Blockquotes
- Markdown toolbar (quick insert)
- Export options (HTML)

---

## v0.6 — Developer Features

**Goal:** Make MNote useful for developers.

**Features**

- Syntax highlighting
- JSON support
- JSON formatter
- JSON pretty view
- PHP support
- Auto indentation
- Bracket matching
- Code folding

---

## v0.7 — PDF Mode

**Goal:** Read and navigate PDF documents inside MNote in a dedicated PDF tab.

> **Note:** Annotations are temporary and will be lost when the PDF is closed.

**Features**

- Open PDF
- PDF-specific tab
- Page navigation
- Zoom
- Rotate
- Read-only viewing
- Annotations: Highlighter, Pen, Eraser, Text, Undo/Redo

---

## v1.0 — Polished Notepad Pro

**Goal:** Deliver a stable, polished, and production-ready version of MNote.

**Features**

- Refined UI/UX
- Consistent design system
- Performance optimization
- Startup optimization
- Accessibility improvements
- Complete settings system
- Stable file handling
- Error handling improvements
- Recovery improvements
- Security hardening (CSP for production)
- Keyboard shortcut system
- Final documentation
- Release packaging
- Production testing

---

## v1.1.0 — Image Support

**Status:** ✅ Implemented

**Goal:** View image files directly inside MNote.

**Features**

- Image file support — view only
- Common image formats preview

---

## v1.1.1 — PDF Annotation

**Goal:** Make PDF annotations persistent and manageable.

**Features**

- Highlighter
- Pen
- Eraser
- Text
- Undo/Redo
- Save annotations

---

## v1.1.2 — Document Support

**Goal:** View and do basic editing of document files.

**Features**

- Word document (.docx) support — view and basic editing
- Rich text preview
- Basic document formatting

---

## v1.1.3 — Excel Support

**Goal:** View and do basic editing of spreadsheet files.

**Features**

- Excel (.xlsx) support — view and basic editing
- CSV enhanced editing
- Simple data display

---

## 🔮 Future Ideas

Features below are not part of the current roadmap and may be considered after v1.0.

- Plugin system
- Cloud sync
- Cross-device synchronization
- Custom themes marketplace
- Advanced text transformation tools
- AI-assisted writing
- Git integration
- Terminal integration
- Extensions
- Mobile version
- macOS / Linux support

---

## 📌 Roadmap Principles

1. **Build the foundation first.**
2. **Keep each version independently usable.**
3. **Avoid unnecessary complexity early.**
4. **Validate features before expanding the scope.**
5. **Technical decisions can change as the project evolves.**
6. **A feature is considered complete only after implementation, testing, and review.**

### Definition of Done

A version or feature is counted as done only when:

- The frontend UI/UX is implemented.
- The underlying logic (Rust/frontend) is implemented and wired to the UI.
- Behavior is verified through manual or automated testing.
- The implementation has been reviewed and any issues resolved.