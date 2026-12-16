import { useEffect, useState } from "react";

/**
 * @brief Tracks a CSS media query from React so layout branches can be rendered
 *        instead of only hidden with CSS.
 * @param[in] query Media query string such as `(max-width: 760px)`.
 * @return Whether the query currently matches the viewport.
 * @note The initial value is computed synchronously to avoid a desktop flash on
 *       mobile, and listeners are removed on cleanup.
 */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return false;
    }
    return window.matchMedia(query).matches;
  });

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
      return;
    }

    const list = window.matchMedia(query);
    const handleChange = (event: MediaQueryListEvent): void => {
      setMatches(event.matches);
    };

    setMatches(list.matches);
    list.addEventListener("change", handleChange);

    return () => {
      list.removeEventListener("change", handleChange);
    };
  }, [query]);

  return matches;
}
