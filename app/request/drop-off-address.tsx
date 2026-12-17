"use client";

import { useEffect, useState } from "react";
import { MapPin } from "lucide-react";
import { searchGautengAddresses } from "@/lib/gauteng-address-search";

type Suggestion = Awaited<ReturnType<typeof searchGautengAddresses>>[number];

export default function DropOffAddress({ area, address, onChange }: {
  area: string;
  address: string;
  onChange: (area: string, address: string) => void;
}) {
  const [query, setQuery] = useState("");
  const [manual, setManual] = useState(false);
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [status, setStatus] = useState<"idle" | "searching" | "unavailable" | "empty">("idle");

  useEffect(() => {
    if (address || manual || query.trim().length < 3) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setStatus("searching");
      const deadline = setTimeout(() => {
        setStatus("unavailable");
        controller.abort();
      }, 8000);
      try {
        const results = await searchGautengAddresses(query, controller.signal);
        if (!controller.signal.aborted) {
          setSuggestions(results);
          setStatus(results.length ? "idle" : "empty");
        }
      } catch {
        if (!controller.signal.aborted) setStatus("unavailable");
      } finally {
        clearTimeout(deadline);
      }
    }, 450);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [address, manual, query]);

  if (manual || address) return <div className="selected-location-fields">
    <label className="field-label" htmlFor="drop-off-address">Drop-off address</label>
    <input id="drop-off-address" value={address} maxLength={220}
      onChange={event => { setManual(true); onChange(area, event.target.value); }} />
    <label className="field-label" htmlFor="drop-off-area">Drop-off suburb or area</label>
    <input id="drop-off-area" value={area} maxLength={75}
      onChange={event => { setManual(true); onChange(event.target.value, address); }} />
    <button type="button" className="btn btn-outline-dark" onClick={() => {
      onChange("", "");
      setQuery("");
      setSuggestions([]);
      setStatus("idle");
      setManual(false);
    }}>Search for a different drop-off address</button>
  </div>;

  return <div>
    <label className="field-label" htmlFor="drop-off-search">Search for the drop-off address</label>
    <input id="drop-off-search" value={query} maxLength={220} autoComplete="off"
      placeholder="Start typing a street, suburb or building..."
      onChange={event => {
        setQuery(event.target.value);
        setSuggestions([]);
        setStatus("idle");
      }} />
    {status === "searching" && <p className="form-hint" role="status">Searching addresses…</p>}
    {status === "unavailable" && <p className="form-hint" role="status">Address search is temporarily unavailable.</p>}
    {status === "empty" && <p className="form-hint">No suggestions found. Try a street and suburb.</p>}
    {suggestions.length > 0 && <div className="address-suggestions" role="group" aria-label="Drop-off address suggestions">
      {suggestions.map((item, index) => <button type="button" className="address-suggestion" key={`${item.label}-${index}`}
        onClick={() => {
          onChange(String(item.publicArea).slice(0, 75), String(item.label).slice(0, 220));
          setSuggestions([]);
        }}><MapPin size={16}/><span>{item.label}</span></button>)}
    </div>}
    <button type="button" className="btn btn-outline-dark" onClick={() => {
      setManual(true);
      onChange("", query);
    }}>Enter drop-off address manually</button>
  </div>;
}
