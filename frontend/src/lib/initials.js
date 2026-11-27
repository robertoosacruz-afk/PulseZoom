// Avatar letters: profile name after "·" for number-first names; "#" when there is only a number.
export const initials = (name = "") => {
  const label = name.includes(" · ") ? name.split(" · ").pop() : name;
  return /^[\s+\d()-]*$/.test(label) ? "#" : label.trim().slice(0, 2).toUpperCase();
};
