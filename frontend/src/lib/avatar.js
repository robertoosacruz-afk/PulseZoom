// Customer photos saved by the server come as "/api/media/…"; demo/external ones are full URLs.
export const avatarSrc = (v) => (v && v.startsWith("/") ? `${process.env.REACT_APP_BACKEND_URL}${v}` : v || undefined);

// Opens the customer's chat in the attendant's own WhatsApp app, where the call button is.
export const waCallLink = (phone) => `https://wa.me/${(phone || "").replace(/\D/g, "")}`;
