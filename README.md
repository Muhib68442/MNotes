# 📝 MNote

**MNote** is a modern, customizable Notepad for Windows — an upgraded alternative to the classic Windows Notepad.

It keeps the simplicity of a traditional text editor while adding powerful editing, personalization, Markdown support, developer features, and productivity tools.

> **Simple like Notepad. Powerful like a modern editor.**

---

## 🎯 Goal

The goal of MNote is to build a fast, clean, customizable, and feature-rich desktop text editor that works for everyday writing as well as development and Markdown-based work.

MNote is also a learning project for practicing **AI Agentic Coding and Development** on a real-world software project.

---

## 🛠️ Tech Stack

| Layer | Technology |
| --- | --- |
| Desktop Framework | [Tauri 2](https://tauri.app) |
| Backend / Native Layer | Rust |
| Frontend | HTML, CSS, JavaScript |
| Editor | CodeMirror 6 (introduced in v0.1) |
| Database | SQLite (introduced in v0.2) |
| Package Manager | npm |
| Platform | Windows |

---

## 🚀 Roadmap

| Version | Focus |
| --- | --- |
| v0.1 | ✅ Basic Notepad — create, open, edit, save, counts, shortcuts |
| v0.2 | ✅ Tabs & File Management — tabs, file explorer, drag & drop, recent files, auto-save |
| v0.3 | ✅ Search & Productivity — find/replace, go to line, bookmarks, command palette |
| v0.4 | Themes & Personalization — themes, fonts, editor appearance |
| v0.5 | Markdown — editing, live preview, split view, export |
| v0.6 | Developer Features — syntax highlighting, code folding, indentation |
| v0.7 | PDF Mode — read-only viewer, page navigation, zoom, rotate and annotations |
| v1.0 | Polished Notepad Pro — production-ready release |
| v1.1.1 | ✅ Image Support — view, annotate, save and export images (initial public release) |
| v1.1.2 | PDF Annotation — persistent, manageable PDF annotations |
| v1.1.3 | Document Support — view and edit .docx files |
| v1.1.4 | Excel Support — view and edit .xlsx files |

See [documents/VERSION_ROADMAP.md](documents/VERSION_ROADMAP.md) for the detailed, version-by-version roadmap.

The product website lives in [`docs/`](docs/) and is published with GitHub Pages.

---

## 📂 Project Structure

The project is built around two main parts:

```text
MNote
├── Frontend
│   ├── HTML
│   ├── CSS
│   └── JavaScript
│
└── Tauri
    └── Rust
```

The frontend is responsible for the user interface and editor experience.

Tauri and Rust handle native desktop functionality such as filesystem operations and Windows integration.

---

## 🧠 Development Approach

MNote is developed using an **AI-assisted Agentic Workflow**.

The development process follows:

```text
Requirement → Planning → Inspection → Design → Implementation → Testing → Review → Refactoring
```

AI is used as a development teammate, while technical decisions, architecture, code review, and final changes remain under human control.

---

## 🚦 Getting Started

```bash
npm install
npm run tauri dev
```

---

## 📜 License

License will be decided before the first public release.