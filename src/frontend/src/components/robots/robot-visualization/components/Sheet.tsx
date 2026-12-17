import { useEffect, useRef, type ReactNode } from "react";
import { Close } from "@carbon/icons-react";

interface Props {
  /** Dialog heading and accessible name. */
  title: string;
  /** Optional supporting line below the heading. */
  subtitle?: string;
  /** Closes the sheet and restores focus to the invoking control. */
  onClose: () => void;
  /** Sheet contents. */
  children: ReactNode;
}

/**
 * @brief Accessible bottom sheet used on narrow viewports for connection,
 *        layers, inspector, and imagery content.
 * @param[in] title Dialog heading; also the accessible dialog name.
 * @param[in] subtitle Optional supporting text.
 * @param[in] onClose Close callback invoked by the close button, backdrop, or
 *            Escape.
 * @param[in] children Sheet contents.
 * @note Focus moves to the close control on open and returns to the previously
 *       focused element on close. Content is not removed from the accessibility
 *       tree while the sheet is open.
 */
export function Sheet({ title, subtitle, onClose, children }: Props) {
  const sheetRef = useRef<HTMLElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const restoreRef = useRef<Element | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    restoreRef.current = document.activeElement;
    closeRef.current?.focus();

    const handleKey = (event: KeyboardEvent): void => {
      if (event.key === "Escape") {
        event.preventDefault();
        onCloseRef.current();
        return;
      }
      if (event.key !== "Tab" || !sheetRef.current) {
        return;
      }

      const focusable = sheetRef.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      );
      if (focusable.length === 0) {
        event.preventDefault();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKey);

    return () => {
      document.removeEventListener("keydown", handleKey);
      const restore = restoreRef.current;
      if (restore instanceof HTMLElement) {
        restore.focus();
      }
    };
  }, []);

  return (
    <div className="sheet-layer">
      <div className="sheet-backdrop" aria-hidden="true" onClick={() => onCloseRef.current()} />
      <section ref={sheetRef} className="sheet" role="dialog" aria-modal="true" aria-label={title}>
        <div className="sheet-grabber" aria-hidden="true" />
        <header className="sheet-header">
          <div>
            <h2>{title}</h2>
            {subtitle ? <p>{subtitle}</p> : null}
          </div>
          <button
            ref={closeRef}
            type="button"
            className="sheet-close"
            aria-label={`Close ${title}`}
            onClick={() => onCloseRef.current()}
          >
            <Close size={20} />
          </button>
        </header>
        <div className="sheet-body">{children}</div>
      </section>
    </div>
  );
}
