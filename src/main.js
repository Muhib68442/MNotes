import { EditorView, basicSetup } from "codemirror";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open as openDialog, save as saveDialog, confirm, message } from "@tauri-apps/plugin-dialog";

const appWindow = getCurrentWindow();

const TEXT_FILTERS = [
  { name: "Text Files", extensions: ["txt"] },
  { name: "All Files", extensions: ["*"] },
];

let filePath = null;
let savedContent = "";

const titleEl = document.querySelector("#document-title");
const dirtyEl = document.querySelector("#dirty-indicator");
const lineEl = document.querySelector("#status-line");
const wordEl = document.querySelector("#status-words");
const charEl = document.querySelector("#status-chars");
const fileEl = document.querySelector("#status-file");

const editor = new EditorView({
  doc: "",
  extensions: [
    basicSetup,
    EditorView.updateListener.of((update) => {
      if (update.docChanged) {
        updateCounts();
        updateTitle();
      }
    }),
  ],
  parent: document.querySelector("#editor"),
});

function getDoc() {
  return editor.state.doc.toString();
}

function isDirty() {
  return getDoc() !== savedContent;
}

function updateCounts() {
  const text = getDoc();
  const chars = text.length;
  const words = text.trim() === "" ? 0 : text.trim().split(/\s+/).length;
  const lines = editor.state.doc.lines;
  lineEl.textContent = `${lines} ${lines === 1 ? "line" : "lines"}`;
  wordEl.textContent = `${words} ${words === 1 ? "word" : "words"}`;
  charEl.textContent = `${chars} ${chars === 1 ? "char" : "chars"}`;
}

function docLabel() {
  if (filePath) {
    const parts = filePath.split(/[\\/]/);
    return parts[parts.length - 1];
  }
  return "Untitled";
}

function updateTitle() {
  const dirty = isDirty();
  const label = docLabel();
  titleEl.textContent = label;
  dirtyEl.hidden = !dirty;
  appWindow.setTitle(`${label}${dirty ? " •" : ""} — MNotes`);
}

function setDoc(text) {
  editor.dispatch({
    changes: { from: 0, to: editor.state.doc.length, insert: text },
  });
  updateCounts();
}

async function confirmDiscard() {
  if (!isDirty()) return true;
  return confirm(
    "You have unsaved changes. Do you want to discard them?",
    { title: "Unsaved Changes", kind: "warning" },
  );
}

async function newDocument() {
  if (!(await confirmDiscard())) return;
  filePath = null;
  savedContent = "";
  setDoc("");
  fileEl.textContent = "—";
  updateTitle();
}

async function openFile() {
  if (!(await confirmDiscard())) return;
  const selected = await openDialog({
    multiple: false,
    filters: TEXT_FILTERS,
  });
  if (!selected || typeof selected !== "string") return;
  try {
    const content = await invoke("read_text_file", { path: selected });
    filePath = selected;
    savedContent = content;
    setDoc(content);
    fileEl.textContent = selected;
    updateTitle();
  } catch (error) {
    await message(String(error), { title: "Open File", kind: "error" });
  }
}

async function saveContent(path) {
  try {
    await invoke("write_text_file", { path, content: getDoc() });
    filePath = path;
    savedContent = getDoc();
    fileEl.textContent = path;
    updateTitle();
    return true;
  } catch (error) {
    await message(String(error), { title: "Save File", kind: "error" });
    return false;
  }
}

async function saveFile() {
  if (filePath) {
    return saveContent(filePath);
  }
  return saveFileAs();
}

async function saveFileAs() {
  const selected = await saveDialog({
    defaultPath: filePath ?? "untitled.txt",
    filters: TEXT_FILTERS,
  });
  if (!selected) return false;
  return saveContent(selected);
}

appWindow.onCloseRequested(async (event) => {
  if (!(await confirmDiscard())) {
    event.preventDefault();
  }
});

window.addEventListener("keydown", (event) => {
  const mod = event.ctrlKey || event.metaKey;
  if (!mod) return;
  const key = event.key.toLowerCase();
  if (key === "n") {
    event.preventDefault();
    newDocument();
  } else if (key === "o") {
    event.preventDefault();
    openFile();
  } else if (key === "s") {
    event.preventDefault();
    if (event.shiftKey) {
      saveFileAs();
    } else {
      saveFile();
    }
  }
});

document.querySelector("#btn-new").addEventListener("click", newDocument);
document.querySelector("#btn-open").addEventListener("click", openFile);
document.querySelector("#btn-save").addEventListener("click", saveFile);
document.querySelector("#btn-save-as").addEventListener("click", saveFileAs);

updateCounts();
updateTitle();