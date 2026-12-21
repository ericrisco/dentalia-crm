# Design

How Dentalia CRM looks and why. The tokens are in [`src/app/globals.css`](src/app/globals.css) and the controls in
[`src/components/ui`](src/components/ui). Reuse them before adding anything.

## Idea

A clinic's front desk: calm, clean and busy. The app is a white sheet on a sea-green frame. The frame holds the navigation,
the sheet holds the work. Colour is kept for data and status, so a red date is noticed.

Two drawings belong to this product and appear where they carry information:

- **The tooth arch** (`tooth-arch.tsx`): the plan's teeth in FDI numbering, filled by state. It is how a dentist reads a plan.
- **The day by room** (`chair-day.tsx`): one lane per room with the current time marked. It shows gaps better than a list.

## Rules

- **Type.** IBM Plex Sans with tabular figures. 16 px base, 15 px for secondary text, 14 px at the least. Sentence case everywhere.
- **Colour.** Text and `muted` pass AA on every ground they are used on. Status has three pairs (positive, warning, negative) and is
  never told by colour alone.
- **Shape.** 6 px controls, 8 px cards, 16 px for the sheet. Borders separate; only things that float have a shadow.
- **Actions.** One primary button per screen, on the right on a desktop and first on a phone. Destructive ones ask first and say what
  will happen.
- **Size.** Controls are 44 px high. Small buttons, 36 px, only inside rows.
- **Forms.** Label above, hint below, error in the place of the hint. What the person typed is never lost.
- **States.** Loading, empty, nothing found, error and no permission are designed, and each one offers the next step.
- **Phone.** Tables become lists or scroll in their own box. The page never scrolls sideways.
- **Motion.** Only to show where something came from, and none if the system asks for less.

## Words

Short, plain and from the clinic: "Dar cita", not "Crear evento". Say what happened and what to do next. Do not blame the person, and
do not name internal parts. Both languages are written, not translated word by word.
