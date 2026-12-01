import { useState } from "react";

/**
 * Tekst van een zoekveld dat in de adresbalk staat (`?q=`). Het veld volgt een eigen state, want
 * de adresbalk loopt een render achter: bij snel typen zette React het veld terug op de oude
 * waarde uit de URL en bleef alleen de laatste letter over. Verandert de URL van buitenaf (Terug,
 * "Filters wissen"), dan neemt het veld die waarde over.
 */
export function useUrlText(
  urlValue: string,
  commit: (value: string) => void,
): [string, (value: string) => void] {
  const [text, setText] = useState(urlValue);
  const [seen, setSeen] = useState(urlValue);
  // Waarden die we zelf naar de URL stuurden en die nog kunnen binnenkomen.
  const [pending, setPending] = useState<readonly string[]>([]);
  if (urlValue !== seen) {
    setSeen(urlValue);
    const ours = pending.indexOf(urlValue);
    if (ours >= 0) setPending(pending.slice(ours + 1));
    else {
      setPending([]);
      setText(urlValue);
    }
  }
  const change = (value: string) => {
    setText(value);
    setPending((current) => [...current, value]);
    commit(value);
  };
  return [text, change];
}
