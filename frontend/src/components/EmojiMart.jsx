import data from "@emoji-mart/data";
import i18n from "@emoji-mart/data/i18n/pt.json";
import Picker from "@emoji-mart/react";

// Full WhatsApp-like emoji set (categories, Portuguese search, recently used). Loaded on demand.
export default function EmojiMart({ onPick }) {
  return (
    <Picker data={data} i18n={i18n} locale="pt" theme="dark" set="native" previewPosition="none" skinTonePosition="search"
      navPosition="bottom" perLine={8} maxFrequentRows={2} onEmojiSelect={(e) => onPick(e.native)} />
  );
}
