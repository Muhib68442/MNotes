# MNote — Image Support

## 1. Overview

MNote should support opening and working with common image files directly inside the application.

The goal is **not to turn MNote into a full image editor**.

The goal is to make it easy to:

> **Open an image → quickly mark/annotate it → make basic adjustments → save/export the result.**

Image files should open in a dedicated **Image Mode**, similar to the existing PDF Mode concept.

---

## 2. Supported Formats

Initial supported formats:

* JPG

* JPEG

* PNG

Other image formats are out of scope for this version.

---

## 3. Image Mode

When an image file is opened, MNote should switch to **Image Mode**.

Image Mode should provide:

* Image viewer

* Dedicated image toolbar

* Annotation tools

* Basic image/view adjustments

* Zoom and navigation controls

* Save / Save As / Save As Copy

* Export with or without annotations

The original image should remain unchanged unless the user explicitly chooses to overwrite it through Save.

---

# 4. File Operations

## 4.1 Open Image

MNote should allow the user to open supported image files through:

* File → Open

* Open shortcut

* File association / supported file opening where applicable

* Drag and drop, if supported by the existing application architecture

Supported files:

```text
.jpg

.jpeg

.png
```

---

## 4.2 Save

`Save` should save the current image state.

If annotations or transformations have been applied, the resulting image should contain those changes.

Example:

```text
photo.png

↓

Add annotation

↓

Ctrl + S

↓

photo.png
```

The resulting image should contain the annotation.

---

## 4.3 Save As

`Save As` should allow the user to:

* Change the filename

* Change the destination

* Change the supported image format

Example:

```text
photo.png

↓

Save As

↓

photo.jpg
```

Initial conversion support:

```text
PNG ↔ JPG/JPEG

JPG/JPEG ↔ PNG
```

The implementation should handle format conversion safely without corrupting the original file.

---

## 4.4 Save As Copy

`Save As Copy` should create a new image file while keeping the currently opened image associated with the original file.

Example:

```text
original.png

↓

Save As Copy

↓

marked-copy.png
```

The original file should remain unchanged.

---

# 5. Annotation System

Annotations should be rendered above the image while editing.

Conceptually:

```text
Image Layer

↓

Annotation Layer

↓

Final Render
```

The annotation system should support:

## 5.1 Shapes

* Rectangle

* Circle

* Line

Shapes should support:

* Color

* Width

* Mouse-based drawing

* Modifier-key behavior where applicable

---

## 5.2 Text

Users should be able to place text directly over an image.

Text annotation should support at minimum:

* Text input

* Text color

* Text placement

The implementation should keep text editable until it is committed to the final image.

---

## 5.3 Pen / Brush

Provide a freehand drawing tool.

Requirements:

* Mouse drawing

* Adjustable width

* Adjustable color

* Smooth enough rendering for normal annotation use

The tool should be intended for marking and quick notes, not professional digital painting.

---

## 5.4 Highlighter

Provide a highlighter tool for marking parts of an image.

Requirements:

* Adjustable width

* Adjustable color

* Semi-transparent appearance

* Freehand drawing

The highlighter should visually behave differently from the normal pen.

---

## 5.5 Eraser

The eraser should remove annotation content.

Important:

> Erasing annotations must not erase or permanently modify the original image pixels while the user is editing.

---

## 5.6 Tool Width

Drawing-based tools should provide adjustable width.

Width should apply where appropriate to:

* Pen

* Highlighter

* Line

* Rectangle border

* Circle border

* Arrow, if added later

The UI should provide a simple width selector rather than exposing unnecessary advanced brush settings.

---

# 6. Undo / Redo

The annotation system must support:

* Undo

* Redo

Shortcuts:

```text
Ctrl + Z → Undo

Ctrl + Y → Redo
```

Undo/Redo should operate on annotation actions and relevant editing operations.

The system should maintain a predictable history without causing the original source image to be permanently modified during editing.

---

# 7. Adjustments / View Controls

Initial Image Mode adjustments should remain intentionally lightweight.

## 7.1 Rotate

Support:

* Rotate 90° clockwise

* Rotate 90° counter-clockwise

Rotation should correctly update the image and annotation coordinate system.

---

## 7.2 Mirror

Support:

* Mirror horizontally

If vertical mirroring is technically straightforward, it may be included, but horizontal mirroring is the minimum requirement.

Annotations should remain correctly aligned after mirroring.

---

## 7.3 Zoom

Provide:

* Zoom In

* Zoom Out

* Current zoom indicator

* Reasonable default zoom

* Fit-to-view behavior where useful

Zoom should affect the viewport and should not permanently change image resolution.

---

# 8. Mouse & Keyboard Interaction

Image Mode should support efficient mouse-based interaction.

Expected interactions include:

### Zoom

```text
Mouse Wheel

Ctrl + Mouse Wheel
```

The exact mapping should follow the existing MNote/PDF interaction conventions where possible.

### Pan

Use an intuitive interaction such as:

```text
Middle Mouse + Drag
```

or another established MNote viewport interaction.

### Straight / Constrained Drawing

Where applicable:

```text
Shift + Drag
```

should constrain drawing.

Examples:

* Straight lines

* Proportional shapes

* Other constrained operations where technically appropriate

### Modifier Keys

`Ctrl`, `Shift`, and other modifier keys may be used where they provide useful and predictable editing behavior.

Do not introduce modifier shortcuts simply for the sake of having shortcuts.

---

# 9. Export / Save With or Without Annotations

The user must be able to choose whether annotations are included in the final image.

Provide:

```text
With Annotations

Without Annotations
```

## With Annotations

The image and current annotations are composited together.

```text
Image

+

Annotations

↓

Final Image
```

## Without Annotations

Only the image itself is exported/saved.

```text
Image

↓

Final Image
```

This is particularly important when the user wants to preserve the original image content while experimenting with temporary markings.

---

# 10. Toolbar

Image Mode should have a dedicated toolbar similar in concept to the PDF toolbar.

Suggested structure:

```text
┌──────────────────────────────────────────────────────────────┐

│ Select │ Pen │ Highlighter │ Text │ Shapes │ Eraser │ Color │

│ Width │ Undo │ Redo │ Zoom − │ 100% │ Zoom + │ Rotate │ Mirror │

│ Save │ Save As │ Save Copy │ Export │

└──────────────────────────────────────────────────────────────┘
```

### Shapes menu

```text
Shapes ▼

├── Rectangle

├── Circle

└── Line
```

The toolbar should remain clean and should not become overloaded with advanced image-editing controls.

---

# 11. Export Menu

The Export action should allow the user to choose:

```text
Export

├── Current Image

│ ├── With Annotations

│ └── Without Annotations

│

└── Format

├── PNG

└── JPG/JPEG
```

The exact UI can be adjusted during implementation if a cleaner interaction is available.

---

# 12. Original File Safety

MNote must avoid accidental destruction of the source image.

Important rules:

* Opening an image must never modify it.

* Annotation editing should happen in the editing layer/state.

* Save should explicitly commit changes.

* Save As Copy must preserve the original.

* Export Without Annotations must not include annotation data.

* Unsupported formats must not be silently converted or overwritten.

If an image has unsaved changes, MNote should use the existing unsaved-change detection behavior before closing the image/tab.

---

# 13. Out of Scope

This feature is **not** intended to become a full image editor.

The following are not required:

* Advanced filters

* Brightness adjustment

* Contrast adjustment

* Saturation adjustment

* Professional color correction

* Layers

* Cropping

* Freeform/path editing

* Advanced brush engines

* Image effects

* AI image editing

* Background removal

* Professional retouching

* RAW image support

* GIF/video editing

These may be considered in a future version only if there is a strong reason.

---

# 14. UX Goal

The feature should optimize for **speed and convenience**.

A typical workflow should feel like:

```text
Open Image

↓

Annotate / Mark

↓

Make basic adjustments

↓

Save / Save As / Export

↓

Done
```

The user should not need to open a separate image editor for simple tasks such as:

* Marking something in a screenshot

* Drawing a box around an area

* Adding an arrow

* Highlighting text

* Adding a quick note

* Signing/marking an image

* Rotating an image

* Mirroring an image

* Quickly exporting the result

---

# 15. Definition of Done

The feature is considered complete when:

* [x] JPG files can be opened

* [x] JPEG files can be opened

* [x] PNG files can be opened

* [x] Image Mode is displayed correctly

* [x] Image toolbar is implemented

* [x] Rectangle works

* [x] Circle works

* [x] Line works

* [x] Text annotation works

* [x] Pen works

* [x] Highlighter works

* [x] Tool width can be changed

* [x] Eraser works

* [x] Undo works

* [x] Redo works

* [x] Rotate 90° works

* [x] Mirror works

* [x] Zoom works

* [x] Relevant mouse interactions work

* [x] Relevant keyboard shortcuts work

* [x] Save works

* [x] Save As works

* [x] Save As Copy works

* [x] PNG/JPG conversion works

* [x] Save/export with annotations works

* [x] Save/export without annotations works

* [x] Original image remains safe when using Save As Copy

* [x] Unsaved-change detection works

* [x] Existing MNote features are not broken

* [x] Error handling exists for invalid/unsupported files

* [ ] Feature is manually tested before completion

* [x] Related documentation is updated
