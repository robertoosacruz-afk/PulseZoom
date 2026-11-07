import { useEffect } from "react";

export const PASSWORD_MAX = 10;

// Clerk's form has no max-length option, so cap its password inputs in the DOM.
export function usePasswordLimit() {
  useEffect(() => {
    const apply = () => document.querySelectorAll('input[type="password"]').forEach((el) => {
      if (el.maxLength !== PASSWORD_MAX) el.maxLength = PASSWORD_MAX;
    });
    apply();
    const obs = new MutationObserver(apply);
    obs.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["type"] });
    return () => obs.disconnect();
  }, []);
}
