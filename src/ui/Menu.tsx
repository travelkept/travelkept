import { useEffect, useId, useMemo, useRef, useSyncExternalStore, type ReactNode } from "react";

/** One choice in a menu. Choosing it closes the menu before `onChoose` runs. */
export interface MenuItem {
  label: string;
  disabled?: boolean;
  onChoose: () => void;
}

/** A line of a menu that says something and does nothing when tapped. */
export interface MenuNote {
  note: string;
}

/**
 * A row of a menu that sets one of a few values, as a segmented control. Unlike an item, choosing
 * leaves the menu open, so another value can be tried.
 */
export interface MenuChoices {
  /** The row's visible label, and the control's accessible name. */
  label: string;
  choices: {
    /** What the button shows. */
    short: string;
    /** Its accessible name. */
    name: string;
    pressed: boolean;
    onChoose: () => void;
  }[];
}

// The one open menu on the screen (spec/features/trips.md, "Menus"), shared by every menu, the
// map's included, so that opening one closes whichever was open, however it was opened. `root` is
// what a tap may land in without closing it, read when the tap comes, since the map's menu is only
// rendered once it is open.
let open: { id: string; root: () => Element | null; escape?: (() => void) | undefined } | undefined;
const listeners = new Set<() => void>();

/** Whether a menu is open, whose Escape closes it and nothing else. */
export const menuIsOpen = (): boolean => open !== undefined;

function setOpen(next: typeof open) {
  open = next;
  for (const listener of listeners) listener();
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

// A tap outside the open menu only closes it, except on a dialog that opened over it (spec/features/trips.md, "Menus"): the pointer going down closes the menu, and the
// click that follows is stopped before anything under the finger or mouse sees it. Capturing on
// the window, rather than laying an overlay over the screen, works whatever stacking context the
// menu sits in, on touch and mouse alike. The listeners stay for the page's life because the
// click to swallow arrives after the menu that asked for it is gone.
let swallowClick = false;
let listening = false;

function listenForOutsideTaps() {
  if (listening) return;
  listening = true;
  window.addEventListener(
    "pointerdown",
    (e) => {
      swallowClick = false;
      const root = open?.root();
      if (!open || !(e.target instanceof Element) || root?.contains(e.target)) return;
      // A dialog that opened over the menu, such as an import's summary, hides it: a tap there is
      // meant for the dialog, so it closes the menu and still acts.
      const modal = e.target.closest('[aria-modal="true"]');
      swallowClick = !modal || (root !== null && root !== undefined && modal.contains(root));
      setOpen(undefined);
    },
    true,
  );
  // A press that never becomes a click, such as a touch that turns into a scroll, must not leave
  // the next click, perhaps from the keyboard, to be swallowed.
  const forget = () => { swallowClick = false; };
  window.addEventListener("pointercancel", forget, true);
  window.addEventListener("keydown", forget, true);
  // An open menu's Escape closes it and nothing else (spec/features/trips.md, "Menus"). Stopped
  // here, ahead of the listeners of whatever is under the menu, such as a form or a sheet, since a
  // menu can stay open over them. Added when the first menu mounts and never again, so it comes
  // before any listener of theirs on the window too.
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key !== "Escape" || !open?.escape) return;
      e.stopImmediatePropagation();
      open.escape();
    },
    true,
  );
  window.addEventListener(
    "click",
    (e) => {
      if (!swallowClick) return;
      swallowClick = false;
      e.preventDefault();
      e.stopPropagation();
    },
    true,
  );
}

/**
 * A place in the one-open-menu store for a menu with an id of its own: whether it is the open one,
 * and opening or closing it. Opening it closes any other, and a tap outside `root` closes it and
 * does nothing else.
 */
export function useMenuSlot(id: string): { isOpen: boolean; open: (root: () => Element | null, escape?: () => void) => void; close: () => void } {
  const isOpen = useSyncExternalStore(subscribe, () => open?.id === id);
  useEffect(listenForOutsideTaps, []);
  // A menu that goes while open does not stay the open one.
  useEffect(() => () => { if (open?.id === id) setOpen(undefined); }, [id]);
  const actions = useMemo(() => ({
    open: (root: () => Element | null, escape?: () => void) => { setOpen({ id, root, escape }); },
    close: () => { if (open?.id === id) setOpen(undefined); },
  }), [id]);
  return { isOpen, ...actions };
}

/**
 * A button that shows a short list of choices below it, as a disclosure: the button says whether
 * it is expanded and the choices are plain buttons. One menu is open at a time; it closes when a
 * choice is made, on a tap outside it (which does nothing else), on Escape, or when its button is
 * tapped again. Escape and choosing return focus to the button (spec/features/trips.md, "Menus").
 */
export function Menu({ label, icon, items, disabled = false, className, buttonClassName, itemsClassName }: {
  /** The button's accessible name. */
  label: string;
  /** What the button shows; given whether the menu is open, for a button that changes then. */
  icon: ReactNode | ((open: boolean) => ReactNode);
  items: (MenuItem | MenuChoices | MenuNote)[];
  disabled?: boolean;
  className: string;
  buttonClassName: string;
  itemsClassName: string;
}) {
  const id = useId();
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const slot = useMenuSlot(id);
  const { isOpen, close } = slot;

  // A menu whose button is disabled while open does not stay the open one.
  useEffect(() => {
    if (disabled) close();
  }, [disabled, close]);

  return (
    <div ref={root} className={className}>
      <button
        ref={button}
        type="button"
        className={buttonClassName}
        aria-expanded={isOpen}
        aria-label={label}
        disabled={disabled}
        onClick={() => {
          if (isOpen) close();
          else slot.open(() => root.current, () => {
            close();
            button.current?.focus();
          });
        }}
      >
        {typeof icon === "function" ? icon(isOpen) : icon}
      </button>
      {isOpen && (
        <div className={itemsClassName}>
          {items.map((item) => ("note" in item ? <p key={item.note} className="menu-note">{item.note}</p> : "choices" in item ? <Choices key={item.label} row={item} /> : (
            <button
              key={item.label}
              type="button"
              disabled={item.disabled}
              onClick={() => {
                close();
                button.current?.focus();
                item.onChoose();
              }}
            >
              {item.label}
            </button>
          )))}
        </div>
      )}
    </div>
  );
}

function Choices({ row }: { row: MenuChoices }) {
  const id = useId();
  return (
    <div className="menu-choices" role="group" aria-labelledby={id}>
      <span id={id}>{row.label}</span>
      {row.choices.map((c) => (
        <button key={c.name} type="button" aria-label={c.name} aria-pressed={c.pressed} onClick={c.onChoose}>{c.short}</button>
      ))}
    </div>
  );
}

/** The three dots of a menu of actions on a trip. */
export function MoreIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>
  );
}
