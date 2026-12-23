"use client";
import { useLayoutEffect, useSyncExternalStore } from "react";
import { Check } from "lucide-react";

/** How COVE looks. Each person picks for themselves, on each phone or computer. */
const LOOKS = { seaside: "Seaside", christmas: "Christmas" } as const;
type Look = keyof typeof LOOKS;
const KEY = "cove.look.v1";
const CHANGED = "cove-look";

function read(): Look {
  try {
    return localStorage.getItem(KEY) === "christmas" ? "christmas" : "seaside";
  } catch {
    return "seaside";
  }
}

function subscribe(changed: () => void) {
  addEventListener("storage", changed);
  addEventListener(CHANGED, changed);
  return () => {
    removeEventListener("storage", changed);
    removeEventListener(CHANGED, changed);
  };
}

const useLook = () => useSyncExternalStore(subscribe, read, (): Look => "seaside");

/** Applies the chosen look to every page. */
export function ShowLook() {
  const look = useLook();
  useLayoutEffect(() => {
    document.documentElement.dataset.look = look;
  }, [look]);
  return null;
}

export function LookPicker() {
  const look = useLook();
  return (
    <div className="looks" role="group" aria-label="Background">
      <p>Background</p>
      {Object.entries(LOOKS).map(([id, name]) => (
        <button
          key={id}
          type="button"
          aria-pressed={look === id}
          onClick={() => {
            try {
              localStorage.setItem(KEY, id);
            } catch {
              // Nowhere to keep the choice, so the look stays as it is.
            }
            dispatchEvent(new Event(CHANGED));
          }}
        >
          <i className={id} />
          <span>
            {name} {look === id && <Check size={16} />}
          </span>
        </button>
      ))}
    </div>
  );
}
